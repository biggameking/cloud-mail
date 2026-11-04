#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import dns from 'node:dns/promises';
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
  const id = `chatcmpl-web-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{
      index: 0,
      delta: {
        role: 'assistant',
        tool_calls: [{ index: 0, id: `call_web_${sequence}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      },
      finish_reason: null,
    }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
    usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
  })}\n\n`);
  response.end('data: [DONE]\n\n');
}

function sseText(response, sequence, content) {
  const id = `chatcmpl-web-${sequence}`;
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }],
  })}\n\n`);
  response.write(`data: ${JSON.stringify({
    id, object: 'chat.completion.chunk', created: Math.trunc(Date.now() / 1000), model: 'deterministic',
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
    usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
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
    const timer = setTimeout(() => finish(new Error(`Pi web runtime smoke timed out\n${stderr}\n${stdout}`)), 120_000);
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
      if (!finished) finish(new Error(`Pi web runtime smoke exited early (${code ?? 'null'}/${signal ?? 'none'})\n${stderr}\n${stdout}`));
    });
    send({ id: 'web-runtime', type: 'prompt', message: 'Exercise the governed web capability sequence.' });
  });
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-web-runtime-')));
const repo = path.join(root, 'repo');
const piHome = process.env.DEVRULES_PI_CLEAN_PROFILE_HOME
  ? path.resolve(process.env.DEVRULES_PI_CLEAN_PROFILE_HOME)
  : path.join(root, 'pi-home');
const home = path.join(root, 'home');
const sessionDir = path.join(root, 'sessions');
const modelRequests = [];
const searchRequests = [];

const server = http.createServer(async (request, response) => {
  if (request.url?.startsWith('/search')) {
    searchRequests.push({
      url: request.url,
      tokenHeaderPresent: Boolean(request.headers['x-subscription-token']),
    });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      web: { results: [{ title: 'Example Domain', url: 'https://example.com/', description: 'Discovery summary; fetch the source for proof.' }] },
    }));
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  modelRequests.push(body);
  response.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  const sequence = modelRequests.length;
  if (sequence === 1) sseTool(response, sequence, 'devrules_web_search', { query: 'Example Domain', numResults: 3 });
  else if (sequence === 2) sseTool(response, sequence, 'devrules_fetch_content', { url: 'https://example.com/', maxBytes: 200_000 });
  else if (sequence === 3) sseTool(response, sequence, 'devrules_source_check', { claim: 'Example Domain', sources: ['https://example.com/'] });
  else if (sequence === 4) {
    const ids = [...JSON.stringify(body.messages).matchAll(/web-response-[0-9a-f]{24}/g)].map(([id]) => id);
    assert.ok(ids.length, 'the provider must observe a response ID from the tool receipt');
    sseTool(response, sequence, 'devrules_get_search_content', { responseId: ids.at(-1), findText: 'Example Domain', maxChars: 500 });
  } else if (sequence === 5) sseTool(response, sequence, 'devrules_fetch_content', { url: 'http://127.0.0.1:9/private' });
  else sseText(response, sequence, 'Governed Web acquisition completed; the localhost probe was correctly blocked.');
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
  assert.ok(marker.files.includes('web-acquisition/network-policy.mjs'));
  assert.ok(marker.files.includes('pi-web-capability-extension.ts'));

  await fs.writeFile(path.join(piHome, 'models.json'), `${JSON.stringify({
    providers: {
      'devrules-web-probe': {
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        api: 'openai-completions',
        apiKey: 'local-runtime-smoke-only',
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: false },
        models: [{
          id: 'deterministic', name: 'Deterministic Web Probe', reasoning: false,
          input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 16_384, maxTokens: 1_024,
        }],
      },
    },
  }, null, 2)}\n`, 'utf8');
  const resolved = await dns.lookup('example.com', { all: true, verbatim: true });
  assert.ok(resolved.length, 'example.com must resolve for the public fetch smoke');
  const exactAllowRanges = resolved.map(({ address: ip, family }) => `${ip}/${family === 4 ? 32 : 128}`).join(',');
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const result = await runRpc([
    '--mode', 'rpc', '--session-dir', sessionDir,
    '--no-context-files', '--no-skills', '--no-extensions', '--extension', extension,
    '--provider', 'devrules-web-probe', '--model', 'deterministic', '--thinking', 'off',
    '--session-id', 'devrules-web-clean-profile',
  ], {
    cwd: repo,
    env: {
      ...process.env,
      HOME: home,
      PI_CODING_AGENT_DIR: piHome,
      PI_OFFLINE: '1',
      PI_TELEMETRY: '0',
      NODE_ENV: 'test',
      DEVRULES_WEB_TEST_MODE: '1',
      DEVRULES_WEB_TEST_SEARCH_ENDPOINT: `http://127.0.0.1:${address.port}/search`,
      DEVRULES_WEB_TEST_ALLOW_RANGE: exactAllowRanges,
    },
  });
  assert.equal(modelRequests.length, 6, result.stderr || result.stdout);
  assert.equal(searchRequests.length, 1);
  assert.equal(searchRequests[0].tokenHeaderPresent, true);
  const firstTools = modelRequests[0].tools.map(({ function: definition }) => definition);
  const names = firstTools.map(({ name }) => name);
  for (const name of ['devrules_web_search', 'devrules_fetch_content', 'devrules_source_check', 'devrules_get_search_content']) assert.ok(names.includes(name), name);
  for (const name of ['web_search', 'fetch_content', 'source_check', 'get_search_content']) assert.equal(names.includes(name), false, `${name} compatibility alias must be absent during shadow`);
  const fetchSchema = firstTools.find(({ name }) => name === 'devrules_fetch_content').parameters;
  assert.equal('authentication' in fetchSchema.properties, false);
  assert.equal('hostedProvider' in fetchSchema.properties, false);
  assert.equal('browserCookies' in fetchSchema.properties, false);

  const toolEnds = result.records.filter(({ type }) => type === 'tool_execution_end');
  for (const name of ['devrules_web_search', 'devrules_source_check', 'devrules_get_search_content']) {
    const record = toolEnds.find(({ toolName, isError }) => toolName === name && !isError);
    assert.ok(record, `${name} must complete successfully\n${result.stdout}`);
    assert.match(JSON.stringify(record.result), /devrules-web-acquisition/);
  }
  const successfulFetch = toolEnds.find(({ toolName, isError, result: value }) => toolName === 'devrules_fetch_content' && !isError && /Example Domain/.test(JSON.stringify(value)));
  assert.ok(successfulFetch, result.stdout);
  assert.match(JSON.stringify(successfulFetch.result), /public-direct/);
  const claim = toolEnds.find(({ toolName }) => toolName === 'devrules_source_check');
  assert.match(JSON.stringify(claim.result), /passage-[0-9a-f]{20}/);
  assert.match(JSON.stringify(claim.result), /startOffset/);
  const ssrf = toolEnds.find(({ toolName, isError, result: value }) => (
    toolName === 'devrules_fetch_content' && (isError || value?.isError) && /WEB_SSRF_BLOCKED/.test(JSON.stringify(value))
  ));
  assert.ok(ssrf, 'localhost SSRF probe must fail before effect');
  assert.doesNotMatch(JSON.stringify(result.records), /hermetic-runtime-smoke-only/);
  console.log('Pi web capability runtime smoke: PASS');
} finally {
  await close(server);
  await fs.rm(root, { recursive: true, force: true });
}
