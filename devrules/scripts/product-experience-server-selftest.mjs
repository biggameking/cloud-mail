#!/usr/bin/env node
// Server boundary checks use owned temporary copies and loopback requests only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/product-experience');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-experience-server-'));
const failures = [];
let sequence = 0;

async function bounded(promise, milliseconds, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function waitFor(check, label) {
  const deadline = Date.now() + 5000;
  while (!check()) {
    assert(Date.now() < deadline, label);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function withServer(options, callback) {
  const directory = path.join(root, String(++sequence));
  await fs.mkdir(directory);
  // The original fixture is self-contained; the renderer becomes a sibling owner.
  for (const name of (await fs.readdir(source)).filter((name) => name.endsWith('.mjs'))) {
    await fs.copyFile(path.join(source, name), path.join(directory, name));
  }
  const oracleDirectory = path.join(directory, '.devrules-source-journal', 'task-experience');
  if (options.blockParent) {
    await fs.writeFile(path.join(directory, '.devrules-source-journal'), 'owned startup failure fixture');
  }
  if (options.blockLeaf) {
    await fs.mkdir(path.join(oracleDirectory, 'fixture-oracle.json'), { recursive: true });
  }
  const child = spawn(process.execPath, [path.join(directory, 'server.mjs'), ...(options.repaired ? ['--repaired'] : [])], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (value) => { stdout += value; });
  child.stderr.on('data', (value) => { stderr += value; });
  const exited = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal }));
  });
  const running = () => child.exitCode === null && child.signalCode === null;
  try {
    await callback({ child, exited, running, oracleDirectory, stdout: () => stdout, stderr: () => stderr });
  } finally {
    if (running()) child.kill('SIGTERM');
    try {
      await bounded(exited, 3000, 'owned server cleanup');
    } catch (error) {
      if (running()) child.kill('SIGKILL');
      await bounded(exited, 3000, 'owned server termination');
      throw error;
    }
  }
}

async function ready(server) {
  await waitFor(() => server.stdout().includes('candidate URLs:') || !server.running(), 'fixture startup');
  assert(server.running(), server.stderr());
  const match = /baseURL: (http:\/\/127\.0\.0\.1:(\d+))/.exec(server.stdout());
  assert(match, 'fixture must announce only its loopback endpoint');
  const files = await fs.readdir(server.oracleDirectory);
  assert.equal(files.length, 1);
  const oracle = JSON.parse(await fs.readFile(path.join(server.oracleDirectory, files[0]), 'utf8'));
  assert.equal(oracle.baseUrl, match[1]);
  return { port: Number(match[2]), baseUrl: match[1], oracle };
}

function request(url, method = 'GET') {
  return bounded(new Promise((resolve, reject) => {
    const req = http.request(url, { method, agent: false }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(new Error('owned HTTP request timed out')));
    req.end();
  }), 4000, 'owned HTTP response');
}

function malformedRequest(port) {
  return bounded(new Promise((resolve, reject) => {
    let response = '';
    const socket = net.connect(port, '127.0.0.1', () => {
      socket.end('GET http://[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n');
    });
    socket.on('data', (value) => { response += value; });
    socket.on('error', reject);
    socket.on('close', () => resolve(response));
    socket.setTimeout(3000, () => socket.destroy(new Error('owned malformed request timed out')));
  }), 4000, 'malformed HTTP response');
}

async function test(name, callback) {
  try {
    await callback();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

try {
  for (const repaired of [false, true]) {
    await test(repaired ? 'repaired fixture contract' : 'seeded fixture contract', () => withServer({ repaired }, async (server) => {
      const { oracle, baseUrl } = await ready(server);
      assert.equal(oracle.mode, repaired ? 'repaired' : 'seeded');
      assert.deepEqual(oracle.candidates.map((candidate) => candidate.behavior), repaired
        ? ['repaired'] : ['control', 'entry-discovery', 'persistence', 'total-calculation']);
      assert.equal(new Set(oracle.candidates.map((candidate) => candidate.path)).size, oracle.candidates.length);
      for (const candidate of oracle.candidates) {
        const result = await request(candidate.url);
        assert.equal(result.status, 200);
        assert.equal(result.headers['cache-control'], 'no-store');
        assert.match(result.headers['content-security-policy'], /default-src 'none'/);
        assert.equal(result.headers['referrer-policy'], 'no-referrer');
        assert.match(result.body, /<title>我的账本<\/title>/);
        assert(result.body.includes(candidate.storageKey));
        const config = JSON.parse(/const FIXTURE = (.*);/.exec(result.body)[1]);
        assert.equal(config.entryMode, candidate.behavior === 'entry-discovery' ? 'menu' : 'direct');
        assert.equal(config.persistenceMode, candidate.behavior === 'persistence' ? 'memory' : 'durable');
        assert.equal(config.totalMode, candidate.behavior === 'total-calculation' ? 'stale' : 'derived');
      }
      const head = await request(oracle.candidates[0].url, 'HEAD');
      assert.equal(head.status, 200);
      assert.equal(head.body, '');
      assert.equal((await request(oracle.candidates[0].url, 'POST')).status, 405);
      assert.equal((await request(`${baseUrl}/fixture-oracle.json`)).status, 404);
      server.child.kill('SIGTERM');
      assert.deepEqual(await bounded(server.exited, 3000, 'normal fixture shutdown'), { code: 0, signal: null });
    }));
  }

  await test('invalid request returns 400 and preserves listener', () => withServer({}, async (server) => {
    const { port, oracle } = await ready(server);
    const response = await malformedRequest(port);
    assert.match(response, /^HTTP\/1\.1 400 /);
    assert.equal((await request(oracle.candidates[0].url)).status, 200);
    assert(server.running());
    assert.equal(server.stderr(), '');
  }));

  for (const boundary of ['blockParent', 'blockLeaf']) {
    await test(`oracle failure closes listener: ${boundary}`, () => withServer({ [boundary]: true }, async (server) => {
      await waitFor(() => server.stderr().length > 0 || !server.running(), 'oracle failure diagnostic');
      const result = await bounded(server.exited, 5000, 'startup failure must exit without a listener');
      assert.deepEqual(result, { code: 1, signal: null });
      assert.match(server.stderr(), /ENOTDIR|EISDIR|EEXIST|EPERM/);
      assert.doesNotMatch(server.stdout(), /running locally|baseURL:/);
    }));
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
assert.equal(failures.length, 0, `product experience server failures: ${failures.join(', ')}`);
console.log('product experience server selftest: PASS');
