#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
import { ADVISORY_CONTINUATION_MESSAGE, ADVISORY_TURN_CONTEXT } from '../hooks/workflow-liveness-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const source = await fs.readFile('hooks/pi-workflow-liveness-extension.ts', 'utf8');
const registration = await fs.readFile('hooks/pi-module-workflow-liveness-registration.ts', 'utf8');
const routing = await fs.readFile('hooks/pi-global-routing-extension.ts', 'utf8');

for (const event of ['session_start', 'before_agent_start', 'turn_end']) {
  assert.match(source, new RegExp(`pi\\.on\\('${event}'`));
}
assert.match(source, /durableGoalActive/);
assert.match(source, /replayGoalEvents/);
assert.match(source, /nativeGoalActive: activeGoal/);
assert.match(source, /devrules-workflow-continuation/);
assert.doesNotMatch(source, /goalSummary|routingContext:/, 'the liveness adapter must not persist raw goal or route text');
assert.match(registration, /routing-runtime/);
assert.match(registration, /workflowDescriptor/);
assert.match(routing, /workflowDescriptor\(\)/);

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-workflow-liveness-'));
try {
  const repo = path.join(temporary, 'repo');
  const dataRoot = path.join(temporary, 'state');
  const extensionRoot = path.join(temporary, 'projection');
  await fs.mkdir(repo, { recursive: true });
  const projection = buildHostProjection(await compileModuleCatalog(root), {
    host: 'pi', channel: 'pi-extension',
  });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  for (const file of projection.files) {
    const target = path.join(extensionRoot, file.target);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content);
  }
  const { default: registerPiWorkflowLiveness } = await import(
    `${pathToFileURL(path.join(extensionRoot, 'pi-workflow-liveness-extension.ts')).href}?selftest=${Date.now()}`
  );
  const handlers = new Map();
  const sent = [];
  const pi = {
    on(event, handler) { handlers.set(event, handler); },
    async exec() { return { code: 0, stdout: `${repo}\n`, stderr: '' }; },
    async sendMessage(message, options) { sent.push({ message, options }); },
  };
  const ctx = {
    cwd: repo,
    hasUI: false,
    sessionManager: {
      getSessionId: () => 'pi-runtime-selftest',
      getBranch: () => [],
    },
  };
  registerPiWorkflowLiveness(pi, {
    state: { dataRoot },
    routing: {
      continuationContext: () => 'routing-context-fixture',
      workflowDescriptor: () => ({
        planId: 'pi-plan', routeIds: ['code-change'], criterionIds: ['done'],
      }),
    },
  });
  await handlers.get('session_start')({}, ctx);
  const started = await handlers.get('before_agent_start')({
    prompt: '继续实现所有阶段，直到完整完成',
    systemPrompt: 'base-system',
  }, ctx);
  assert.ok(started.systemPrompt.includes(ADVISORY_TURN_CONTEXT));
  assert.doesNotMatch(started.systemPrompt, /<devrules-|remaining-ids=/);
  assert.equal(typeof handlers.get('agent_before_settle'), 'function', 'unfinished work must be handled before native final settlement');

  // Oracle: the native settlement boundary must keep an unfinished authorized
  // run moving, without sending a user message or requiring a protocol receipt.
  await handlers.get('turn_end')({ message: { content: [{ type: 'text', text: '实现仍未完成，还需要继续修复适配器。' }] } }, ctx);
  const next = await handlers.get('agent_before_settle')({ outcome: 'completed', continue: false }, ctx);
  assert.equal(next?.continue, true);
  assert.equal(next.entries.length, 1);
  assert.equal(next.entries[0].display, false);
  assert.equal(next.entries[0].type, 'custom_message');
  assert.equal(next.entries[0].content, ADVISORY_CONTINUATION_MESSAGE);
  assert.doesNotMatch(next.entries[0].content, /<devrules-|ticket=|generation=/);
  assert.equal(sent.length, 0, 'internal control never travels through sendMessage');
  assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx), undefined, 'duplicate boundary does not schedule again');

  await handlers.get('turn_end')({ message: { content: '收到。' } }, ctx);
  assert.equal((await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx))?.continue, true, 'an empty reply cannot resolve the pending task');
  await handlers.get('tool_result')({ toolName: 'bash', input: { command: 'repair-and-verify' }, content: [{ type: 'text', text: 'verification passed' }], isError: false }, ctx);
  await handlers.get('turn_end')({ message: { content: '请求的修复和验证已完成。' } }, ctx);
  assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, ctx), undefined, 'a finished task settles without a form or extra turn');

  for (const [index, text] of [
    '验证失败，我建议修复解析器。你要我继续吗？',
    '有两个方案：修复现有解析器，或增加一层适配。请选择方案。',
    '下一步修复解析器并运行原检查。',
    '解析器缺少本地依赖，可以安装后重跑。需要我执行吗？',
  ].entries()) {
    const handoffCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => `pi-handoff-${index}` } };
    await handlers.get('before_agent_start')({ prompt: '修复这个解析器并运行原检查', systemPrompt: 'base' }, handoffCtx);
    await handlers.get('turn_end')({ message: { content: text } }, handoffCtx);
    const continuation = await handlers.get('agent_before_settle')({ outcome: 'completed' }, handoffCtx);
    assert.equal(continuation?.continue, true, text);
    assert.equal(continuation.entries[0].display, false);
    // A valid completion after rechecking existing evidence may use no tool.
    await handlers.get('turn_end')({ message: { content: '请求的修复和验证已完成。' } }, handoffCtx);
    assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, handoffCtx), undefined, 'tool-free completion is not an empty acknowledgement');
  }

  const progressingCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => 'pi-progressing' } };
  await handlers.get('before_agent_start')({ prompt: '实现并验证全部步骤', systemPrompt: 'base' }, progressingCtx);
  for (let index = 0; index < 16; index++) {
    await handlers.get('tool_result')({ toolName: 'bash', input: { command: `step-${index}` }, content: [{ type: 'text', text: `verified-${index}` }], isError: false }, progressingCtx);
    await handlers.get('turn_end')({ message: { content: '当前步骤完成，任务尚未完成。' } }, progressingCtx);
    assert.equal((await handlers.get('agent_before_settle')({ outcome: 'completed' }, progressingCtx))?.continue, true, 'new observations keep a long task moving');
  }
  await handlers.get('turn_end')({ message: { content: '任务尚未完成。' } }, progressingCtx);
  assert.equal(await handlers.get('agent_before_settle')({ outcome: 'aborted' }, progressingCtx), undefined, 'user interruption must never be restarted');
  assert.equal(await handlers.get('agent_before_settle')({ outcome: 'error' }, progressingCtx), undefined, 'host errors retain their runtime owner');
  assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed', continue: true }, progressingCtx), undefined, 'another continuation owner takes precedence');

  for (const prompt of ['只分析，不要修改', '暂停，别继续']) {
    const limitedCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => `pi-limit-${prompt}` } };
    await handlers.get('before_agent_start')({ prompt: '修复这个解析器', systemPrompt: 'base' }, limitedCtx);
    const limited = await handlers.get('before_agent_start')({ prompt, systemPrompt: 'base' }, limitedCtx);
    assert.equal(limited, undefined, 'short scope limits outrank automatic continuation');
    await handlers.get('turn_end')({ message: { content: '修复尚未完成。' } }, limitedCtx);
    assert.equal(await handlers.get('agent_before_settle')({ outcome: 'completed' }, limitedCtx), undefined);
  }
  const stalledCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => 'pi-stalled-check' } };
  await handlers.get('before_agent_start')({ prompt: '修复并验证这个解析器', systemPrompt: 'base' }, stalledCtx);
  let continuations = 0;
  const adaptations = [];
  for (let index = 0; index < 5; index++) {
    await handlers.get('tool_result')({ toolName: 'bash', input: { command: 'node check.mjs' }, content: [{ type: 'text', text: 'same check failed' }], isError: true }, stalledCtx);
    await handlers.get('turn_end')({ message: { content: '修复尚未完成。' } }, stalledCtx);
    const decision = await handlers.get('agent_before_settle')({ outcome: 'completed' }, stalledCtx);
    if (decision?.continue) { continuations++; adaptations.push(decision.entries[0]); }
  }
  assert.equal(continuations, 5, 'a counter does not stop the whole unfinished task');
  assert.ok(adaptations.some((entry) => /diagnosis and a different next action/.test(entry.content) && entry.display === false), 'unchanged failures require a changed executable next action');

  // A bare continue resumes an unfinished contract that is no longer active,
  // the same decision Claude Code and Cursor make, and points at recorded
  // progress; a fresh session gets the pointer too.
  const resumeCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => 'pi-resume-selftest' } };
  await handlers.get('before_agent_start')({ prompt: '继续实现所有阶段，直到完整完成', systemPrompt: 'base-system' }, resumeCtx);
  const analysis = await handlers.get('before_agent_start')({
    prompt: 'Only analyze the current state of the repository and report findings; do not change or implement anything.',
    systemPrompt: 'base-system',
  }, resumeCtx);
  assert.equal(analysis, undefined, 'a read-only request supersedes the active contract');
  const continued = await handlers.get('before_agent_start')({ prompt: '继续', systemPrompt: 'base-system' }, resumeCtx);
  assert.match(continued?.systemPrompt || '', /devrules lifecycle overview --repo /);
  assert.ok(continued.systemPrompt.includes(ADVISORY_TURN_CONTEXT), 'continue reactivates the unfinished contract');
  const freshCtx = { ...ctx, sessionManager: { ...ctx.sessionManager, getSessionId: () => 'pi-fresh-resume-selftest' } };
  const fresh = await handlers.get('before_agent_start')({ prompt: 'continue', systemPrompt: 'base-system' }, freshCtx);
  assert.match(fresh?.systemPrompt || '', /Active Snapshot/);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}

console.log('pi-workflow-liveness-selftest: PASS');
