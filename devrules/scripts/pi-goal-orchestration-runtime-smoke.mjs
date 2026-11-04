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
  const id = `chatcmpl-goal-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{
      index: 0,
      delta: {
        role: 'assistant',
        tool_calls: [{ index: 0, id: `call_goal_${sequence}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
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
  const id = `chatcmpl-goal-${sequence}`;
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
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      child.stdin.end();
      if (error && child.exitCode === null) child.kill('SIGTERM');
      if (error) reject(error);
      else resolve({ records, stdout, stderr });
    };
    const timer = setTimeout(() => finish(new Error(`Pi strict Goal runtime smoke timed out\n${stderr}\n${stdout}`)), 120_000);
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
      if (!finished) finish(new Error(`Pi strict Goal runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    child.stdin.write(`${JSON.stringify({ id: 'strict-goal-runtime', type: 'prompt', message: 'Execute the deterministic strict Goal runtime probe.' })}\n`);
  });
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-strict-goal-runtime-')));
const repo = path.join(root, 'repo');
const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
  ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
  : path.join(root, 'pi-home');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const modelRequests = [];
const workerRequests = [];
const roleRequestCounts = new Map();
let mainRequests = 0;
let server;

try {
  await Promise.all([fs.mkdir(repo, { recursive: true }), fs.mkdir(home, { recursive: true }), fs.mkdir(sessionDir, { recursive: true })]);
  await fs.writeFile(path.join(repo, 'app.txt'), 'before\n', 'utf8');
  for (const args of [
    ['init', '-q'],
    ['config', 'user.email', 'goal-runtime@example.invalid'],
    ['config', 'user.name', 'Goal Runtime'],
    ['add', 'app.txt'],
    ['commit', '-qm', 'base'],
  ]) {
    const result = await run('git', args, { cwd: repo });
    assert.equal(result.code, 0, result.stderr || result.stdout);
  }
  const revision = (await run('git', ['rev-parse', 'HEAD'], { cwd: repo })).stdout.trim();

  server = http.createServer(async (request, response) => {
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
    const workerMatch = /Run node: (manager|executor|evaluator)/.exec(serialized);
    const sequence = modelRequests.length;
    if (workerMatch) {
      const role = workerMatch[1];
      const count = (roleRequestCounts.get(role) || 0) + 1;
      roleRequestCounts.set(role, count);
      workerRequests.push({ role, count, body, serialized });
      if (role === 'manager') {
        sseText(response, sequence, JSON.stringify({
          action: 'execute', phase: 'implementation',
          instruction: 'Write the accepted runtime value to app.txt.', claimIds: ['criterion-1'],
        }));
      } else if (role === 'executor' && count === 1) {
        sseTool(response, sequence, 'devrules_orch_write_file', { path: 'app.txt', content: 'accepted\n' });
      } else if (role === 'executor') {
        sseText(response, sequence, JSON.stringify({ status: 'changed', summary: 'candidate file changed' }));
      } else if (count === 1) {
        sseTool(response, sequence, 'devrules_goal_observe_file', { criterion_id: 'criterion-1', path: 'app.txt' });
      } else {
        const receiptId = serialized.match(/pi-file-[0-9a-f]{24}/)?.[0];
        assert.ok(receiptId, 'evaluator must receive the runtime-owned receipt ID');
        sseText(response, sequence, JSON.stringify({
          status: 'pass', summary: 'independent candidate readback passed',
          verdicts: [{
            criterionId: 'criterion-1', status: 'pass', summary: 'runtime-owned readback matches',
            receiptIds: [receiptId], counterevidenceReceiptIds: [],
          }],
        }));
      }
      return;
    }

    mainRequests += 1;
    if (mainRequests === 1) {
      sseTool(response, sequence, 'create_goal', {
        objective: 'Change and independently verify the exact runtime candidate',
        strict_claims: [{
          criterionId: 'criterion-1',
          statement: 'app.txt contains the accepted runtime value',
          criticality: 'critical',
          requiredModalities: ['static-analysis'],
          dependencies: [{ kind: 'path', value: 'app.txt', match: 'exact' }],
          bindings: { project: repo, revision, candidate: 'runtime-candidate-1', environment: 'pi-runtime-smoke', externalState: null },
          freshness: { mode: 'revision-bound' },
        }],
      });
    } else if (mainRequests === 2) {
      sseTool(response, sequence, 'run_goal_round', { round_id: 'runtime-round-1', allowed_paths: ['app.txt'], timeout_ms: 30_000 });
    } else if (mainRequests === 3) {
      sseTool(response, sequence, 'update_goal', { status: 'complete' });
    } else {
      sseText(response, sequence, 'Strict Goal completed only after independent evaluation and exact promotion.');
    }
  });
  const address = await listen(server);
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  const settings = await fs.readFile(path.join(piHome, 'settings.json'), 'utf8').then(JSON.parse).catch(() => ({}));
  assert.doesNotMatch(JSON.stringify(settings), /@narumitw\/pi-goal|pi-dynamic-workflows/);
  const marker = JSON.parse(await fs.readFile(path.join(piHome, 'extensions', 'devrules', '.devrules-managed.json'), 'utf8'));
  for (const file of ['pi-goal-orchestration-controller.mjs', 'goal/orchestrator.mjs', 'goal/strict-claims.mjs']) {
    assert.ok(marker.files.includes(file), `clean Pi projection is missing ${file}`);
  }
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-strict-goal-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`, api: 'openai-completions', apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Strict Goal Probe', reasoning: false, input: ['text'],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32_768, maxTokens: 2_048,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const result = await runRpc([
    '--mode', 'rpc', '--session-dir', sessionDir,
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-strict-goal-probe', '--model', 'deterministic', '--thinking', 'off',
    '--session-id', 'devrules-strict-goal-clean-profile', '--no-builtin-tools',
  ], {
    cwd: repo,
    env: {
      ...process.env,
      HOME: home,
      PI_CODING_AGENT_DIR: piHome,
      PI_OFFLINE: '1',
      PI_TELEMETRY: '0',
      DEVRULES_ORCHESTRATION_DATA_ROOT: path.join(home, 'private-orchestration'),
      DEVRULES_ORCHESTRATION_WORKTREE_ROOT: path.join(home, 'private-orchestration-worktrees'),
      DEVRULES_GOAL_ORCHESTRATION_WORKTREE_ROOT: path.join(home, 'private-goal-worktrees'),
    },
  });

  assert.ok(mainRequests >= 4 && mainRequests <= 5, `${result.stderr}\n${result.stdout}\nunexpected main request count: ${mainRequests}`);
  assert.deepEqual([...roleRequestCounts.entries()].sort(), [['evaluator', 2], ['executor', 2], ['manager', 1]]);
  assert.equal(await fs.readFile(path.join(repo, 'app.txt'), 'utf8'), 'accepted\n');
  const firstByRole = new Map(workerRequests.map((request) => [request.role, request]));
  assert.deepEqual(firstByRole.get('manager').body.tools.map(({ function: tool }) => tool.name), ['devrules_orch_read_file']);
  assert.deepEqual(firstByRole.get('executor').body.tools.map(({ function: tool }) => tool.name).sort(), ['devrules_orch_read_file', 'devrules_orch_write_file']);
  assert.deepEqual(firstByRole.get('evaluator').body.tools.map(({ function: tool }) => tool.name), ['devrules_goal_observe_file']);
  assert.equal(firstByRole.get('evaluator').serialized.includes('candidate file changed'), false, 'real evaluator inherited executor narrative');
  assert.equal(firstByRole.get('evaluator').serialized.includes('Write the accepted runtime value'), false, 'real evaluator inherited manager instruction');

  const sessionState = await run(process.execPath, [
    '--input-type=module', '-e',
    `import fs from 'node:fs'; import path from 'node:path'; import { replayGoalFromSessionJsonl } from ${JSON.stringify(path.join(piHome, 'extensions', 'devrules', 'goal', 'replay.mjs'))}; const root=${JSON.stringify(sessionDir)}; const files=fs.readdirSync(root,{recursive:true}).filter((name)=>String(name).endsWith('.jsonl')); if(files.length!==1) throw new Error('expected one Pi session'); const text=fs.readFileSync(path.join(root,String(files[0])),'utf8'); process.stdout.write(JSON.stringify(replayGoalFromSessionJsonl(text).state));`,
  ]);
  assert.equal(sessionState.code, 0, sessionState.stderr || sessionState.stdout);
  const state = JSON.parse(sessionState.stdout);
  assert.equal(state.goal.status, 'complete');
  assert.equal(state.strict.rounds.length, 1);
  assert.equal(state.strict.rounds[0].status, 'candidate-accepted');
  assert.equal(new Set(state.strict.rounds[0].roleRuns.map(({ contextId }) => contextId)).size, 3);
  assert.ok(state.strict.lastPromotion);
  assert.equal(state.strict.pendingCandidate, null);
  assert.equal(state.strict.verdictsByCriterion['criterion-1'].evaluator.actorId, 'pi-goal-evaluator');
  assert.equal(Object.values(state.strict.receiptsById)[0].producer.actorId, 'pi-goal-file-observer');
  process.stdout.write('Pi strict Goal orchestration runtime smoke: PASS\n');
} finally {
  if (server) await close(server).catch(() => undefined);
  await fs.rm(root, { recursive: true, force: true });
}
