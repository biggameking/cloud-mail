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
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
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

function close(server) { return new Promise((resolve) => server.close(resolve)); }

function sseTool(response, sequence, name, args) {
  const id = `chatcmpl-orch-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{
      index: 0,
      delta: {
        role: 'assistant',
        tool_calls: [{ index: 0, id: `call_orch_${sequence}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      },
      finish_reason: null,
    }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function sseText(response, sequence, content) {
  const id = `chatcmpl-orch-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function runRpc(piArgs, processOptions) {
  return new Promise((resolve, reject) => {
    const child = spawn('pi', piArgs, { cwd: processOptions.cwd, env: processOptions.env, stdio: ['pipe', 'pipe', 'pipe'] });
    const records = [];
    let stdout = '';
    let stderr = '';
    let buffer = '';
    let finished = false;
    const send = (record) => child.stdin.write(`${JSON.stringify(record)}\n`);
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.stdin.end();
      if (error && child.exitCode === null) child.kill('SIGTERM');
      if (error) reject(error);
      else resolve({ records, stdout, stderr });
    };
    const timer = setTimeout(() => finish(new Error(`Pi orchestration runtime smoke timed out\n${stderr}\n${stdout}`)), 120_000);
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
        if (record.type === 'agent_end') setTimeout(() => finish(), 25);
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', finish);
    child.once('close', (code, signal) => {
      if (!finished) finish(new Error(`Pi orchestration runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    send({ id: 'orchestration-runtime', type: 'prompt', message: 'Run the exact governed orchestration probe.' });
  });
}

const graph = {
  schemaVersion: 1,
  graphId: 'real-pi-fanout',
  title: 'Real Pi clean-profile fanout and synthesis',
  task: { taskId: 'real-pi-task', acceptanceOwner: { kind: 'project-owner', id: 'runtime-smoke' } },
  input: { request: 'combine two independent results' },
  budget: { maxConcurrency: 2, maxNodes: 3, maxDurationMs: 30_000, maxTokens: 400 },
  nodes: [
    {
      id: 'alpha', kind: 'agent', dependsOn: [], effect: 'read-only', prompt: 'Return ALPHA.', modelRole: 'worker',
      requiredCapabilities: [], requiredTools: [], allowedPaths: [], input: {},
      outputSchema: { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'string' } } },
      budget: { timeoutMs: 10_000, maxTokens: 100 },
    },
    {
      id: 'beta', kind: 'agent', dependsOn: [], effect: 'read-only', prompt: 'Return BETA.', modelRole: 'worker',
      requiredCapabilities: [], requiredTools: [], allowedPaths: [], input: {},
      outputSchema: { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'string' } } },
      budget: { timeoutMs: 10_000, maxTokens: 100 },
    },
    {
      id: 'merge', kind: 'synthesize', dependsOn: ['alpha', 'beta'], effect: 'read-only', prompt: 'Join dependency values with +.', modelRole: 'synthesizer',
      requiredCapabilities: [], requiredTools: [], allowedPaths: [], input: {},
      outputSchema: { type: 'object', additionalProperties: false, required: ['value'], properties: { value: { type: 'string' } } },
      budget: { timeoutMs: 10_000, maxTokens: 100 },
    },
  ],
};

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-orchestration-runtime-')));
const repo = path.join(root, 'repo');
const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
  ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
  : path.join(root, 'pi-home');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const modelRequests = [];
const workerRequests = [];
let mainRequests = 0;
let activeWorkers = 0;
let maximumActiveWorkers = 0;
let fanoutArrivals = 0;
let releaseFanout;
const fanoutBarrier = new Promise((resolve) => { releaseFanout = resolve; });

const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  modelRequests.push(body);
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  const serialized = JSON.stringify(body.messages);
  const workerMatch = /Run node: (alpha|beta|merge)/.exec(serialized);
  const sequence = modelRequests.length;
  if (workerMatch) {
    const nodeId = workerMatch[1];
    workerRequests.push({ nodeId, body });
    activeWorkers += 1;
    maximumActiveWorkers = Math.max(maximumActiveWorkers, activeWorkers);
    if (nodeId === 'alpha' || nodeId === 'beta') {
      fanoutArrivals += 1;
      if (fanoutArrivals === 2) releaseFanout();
      await Promise.race([
        fanoutBarrier,
        new Promise((resolve) => setTimeout(resolve, 1_000)),
      ]);
    }
    const content = nodeId === 'merge' ? '{"value":"ALPHA+BETA"}' : `{"value":"${nodeId.toUpperCase()}"}`;
    sseText(response, sequence, content);
    activeWorkers -= 1;
    return;
  }
  mainRequests += 1;
  if (mainRequests === 1) sseTool(response, sequence, 'devrules_orchestration', { action: 'start', graph });
  else if (mainRequests === 2) {
    const runId = serialized.match(/orch-run-[0-9a-f]{24}/)?.[0];
    assert.ok(runId, 'main provider must observe the stable run ID from the start receipt');
    sseTool(response, sequence, 'devrules_orchestration', { action: 'status', runId });
  } else sseText(response, sequence, 'Governed fanout completed and remains pending project-owner verification.');
});

try {
  await Promise.all([fs.mkdir(repo, { recursive: true }), fs.mkdir(home, { recursive: true }), fs.mkdir(sessionDir, { recursive: true })]);
  const address = await listen(server);
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  const settings = await fs.readFile(path.join(piHome, 'settings.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  assert.doesNotMatch(JSON.stringify(settings), /pi-web-access|@narumitw\/pi-btw|@plannotator\/pi-extension|@narumitw\/pi-goal|pi-dynamic-workflows/);
  const marker = JSON.parse(await fs.readFile(path.join(piHome, 'extensions', 'devrules', '.devrules-managed.json'), 'utf8'));
  for (const file of ['pi-declarative-orchestration-extension.ts', 'pi-declarative-orchestration-controller.mjs', 'orchestration/runtime.mjs']) {
    assert.ok(marker.files.includes(file), file);
  }
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-orchestration-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Orchestration Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 16_384, maxTokens: 1_024,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const result = await runRpc([
    '--mode', 'rpc', '--session-dir', sessionDir,
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-orchestration-probe', '--model', 'deterministic', '--thinking', 'off',
    '--session-id', 'devrules-orchestration-clean-profile', '--no-builtin-tools',
  ], {
    cwd: repo,
    env: {
      ...process.env,
      HOME: home,
      PI_CODING_AGENT_DIR: piHome,
      PI_OFFLINE: '1',
      PI_TELEMETRY: '0',
      DEVRULES_ORCHESTRATION_DATA_ROOT: path.join(home, 'private-orchestration'),
      DEVRULES_ORCHESTRATION_WORKTREE_ROOT: path.join(home, 'private-worktrees'),
    },
  });
  assert.equal(mainRequests, 3, result.stderr || result.stdout);
  assert.deepEqual(workerRequests.map(({ nodeId }) => nodeId).sort(), ['alpha', 'beta', 'merge']);
  assert.ok(maximumActiveWorkers >= 2, `fanout did not overlap; observed ${maximumActiveWorkers}`);
  for (const request of workerRequests) {
    assert.ok(!Array.isArray(request.body.tools) || request.body.tools.length === 0, `${request.nodeId} unexpectedly inherited tools`);
    assert.match(JSON.stringify(request.body.messages), /Return exactly one JSON value/);
  }
  const firstMainTools = modelRequests.find((body) => Array.isArray(body.tools) && body.tools.some(({ function: definition }) => definition.name === 'devrules_orchestration')).tools;
  const orchestrationTool = firstMainTools.map(({ function: definition }) => definition).find(({ name }) => name === 'devrules_orchestration');
  assert.ok(orchestrationTool);
  const nodeProperties = orchestrationTool.parameters.properties.graph.properties.nodes.items.properties;
  for (const forbidden of ['source', 'script', 'code', 'javascript', 'function']) assert.equal(Object.hasOwn(nodeProperties, forbidden), false);
  assert.equal(firstMainTools.some(({ function: definition }) => /dynamic_workflow|workflow_run/.test(definition.name)), false);

  const starts = result.records.filter(({ type, toolName }) => type === 'tool_execution_end' && toolName === 'devrules_orchestration');
  assert.equal(starts.length, 2, result.stdout);
  const start = starts.find(({ result: value }) => /ALPHA\+BETA/.test(JSON.stringify(value)));
  assert.ok(start, result.stdout);
  assert.match(JSON.stringify(start.result), /pending-owner-verification/);
  assert.match(JSON.stringify(start.result), /fixture-resource-policy|node\.availableParallelism/);
  const status = starts.find(({ result: value }) => /"active":false/.test(JSON.stringify(value)));
  assert.ok(status, result.stdout);
  assert.match(JSON.stringify(status.result), /devrules-governed-orchestration/);

  const journalRoot = path.join(home, 'private-orchestration');
  const journalFiles = (await fs.readdir(journalRoot)).filter((name) => name.endsWith('.json'));
  assert.equal(journalFiles.length, 1);
  const journal = JSON.parse(await fs.readFile(path.join(journalRoot, journalFiles[0]), 'utf8'));
  assert.equal(journal.status, 'succeeded');
  assert.equal(journal.nodes.merge.output.value, 'ALPHA+BETA');
  assert.doesNotMatch(JSON.stringify(journal), /Return ALPHA|Return BETA|Join dependency/);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(journalRoot)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(path.join(journalRoot, journalFiles[0]))).mode & 0o777, 0o600);
  }
  assert.doesNotMatch(JSON.stringify(result.records), /local-runtime-smoke-only/);
  console.log('Pi declarative orchestration runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
