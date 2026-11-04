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

function runSideRpc(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: options.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let buffer = '';
    const records = [];
    let sentAsk = false;
    let sentTransfer = false;
    let requestedEntries = false;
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
    const timer = setTimeout(() => finish(new Error(`Pi side inquiry runtime smoke timed out\n${stderr}\n${stdout}`)), 60_000);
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
        if (record.type === 'response' && record.id === 'baseline' && !sentAsk) {
          sentAsk = true;
          send({ id: 'ask', type: 'prompt', message: '/devrules-side ask --effort off Which line matters?' });
        } else if (record.type === 'extension_ui_request' && record.method === 'notify'
          && /is ready/.test(record.message) && !sentTransfer) {
          sentTransfer = true;
          send({ id: 'transfer', type: 'prompt', message: '/devrules-side transfer line-range 2 2 append' });
        } else if (record.type === 'extension_ui_request' && record.method === 'editor') {
          send({ type: 'extension_ui_response', id: record.id, value: record.prefill || '' });
        } else if (record.type === 'extension_ui_request' && record.method === 'confirm') {
          send({ type: 'extension_ui_response', id: record.id, confirmed: true });
        } else if (record.type === 'extension_ui_request' && record.method === 'set_editor_text' && !requestedEntries) {
          requestedEntries = true;
          send({ id: 'entries-after', type: 'get_entries' });
        } else if (record.type === 'response' && record.id === 'entries-after') {
          child.stdin.end();
        }
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', finish);
    child.once('close', (code, signal) => {
      if (finished) return;
      if (requestedEntries && code === 0) finish();
      else finish(new Error(`Pi side inquiry runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    send({ id: 'baseline', type: 'get_entries' });
  });
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-side-runtime-'));
const requests = [];
const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  requests.push({ url: request.url, body, authorization: request.headers.authorization || null });
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  const id = `chatcmpl-${requests.length}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: { role: 'assistant', content: 'alpha\nSELECTED\nomega' }, finish_reason: null }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
});

try {
  const address = await listen(server);
  const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
    ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
    : path.join(root, 'pi-home');
  const sessionDir = path.join(root, 'sessions');
  await fs.mkdir(sessionDir, { recursive: true });
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot } });
  assert.equal(install.code, 0, install.stderr || install.stdout);
  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-side-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Side Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 8192, maxTokens: 512,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const observed = await runSideRpc('pi', [
    '--mode', 'rpc', '--session-dir', sessionDir, '--session-id', 'devrules-side-live-probe',
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-side-probe', '--model', 'deterministic', '--thinking', 'off', '--no-builtin-tools',
  ], {
    env: { ...process.env, PI_CODING_AGENT_DIR: piHome, PI_OFFLINE: '1', PI_TELEMETRY: '0' },
  });
  assert.equal(requests.length, 1, `only the isolated side session may call the provider\n${observed.stderr}`);
  assert.equal(requests[0].url, '/v1/chat/completions');
  assert.ok(!Array.isArray(requests[0].body.tools) || requests[0].body.tools.length === 0, 'isolated request must expose zero tools');
  assert.match(JSON.stringify(requests[0].body.messages), /Which line matters/);
  assert.match(JSON.stringify(requests[0].body.messages), /no tools/i);
  const editor = observed.records.find((record) => record.type === 'extension_ui_request' && record.method === 'set_editor_text');
  assert.ok(editor, observed.stdout);
  assert.match(editor.text, /discussion context, not completed work/);
  assert.match(editor.text, /SELECTED/);
  assert.doesNotMatch(editor.text, /alpha|omega/);
  const baseline = observed.records.find((record) => record.type === 'response' && record.id === 'baseline');
  const entries = observed.records.find((record) => record.type === 'response' && record.id === 'entries-after');
  assert.equal(baseline?.success, true, observed.stdout);
  assert.equal(entries?.success, true, observed.stdout);
  assert.deepEqual(
    entries.data.entries,
    baseline.data.entries,
    'real Pi main session transcript remains bit-for-bit unchanged across ask and transfer commands',
  );
  assert.ok(observed.records.some((record) => record.type === 'extension_ui_request'
    && record.method === 'notify' && /not completed work or Goal proof/.test(record.message)));
  console.log('Pi side inquiry runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
