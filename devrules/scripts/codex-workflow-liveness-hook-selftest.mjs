#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
import { currentWorkflowLiveness, recordWorkflowReceipt, ADVISORY_CONTINUATION_MESSAGE, isAdvisoryContinuation } from '../hooks/workflow-liveness-core.mjs';
import { resolveCodexLivenessRoot } from '../hooks/codex-workflow-liveness.mjs';
import { observeCodexContinuationAction } from '../hooks/codex-continuity-recovery.mjs';
import { validHostActionCheckpoint } from '../hooks/workflow-liveness-contract.mjs';
import { loadDirectiveLedgerFile } from '../hooks/user-directive-ledger.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-liveness-'));
const repo = path.join(temp, 'repo');
const home = path.join(temp, 'home');
const hooks = path.join(temp, 'hooks');
await fs.mkdir(repo, { recursive: true });
await fs.mkdir(hooks, { recursive: true });
execFileSync('git', ['init', '-q', repo]);
const projection = buildHostProjection(await compileModuleCatalog(root), { host: 'codex', channel: 'global-hooks' });
assert.equal(projection.status, 'pass', projection.issues.join('; '));
for (const file of projection.files) {
  const target = path.join(hooks, file.target);
  await fs.mkdir(path.dirname(target), { recursive: true });
  let content = file.content;
  await fs.writeFile(target, content);
}
const entry = path.join(hooks, 'entry.mjs');
await fs.writeFile(entry, "import { runGlobalCodeHealthHook } from './codex-global-code-health-hook-runtime.mjs'; await runGlobalCodeHealthHook();\n");
const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), DEVRULES_TEMPLATE_ROOT: root };
const payload = (session, event, extra = {}) => ({ cwd: repo, session_id: session, turn_id: `${session}-turn`, hook_event_name: event, ...extra });
const run = (session, event, extra) => JSON.parse(execFileSync(process.execPath, [entry], { input: JSON.stringify(payload(session, event, extra)), env, encoding: 'utf8', timeout: 15000 }) || '{}');
const state = async (session) => (await currentWorkflowLiveness({ repo, sessionKey: session, homeDir: home })).state;
const start = (session, prompt = '/goal Implement phase A and phase B, verify both, and finish the whole finite task.') => run(session, 'UserPromptSubmit', { prompt });
const progress = (phase, evidence, remaining = 'requested-outcome,verification') => `<devrules-progress phase-id="${phase}" remaining-ids="${remaining}" evidence-refs="test:${evidence}" next-action-id="next-bounded-tranche" />`;
const stop = (session, text, extra = {}) => {
  const result = run(session, 'Stop', { last_assistant_message: text, ...extra });
  assert.deepEqual(result, { continue: true }, 'Stop keeps internal control out of visible feedback');
  return result;
};
assert.match(start('phases').hookSpecificOutput.additionalContext, /devrules-workflow-liveness/);
assert.match(start('phases').hookSpecificOutput.additionalContext, /one-turn side question[\s\S]*execute it now instead of ending the turn/);
assert.match(start('phases').hookSpecificOutput.additionalContext, /Do not end a response merely because one script, test, report, or phase finished/);
assert.doesNotMatch(start('phases').hookSpecificOutput.additionalContext, /Before ending a tranche, emit/);
const first = stop('phases', `${progress('a', 'a-passed')} Goal A completed; Goal B is active.`);
assert.equal(first.decision, undefined);
assert.equal((await state('phases')).activeTicket.consumedAt, '', 'Stop cannot acknowledge an unobserved native continuation');
assert.deepEqual((await state('phases')).remainingCriterionIds, ['requested-outcome', 'verification']);
assert.equal(stop('phases', `${progress('a', 'a-passed')} Goal A completed; Goal B is active.`).decision, undefined, 'duplicate delivery must not dispatch twice');
assert.equal((await state('phases')).progress.continuationCount, 1);
assert.equal(stop('phases', `${progress('b', 'b-passed', '-')}\n<devrules-workflow-complete evidence-refs="test:both-passed" />`, { stop_hook_active: true }).decision, undefined);
assert.equal((await state('phases')).status, 'completed');
assert.notEqual(run('phases', 'UserPromptSubmit', { prompt: '<codex_internal_context source="goal">continue</codex_internal_context>' }).continue, false, 'an unbound overlay must never stop the host-owned native Goal turn');
assert.equal((await state('phases')).status, 'completed', 'native synthetic context cannot revive completed overlay');
// The actual native Goal lane has no UserPromptSubmit between these events.
// Its exact first tool is the hidden handoff, and repeated tools stay quiet.
const nativeRequest = '/goal Repair the parser and verify the complete task.';
start('native-handoff', nativeRequest);
stop('native-handoff', 'Parser repair remains open.');
const pendingTicket = (await state('native-handoff')).activeTicket.id;
const nativeFile = path.join(temp, 'native-handoff.jsonl');
const nativeRows = (session, turn, messages) => [
  { type: 'session_meta', payload: { id: session, cwd: repo } },
  ...messages.map(text => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })),
  { type: 'turn_context', payload: { turn_id: turn, cwd: repo } },
  { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<codex_internal_context source="goal">Continue goal</codex_internal_context>' }] } },
];
const nativePayload = { turn_id: 'native-next', transcript_path: nativeFile, tool_name: 'mcp__fixture__inspect', tool_input: {} };
await fs.writeFile(nativeFile, nativeRows('wrong-session', 'native-next', [nativeRequest]).map(JSON.stringify).join('\n') + '\n');
assert.equal(run('native-handoff', 'PreToolUse', nativePayload).hookSpecificOutput, undefined, 'foreign transcript cannot acknowledge the pending ticket');
assert.equal((await state('native-handoff')).activeTicket.consumedAt, '');
await fs.writeFile(nativeFile, nativeRows('native-handoff', 'native-next', [nativeRequest]).map(JSON.stringify).join('\n') + '\n');
const nativeContext = run('native-handoff', 'PreToolUse', nativePayload);
assert.match(nativeContext.hookSpecificOutput.additionalContext, /Execute its next safe step now[\s\S]*Repair task-owned blockers/);
assert.equal(nativeContext.decision, undefined);
assert.equal(nativeContext.systemMessage, undefined);
assert.equal((await state('native-handoff')).activeTicket.id, pendingTicket);
assert.ok((await state('native-handoff')).activeTicket.consumedAt, 'observed native turn acknowledges its exact pending ticket');
assert.equal(run('native-handoff', 'PreToolUse', nativePayload).hookSpecificOutput, undefined, 'later tools do not repeat internal context');
stop('native-handoff', 'Verification remains open.', nativePayload);
assert.equal((await state('native-handoff')).progress.continuationCount, 2);
const afterNative = await state('native-handoff');
stop('native-handoff', 'Verification remains open.', nativePayload);
assert.deepEqual(await state('native-handoff'), afterNative, 'duplicate Stop cannot dispatch or consume another continuation');
run('native-handoff', 'UserPromptSubmit', { prompt: '现在进展如何？', turn_id: 'direct-status' });
const statusGeneration = (await state('native-handoff')).userGeneration;
assert.equal(run('native-handoff', 'PreToolUse', nativePayload).hookSpecificOutput, undefined, 'old Goal turn cannot bypass a status-message generation even when its outcome digest is retained');
await fs.writeFile(nativeFile, nativeRows('native-handoff', 'native-aligned', [nativeRequest, '现在进展如何？']).map(JSON.stringify).join('\n') + '\n');
assert.match(run('native-handoff', 'PreToolUse', { ...nativePayload, turn_id: 'native-aligned' }).hookSpecificOutput.additionalContext, /Execute its next safe step/);
assert.equal((await state('native-handoff')).userGeneration, statusGeneration, 'native observation never manufactures user authority');
run('native-handoff', 'UserPromptSubmit', { prompt: '停止，先只分析，不修改。', turn_id: 'direct-pause' });
await fs.writeFile(nativeFile, nativeRows('native-handoff', 'native-old', [nativeRequest]).map(JSON.stringify).join('\n') + '\n');
assert.equal(run('native-handoff', 'PreToolUse', { ...nativePayload, turn_id: 'native-old' }).hookSpecificOutput, undefined);
assert.equal((await state('native-handoff')).status, 'superseded-user-message', 'stale Goal scheduling cannot revive a direct user pause');
const explicitTerminal = '继续推进，直至所有都准备好，中途无需总是停下来';
const explicitTerminalContext = start('explicit-terminal', explicitTerminal).hookSpecificOutput.additionalContext;
assert.match(explicitTerminalContext, /original requested outcome/, 'an explicit terminal request keeps the quiet advisory backstop');
assert.doesNotMatch(explicitTerminalContext, /devrules-workflow-liveness|devrules-progress|devrules-workflow-wait|<!--/,
  'an ordinary terminal request must not expose protocol receipts');
assert.equal((await state('explicit-terminal')).stopPolicy, 'outcome-advisory', 'terminal wording alone is not native Goal intent');
// Oracle: ordinary replies cannot authorize another turn or receipt work.
// Explicit /goal scenarios above and below retain their strict acceptance gate.
for (const [i, text] of [
  '请求的工作尚未完成，下一步还需要核验剩余项目。',
  '诊断已完成。原来的问题尚未修复。',
  '日志里写着：work is incomplete。本次排查已完成。',
  '问题已经修复。过去版本尚未完成验证。',
  '下一步有两个修复方案。请选择方案 A 或 B。',
].entries()) {
  const id = `ordinary-reply-${i}`;
  start(id, '修复解析器并验证结果');
  assert.equal(stop(id, text).decision, undefined, 'ordinary Stop never infers new work from reply text');
  assert.equal((await state(id)).status, 'released-unverified', 'ending a reply does not certify acceptance');
}
const actionTranscript = path.join(temp, 'action-recovery.jsonl');
const actionRow = (type, value) => JSON.stringify({ type, payload: value }) + '\n';
await fs.writeFile(actionTranscript, actionRow('session_meta', { id: 'action-recovery', cwd: repo }));
await fs.appendFile(actionTranscript, actionRow('response_item', { type: 'function_call', name: 'exec_command', call_id: 'action-1', arguments: '{"cmd":"node parser-selftest.mjs"}' }));
const observedPayload = { session_id: 'action-recovery', transcript_path: actionTranscript };
const observed = await observeCodexContinuationAction(observedPayload, repo);
assert.equal((await observeCodexContinuationAction(observedPayload, repo, observed.checkpoint)).status, 'none', 'pre-reminder tools cannot count as new actions');
await fs.appendFile(actionTranscript, actionRow('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'function_call exec_command 已执行' }] }));
assert.equal((await observeCodexContinuationAction(observedPayload, repo, observed.checkpoint)).status, 'none', 'tool names in prose do not count as a tool invocation');
assert.equal((await observeCodexContinuationAction({ ...observedPayload, session_id: 'different-session' }, repo, observed.checkpoint)).status, 'unknown');
assert.equal((await observeCodexContinuationAction(observedPayload, path.join(repo, 'other-root'), observed.checkpoint)).status, 'unknown');
await fs.appendFile(actionTranscript, '{malformed}\n');
assert.equal((await observeCodexContinuationAction(observedPayload, repo, observed.checkpoint)).status, 'unknown', 'malformed evidence is not proof of no action');
const linkTranscript = path.join(temp, 'transcript-link.jsonl');
await fs.symlink(actionTranscript, linkTranscript);
assert.equal((await observeCodexContinuationAction({ ...observedPayload, transcript_path: linkTranscript }, repo)).status, 'unknown');
assert.equal((await observeCodexContinuationAction({ ...observedPayload, transcript_path: path.join(temp, 'missing.jsonl') }, repo)).status, 'unknown');
assert.equal(validHostActionCheckpoint({ ...observed.checkpoint, prompt: 'must-not-persist' }), false, 'checkpoint validation rejects raw-text fields');
const boundedTranscript = path.join(temp, 'bounded-observation.jsonl');
await fs.writeFile(boundedTranscript, actionRow('session_meta', { id: 'bounded-observation', cwd: repo }));
const boundedPayload = { session_id: 'bounded-observation', transcript_path: boundedTranscript };
const bounded = await observeCodexContinuationAction(boundedPayload, repo);
await fs.appendFile(boundedTranscript, actionRow('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'x'.repeat(2 * 1024 * 1024) }] }));
assert.equal((await observeCodexContinuationAction(boundedPayload, repo, bounded.checkpoint)).status, 'unknown', 'a skipped large window cannot prove no action');
await fs.truncate(boundedTranscript, 1);
assert.equal((await observeCodexContinuationAction(boundedPayload, repo, bounded.checkpoint)).status, 'unknown', 'truncated or partial evidence cannot prove no action');
start('advisory-realign', '修复解析器并验证结果');
const realignTranscript = path.join(temp, 'advisory-realign.jsonl');
await fs.writeFile(realignTranscript, actionRow('session_meta', { id: 'advisory-realign', cwd: repo }));
stop('advisory-realign', '解析器尚未修复。', { transcript_path: realignTranscript });
assert.equal((await state('advisory-realign')).hostActionCheckpoint, undefined, 'ordinary Stop needs no action checkpoint');
const advisoryDigest = (await state('advisory-realign')).requestDigest;
const beforeFeedback = await loadDirectiveLedgerFile(repo, 'advisory-realign', { homeDir: home });
run('advisory-realign', 'UserPromptSubmit', { prompt: ADVISORY_CONTINUATION_MESSAGE, turn_id: 'recovered-host-turn' });
assert.equal((await state('advisory-realign')).requestDigest, advisoryDigest);
assert.equal((await state('advisory-realign')).userGeneration, 1, 'feedback must not become a new direct-user generation');
assert.equal((await loadDirectiveLedgerFile(repo, 'advisory-realign', { homeDir: home })).entries.length, beforeFeedback.entries.length,
  'the outer adapter must not record a synthetic reminder as a new human instruction');
run('advisory-realign', 'UserPromptSubmit', { prompt: '继续', turn_id: 'actual-user-resume' });
assert.equal((await state('advisory-realign')).hostActionCheckpoint, null, 'a real user message clears the old observation checkpoint');
run('advisory-realign', 'UserPromptSubmit', { prompt: '停止，先只分析，不要修改。', turn_id: 'actual-user-stop' });
assert.equal(stop('advisory-realign', '收到。', { transcript_path: realignTranscript, turn_id: 'actual-user-stop' }).decision, undefined, 'a user stop outranks pending recovery');
start('bookkeeping-only', '只诊断报错原因，不修改代码。');
assert.equal(stop('bookkeeping-only', '已完成诊断。').decision, undefined, 'missing workflow receipts never block a final reply');
start('false-completion');
assert.equal(stop('false-completion', '<devrules-workflow-complete evidence-refs="test:phase-only" />').decision, undefined, 'an invalid completion claim remains quiet');
assert.equal((await state('false-completion')).status, 'active', 'a completion label cannot close remaining criteria');
start('pause');
const pending = stop('pause', 'Phase A is complete.');
run('pause', 'UserPromptSubmit', { prompt: '停止，先只分析，不要修改。', turn_id: 'pause-new-turn' });
assert.equal(stop('pause', 'stale work').decision, undefined);
assert.equal(run('pause', 'UserPromptSubmit', { prompt: pending.reason }).decision, undefined);
assert.notEqual((await state('pause')).status, 'active', 'plain hook feedback cannot revive a superseded task');
start('interrupt');
stop('interrupt', 'first phase');
run('interrupt', 'Interrupt');
assert.equal(stop('interrupt', 'old final', { stop_hook_active: true }).decision, undefined);
assert.equal((await state('interrupt')).status, 'superseded-user-message');
run('interrupt', 'UserPromptSubmit', { prompt: '继续R58', turn_id: 'resume-turn' });
assert.equal((await state('interrupt')).status, 'active');
assert.equal((await state('interrupt')).progress.continuationCount, 1);
assert.equal(stop('interrupt', progress('resumed', 'fresh-after-resume'), { turn_id: 'resume-turn' }).decision, undefined);
run('interrupt', 'Interrupt');
run('interrupt', 'UserPromptSubmit', { prompt: '/goal resume', turn_id: 'native-resume-turn' });
assert.equal((await state('interrupt')).status, 'active');
start('realign');
stop('realign', progress('a', 'real-a'));
const originalDigest = (await state('realign')).requestDigest;
run('realign', 'UserPromptSubmit', { prompt: '现在进展如何？', turn_id: 'realign-new' });
assert.equal((await state('realign')).userGeneration, 2);
assert.equal((await state('realign')).requestDigest, originalDigest, 'a status question must not replace the original outcome anchor');
assert.equal((await state('realign')).progress.continuationCount, 1);
assert.equal(stop('realign', 'old turn').decision, undefined, 'old Stop cannot act on new generation');
assert.equal(stop('realign', progress('b', 'real-b'), { turn_id: 'realign-new' }).decision, undefined);
// Plan amendments preserve the causal budget but invalidate old acceptance.
start('amend');
stop('amend', progress('a', 'old-proof', 'verification'));
run('amend', 'UserPromptSubmit', { prompt: '修改验收：还要支持新的数据格式。', turn_id: 'amended-turn' });
assert.deepEqual((await state('amend')).remainingCriterionIds, ['requested-outcome', 'verification']);
assert.equal((await state('amend')).progress.continuationCount, 1);
assert.equal((await state('amend')).progress.fingerprint, '');
const staleNative = run('amend', 'UserPromptSubmit', { prompt: '<codex_internal_context source="goal">old goal scope</codex_internal_context>', turn_id: 'stale-native-scheduled-turn' });
assert.doesNotMatch(staleNative.hookSpecificOutput?.additionalContext || '', /devrules-workflow-liveness/, 'unticketed native scheduling cannot bypass direct-user realignment');
assert.notEqual(staleNative.continue, false, 'an unbound overlay omits its context instead of stopping the host Goal turn');
const beforeCompact = await state('amend');
assert.match(run('amend', 'SessionStart', { source: 'compact' }).hookSpecificOutput.additionalContext, /devrules-workflow-liveness/);
assert.deepEqual(await state('amend'), beforeCompact, 'context recovery must not reset state or create work');
start('wait');
const bound = await state('wait');
const wait = `<devrules-workflow-wait kind="external" reason-id="service-unavailable" criterion-id="requested-outcome" action-id="execute-next-bounded-tranche" owner-id="service" resume-id="service-restored" authority-class="external-state" session-ref="${bound.sessionRef}" request-digest="${bound.requestDigest}" generation="${bound.userGeneration}" independent-work="exhausted" evidence-refs="host:service-error" alternatives-refs="receipt:no-fallback" preparation-refs="test:unaffected-complete" />`;
assert.equal(stop('wait', wait).decision, undefined);
assert.equal((await state('wait')).status, 'awaiting-external');
assert.equal(run('wait', 'UserPromptSubmit', { prompt: '<codex_internal_context source="goal">continue</codex_internal_context>' }).continue, false);
start('replay');
const used = stop('replay', 'first checkpoint');
assert.equal(run('replay', 'UserPromptSubmit', { prompt: used.reason }).decision, undefined, 'plain Stop feedback cannot be replayed as a second turn');
start('malformed');
assert.equal(stop('malformed', '<devrules-progress phase-id="x" remaining-ids="invented" evidence-refs="test:x" next-action-id="x" />').decision, undefined);
start('fuse');
assert.equal(stop('fuse', 'unchanged first').decision, undefined);
assert.equal(stop('fuse', 'unchanged second', { stop_hook_active: true }).decision, undefined);
assert.equal(stop('fuse', 'unchanged third', { stop_hook_active: true }).decision, undefined);
assert.equal((await state('fuse')).status, 'active', 'private counters cannot pause a host-owned Goal');
assert.equal((await state('fuse')).progress.noProgressTurns, 3);
assert.notEqual(run('fuse', 'UserPromptSubmit', { prompt: '<codex_internal_context source="goal">continue</codex_internal_context>' }).continue, false);
run('fuse', 'UserPromptSubmit', { prompt: '继续', turn_id: 'fuse-resume' });
assert.equal((await state('fuse')).status, 'active');
assert.equal((await state('fuse')).progress.noProgressTurns, 3, 'a direct continuation preserves native stagnation observations');
assert.equal(stop('fuse', 'resumed first', { turn_id: 'fuse-resume' }).decision, undefined, 'the first resumed turn is not spent by an old fuse count');
start('progressing');
for (let i = 0; i < 15; i++) {
  const result = stop('progressing', progress(`phase-${i}`, `proof-${i}`), { stop_hook_active: i > 0 });
  assert.equal(result.decision, undefined, 'verified new progress must not hit an arbitrary continuation ceiling');
}
assert.equal((await state('progressing')).status, 'active');
start('late-acceptance');
for (let i = 0; i < 4; i++) stop('late-acceptance', `unchanged native observation ${i}`);
assert.equal((await state('late-acceptance')).status, 'active');
stop('late-acceptance', `${progress('verified', 'actual-check', '-')}<devrules-workflow-complete evidence-refs="test:actual-check" />`);
assert.equal((await state('late-acceptance')).status, 'completed', 'stagnation observation cannot discard later valid whole-outcome acceptance');
start('concurrent');
// Actual concurrent stdin delivery uses child pipes, not a second synthetic prompt.
const { spawn } = await import('node:child_process');
const race = () => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [entry], { env }); let out = '';
  child.stdout.on('data', (value) => { out += value; }); child.on('error', reject);
  child.on('exit', (code) => code === 0 ? resolve(JSON.parse(out)) : reject(new Error(`exit ${code}`)));
  child.stdin.end(JSON.stringify(payload('concurrent', 'Stop', { last_assistant_message: 'one delivery' })));
});
const raced = await Promise.all([race(), race()]);
assert.equal(raced.filter((item) => item.decision === 'block').length, 0);
assert.equal((await state('concurrent')).progress.continuationCount, 1);
assert.equal(run('unactivated', 'Stop', { last_assistant_message: 'phase label alone' }).decision, undefined);
assert.equal(start('ordinary', 'Review only; do not change anything.').hookSpecificOutput?.additionalContext?.includes('devrules-workflow-liveness') || false, false);
assert.equal(await state('ordinary'), null);
const boundedContext = start('bounded', '修复这个小错误').hookSpecificOutput?.additionalContext || '';
assert.doesNotMatch(boundedContext, /devrules-workflow-liveness/, 'ordinary bounded work must not acquire a continuation overlay');
assert.match(boundedContext, /original requested outcome/, 'ordinary executable work receives an outcome-first reminder');
assert.match(boundedContext, /Repair task-owned blockers, verify the repair/);
assert.doesNotMatch(boundedContext, /route classifier suggests implementation|Before requesting authorization|current Codex task identity/);
assert.equal((await state('bounded')).stopPolicy, 'outcome-advisory');
assert.equal(stop('bounded', '错误尚未修复，下一步需要修改解析器。').decision, undefined, 'ordinary Stop leaves scope judgment with the Agent');
assert.equal(stop('bounded', '已修复解析器，并运行针对该输入的回归检查。', { stop_hook_active: true }).decision, undefined);
assert.equal((await state('bounded')).status, 'released-unverified', 'ordinary completion is not falsely marked proof-verified');
const worktreeFollowups = '因此你的担心有依据：目前至少这次 WorkRules、两个仍存在但无 PR 的分支，以及一个失效工作树留下的文档分支，需要在下次发布前逐项处置。';
start('worktree-disposition', '修复已发现的工作树未集成问题，并继续推进安全处置。');
assert.equal(stop('worktree-disposition', worktreeFollowups).decision, undefined,
  'a report cannot authorize an automatic extra turn');
assert.equal(stop('worktree-disposition', '当前范围内的核查、验证和集成准备已完成。未授权的远端写入保持未执行。', { stop_hook_active: true }).decision, undefined,
  'a continuation backstop must not grant remote-write authority');
start('worktree-readonly', '只核查现有工作树是否已纳入发布，不要修改、集成或推送。');
assert.equal(await state('worktree-readonly'), null, 'a read-only audit must not acquire an implementation task');
assert.equal(stop('worktree-readonly', worktreeFollowups).decision, undefined,
  'a follow-up recommendation from a read-only audit must not expand scope');
start('future-recommendation', '修复当前的小错误。');
assert.equal(stop('future-recommendation', '当前错误已修复并验证。建议未来逐项优化其他模块。').decision, undefined,
  'unrelated future recommendations must not keep a completed bounded task running');
const workspace = path.join(temp, 'workspace');
await fs.mkdir(workspace);
// A container may contain several repositories; its cwd is the task identity,
// not authority to select, register or operate any child repository.
for (const child of ['source-a', 'source-b']) execFileSync('git', ['init', '-q', path.join(workspace, child)]);
const containerContext = run('container-release', 'UserPromptSubmit', {
  cwd: workspace, prompt: '继续推进所有 PR，直至完成并统一发版。',
}).hookSpecificOutput?.additionalContext || '';
assert.match(containerContext, /original requested outcome/, 'non-Git workspace tasks retain the quiet advisory backstop');
assert.doesNotMatch(containerContext, /devrules-workflow-liveness|devrules-progress|devrules-workflow-wait|<!--/,
  'a long-horizon route must not expose protocol receipts');
assert.equal((await currentWorkflowLiveness({ repo: workspace, sessionKey: 'container-release', homeDir: home })).state.stopPolicy, 'outcome-advisory');
assert.equal(run('container-release', 'Stop', {
  cwd: workspace, last_assistant_message: '请求的结果尚未完成，还有几项合并条件需要处理。',
}).decision, undefined, 'ordinary workspace replies do not acquire an automatic continuation');
run('container-release', 'Interrupt', { cwd: workspace });
assert.equal(run('container-release', 'Stop', { cwd: workspace }).decision, undefined, 'container tasks retain interruption semantics');
run('container-readonly', 'UserPromptSubmit', { cwd: workspace, prompt: '只核查这些仓库，给出报告，不修改文件。' });
assert.equal((await currentWorkflowLiveness({ repo: workspace, sessionKey: 'container-readonly', homeDir: home })).state, null);
assert.equal(run('container-readonly', 'Stop', { cwd: workspace, last_assistant_message: worktreeFollowups }).decision, undefined);
for (const child of ['source-a', 'source-b']) {
  assert.equal((await currentWorkflowLiveness({ repo: path.join(workspace, child), sessionKey: 'container-release', homeDir: home })).state, null,
    'continuation must not guess a child repository identity');
}
// The no-progress fuse belongs to strict native Goal contracts; ordinary
// terminal wording now stays on the quiet advisory backstop.
run('container-fuse', 'UserPromptSubmit', { cwd: workspace, prompt: '/goal 推进所有 PR，直至完成并统一发版。' });
assert.equal(run('container-fuse', 'Stop', { cwd: workspace, last_assistant_message: 'unchanged first' }).decision, undefined);
assert.equal(run('container-fuse', 'Stop', { cwd: workspace, last_assistant_message: 'unchanged second', stop_hook_active: true }).decision, undefined);
const containerFuse = run('container-fuse', 'Stop', { cwd: workspace, last_assistant_message: 'unchanged third', stop_hook_active: true });
assert.equal(containerFuse.decision, undefined);
assert.equal(containerFuse.systemMessage, undefined);
const containerState = (await currentWorkflowLiveness({ repo: workspace, sessionKey: 'container-fuse', homeDir: home })).state;
assert.equal(containerState.status, 'active', 'native scheduling owns its budget');
assert.equal(containerState.progress.noProgressTurns, 3, 'quiet output preserves private stagnation observations');
assert.equal(run('unsafe-directory', 'Stop', { cwd: path.parse(workspace).root, last_assistant_message: worktreeFollowups }).decision, undefined,
  'filesystem root is not a bounded task directory');
assert.equal(resolveCodexLivenessRoot({}, null), null, 'missing host cwd is not guessed from the hook process');
assert.equal(resolveCodexLivenessRoot({ cwd: 'relative' }, null), null);
assert.equal(resolveCodexLivenessRoot({ cwd: entry }, null), null, 'a file is not a task directory');
const branchContext = start('branch-request', '你自己去仔细研究这个网站，然后针对它做这种特制的分支工作流，具体怎么交易怎么监控').hookSpecificOutput?.additionalContext || '';
assert.match(branchContext, /original requested outcome/, 'a research-plus-delivery request must not be treated as analysis only');
assert.equal((await state('branch-request')).stopPolicy, 'outcome-advisory');
assert.equal(stop('branch-request', '交易与监控工作流尚未完成；目前只有调研笔记。').decision, undefined);
const fomoOriginal = '你看下我在内置浏览器打开的 fomo.family 这个项目；先做下深度研究，我现在想法是这样：就是一方面我会充一点钱，对吧？我们调我们之前做meme币的这些工作流。当然那些工作流也是不完善的，你可以在过程中逐渐的迭代去完善。然后我们有个目标，就是我可能会充100美金进来，我的目标是挣到1万美金，那你就要 思考就如何去挣，对吧？整个过程就是自主发挥了。另外一点呢，就是我希望。因为它这个本身还有一个叫创作者激励，就是你每买一个代币啊，你要去发一些内容啊，就说为什么买，怎么看好，有什么故事等等。那别人给你的这些帖子点赞那你就能获得资金。这这两个途径我希望你好好重视一下，然后，因为我们本 本身 trade rules 是有这个咪咪币交换的相关的工作流嘛，所以本质上这个是一个类似于分支的形式，因为它是专门针对于 FOMO ，你自己去先去把这个工具网站去仔细的去研究一遍，研究一遍，然后去 针对他在做这种特制的这种分支的工作流，对吧？就具体怎么去交易啊，怎么监控啊等等等等。就我希望你能够仔细的去思考一下。';
assert.match(start('fomo-original', fomoOriginal).hookSpecificOutput?.additionalContext || '', /original requested outcome/);
assert.equal((await state('fomo-original')).stopPolicy, 'outcome-advisory');
assert.equal(stop('fomo-original', '研究笔记已写好。正向选币与入场策略、持续监控，以及真实奖励对账尚未完成。').decision, undefined);
assert.equal(start('analysis-contrast', '请只分析这个网站的交易机制，不要修改任何文件。').hookSpecificOutput?.additionalContext?.includes('original requested outcome') || false, false);
assert.equal(await state('analysis-contrast'), null);
start('new-task', '修复第一个解析器错误');
run('new-task', 'UserPromptSubmit', { prompt: '实现另一个独立的模块', turn_id: 'new-task-turn' });
assert.equal((await state('new-task')).progress.continuationCount, 0, 'an unrelated executable request must replace the previous task');
assert.equal((await state('new-task')).userGeneration, 2);
assert.equal(start('quoted', '修复 create_goal 命令解析器，示例为“请自行设立目标和验收标准”。').hookSpecificOutput?.additionalContext?.includes('devrules-workflow-liveness') || false, false);
// Inside a strict initiative a side question is answered once and keeps the
// contract; a later Stop resumes the initiative instead of ending it.
start('side-question');
stop('side-question', progress('a', 'side-a'));
const sideDigest = (await state('side-question')).requestDigest;
run('side-question', 'UserPromptSubmit', { prompt: '我没懂你阻塞在哪里啊？怎么莫名其妙的就阻塞了？', turn_id: 'side-question-turn' });
assert.equal((await state('side-question')).status, 'active', 'a side question must not cancel the standing initiative');
assert.equal((await state('side-question')).requestDigest, sideDigest);
assert.equal(stop('side-question', '阻塞原因是缓存租约，已解释。', { turn_id: 'side-question-turn' }).decision, undefined);
run('side-question', 'UserPromptSubmit', { prompt: '先分析这个问题，不要实施。', turn_id: 'limit-turn' });
assert.notEqual((await state('side-question')).requestDigest, sideDigest, 'a no-implement limit replaces the initiative scope instead of being a side question');
// Host Goal turns: compaction guidance and the stale-annotation Stop backstop.
const goalTranscript = path.join(temp, 'goal-turn.jsonl');
const userRow = (text) => JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } });
await fs.writeFile(goalTranscript, [JSON.stringify({ type: 'session_meta', payload: { id: 'goal-turn', cwd: repo } }),
  userRow('# Response annotations:\n<response-annotations>[]</response-annotations>'),
  userRow('<codex_internal_context source="goal">Continue working toward the active thread goal.</codex_internal_context>'), ''].join('\n'));
assert.match(run('goal-turn', 'SessionStart', { source: 'compact', transcript_path: goalTranscript }).hookSpecificOutput.additionalContext,
  /started by the host Goal continuation[\s\S]*empty ready queue/);
assert.doesNotMatch(run('goal-turn', 'SessionStart', { source: 'startup', transcript_path: goalTranscript }).hookSpecificOutput.additionalContext, /host Goal continuation/);
const replay = run('goal-turn', 'Stop', { transcript_path: goalTranscript, last_assistant_message: '你说得对，我之前误套了规则。:codex-annotation{index="1"}' });
assert.equal(replay.decision, undefined, 'an old annotation must never emit Stop feedback');
assert.equal(replay.reason, undefined, 'stale annotation feedback must not create a visible synthetic user prompt');
assert.equal(run('goal-turn', 'Stop', { transcript_path: goalTranscript, stop_hook_active: true, last_assistant_message: ':codex-annotation{index="1"}' }).decision, undefined, 'the backstop fires once');
// Directive ledger: a direct message is recorded, answered at its Stop, and
// shown as handled after compaction; closure receipts close follow-up work.
const annotationText = '# Response annotations:\n<response-annotations>[{"annotation":"这种情况你应该自动处理"}]</response-annotations>\n## My request:\n';
run('ledger', 'UserPromptSubmit', { prompt: annotationText, turn_id: 'ledger-turn-1' });
run('ledger', 'Stop', { turn_id: 'ledger-turn-1', last_assistant_message: '已自动恢复租约，规则修复还在进行。:codex-annotation{index="1"}' });
const ledgerTranscript = path.join(temp, 'ledger.jsonl');
const retained = { type: 'message', role: 'user', content: [{ type: 'input_text', text: annotationText }], internal_chat_message_metadata_passthrough: { turn_id: 'ledger-turn-1' } };
await fs.writeFile(ledgerTranscript, [JSON.stringify({ type: 'session_meta', payload: { id: 'ledger', cwd: repo } }),
  JSON.stringify({ type: 'compacted', payload: { message: '', replacement_history: [retained] } }),
  userRow('<codex_internal_context source="goal">Continue working toward the active thread goal.</codex_internal_context>'), ''].join('\n'));
const ledgerContext = run('ledger', 'SessionStart', { source: 'compact', transcript_path: ledgerTranscript }).hookSpecificOutput.additionalContext;
assert.match(ledgerContext, /User message ledger[\s\S]*annotation: “这种情况你应该自动处理”[\s\S]*already answered/, 'the compacted annotation is shown as already answered');
run('ledger', 'UserPromptSubmit', { prompt: '继续', turn_id: 'ledger-turn-2' });
run('ledger', 'Stop', { turn_id: 'ledger-turn-2', last_assistant_message: '规则也已修复并验证。' });
const laterView = run('ledger', 'SessionStart', { source: 'compact', transcript_path: ledgerTranscript }).hookSpecificOutput.additionalContext;
assert.match(laterView, /annotation: “这种情况你应该自动处理”\): already answered/, 'an answered annotation stays answered and never reopens');
assert.doesNotMatch(laterView, /devrules-directive-closed|<!--/, 'the ledger asks the Agent for no visible marker');
const ledgerRoot = path.join(home, '.local/share/devrules/user-directives-v1');
for (const directory of await fs.readdir(ledgerRoot)) for (const file of await fs.readdir(path.join(ledgerRoot, directory))) {
  assert.doesNotMatch(await fs.readFile(path.join(ledgerRoot, directory, file), 'utf8'), /自动处理|规则也已修复|Response annotations/, 'the ledger stores no message text');
}
// Private receipt channel: Codex shows replies, HTML comments and Stop
// feedback, so a native Goal contract completes from a plain reply plus
// receipts recorded through the CLI.
const privateContext = start('private-receipts').hookSpecificOutput.additionalContext;
assert.match(privateContext, /devrules workflow receipt --repo .* --session [a-f0-9]{24}/);
assert.doesNotMatch(privateContext, /inside (?:one )?(?:an )?HTML comment/i, 'no instruction may ask for a visible HTML comment');
const privateState = await state('private-receipts');
const receiptCli = (text, session = privateState.sessionRef) => execFileSync(process.execPath, [path.join(root, 'scripts', 'devrules.mjs'),
  'workflow', 'receipt', '--repo', repo, '--session', session, '--text', text, '--apply', '--json'], { env, encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
assert.throws(() => receiptCli('<script>alert(1)</script>'), /exactly one/, 'only devrules receipt tags are accepted');
assert.throws(() => receiptCli('<devrules-workflow-complete evidence-refs="test:x" />', 'f'.repeat(24)), /no active workflow contract/);
receiptCli(progress('done', 'all-passed', '-'));
receiptCli('<devrules-workflow-complete evidence-refs="test:all-passed" />');
const plainStop = stop('private-receipts', '全部阶段已完成并通过验收。');
assert.equal(plainStop.decision, undefined, 'a plain reply with private receipts completes without visible tags');
assert.equal((await state('private-receipts')).status, 'completed');
start('stale-receipts');
const staleRef = (await state('stale-receipts')).sessionRef;
receiptCli('<devrules-workflow-complete evidence-refs="test:old" />', staleRef);
run('stale-receipts', 'UserPromptSubmit', { prompt: '修改验收：还要支持导出。', turn_id: 'stale-receipts-new' });
assert.equal(stop('stale-receipts', '已完成。', { turn_id: 'stale-receipts-new' }).decision, undefined, 'a receipt from an older generation is dropped quietly');
assert.equal((await state('stale-receipts')).status, 'active');
const persisted = await fs.readFile(path.join(home, '.local/share/devrules/workflow-liveness-v2', (await fs.readdir(path.join(home, '.local/share/devrules/workflow-liveness-v2')))[0], (await fs.readdir(path.join(home, '.local/share/devrules/workflow-liveness-v2', (await fs.readdir(path.join(home, '.local/share/devrules/workflow-liveness-v2')))[0]))).find((file) => file.endsWith('.json'))), 'utf8');
assert.doesNotMatch(persisted, /phase A and phase B|last_assistant_message|session_id|turn_id/);
await fs.rm(temp, { recursive: true, force: true });
console.log('codex-workflow-liveness-hook-selftest: PASS (projected hooks, phases, terminal, preemption, interrupt, stale/duplicate/concurrent events, fuses, metadata privacy)');
