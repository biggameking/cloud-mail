#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  beginWorkflowLivenessTurn,
  assistantReportsUnfinishedOutcome,
  classifyWorkflowLivenessSignal,
  currentWorkflowLiveness,
  decideWorkflowLivenessStop,
  observeWorkflowLivenessProgress,
  workflowCompletionReceiptFromText,
  workflowProgressReceiptFromText,
  workflowWaitReceiptFromText,
} from '../hooks/workflow-liveness-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-workflow-liveness-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private');
await fs.mkdir(path.join(repo, '.git'), { recursive: true });

const options = {
  repo,
  sessionKey: 'cursor-session-with-private-identity',
  host: 'cursor',
  dataRoot,
  now: Date.parse('2026-09-04T09:00:00Z'),
};

assert.deepEqual(classifyWorkflowLivenessSignal('请分析实现是否合理，不要修改'), {
  eligible: false,
  automatic: false,
  reason: 'read-only-request',
});
assert.equal(classifyWorkflowLivenessSignal('只检查所有更新，直到形成完整报告').eligible, false);
for (const prompt of ['暂停，别继续', '停止当前修复', 'Stop now', 'Pause this implementation']) {
  assert.equal(classifyWorkflowLivenessSignal(prompt).reason, 'direct-user-stop');
}
for (const reviewFirst of [
  '把整个系统优化到全部完成；在更改任何文件之前，提出供审阅的编辑建议。',
  '持续优化直到全部完成，先把方案给我审阅，批准后再改。',
  '完成所有修复，批准后再改。',
  '不必等待确认，但在修改前提出供审阅的方案；优化直到完整完成',
  'Before changing any files, submit a proposal for review; implement until complete',
  'Implement everything until done; before editing, submit the proposal for my review.',
  'Finish all updates; plan first, then implement after my approval.',
  'Keep working until complete, but wait for my approval before implementation.',
]) assert.equal(classifyWorkflowLivenessSignal(reviewFirst).reason, 'review-before-implementation', reviewFirst);
assert.equal(classifyWorkflowLivenessSignal('方案已批准，继续推进所有修复直到全部完成。').eligible, true);
assert.equal(classifyWorkflowLivenessSignal('持续优化直到全部完成，不用等我批准后再改。').eligible, true);
assert.equal(classifyWorkflowLivenessSignal('修复这个小错误').eligible, true);
assert.equal(classifyWorkflowLivenessSignal('修复登录，但不要提交审核').eligible, true);
assert.equal(classifyWorkflowLivenessSignal('Explain how to fix the app').eligible, false);
assert.equal(classifyWorkflowLivenessSignal('只分析这些阻塞项，给我报告').eligible, false);
for (const request of [
  '不要只分析，修复这个错误',
  '我不是只要报告，请修复错误',
  '请只检查文件，再修复发现的问题',
]) assert.equal(classifyWorkflowLivenessSignal(request).eligible, true, request);
assert.equal(classifyWorkflowLivenessSignal('Can I release the whole system until complete?').eligible,
  false, 'terminal wording must not turn a permission question into execution authority');
assert.equal(classifyWorkflowLivenessSignal('继续推进所有 PR，直至完整完成并统一发版').eligible, true);
assert.equal(classifyWorkflowLivenessSignal('/goal 完成整个产品').reason, 'native-or-durable-goal-precedence');

for (const handoff of [
  '验证失败，我建议修复解析器。你要我继续吗？',
  '有两个方案：修复现有解析器，或增加一层适配。请选择方案。',
  '下一步修复解析器并运行原检查。',
  '解析器缺少本地依赖，可以安装后重跑。需要我执行吗？',
  'The next step is to repair the parser and rerun the original check.',
  'Would you like me to continue implementing the repair?',
]) assert.equal(assistantReportsUnfinishedOutcome(handoff), true, handoff);
for (const settled of [
  '任务已完成。下一步可以做额外改进，需要我继续吗？',
  '请求的修复和验证已完成。',
  'The requested task is complete. Would you like optional improvements?',
  '下一步可选：进一步优化界面。',
  '你好。',
]) assert.equal(assistantReportsUnfinishedOutcome(settled), false, settled);

const bounded = await beginWorkflowLivenessTurn({ prompt: '修复这个小错误' }, { ...options, sessionKey: 'bounded-fix' });
assert.equal(bounded.status, 'activated');

const prompt = '继续推进所有 PR，直至完整完成并统一发版';
const activated = await beginWorkflowLivenessTurn({
  prompt,
  signal: classifyWorkflowLivenessSignal(prompt),
  criterionIds: ['implementation', 'verification'],
  routeIds: ['code-change', 'release'],
  planId: 'route-plan-1',
}, options);
assert.equal(activated.status, 'activated');
assert.equal(activated.state.userGeneration, 1);
assert.equal(activated.state.requestDigest.startsWith('sha256:'), true);
assert.equal(JSON.stringify(activated.state).includes(prompt), false, 'private state must not retain raw prompts');

const first = await decideWorkflowLivenessStop({}, {
  ...options,
  now: Date.parse('2026-09-04T09:01:00Z'),
});
assert.equal(first.state, 'CONTINUE');
assert.match(first.followupMessage, /<devrules-continuation/);
assert.equal(first.followupMessage.includes(prompt), false, 'follow-up must contain metadata ids, not the raw request');

const repeatedStop = await decideWorkflowLivenessStop({}, {
  ...options,
  now: Date.parse('2026-09-04T09:01:10Z'),
});
assert.equal(repeatedStop.state, 'CONTINUE');
assert.equal(repeatedStop.ticket.id, first.ticket.id, 'an unconsumed continuation ticket must be idempotent');
assert.equal(repeatedStop.session.progress.continuationCount, first.session.progress.continuationCount);

const continued = await beginWorkflowLivenessTurn({ prompt: first.followupMessage }, {
  ...options,
  now: Date.parse('2026-09-04T09:02:00Z'),
});
assert.equal(continued.status, 'continued');
assert.equal(continued.state.userGeneration, 1);
const replay = await beginWorkflowLivenessTurn({ prompt: first.followupMessage }, {
  ...options,
  now: Date.parse('2026-09-04T09:02:30Z'),
});
assert.equal(replay.status, 'stale-continuation', 'continuation tickets must be one-shot');

const progressReceipt = workflowProgressReceiptFromText(
  '<devrules-progress phase-id="verification" remaining-ids="verification" evidence-refs="test:focused-suite" next-action-id="repair-failing-assertion" />',
);
assert.deepEqual(progressReceipt.evidenceRefs, ['test:focused-suite']);
const progress = await observeWorkflowLivenessProgress(progressReceipt, {
  ...options,
  now: Date.parse('2026-09-04T09:03:00Z'),
});
assert.equal(progress.status, 'advanced');
const relabeled = await observeWorkflowLivenessProgress({
  ...progressReceipt, phaseId: 'renamed-phase', nextActionId: 'renamed-action',
}, options);
assert.equal(relabeled.status, 'unchanged', 'plan labels cannot reset the evidence fuse');

const afterProgress = await decideWorkflowLivenessStop({}, {
  ...options,
  now: Date.parse('2026-09-04T09:04:00Z'),
});
assert.equal(afterProgress.state, 'CONTINUE');
assert.equal(afterProgress.session.progress.noProgressTurns, 0, 'new evidence must reset the no-progress count');

await assert.rejects(
  observeWorkflowLivenessProgress({
    phaseId: 'verification',
    remainingCriterionIds: ['invented-criterion'],
    evidenceRefs: ['test:focused-suite'],
    nextActionId: 'repair',
  }, options),
  /may not invent acceptance criteria/,
);

const replacementPrompt = '重构全部模块，直到验证完成';
const replacement = await beginWorkflowLivenessTurn({
  prompt: replacementPrompt,
  signal: classifyWorkflowLivenessSignal(replacementPrompt),
  criterionIds: ['implementation', 'verification'],
}, { ...options, now: Date.parse('2026-09-04T09:05:00Z') });
assert.equal(replacement.status, 'replaced');
assert.equal(replacement.state.userGeneration, 2);
assert.equal(replacement.state.activeTicket, null, 'a direct user message must invalidate the previous ticket');

let decision;
for (let letIndex = 0; letIndex < 3; letIndex += 1) {
  decision = await decideWorkflowLivenessStop({}, {
    ...options,
    now: Date.parse('2026-09-04T09:06:00Z') + letIndex * 60_000,
  });
  if (decision.state === 'CONTINUE') {
    await beginWorkflowLivenessTurn({ prompt: decision.followupMessage }, {
      ...options,
      now: Date.parse('2026-09-04T09:06:30Z') + letIndex * 60_000,
    });
  }
}
assert.equal(decision.state, 'CONTINUE');
assert.match(decision.followupMessage, /diagnosis and a different next action/);

const piOptions = { ...options, sessionKey: 'pi-session', host: 'pi', now: Date.parse('2026-09-04T10:00:00Z') };
const piPrompt = '实现所有阶段并持续推进直到完整完成';
await beginWorkflowLivenessTurn({
  prompt: piPrompt,
  signal: classifyWorkflowLivenessSignal(piPrompt),
  criterionIds: ['done'],
}, piOptions);
await observeWorkflowLivenessProgress({
  phaseId: 'verified',
  remainingCriterionIds: [],
  evidenceRefs: ['test:all-pass'],
  nextActionId: 'complete',
}, { ...piOptions, now: Date.parse('2026-09-04T10:01:00Z') });
const completionReceipt = workflowCompletionReceiptFromText(
  '<devrules-workflow-complete evidence-refs="test:all-pass" />',
);
assert.deepEqual(completionReceipt.evidenceRefs, ['test:all-pass']);
const completed = await decideWorkflowLivenessStop({ completionReceipt }, {
  ...piOptions,
  now: Date.parse('2026-09-04T10:02:00Z'),
});
assert.equal(completed.state, 'COMPLETE');

const waitOptions = { ...options, sessionKey: 'wait-session', now: Date.parse('2026-09-04T11:00:00Z') };
await beginWorkflowLivenessTurn({
  prompt,
  signal: classifyWorkflowLivenessSignal(prompt),
  criterionIds: ['external-check'],
  nextActionId: 'read-result',
}, waitOptions);
const waitState = (await currentWorkflowLiveness(waitOptions)).state;
const waitReceipt = workflowWaitReceiptFromText(
  `<devrules-workflow-wait kind="external" reason-id="remote-check-pending" criterion-id="external-check" action-id="read-result" owner-id="provider" resume-id="provider-result-ready" authority-class="external-state" session-ref="${waitState.sessionRef}" request-digest="${waitState.requestDigest}" generation="${waitState.userGeneration}" independent-work="exhausted" evidence-refs="host:pending-result" alternatives-refs="receipt:no-alternative" preparation-refs="test:local-checks" />`,
);
const waiting = await decideWorkflowLivenessStop({ waitReceipt }, {
  ...waitOptions,
  now: Date.parse('2026-09-04T11:01:00Z'),
});
assert.equal(waiting.state, 'AWAITING_EXTERNAL');

const goalOptions = { ...options, sessionKey: 'goal-session', now: Date.parse('2026-09-04T12:00:00Z') };
await beginWorkflowLivenessTurn({
  prompt,
  signal: classifyWorkflowLivenessSignal(prompt),
  criterionIds: ['goal-owned'],
}, goalOptions);
const delegated = await beginWorkflowLivenessTurn({ prompt: '/goal continue', nativeGoalActive: true }, {
  ...goalOptions,
  now: Date.parse('2026-09-04T12:01:00Z'),
});
assert.equal(delegated.status, 'delegated-native-goal');
assert.equal((await currentWorkflowLiveness(goalOptions)).state.status, 'superseded-native-goal');

const rawFiles = [];
async function collect(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(target);
    else rawFiles.push(await fs.readFile(target, 'utf8'));
  }
}
await collect(dataRoot);
assert.equal(rawFiles.join('\n').includes(prompt), false);
assert.equal(rawFiles.join('\n').includes('cursor-session-with-private-identity'), false);

await fs.rm(root, { recursive: true, force: true });
console.log('workflow-liveness-selftest: PASS');
