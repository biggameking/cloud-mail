#!/usr/bin/env node
// Real-runtime smoke: install the DevRules Pi projection into a clean Pi home, let a
// deterministic local model call devrules_browser, and drive a real headless Chrome
// against a loopback page. Requires `pi` on PATH and a Chrome/Chromium executable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveBrowserExecutable } from './devrules-lib/computer-use/browser.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (!resolveBrowserExecutable()) {
  console.log('computer-use browser runtime smoke: SKIP (no Chrome/Chromium executable; set DEVRULES_BROWSER_EXECUTABLE)');
  process.exit(0);
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
}

function sse(response, sequence, delta, finishReason) {
  const base = { id: `chatcmpl-cu-${sequence}`, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic' };
  response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }] })}\n\n`);
  response.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: finishReason }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function toolCall(response, sequence, args) {
  sse(response, sequence, {
    tool_calls: [{ index: 0, id: `call_cu_${sequence}`, type: 'function', function: { name: 'devrules_browser', arguments: JSON.stringify(args) } }],
  }, 'tool_calls');
}

function refFor(messages, name) {
  const match = JSON.stringify(messages).match(new RegExp(`\\[(e\\d+)\\] [a-z]+ \\\\"${name}\\\\"`));
  assert.ok(match, `snapshot must expose ${name}`);
  return match[1];
}

const page = `<!doctype html><title>Computer Use Smoke</title>
<label for=q>Search query</label><input id=q>
<button onclick="document.getElementById('out').textContent='clicked:'+document.getElementById('q').value">Go</button>
<div id=out></div>`;

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-computer-use-')));
const piHome = path.join(root, 'pi-home');
const home = path.join(root, 'home');
const stateHome = path.join(root, 'state');
const sessionDir = path.join(root, 'sessions');
const modelRequests = [];
let pageUrl = '';
let handlerError = null;

const server = http.createServer(async (request, response) => {
  if (request.url === '/page') {
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(page);
    return;
  }
  if (request.method !== 'POST') {
    response.writeHead(404);
    response.end();
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  modelRequests.push(body);
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  const sequence = modelRequests.length;
  // An assertion thrown inside this handler would crash the process before the
  // finally block; record it, end the agent turn, and rethrow after the run.
  try {
    respond(body, response, sequence);
  } catch (error) {
    handlerError ||= error;
    sse(response, sequence, { content: 'Smoke aborted.' }, 'stop');
  }
});

function respond(body, response, sequence) {
  if (sequence === 1) toolCall(response, sequence, { operation: 'open', url: pageUrl, headless: true });
  else if (sequence === 2) toolCall(response, sequence, { operation: 'snapshot', includeText: true });
  else if (sequence === 3) toolCall(response, sequence, { operation: 'type', ref: refFor(body.messages, 'Search query'), text: 'pi drives chrome' });
  else if (sequence === 4) toolCall(response, sequence, { operation: 'click', ref: refFor(body.messages, 'Go'), snapshot: true, includeText: true });
  else if (sequence === 5) toolCall(response, sequence, { operation: 'stop' });
  else sse(response, sequence, { content: 'Browser task complete.' }, 'stop');
}

try {
  await Promise.all([home, stateHome, sessionDir].map((dir) => fs.mkdir(dir, { recursive: true })));
  const address = await listen(server);
  pageUrl = `http://127.0.0.1:${address.port}/page`;
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  const marker = JSON.parse(await fs.readFile(path.join(piHome, 'extensions', 'devrules', '.devrules-managed.json'), 'utf8'));
  for (const file of ['computer-use/index.mjs', 'computer-use/browser.mjs', 'pi-computer-use-extension.ts', 'pi-module-computer-use-registration.ts']) {
    assert.ok(marker.files.includes(file), `Pi projection must install ${file}`);
  }
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-computer-use-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Computer Use Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32_768, maxTokens: 1_024,
        }],
      },
    },
  }, null, 2)}\n`);

  const child = spawn('pi', [
    '--mode', 'rpc', '--session-dir', sessionDir, '--no-context-files', '--no-skills', '--no-extensions',
    '--extension', path.join(piHome, 'extensions', 'devrules', 'index.ts'),
    '--provider', 'devrules-computer-use-probe', '--model', 'deterministic', '--thinking', 'off', '--session-id', 'devrules-computer-use-smoke',
  ], {
    cwd: home,
    env: { ...process.env, HOME: home, PI_CODING_AGENT_DIR: piHome, PI_OFFLINE: '1', PI_TELEMETRY: '0', XDG_STATE_HOME: stateHome },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const records = [];
  let stderr = '';
  await new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`timed out\n${stderr}`)); }, 120_000);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        const record = JSON.parse(line);
        records.push(record);
        if (record.type === 'agent_end') { clearTimeout(timer); child.stdin.end(); setTimeout(resolve, 25); }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.once('error', reject);
    child.stdin.write(`${JSON.stringify({ id: 'cu', type: 'prompt', message: 'Exercise the DevRules browser tool.' })}\n`);
  });

  if (handlerError) {
    const results = records.filter(({ type }) => type === 'tool_execution_end').map(({ result }) => result?.details);
    handlerError.message += `\ntool results: ${JSON.stringify(results).slice(0, 2_000)}`;
    throw handlerError;
  }
  const names = modelRequests[0].tools.map(({ function: definition }) => definition.name);
  for (const name of ['devrules_browser', 'devrules_desktop', 'devrules_computer_goal']) assert.ok(names.includes(name), name);
  const ends = records.filter(({ type, toolName }) => type === 'tool_execution_end' && toolName === 'devrules_browser');
  assert.equal(ends.length, 5, stderr);
  for (const end of ends) assert.notEqual(end.isError, true, JSON.stringify(end.result));
  assert.match(JSON.stringify(ends[1].result), /textbox \\"Search query\\"/);
  assert.match(JSON.stringify(ends[3].result), /clicked:pi drives chrome/);
  assert.match(JSON.stringify(ends[4].result), /"stopped": ?true/);
  console.log('computer-use browser runtime smoke: PASS');
} finally {
  // A failed run never reaches the stop call; end the task-owned browser here so
  // aborted smokes cannot accumulate headless Chrome processes.
  const session = await fs.readFile(path.join(stateHome, 'devrules', 'computer-use', 'browser', 'default', 'session.json'), 'utf8')
    .then(JSON.parse).catch(() => null);
  if (session?.pid) {
    try { process.kill(session.pid, 'SIGTERM'); } catch { /* already stopped */ }
  }
  server.close();
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
