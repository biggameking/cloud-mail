#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { residentPaths, sessionKey } from './devrules-lib/resident/contract.mjs';
import {
  buildOperatorCheckDirective,
  directiveFilePath,
  operatorCheckMessage,
  readReceipt,
  validDirective,
  writeDirective,
} from './devrules-lib/resident/directive.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const extension = await import(`${pathToFileURL(path.join(templateRoot, 'hooks', 'pi-resident-heartbeat-extension.ts')).href}?v=${Date.now()}`);
const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-bridge-selftest-')));
const dataBase = path.join(root, 'data');
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: dataBase, configRoot: path.join(root, 'config') });
process.env.XDG_DATA_HOME = dataBase;
process.env.XDG_CONFIG_HOME = path.join(root, 'config');

const sessionFile = path.join(root, 'sessions', 'bridge.jsonl');
await fs.mkdir(path.dirname(sessionFile), { recursive: true });
await fs.writeFile(sessionFile, `${JSON.stringify({ type: 'session', version: 3, id: 'bridge-session', timestamp: new Date(0).toISOString(), cwd: root })}\n`);

function userEntry(ageMs) {
  return {
    id: 'entry-user',
    parentId: null,
    type: 'message',
    timestamp: new Date(Date.now() - ageMs).toISOString(),
    message: { role: 'user', content: [{ type: 'text', text: '请把任务做完' }] },
  };
}

function goalEntry() {
  return {
    id: 'entry-goal',
    parentId: 'entry-user',
    type: 'custom',
    customType: 'devrules-goal',
    timestamp: new Date().toISOString(),
    data: { schemaVersion: 1, kind: 'goal_created' },
  };
}

function harness({ entries, idle = true, pending = false } = {}) {
  const handlers = new Map();
  const sent = [];
  const pi = {
    on(name, handler) {
      handlers.set(name, [...(handlers.get(name) || []), handler]);
    },
    sendMessage(message, options) {
      sent.push({ message, options });
    },
  };
  const ctx = {
    cwd: root,
    mode: 'tui',
    hasUI: false,
    model: { provider: 'test', id: 'deterministic' },
    isIdle: () => idle,
    hasPendingMessages: () => pending,
    sessionManager: {
      getSessionFile: () => sessionFile,
      getSessionId: () => 'bridge-session',
      getBranch: () => entries,
    },
    ui: { notify() {} },
  };
  extension.default(pi);
  return { pi, ctx, handlers, sent };
}

async function fireSessionStart(harnessInstance) {
  const handlers = harnessInstance.handlers.get('session_start') || [];
  assert.equal(handlers.length, 1);
  await handlers[0]({ type: 'session_start', reason: 'startup' }, harnessInstance.ctx);
}

async function issue(directive) {
  await writeDirective(paths, sessionFile, directive);
}

// -- protocol ----------------------------------------------------------------
const directive = buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' });
assert.equal(validDirective(directive), true);
assert.equal(validDirective({ ...directive, ticket: 'bad' }), false);
assert.equal(validDirective({ ...directive, expiresAt: new Date(Date.now() - 1000).toISOString() }), false);
const checkMessage = operatorCheckMessage('dir-0123456789abcdef01234567');
assert.match(checkMessage, /下一步/);
assert.match(checkMessage, /接着推进其他安全、已授权且未验收/);
assert.match(checkMessage, /分项等待只约束该分项/);
assert.match(checkMessage, /普通请求不得擅自转为持久 Goal/);
assert.match(checkMessage, /不创建重复 Goal 或第二个调度器/);
assert.match(checkMessage, /实际资源\/平台限制/);
assert.match(checkMessage, /单轮运行时限/);
assert.equal(directiveFilePath(paths, sessionFile), path.join(paths.mailboxDir, `${sessionKey(sessionFile)}.json`));

// -- a valid directive is consumed and produces one hidden operator check ----
{
  const h = harness({ entries: [userEntry(30 * 60_000)] });
  await issue(directive);
  await fs.mkdir(path.dirname(paths.profilePath), { recursive: true });
  await fs.writeFile(paths.profilePath, '# 操作者画像\n- 默认全自动，L10 除外\n');
  await fireSessionStart(h);
  assert.equal(h.sent.length, 1, 'one operator check is injected');
  const [{ message, options }] = h.sent;
  assert.equal(message.customType, 'devrules-resident-check');
  assert.equal(message.display, false);
  assert.match(message.content, /判断任务是否真的已经完成/);
  assert.match(message.content, /立即执行它/);
  assert.match(message.content, /默认全自动，L10 除外/, 'the operator profile excerpt travels with the check');
  assert.equal(options.triggerTurn, true);
  assert.equal(options.deliverAs, 'followUp');
  assert.equal(await fs.stat(directiveFilePath(paths, sessionFile)).then(() => true, () => false), false, 'the directive is consumed');
  const receipt = await readReceipt(paths, sessionFile);
  assert.equal(receipt.status, 'consumed');
  assert.equal(receipt.ticket, directive.ticket);
}

// -- replaying the same ticket is impossible: the file no longer exists -------
{
  const h = harness({ entries: [userEntry(30 * 60_000)] });
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0, 'a consumed directive cannot be replayed');
}

// -- an expired directive is declined -----------------------------------------
{
  const h = harness({ entries: [userEntry(30 * 60_000)] });
  await issue({ ...buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }), expiresAt: new Date(Date.now() - 1000).toISOString() });
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'expired');
}

// -- goal-backed sessions stay with the Goal kernel ---------------------------
{
  const h = harness({ entries: [userEntry(30 * 60_000), goalEntry()] });
  await issue(buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }));
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'goal-present');
}

// -- recent user activity is respected ----------------------------------------
{
  const h = harness({ entries: [userEntry(60_000)] });
  await issue(buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }));
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'recent-user-activity');
}

// -- a busy session or queued work is never interrupted -----------------------
{
  const h = harness({ entries: [userEntry(30 * 60_000)], idle: false });
  await issue(buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }));
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'session-busy');
}
{
  const h = harness({ entries: [userEntry(30 * 60_000)], pending: true });
  await issue(buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }));
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'pending-messages');
}

// -- a directive for another session is refused --------------------------------
{
  const h = harness({ entries: [userEntry(30 * 60_000)] });
  await issue({ ...buildOperatorCheckDirective({ sessionFile, sessionId: 'bridge-session' }), sessionKey: 'f'.repeat(24) });
  await fireSessionStart(h);
  assert.equal(h.sent.length, 0);
  assert.equal((await readReceipt(paths, sessionFile)).reason, 'session-mismatch');
}

// -- the bridge still writes the presence heartbeat ----------------------------
{
  const h = harness({ entries: [userEntry(30 * 60_000)] });
  await fireSessionStart(h);
  const presence = JSON.parse(await fs.readFile(path.join(paths.presenceDir, `${sessionKey(sessionFile)}.json`), 'utf8'));
  assert.equal(presence.state, 'open');
  assert.equal(presence.sessionId, 'bridge-session');
}

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-bridge-selftest: pass');
