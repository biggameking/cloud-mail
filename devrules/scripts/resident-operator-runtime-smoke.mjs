#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { normalizeResidentPolicy, residentPaths } from './devrules-lib/resident/contract.mjs';
import { saveResidentPolicy, residentTick } from './devrules-lib/resident/supervisor.mjs';
import { loadResidentState } from './devrules-lib/resident/store.mjs';
import {
  applyGoalEvent,
  createGoalCreatedEvent,
  emptyGoalRuntimeState,
} from './devrules-lib/goal/index.mjs';
import { replayGoalFromSessionJsonl } from './devrules-lib/goal/replay.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
    child.stdin.end(options.input || '');
  });
}

const PROBE_SOURCE = `
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';

export default function residentAdoptionProbe(pi) {
  let providerTurns = 0;
  pi.on('agent_settled', () => {
    pi.appendEntry('resident-smoke-probe', { kind: 'settled', providerTurns });
  });
  pi.registerProvider('resident-probe', {
    name: 'Resident Adoption Probe', baseUrl: 'http://127.0.0.1.invalid', apiKey: 'local-test-only', api: 'openai-completions',
    models: [{ id: 'deterministic', name: 'Deterministic Adoption Probe', reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 512 }],
    streamSimple(model) {
      const stream = createAssistantMessageEventStream();
      const output = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }, stopReason: 'stop', timestamp: Date.now() };
      queueMicrotask(() => {
        providerTurns += 1;
        if (providerTurns <= 5) {
          output.stopReason = 'toolUse';
          output.content.push({ type: 'toolCall', id: 'probe-tool-' + providerTurns, name: 'get_goal', arguments: {} });
        } else {
          output.content.push({ type: 'text', text: 'deterministic turn ' + providerTurns });
        }
        stream.push({ type: 'start', partial: output });
        stream.push({ type: 'done', reason: output.stopReason, message: output });
        stream.end();
      });
      return stream;
    },
  });
}
`;

async function writeSyntheticSession(sessionFile, { cwd, sessionId }) {
  let state = emptyGoalRuntimeState();
  const created = createGoalCreatedEvent(state, {
    id: 'resident-smoke-goal',
    objective: 'Resident adoption smoke',
    acceptanceCriteria: ['The resident adopts an ownerless active goal'],
    tokenBudget: null,
    at: 1,
  });
  state = applyGoalEvent(state, created);
  const header = { type: 'session', version: 3, id: sessionId, timestamp: new Date(0).toISOString(), cwd };
  const modelChange = { type: 'model_change', id: 'entry-0', parentId: null, timestamp: new Date(0).toISOString(), provider: 'resident-probe', modelId: 'deterministic' };
  const goal = {
    type: 'custom', id: 'entry-1', parentId: 'entry-0',
    timestamp: new Date(1000).toISOString(), customType: 'devrules-goal', data: created,
  };
  await fs.writeFile(sessionFile, `${[header, modelChange, goal].map((entry) => JSON.stringify(entry)).join('\n')}\n`);
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'resident-smoke-'));
const savedEnv = {};
try {
  const piHome = path.join(root, 'pi-home');
  const home = path.join(root, 'home');
  await fs.mkdir(piHome, { recursive: true });
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);

  await fs.writeFile(path.join(piHome, 'extensions', 'resident-probe.ts'), PROBE_SOURCE);
  const settingsPath = path.join(piHome, 'settings.json');
  let settings = {};
  try {
    settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
  } catch {
    settings = {};
  }
  settings.defaultProvider = 'resident-probe';
  settings.defaultModel = 'deterministic';
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);

  const sessionsRoot = path.join(root, 'sessions');
  const projectDir = path.join(sessionsRoot, '--smoke--');
  await fs.mkdir(projectDir, { recursive: true });
  const repoPath = path.join(root, 'repo');
  await fs.mkdir(path.join(repoPath, '.git'), { recursive: true });
  const sessionId = 'resident-smoke';
  const sessionFile = path.join(projectDir, `${sessionId}.jsonl`);
  await writeSyntheticSession(sessionFile, { cwd: repoPath, sessionId });

  const paths = residentPaths({ homeDir: home, dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
  await saveResidentPolicy(paths, normalizeResidentPolicy({
    piCommand: 'pi',
    adoption: { allowlist: [sessionId] },
    schedule: { intervalMinutes: 5, maxRunMinutes: 2, maxActionsPerTick: 1 },
    budget: { dailyRounds: 5, perSessionDailyRounds: 3 },
  }));

  for (const key of ['HOME', 'PI_CODING_AGENT_DIR', 'PI_OFFLINE', 'DEVRULES_GOAL_STALL_LIMIT']) savedEnv[key] = process.env[key];
  process.env.HOME = home;
  process.env.PI_CODING_AGENT_DIR = piHome;
  process.env.PI_OFFLINE = '1';
  process.env.DEVRULES_GOAL_STALL_LIMIT = '3';

  const result = await residentTick({
    paths,
    sessionsRoot,
    homeDir: home,
    apply: true,
    now: new Date(),
    pidProbe: () => false,
  });
  assert.equal(result.applied, true);
  assert.equal(result.executed.length, 1, JSON.stringify(result.executed));
  assert.equal(result.executed[0].status, 'completed', JSON.stringify(result.executed[0]));
  assert.ok(result.executed[0].attempts >= 1, 'the real Pi goal runner launched at least one Rpc child');
  assert.equal(result.executed[0].goalStatusAfter, 'paused', 'the deterministic loop pauses at the configured progress budget');

  const state = await loadResidentState(paths, { now: new Date() });
  assert.equal(state.state.budget.rounds, 1);
  const log = await fs.readFile(paths.logPath, 'utf8');
  assert.match(log, /"action":"adopt"/);

  const text = await fs.readFile(sessionFile, 'utf8');
  const replayed = replayGoalFromSessionJsonl(text).state;
  assert.equal(replayed.goal.status, 'paused');
  const kinds = text.trim().split('\n').map((line) => JSON.parse(line))
    .filter((entry) => entry.customType === 'devrules-goal' && entry.data?.kind)
    .map((entry) => entry.data.kind);
  assert.ok(kinds.filter((kind) => kind === 'continuation_scheduled').length >= 3, 'the adopted session ran real continuation turns');
  const probes = text.trim().split('\n').map((line) => JSON.parse(line))
    .filter((entry) => entry.customType === 'resident-smoke-probe')
    .map((entry) => entry.data);
  assert.ok(probes.length >= 3, 'the deterministic provider served real Pi turns during adoption');

  console.log('resident-operator-runtime-smoke: pass');
} finally {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(root, { recursive: true, force: true });
}
