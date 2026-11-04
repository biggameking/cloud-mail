#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function sendSse(response, sequence, content, usage = {}) {
  const id = `chatcmpl-context-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: {
      prompt_tokens: usage.promptTokens ?? 10_000,
      completion_tokens: usage.completionTokens ?? 8,
      total_tokens: (usage.promptTokens ?? 10_000) + (usage.completionTokens ?? 8),
    },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function collectStrings(value, result = []) {
  if (typeof value === 'string') result.push(value);
  else if (Array.isArray(value)) for (const item of value) collectStrings(item, result);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectStrings(item, result);
  return result;
}

function requestText(body) {
  return collectStrings(body).join('\n');
}

function rpcProcess(args, options, start, onRecord) {
  return new Promise((resolve, reject) => {
    const child = spawn('pi', args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const records = [];
    let stdout = '';
    let stderr = '';
    let buffer = '';
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.stdin.end();
      if (error && child.exitCode === null) child.kill('SIGTERM');
      if (error) reject(error);
      else resolve({ records, stdout, stderr });
    };
    const send = (record) => child.stdin.write(`${JSON.stringify(record)}\n`);
    const timer = setTimeout(() => finish(new Error(`Pi context runtime smoke timed out\n${stderr}\n${stdout}`)), 120_000);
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
        let record;
        try { record = JSON.parse(line); } catch (error) { finish(error); return; }
        records.push(record);
        try { onRecord({ record, records, send, finish }); } catch (error) { finish(error); return; }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', finish);
    child.once('close', (code, signal) => {
      if (finished) return;
      finish(new Error(`Pi context runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    start(send);
  });
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-context-runtime-'));
const repo = path.join(root, 'repo');
const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
  ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
  : path.join(root, 'pi-home');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const normalRequests = [];
const memoryRequests = [];
let providerSequence = 0;

const memoryOutput = JSON.stringify({
  checkpoint: {
    goal: 'Preserve the automatic project-memory requirement.',
    currentState: 'Two historical turns are complete and the current task can continue from a reversible checkpoint.',
    completed: ['Historical evidence was summarized automatically.'],
    constraints: ['Keep Codex on its native context behavior.'],
    openLoops: ['Continue the live Pi task.'],
    nextActions: ['Use bounded retrieval if historical detail is needed.'],
  },
  candidates: [{
    kind: 'constraint',
    text: 'Enable the DevRules automatic context adapter by default only for Pi.',
    scope: 'host adapters',
    confidence: 'high',
    evidenceRefs: [],
  }],
  retrievalHints: ['automatic Pi context adapter'],
});

const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const text = requestText(body);
  providerSequence += 1;
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  if (text.includes('DEVRULES_PROJECT_MEMORY_COMPACTION_V1')) {
    memoryRequests.push(body);
    sendSse(response, providerSequence, memoryOutput, { promptTokens: 800, completionTokens: 120 });
    return;
  }
  normalRequests.push(body);
  const sequence = normalRequests.length;
  if (sequence === 1) sendSse(response, providerSequence, 'First historical answer with raw detail alpha-raw-answer.');
  else if (sequence === 2) sendSse(response, providerSequence, 'Second historical answer with raw detail beta-raw-answer.');
  else if (sequence === 3) sendSse(response, providerSequence, 'Current task continued from the automatic bounded checkpoint.');
  else if (sequence === 4) sendSse(response, providerSequence, 'Reload preserved the bounded checkpoint and project memory.');
  else sendSse(response, providerSequence, 'Unexpected extra provider turn.');
});

try {
  const memoryRoot = path.join(repo, 'devrules', 'memory');
  await Promise.all([
    fs.mkdir(memoryRoot, { recursive: true }),
    fs.mkdir(home, { recursive: true }),
    fs.mkdir(sessionDir, { recursive: true }),
    fs.mkdir(piHome, { recursive: true }),
  ]);
  const truthPath = path.join(memoryRoot, 'project-truth.md');
  const truth = '# Project Truth\nCanonical runtime rule: Pi automation is enabled; Codex remains native.\n';
  await fs.writeFile(truthPath, truth, 'utf8');
  await fs.writeFile(path.join(memoryRoot, 'decisions.md'), '# Decisions\nCandidate memory never auto-promotes.\n', 'utf8');

  const address = await listen(server);
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-context-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Context Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 16_384, maxTokens: 512,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');

  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const commonArgs = [
    '--mode', 'rpc', '--session-dir', sessionDir, '--session-id', 'devrules-context-live-probe',
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-context-probe', '--model', 'deterministic', '--thinking', 'off', '--no-builtin-tools',
  ];
  const env = {
    ...process.env,
    HOME: home,
    PI_CODING_AGENT_DIR: piHome,
    PI_OFFLINE: '1',
    PI_TELEMETRY: '0',
    NODE_ENV: 'test',
  };

  let settled = 0;
  const firstRun = await rpcProcess(commonArgs, { cwd: repo, env }, (send) => {
    send({ id: 'historical-one', type: 'prompt', message: 'Historical source requirement alpha-raw-request.' });
  }, ({ record, send, finish }) => {
    if (record.type === 'response' && record.id === 'first-entries') {
      finish();
      return;
    }
    if (record.type !== 'agent_settled') return;
    settled += 1;
    if (settled === 1) {
      send({ id: 'historical-two', type: 'prompt', message: 'Second historical source requirement beta-raw-request.' });
    } else if (settled === 2) {
      send({ id: 'current-turn', type: 'prompt', message: 'Continue the current task normally; do not call context tools.' });
    } else if (settled === 3) {
      send({ id: 'first-entries', type: 'get_entries' });
    }
  });

  const firstEntries = firstRun.records.find((record) => record.type === 'response' && record.id === 'first-entries');
  assert.equal(firstEntries?.success, true, firstRun.stdout);
  assert.equal(normalRequests.length, 3, `expected three conversational provider turns, got ${normalRequests.length}`);
  assert.equal(memoryRequests.length, 1, `expected one automatic structured-memory request, got ${memoryRequests.length}`);
  assert.match(requestText(memoryRequests[0]), /Canonical runtime rule: Pi automation is enabled/);
  assert.match(requestText(memoryRequests[0]), /alpha-raw-request/);
  assert.match(requestText(memoryRequests[0]), /beta-raw-request/);
  assert.match(requestText(normalRequests[2]), /historical context block/i, 'automatic projection did not reach the live provider');
  assert.match(requestText(normalRequests[2]), /Preserve the automatic project-memory requirement/);
  assert.doesNotMatch(requestText(normalRequests[2]), /alpha-raw-answer|beta-raw-answer/, 'raw completed answers leaked past projection');
  assert.match(requestText(normalRequests[2]), /Continue the current task normally/);
  assert.match(requestText(normalRequests[2]), /DevRules project memory loadout/);
  assert.equal(
    firstRun.records.some((record) => record.type === 'tool_execution_end' && record.toolName?.startsWith('devrules_context_')),
    false,
    'automatic compression must not depend on a model tool call',
  );

  const firstEntryList = firstEntries.data.entries;
  for (const customType of [
    'devrules-context-block',
    'devrules-context-memory-bundle',
    'devrules-context-auto-compression',
  ]) {
    assert.ok(firstEntryList.some((entry) => entry.customType === customType), `missing automatic state entry: ${customType}`);
  }
  assert.ok(firstEntryList.some((entry) => (
    entry.message?.role === 'user' && /alpha-raw-request/.test(requestText(entry.message))
  )), 'source historical messages must remain recoverable in the Pi session');
  assert.equal(await fs.readFile(truthPath, 'utf8'), truth, 'automatic capture must not mutate Project Truth');

  const privateRoot = path.join(home, '.local', 'share', 'devrules', 'project-memory');
  const privateFiles = (await fs.readdir(privateRoot)).filter((name) => name.endsWith('.json'));
  assert.equal(privateFiles.length, 1);
  const privateState = await fs.readFile(path.join(privateRoot, privateFiles[0]), 'utf8');
  assert.match(privateState, /Enable the DevRules automatic context adapter by default only for Pi/);
  assert.doesNotMatch(privateState, new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  let reloadPrompted = false;
  const reloadRun = await rpcProcess(commonArgs, { cwd: repo, env }, (send) => {
    send({ id: 'reload-entries', type: 'get_entries' });
  }, ({ record, send, finish }) => {
    if (record.type === 'response' && record.id === 'reload-entries' && !reloadPrompted) {
      reloadPrompted = true;
      assert.equal(record.success, true, JSON.stringify(record));
      assert.ok(record.data.entries.some((entry) => entry.customType === 'devrules-context-block'));
      send({ id: 'reload-turn', type: 'prompt', message: 'Continue after reload without calling context tools.' });
    } else if (record.type === 'agent_settled') {
      send({ id: 'reload-final-entries', type: 'get_entries' });
    } else if (record.type === 'response' && record.id === 'reload-final-entries') {
      finish();
    }
  });
  const finalEntries = reloadRun.records.find((record) => record.type === 'response' && record.id === 'reload-final-entries');
  assert.equal(finalEntries?.success, true, reloadRun.stdout);
  assert.equal(
    finalEntries.data.entries.filter((entry) => entry.customType === 'devrules-context-block').length,
    2,
    'reload should retain the original block and checkpoint newly completed turns separately',
  );
  assert.equal(normalRequests.length, 4);
  assert.equal(memoryRequests.length, 2, 'newly completed post-checkpoint turns should produce a new memory bundle');
  const finalBundles = finalEntries.data.entries
    .filter((entry) => entry.customType === 'devrules-context-memory-bundle')
    .map((entry) => entry.data.bundleId);
  assert.equal(new Set(finalBundles).size, 2, 'automatic capture must not duplicate an existing bundle');
  assert.match(requestText(normalRequests[3]), /historical context block/i);
  assert.match(requestText(normalRequests[3]), /Device-private thread observations/);
  assert.match(requestText(normalRequests[3]), /Enable the DevRules automatic context adapter/);

  console.log('Pi context management runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
