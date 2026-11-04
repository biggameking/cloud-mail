#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildCodexDelegationPayload,
  formatCodexDelegationContext,
  observeCodexDelegationDelivery,
  parseCodexDelegationIntent,
} from '../hooks/delegated-task-intent.mjs';

const chinese = `<codex_delegation>\n  <source_thread_id>01a032c9-de45-7db0-a4cf-2ef1f0a1e581</source_thread_id>\n  <input>用户已明确授权创建新的宏观阶段任务并开始实现 PLAN-013A。</input>\n</codex_delegation>`;
const english = '<codex_delegation><source_thread_id>source.task-1</source_thread_id><input>The user explicitly authorized creating a new macro-phase task and starting implementation.</input></codex_delegation>';

const intent = parseCodexDelegationIntent(chinese);
assert.equal(intent.status, 'recognized');
assert.equal(intent.authorization, 'create-and-enter-task');
assert.equal(intent.sourceThreadId, '01a032c9-de45-7db0-a4cf-2ef1f0a1e581');
assert.equal(intent.initiativeAnchorThreadId, intent.sourceThreadId);
assert.equal(intent.continuityMode, 'bounded-child');
assert.deepEqual(intent.continuitySignals, []);
assert.match(intent.inputDigest, /^sha256:[a-f0-9]{64}$/);
assert.equal(Object.hasOwn(intent, 'input'), false, 'raw delegated input must not be retained');

const englishIntent = parseCodexDelegationIntent(english);
assert.equal(englishIntent.authorization, 'create-and-enter-task');
assert.match(englishIntent.inputDigest, /^sha256:[a-f0-9]{64}$/);
assert.notEqual(englishIntent.inputDigest, intent.inputDigest);

const payload = buildCodexDelegationPayload(chinese, intent);
assert.equal(payload.status, 'ready');
assert.match(payload.compactPrompt, /Initiative anchor task: 01a032c9-de45-7db0-a4cf-2ef1f0a1e581/);
assert.match(payload.compactPrompt, /Continuity mode: bounded-child/);
assert.match(payload.compactPrompt, /logicalProjectId/);
assert.match(payload.compactPrompt, /serviceAccountSnapshot/);
assert.match(payload.compactPrompt, /task worktree is not a new project/i);
assert.match(payload.compactPrompt, /PLAN-013A/);
assert.doesNotMatch(payload.compactPrompt, /<\/?codex_delegation|<\/?source_thread_id|<\/?input>/i);
assert.match(payload.payloadDigest, /^sha256:[a-f0-9]{64}$/);

const tamperedPayload = buildCodexDelegationPayload(chinese.replace('PLAN-013A', 'PLAN-013B'), intent);
assert.deepEqual(tamperedPayload, { status: 'unavailable', reason: 'input-digest-mismatch' });

const context = formatCodexDelegationContext(intent, { prompt: chinese });
assert.match(context, /list_projects/);
assert.match(context, /create_thread/);
assert.match(context, /codex_app__list_projects/);
assert.match(context, /codex_app__create_thread/);
assert.match(context, /devrules-codex-task-creation/);
assert.match(context, /senderTaskId/);
assert.match(context, /clientThreadId/);
assert.match(context, /real `threadId`/);
assert.match(context, /codex_app__navigate_to_codex_page/);
assert.match(context, /codex_app__send_message_to_thread-once/);
assert.match(context, /fresh exact `read_thread`/);
assert.match(context, /non-blocking advisory envelope/);
assert.match(context, /payload.*input-once/);
assert.match(context, /stable initiative anchor/);
assert.match(context, /logicalProjectId/);
assert.match(context, /canonicalRepoRoot/);
assert.match(context, /logicalDeviceId/);
assert.match(context, /checkoutRole/);
assert.match(context, /serviceAccountSnapshot/);
assert.match(context, /devrules projects inspect --repo \. --json/);
assert.match(context, /devrules projects service-account --json/);
assert.match(context, /task worktree is a checkout, not a new project/i);
assert.match(context, /do not claim or add it/i);
assert.match(context, /SANITIZED INITIAL PROMPT/);
assert.doesNotMatch(context, /<\/?codex_delegation|<\/?source_thread_id|<\/?input>/i);
assert.match(context, /PLAN-013A/);
assert.match(context, /do not continue the next macro phase/i);
assert.match(context, /must not recursively create/i);
assert.match(context, /does not authorize credentials/i);
assert.ok(context.indexOf('list_projects') < context.indexOf('create_thread'));
assert.ok(context.indexOf('create_thread') < context.indexOf('codex_app__navigate_to_codex_page'));
assert.ok(context.indexOf('codex_app__navigate_to_codex_page') < context.indexOf('codex_app__send_message_to_thread-once'));

const gateTempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-delegation-gate-'));
const gateRepo = path.join(gateTempRoot, 'repo');
const gateDataRoot = path.join(gateTempRoot, 'state');
await fs.mkdir(gateRepo, { recursive: true });
const firstDelivery = await observeCodexDelegationDelivery(intent, {
  repo: gateRepo,
  sessionRef: 'codex-delegation-selftest',
  dataRoot: gateDataRoot,
});
assert.equal(firstDelivery.status, 'fresh');
const duplicateDelivery = await observeCodexDelegationDelivery(intent, {
  repo: gateRepo,
  sessionRef: 'codex-delegation-selftest',
  dataRoot: gateDataRoot,
});
assert.equal(duplicateDelivery.status, 'duplicate');
assert.match(formatCodexDelegationContext(intent, {
  prompt: chinese,
  delivery: duplicateDelivery,
}), /same source\/input receipt/);
assert.match(formatCodexDelegationContext(intent, {
  prompt: chinese,
  delivery: duplicateDelivery,
}), /Do not create or enter a task/);
const changedIntent = parseCodexDelegationIntent(
  '<codex_delegation><source_thread_id>01a032c9-de45-7db0-a4cf-2ef1f0a1e581</source_thread_id><input>用户已明确授权创建新的宏观阶段任务并开始实现 PLAN-013B。</input></codex_delegation>',
);
const conflictDelivery = await observeCodexDelegationDelivery(changedIntent, {
  repo: gateRepo,
  sessionRef: 'codex-delegation-selftest',
  dataRoot: gateDataRoot,
});
assert.equal(conflictDelivery.status, 'conflict');
assert.match(formatCodexDelegationContext(changedIntent, { delivery: conflictDelivery }), /different source or input/);
const stateProjectDir = (await fs.readdir(gateDataRoot))[0];
const stateFiles = await fs.readdir(path.join(gateDataRoot, stateProjectDir));
const stateText = await fs.readFile(path.join(gateDataRoot, stateProjectDir, stateFiles.find((name) => name.endsWith('.json'))), 'utf8');
assert.doesNotMatch(stateText, /PLAN-013A|01a032c9-de45-7db0-a4cf-2ef1f0a1e581/);
assert.equal(
  (await observeCodexDelegationDelivery(intent, {
    repo: gateRepo,
    sessionRef: '',
    dataRoot: gateDataRoot,
  })).status,
  'blocked',
  'missing session identity must fail closed',
);

const createOnly = parseCodexDelegationIntent(
  '<codex_delegation><source_thread_id>source-2</source_thread_id><input>The user explicitly authorized creating a new task.</input></codex_delegation>',
);
assert.equal(createOnly.authorization, 'create-task-only');
assert.match(formatCodexDelegationContext(createOnly), /do not start its implementation/i);

const longHorizonIntent = parseCodexDelegationIntent(
  '<codex_delegation><source_thread_id>source-long</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation for the entire product across multiple modules over multiple weeks.</input></codex_delegation>',
);
assert.equal(longHorizonIntent.continuityMode, 'long-horizon');
assert.deepEqual(longHorizonIntent.continuitySignals, ['material-breadth', 'continuity-risk']);

const markupIntent = parseCodexDelegationIntent(
  '<codex_delegation><source_thread_id>source-markup</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation. <input>nested</input></input></codex_delegation>',
);
assert.equal(markupIntent.authorization, 'create-and-enter-task');
assert.equal(buildCodexDelegationPayload(
  '<codex_delegation><source_thread_id>source-markup</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation. <input>nested</input></input></codex_delegation>',
  markupIntent,
).status, 'unavailable');

const noAuthorization = parseCodexDelegationIntent(
  '<codex_delegation><source_thread_id>source-3</source_thread_id><input>Please create a new task if appropriate.</input></codex_delegation>',
);
assert.equal(noAuthorization.authorization, 'none');
assert.match(formatCodexDelegationContext(noAuthorization), /no explicit new-task authorization/i);

for (const [input, reason] of [
  ['<codex_delegation><input>explicitly authorized create a new task and start implementation</input></codex_delegation>', 'required-field-invalid'],
  ['<codex_delegation><source_thread_id>bad id</source_thread_id><input>explicitly authorized create a new task and start implementation</input></codex_delegation>', 'source-thread-id-invalid'],
  ['<codex_delegation><source_thread_id>source-4</source_thread_id><input>explicitly authorized create a new task and start implementation</input>', 'malformed-envelope'],
  ['<codex_delegation mode="create"><source_thread_id>source-4a</source_thread_id><input>explicitly authorized create a new task and start implementation</input></codex_delegation>', 'envelope-attributes-unsupported'],
  ['<codex_delegation><source_thread_id>source-4b</source_thread_id><input>explicitly authorized create a new task and start implementation</input></codex_delegation><codex_delegation>', 'malformed-envelope'],
  ['<codex_delegation><source_thread_id>source-5</source_thread_id><input>explicitly authorized create a new task and start implementation</input></codex_delegation><codex_delegation><source_thread_id>source-6</source_thread_id><input>explicitly authorized create a new task and start implementation</input></codex_delegation>', 'duplicate-envelope'],
]) {
  const invalid = parseCodexDelegationIntent(input);
  assert.equal(invalid.status, 'invalid');
  assert.equal(invalid.reason, reason);
  assert.match(formatCodexDelegationContext(invalid), /Do not create or enter a new task/);
}

assert.equal(parseCodexDelegationIntent('ordinary current-task prompt'), null);
console.log('delegated task intent selftest: PASS');
