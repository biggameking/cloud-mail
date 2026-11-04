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

function sseTool(response, sequence, args) {
  const id = `chatcmpl-clean-room-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{
      index: 0,
      delta: {
        role: 'assistant',
        tool_calls: [{
          index: 0, id: `call_clean_room_${sequence}`, type: 'function',
          function: { name: 'devrules_orchestration', arguments: JSON.stringify(args) },
        }],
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
  const id = `chatcmpl-clean-room-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function findReceipt(value, seen = new Set()) {
  if (typeof value === 'string') {
    try { return findReceipt(JSON.parse(value), seen); } catch { return null; }
  }
  if (!value || typeof value !== 'object' || seen.has(value)) return null;
  seen.add(value);
  if (value.receiptType === 'devrules-clean-room-diagnostic') return value;
  for (const child of Array.isArray(value) ? value : Object.values(value)) {
    const found = findReceipt(child, seen);
    if (found) return found;
  }
  return null;
}

function diagnosticOutput(stage, baselineRevision) {
  const mechanism = (name) => ({
    mechanism: name,
    supportingEvidence: ['The frozen fixture supports this mechanism.'],
    conflictingEvidence: [],
    prediction: 'The next read-only observation distinguishes this mechanism.',
    falsifier: 'The same observation is absent at the frozen revision.',
    discriminatingQuery: 'Read the exact source owner and compare its identity.',
    effectBoundary: 'source/runtime identity boundary',
    missingEvidence: ['The primary Agent must run the selected test.'],
  });
  return {
    stage,
    role: stage === 'D1' ? 'fresh-diagnostic-scout' : 'fresh-diagnostic-adjudicator',
    baselineRevision,
    oracleId: 'oracle-runtime-smoke',
    frames: [
      { frame: 'obvious-but-missed', mechanisms: [mechanism(`${stage}-source-identity`)] },
      { frame: 'system-boundary', mechanisms: [mechanism(`${stage}-runtime-boundary`)] },
      { frame: 'load-bearing-invariant', mechanisms: [mechanism(`${stage}-false-invariant`)] },
    ],
    rankedMechanisms: [{
      rank: 1,
      mechanism: `${stage}-source-identity`,
      why: 'It explains the fixture mismatch without prior-stage conclusions.',
      nextQuery: 'Compare the exact frozen source identity.',
    }],
    selectedTest: {
      objective: 'Distinguish source identity from runtime ownership.',
      procedure: 'The primary Agent reads the frozen identity without mutation.',
      expectedIfSupported: 'The identities differ.',
      expectedIfRefuted: 'The identities match and the oracle still fails.',
      safetyBoundary: 'Read-only and primary-Agent-owned.',
    },
    instrumentationRequests: [],
    limitations: ['This diagnostic cannot accept a fix.'],
  };
}

function runRpc(piArgs, options) {
  return new Promise((resolve, reject) => {
    const child = spawn('pi', piArgs, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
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
    const timer = setTimeout(() => finish(new Error(`Pi clean-room runtime smoke timed out\n${stderr}\n${stdout}`)), 120_000);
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
        try {
          const record = JSON.parse(line);
          records.push(record);
          if (record.type === 'agent_end') setTimeout(() => finish(), 25);
        } catch (error) { finish(error); return; }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', finish);
    child.once('close', (code, signal) => {
      if (!finished) finish(new Error(`Pi clean-room runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    child.stdin.write(`${JSON.stringify({ id: 'clean-room-runtime', type: 'prompt', message: 'Run the exact D1 and bound D2 clean-room probe.' })}\n`);
  });
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-clean-room-runtime-')));
const repo = path.join(root, 'repo');
const piHome = path.join(root, 'pi-home');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const worktreeRoot = path.join(home, 'clean-room-worktrees');
const modelRequests = [];
const requestKinds = [];
let mainRequests = 0;
let baselineRevision = '';
let d1Request;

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
  const sequence = modelRequests.length;
  const toolNames = Array.isArray(body.tools)
    ? body.tools.map(({ function: definition }) => definition?.name).filter(Boolean).sort()
    : [];
  if (/context-isolated diagnostic node/.test(serialized)) {
    const stage = /Stage: D2/.test(serialized) ? 'D2' : 'D1';
    requestKinds.push(`diagnostic-${stage}`);
    sseText(response, sequence, JSON.stringify(diagnosticOutput(stage, baselineRevision)));
    return;
  }
  if (!toolNames.includes('devrules_orchestration')) {
    requestKinds.push('metadata[no-tools]');
    sseText(response, sequence, 'Clean-room runtime probe');
    return;
  }
  mainRequests += 1;
  requestKinds.push(`main-${mainRequests}[${toolNames.join('+')}]`);
  if (mainRequests === 1) {
    sseTool(response, sequence, { action: 'diagnose', diagnostic: d1Request });
    return;
  }
  if (mainRequests === 2) {
    const receipt = findReceipt(body.messages);
    assert.ok(receipt, 'main provider must observe the D1 diagnostic receipt');
    sseTool(response, sequence, {
      action: 'diagnose',
      diagnostic: {
        ...d1Request,
        stage: 'D2',
        admission: {
          reason: 'd1-selected-test-undistinguished',
          evidence: ['The primary-Agent-owned source identity check was inconclusive.'],
          d1ReceiptDigest: receipt.digest,
          selectedTestDigest: receipt.selectedTestDigest,
        },
        newRawEvidence: [{
          id: 'E-D1-RUNTIME-SMOKE',
          kind: 'observation',
          statement: 'The primary-Agent-owned identity comparison was inconclusive.',
        }],
      },
    });
    return;
  }
  sseText(response, sequence, 'D1 and bound D2 completed; acceptance remains with the primary Agent.');
});

try {
  await Promise.all([
    fs.mkdir(path.join(repo, 'src'), { recursive: true }),
    fs.mkdir(path.join(home, '.config', 'devrules'), { recursive: true }),
    fs.mkdir(sessionDir, { recursive: true }),
  ]);
  await fs.writeFile(path.join(repo, 'src', 'target.txt'), 'failing-runtime-smoke\n', 'utf8');
  await fs.writeFile(path.join(repo, 'src', '.env.local'), 'RUNTIME_SMOKE_SECRET=blocked\n', 'utf8');
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'runtime-smoke@example.invalid'],
    ['config', 'user.name', 'Runtime Smoke'],
    ['add', '.'],
    ['commit', '-qm', 'runtime smoke baseline'],
  ]) {
    const git = await run('git', args, { cwd: repo });
    assert.equal(git.code, 0, git.stderr || git.stdout);
  }
  baselineRevision = (await run('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();
  d1Request = {
    stage: 'D1',
    taskId: 'clean-room-runtime-smoke',
    baselineRevision,
    allowedPaths: ['src'],
    admission: { reason: 'two-hypothesis-rounds', evidence: ['Two bounded hypothesis rounds were inconclusive.'] },
    factPacket: {
      problemOracle: {
        id: 'oracle-runtime-smoke',
        procedure: 'Read src/target.txt at the frozen revision.',
        failSignal: 'The file contains failing-runtime-smoke.',
        passSignal: 'A later primary-Agent repair removes the failure marker.',
      },
      reproduction: { status: 'reproduced', steps: ['Read the frozen fixture.'], observedAt: '2026-08-28T00:00:00.000Z' },
      expectedBehavior: 'The fixture is healthy.',
      actualBehavior: 'The fixture contains the failure marker.',
      environmentFacts: [{ key: 'host', value: 'real-pi-runtime-smoke', source: 'fixture' }],
      rawEvidence: [{ id: 'E-RUNTIME-SMOKE', kind: 'source', statement: 'The tracked fixture contains the failure marker.', ref: 'src/target.txt' }],
      constraints: ['No mutation is permitted.'],
      knownUnknowns: ['The owner is intentionally unresolved.'],
    },
    budget: { timeoutMs: 30_000, maxTokens: 4_000 },
  };
  const address = await listen(server);
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-clean-room-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Clean-Room Probe', reasoning: true,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 16_384, maxTokens: 4_096,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  await fs.writeFile(path.join(home, '.config', 'devrules', 'pi-model-profiles.json'), `${JSON.stringify({
    schemaVersion: 1,
    profiles: {
      'fresh-diagnostic-scout': { provider: 'devrules-clean-room-probe', modelId: 'deterministic', thinkingLevel: 'high' },
      'fresh-diagnostic-adjudicator': { provider: 'devrules-clean-room-probe', modelId: 'deterministic', thinkingLevel: 'max' },
    },
  }, null, 2)}\n`, { mode: 0o600 });
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const result = await runRpc([
    '--mode', 'rpc', '--session-dir', sessionDir,
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-clean-room-probe', '--model', 'deterministic', '--thinking', 'off',
    '--session-id', 'devrules-clean-room-profile', '--no-builtin-tools',
  ], {
    cwd: repo,
    env: {
      ...process.env,
      HOME: home,
      PI_CODING_AGENT_DIR: piHome,
      PI_OFFLINE: '1',
      PI_TELEMETRY: '0',
      DEVRULES_CLEAN_ROOM_WORKTREE_ROOT: worktreeRoot,
    },
  });
  assert.equal(mainRequests, 3, `${requestKinds.join(', ')}\n${result.stderr || result.stdout}`);
  const diagnostics = result.records.filter(({ type, toolName }) => type === 'tool_execution_end' && toolName === 'devrules_orchestration');
  assert.equal(diagnostics.length, 2, result.stdout);
  const receipts = diagnostics.map((record) => findReceipt(record.result));
  assert.deepEqual(receipts.map(({ stage }) => stage), ['D1', 'D2']);
  for (const receipt of receipts) {
    assert.equal(receipt.contextPolicy.freshContext, true);
    assert.equal(receipt.contextPolicy.parentSessionInherited, false);
    assert.equal(receipt.toolClosure.writeTools, 0);
    assert.equal(receipt.toolClosure.shellTools, 0);
    assert.equal(receipt.toolClosure.networkTools, 0);
    assert.equal(receipt.mutationAudit.status, 'clean');
    assert.equal(receipt.cleanup.state, 'removed');
    assert.equal(receipt.acceptance.automaticAcceptance, false);
  }
  const diagnosticProviderRequests = modelRequests.filter((body) => /context-isolated diagnostic node/.test(JSON.stringify(body.messages)));
  assert.equal(diagnosticProviderRequests.length, 2);
  for (const body of diagnosticProviderRequests) {
    assert.deepEqual(body.tools.map(({ function: definition }) => definition.name).sort(), [
      'devrules_clean_room_list_files',
      'devrules_clean_room_read_file',
      'devrules_clean_room_search',
    ]);
  }
  assert.doesNotMatch(JSON.stringify(diagnosticProviderRequests[1].messages), /D1-source-identity/);
  assert.deepEqual(await fs.readdir(worktreeRoot), []);
  assert.doesNotMatch(JSON.stringify(result.records), /RUNTIME_SMOKE_SECRET|local-runtime-smoke-only/);
  console.log('Pi clean-room diagnostic runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
