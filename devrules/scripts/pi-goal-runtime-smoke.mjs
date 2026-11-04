#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
    if (options.input) child.stdin.end(options.input);
    else child.stdin.end();
  });
}

function runRpc(command, args, { env, commands, stopWhen, timeoutMs = 15_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let buffer = '';
    const records = [];
    let finished = false;
    let stopRequested = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.stdin.end();
      if (error && child.exitCode === null) child.kill('SIGTERM');
      if (error) reject(error);
      else resolve({ records, stdout, stderr });
    };
    const timer = setTimeout(() => finish(new Error(`Pi RPC smoke timed out\n${stderr}\n${stdout}`)), timeoutMs);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdout += text;
      buffer += text;
      while (true) {
        const newline = buffer.indexOf('\n');
        if (newline < 0) break;
        const line = buffer.slice(0, newline).replace(/\r$/, '');
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const record = JSON.parse(line);
        records.push(record);
        if (stopWhen(record, records) && !stopRequested) {
          stopRequested = true;
          child.stdin.end();
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', (error) => finish(error));
    child.once('close', (code, signal) => {
      if (finished) return;
      if (stopRequested && code === 0) finish();
      else finish(new Error(`Pi RPC smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    for (const rpcCommand of commands) child.stdin.write(`${JSON.stringify(rpcCommand)}\n`);
  });
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-runtime-'));
try {
  const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
    ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
    : path.join(root, 'pi-home');
  await fs.mkdir(piHome, { recursive: true });
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const rpc = await run('pi', [
    '--mode', 'rpc', '--no-session', '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
  ], {
    env: { ...process.env, PI_CODING_AGENT_DIR: piHome, PI_OFFLINE: '1', PI_TELEMETRY: '0' },
    input: `${JSON.stringify({ id: 'commands', type: 'get_commands' })}\n`,
  });
  assert.equal(rpc.code, 0, rpc.stderr || rpc.stdout);
  const records = rpc.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const response = records.find((record) => record.type === 'response' && record.id === 'commands');
  assert.equal(response?.success, true);
  const commands = response.data.commands.map((command) => command.name);
  assert.ok(commands.includes('devrules-goal'));
  assert.equal(commands.includes('goal'), false, 'shadow migration must not collide with the legacy /goal owner');
  assert.ok(commands.includes('devrules-status'));

  const probeExtension = path.join(root, 'deterministic-provider.ts');
  await fs.writeFile(probeExtension, `
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';

export default function deterministicGoalProbe(pi) {
  let providerTurns = 0;
  let beforeStarts = 0;
  let settledCycles = 0;
  pi.on('before_agent_start', () => { beforeStarts += 1; });
  pi.on('agent_settled', (_event, ctx) => {
    pi.appendEntry('devrules-goal-runtime-probe', { kind: 'settled', providerTurns, beforeStarts });
    settledCycles += 1;
    if (settledCycles >= 3) ctx.shutdown();
  });
  pi.registerProvider('devrules-goal-probe', {
    name: 'DevRules Goal Probe', baseUrl: 'http://127.0.0.1.invalid', apiKey: 'local-test-only', api: 'openai-completions',
    models: [{ id: 'deterministic', name: 'Deterministic Goal Probe', reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 512 }],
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
`);
  const sessionDir = path.join(root, 'sessions');
  await fs.mkdir(sessionDir, { recursive: true });
  const live = await runRpc('pi', [
    '--mode', 'rpc', '--session-dir', sessionDir, '--session-id', 'devrules-goal-live-probe',
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension, '--extension', probeExtension,
    '--provider', 'devrules-goal-probe', '--model', 'deterministic', '--no-builtin-tools',
  ], {
    env: { ...process.env, PI_CODING_AGENT_DIR: piHome, PI_OFFLINE: '1', DEVRULES_GOAL_STALL_LIMIT: '3' },
    commands: [{ id: 'create-live-goal', type: 'prompt', message: '/devrules-goal Prove real Pi continuation sequencing' }],
    stopWhen: (record, liveRecords) => record.type === 'agent_settled' && liveRecords.filter((item) => item.type === 'agent_settled').length >= 3,
    timeoutMs: 60_000,
  });
  const sessionState = await run(process.execPath, [
    '--input-type=module', '-e', `import fs from 'node:fs'; import { replayGoalFromSessionJsonl } from ${JSON.stringify(path.join(piHome, 'extensions', 'devrules', 'goal', 'replay.mjs'))}; const files=fs.readdirSync(${JSON.stringify(sessionDir)}, { recursive: true }).filter((name)=>String(name).endsWith('.jsonl')); if(files.length!==1) throw new Error('expected one Pi session'); const file=${JSON.stringify(sessionDir)}+'/'+files[0]; const text=fs.readFileSync(file,'utf8'); const records=text.trim().split('\\n').map(JSON.parse); const state=replayGoalFromSessionJsonl(text).state; const probes=records.filter((entry)=>entry.customType==='devrules-goal-runtime-probe' && entry.data?.kind==='settled').map((entry)=>entry.data); process.stdout.write(JSON.stringify({state,probes,events:records.filter((entry)=>entry.customType==='devrules-goal' && entry.data?.kind).map((entry)=>entry.data.kind)}));`],
  );
  assert.equal(sessionState.code, 0, sessionState.stderr || sessionState.stdout);
  const observed = JSON.parse(sessionState.stdout);
  assert.equal(observed.state.goal.status, 'paused', 'the real Pi loop pauses at the configured acceptance-progress budget');
  assert.equal(observed.events.filter((kind) => kind === 'continuation_scheduled').length, 3, 'real Pi scheduled exactly three continuation tickets before the acceptance-progress budget paused it');
  assert.equal(observed.events.filter((kind) => kind === 'continuation_consumed').length, 2, 'the first two real Pi turns were consumed and re-armed; the third pending ticket was cleared by the pause transition');
  assert.deepEqual(observed.probes.map((probe) => probe.beforeStarts), [0, 0, 0], 'sendMessage(triggerTurn) continuations skip before_agent_start in real Pi');
  assert.equal(observed.probes.length, 3);
  assert.ok(observed.probes[0].providerTurns >= 6, 'five intermediate tool turns finish before the first settled cycle');
  assert.equal(observed.probes.at(-1).providerTurns, 8, 'five tool turns plus exactly three completed cycles');
  assert.equal(observed.events.filter((kind) => kind === 'goal_progress_observed').length, 3);
  assert.equal(observed.events.filter((kind) => kind === 'goal_usage').length, 8, 'tool-use usage is still accounted');
  process.stdout.write('Pi Goal runtime smoke: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
