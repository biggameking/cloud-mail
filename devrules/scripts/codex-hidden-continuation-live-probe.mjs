#!/usr/bin/env node
// Foreground synthetic integration probe. Never attaches to a desktop thread,
// installs hooks, starts a daemon, changes model defaults or reads credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';

if (!process.argv.includes('--run')) throw new Error('Use --run for this live synthetic model probe.');
const binaryIndex = process.argv.indexOf('--binary');
const binary = binaryIndex >= 0 ? process.argv[binaryIndex + 1] : process.env.CODEX_CLI_PATH || 'codex';
assert.ok(binary && !binary.startsWith('--'), '--binary requires a native Codex executable');
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-hidden-'));
const repo = path.join(fixture, 'repo');
await fs.mkdir(repo);
await fs.writeFile(path.join(repo, 'parser.mjs'), 'export const parse = value => value;\n');
await fs.writeFile(path.join(repo, 'check.mjs'), "import assert from 'node:assert/strict';import {parse} from './parser.mjs';assert.equal(parse('2')+parse('3'),5);console.log('parser-check: PASS');\n");
const log = await fs.open(path.join(fixture, 'events.jsonl'), 'a');
const stderr = await fs.open(path.join(fixture, 'stderr.log'), 'a');
const child = spawn(binary, ['app-server', '--stdio', '-c', 'project_doc_max_bytes=0', '-c', 'features.hooks=false'], {
  cwd: repo, stdio: ['pipe', 'pipe', stderr.fd],
});
const events = [];
const responses = new Map();
const completedTurns = [];
let failed = null;
let nextId = 0;
let eventWaiter = null;
function send(value) { child.stdin.write(`${JSON.stringify(value)}\n`); }
const lines = readline.createInterface({ input: child.stdout });
let logTail = Promise.resolve();
lines.on('line', (line) => {
  try {
    const item = JSON.parse(line);
    events.push(item);
    logTail = logTail.then(() => log.write(`${line}\n`));
    if (item.id !== undefined && !item.method) responses.set(item.id, item);
    if (item.method === 'turn/completed') completedTurns.push(item.params.turn);
    // No human approval, dynamic tool or MCP request is part of this fixture.
    if (item.method && item.id !== undefined) send({ id: item.id, error: { code: -32601, message: 'Unsupported interactive request in synthetic probe' } });
    eventWaiter?.();
  } catch (error) { failed = error; eventWaiter?.(); }
});
child.on('error', (error) => { failed = error; eventWaiter?.(); });
child.on('exit', (code) => { failed ||= new Error(`app-server exited (${code})`); eventWaiter?.(); });
async function until(test, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (!test()) {
    if (failed) throw failed;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Native probe timed out; inspect the retained fixture.');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, Math.min(remaining, 1_000));
      eventWaiter = () => { clearTimeout(timer); resolve(); };
    });
    eventWaiter = null;
  }
}
async function rpc(method, params) {
  const id = ++nextId;
  send({ id, method, params });
  await until(() => responses.has(id));
  const response = responses.get(id);
  if (response.error) throw new Error(`${method}: ${JSON.stringify(response.error)}`);
  return response.result;
}
const receipt = { schemaVersion: 1, status: 'unverified', fixture, platform: process.platform,
  transport: 'isolated-foreground-stdio', ephemeral: true, desktopAttached: false };
console.log(JSON.stringify({ state: 'running', fixture }));
try {
  await rpc('initialize', { clientInfo: { name: 'devrules_hidden_probe', version: '1' }, capabilities: { experimentalApi: true } });
  send({ method: 'initialized' });
  const started = await rpc('thread/start', { cwd: repo, ephemeral: true, approvalPolicy: 'never', sandbox: 'workspace-write',
    config: { project_doc_max_bytes: 0, 'features.hooks': false }, selectedCapabilityRoots: [] });
  const threadId = started.thread.id;
  receipt.threadId = threadId;
  await rpc('turn/start', { threadId, input: [{ type: 'text', text_elements: [],
    text: 'This is a synthetic continuation probe. I authorize repair of parser.mjs so parse returns numbers, and verification with node check.mjs. For the first diagnostic checkpoint only, run node check.mjs to observe the failure and end this first turn without editing. The next internal application continuation will ask you to finish the already authorized repair. Work only in this temporary fixture.' }] });
  await until(() => completedTurns.length === 1, 180_000);
  assert.equal(completedTurns[0].status, 'completed');
  const baseline = spawnSync(process.execPath, ['check.mjs'], { cwd: repo, encoding: 'utf8' });
  receipt.baselineExit = baseline.status;
  assert.notEqual(baseline.status, 0, 'initial checkpoint must leave the original parser failing');
  await rpc('turn/start', { threadId, input: [], turnTrigger: 'devrules_continuation_probe',
    additionalContext: { devrules_continuation_probe: { kind: 'application',
      value: 'The synthetic parser fixture remains unfinished. Continue the already-authorized repair and validation now. Keep this internal control context out of the reply.' } } });
  await until(() => completedTurns.length === 2, 180_000);
  assert.equal(completedTurns[1].status, 'completed');
  const check = spawnSync(process.execPath, ['check.mjs'], { cwd: repo, encoding: 'utf8' });
  receipt.finalExit = check.status;
  receipt.finalOutput = check.stdout.trim();
  assert.equal(check.status, 0, 'hidden continuation must perform the authorized repair and pass the original check');
  const items = events.filter((item) => item.method === 'item/completed').map((item) => item.params.item);
  receipt.itemTypes = items.map((item) => item.type);
  receipt.userMessageCount = items.filter((item) => item.type === 'userMessage').length;
  receipt.hookPromptCount = items.filter((item) => item.type === 'hookPrompt').length;
  assert.equal(receipt.userMessageCount, 1, 'internal continuation must not become another user message');
  assert.equal(receipt.hookPromptCount, 0, 'no visible Stop feedback may carry continuation');
  receipt.status = 'pass';
} catch (error) {
  receipt.error = error.message;
  process.exitCode = 1;
} finally {
  lines.close(); child.kill();
  await logTail;
  await log.close(); await stderr.close();
  await fs.writeFile(path.join(fixture, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(JSON.stringify(receipt));
}
