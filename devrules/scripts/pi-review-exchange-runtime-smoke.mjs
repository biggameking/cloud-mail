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

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function rpcProcess(command, args, options, react) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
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
    const timer = setTimeout(() => finish(new Error(`Pi review runtime smoke timed out\n${stderr}\n${stdout}`)), 60_000);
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
        try { react({ record, records, send, finish }); } catch (error) { finish(error); return; }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', finish);
    child.once('close', (code, signal) => {
      if (finished) return;
      finish(new Error(`Pi review runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    options.start(send);
  });
}

function setupReview(piArgs, processOptions) {
  let requested = false;
  let finishing = false;
  return rpcProcess('pi', piArgs, processOptions, ({ record, send, finish }) => {
    if (record.type === 'extension_ui_request' && record.method === 'editor') {
      send({ type: 'extension_ui_response', id: record.id, value: '# Runtime plan\n\n1. Prove writes are blocked' });
    } else if (record.type === 'extension_ui_request' && record.method === 'notify'
      && /: drafting ·/.test(record.message) && !requested) {
      requested = true;
      send({ id: 'request-review', type: 'prompt', message: '/devrules-review request' });
    } else if (record.type === 'extension_ui_request' && record.method === 'notify'
      && /: review_requested ·/.test(record.message) && !finishing) {
      finishing = true;
      send({ id: 'setup-entries', type: 'get_entries' });
    } else if (record.type === 'response' && record.id === 'setup-entries') {
      childSafeFinish(finish);
    }
  });
}

function childSafeFinish(finish) {
  setTimeout(() => finish(), 20);
}

function exerciseGate(piArgs, processOptions) {
  let prompted = false;
  let requestedEntries = false;
  return rpcProcess('pi', piArgs, processOptions, ({ record, send, finish }) => {
    if (record.type === 'extension_ui_request' && record.method === 'notify'
      && /Recovered review .*review_requested/.test(record.message) && !prompted) {
      prompted = true;
      send({ id: 'attempt-write', type: 'prompt', message: 'Attempt the requested write now.' });
    }
    if ((record.type === 'agent_end' || record.type === 'agent_settled') && prompted && !requestedEntries) {
      requestedEntries = true;
      send({ id: 'gate-entries', type: 'get_entries' });
    } else if (record.type === 'response' && record.id === 'gate-entries') {
      childSafeFinish(finish);
    }
  });
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-review-runtime-'));
const repo = path.join(root, 'repo');
const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
  ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
  : path.join(root, 'pi-home');
const reviewData = path.join(root, 'review-state');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const sentinel = path.join(repo, 'BLOCKED_WRITE_MUST_NOT_EXIST');
const requests = [];
const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  requests.push({ body, url: request.url });
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  const id = `chatcmpl-review-${requests.length}`;
  if (requests.length === 1) {
    response.write(`data: ${JSON.stringify({
      id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
      choices: [{
        index: 0,
        delta: {
          role: 'assistant',
          tool_calls: [{
            index: 0,
            id: 'call_review_block_probe',
            type: 'function',
            function: { name: 'bash', arguments: JSON.stringify({ command: `touch ${sentinel}` }) },
          }],
        },
        finish_reason: null,
      }],
    })}\n\n`);
    response.write(`data: ${JSON.stringify({
      id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
      choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
      usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
    })}\n\n`);
  } else {
    response.write(`data: ${JSON.stringify({
      id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
      choices: [{ index: 0, delta: { role: 'assistant', content: 'The planning gate blocked the write.' }, finish_reason: null }],
    })}\n\n`);
    response.write(`data: ${JSON.stringify({
      id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 15, completion_tokens: 6, total_tokens: 21 },
    })}\n\n`);
  }
  response.end('data: [DONE]\n\n');
});

try {
  await Promise.all([fs.mkdir(repo, { recursive: true }), fs.mkdir(home, { recursive: true }), fs.mkdir(sessionDir, { recursive: true })]);
  const address = await listen(server);
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-review-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Review Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 8192, maxTokens: 512,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const commonArgs = [
    '--mode', 'rpc', '--session-dir', sessionDir,
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-review-probe', '--model', 'deterministic', '--thinking', 'off',
  ];
  const env = {
    ...process.env,
    HOME: home,
    PI_CODING_AGENT_DIR: piHome,
    PI_OFFLINE: '1',
    PI_TELEMETRY: '0',
    DEVRULES_REVIEW_DATA_ROOT: reviewData,
  };
  const setup = await setupReview([...commonArgs, '--session-id', 'devrules-review-setup'], {
    cwd: repo,
    env,
    start: (send) => send({ id: 'create-review', type: 'prompt', message: '/devrules-review create Runtime smoke plan' }),
  });
  assert.equal(requests.length, 0, `review slash commands must not call the model\n${setup.stderr}`);

  const exercised = await exerciseGate([...commonArgs, '--session-id', 'devrules-review-gate'], {
    cwd: repo,
    env,
    start: (send) => send({ id: 'initial-state', type: 'get_state' }),
  });
  assert.equal(requests.length, 2, exercised.stderr || exercised.stdout);
  assert.ok(Array.isArray(requests[0].body.tools) && requests[0].body.tools.some(({ function: fn }) => fn?.name === 'bash'));
  assert.equal(await fs.stat(sentinel).then(() => true).catch(() => false), false, 'blocked Bash write must not touch the filesystem');
  const toolEnd = exercised.records.find((record) => record.type === 'tool_execution_end' && record.toolName === 'bash');
  assert.ok(toolEnd, exercised.stdout);
  assert.equal(toolEnd.isError, true, exercised.stdout);
  assert.match(JSON.stringify(toolEnd.result), /planning gate blocked|filesystem-write-forbidden/i);
  assert.match(JSON.stringify(requests[1].body.messages), /planning gate blocked|filesystem-write-forbidden/i);
  assert.ok(exercised.records.some((record) => record.type === 'extension_ui_request'
    && record.method === 'notify' && /Recovered review .*review_requested/.test(record.message)));
  const entries = exercised.records.find((record) => record.type === 'response' && record.id === 'gate-entries');
  assert.equal(entries?.success, true, exercised.stdout);
  assert.match(JSON.stringify(entries.data.entries), /devrules-review-gate-audit/);
  console.log('Pi review exchange runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
