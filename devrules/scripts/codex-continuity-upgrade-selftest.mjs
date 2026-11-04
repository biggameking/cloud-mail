#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-upgrade-'));
const repo = path.join(temp, 'repo'); const home = path.join(temp, 'home'); const hooks = path.join(temp, 'hooks');
await fs.mkdir(path.join(repo, 'docs'), { recursive: true }); await fs.mkdir(hooks);
process.env.HOME = home; process.env.USERPROFILE = home;
const projection = buildHostProjection(await compileModuleCatalog(root), { host: 'codex', channel: 'global-hooks' });
assert.equal(projection.status, 'pass');
for (const file of projection.files) {
  const target = path.join(hooks, file.target); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, file.content);
}
const { codexLivenessStop, codexLivenessPrompt, interruptCodexLiveness } = await import(pathToFileURL(path.join(hooks, 'codex-workflow-liveness.mjs')));
const { currentWorkflowLiveness } = await import(pathToFileURL(path.join(hooks, 'workflow-liveness-core.mjs')));
const { recoverCodexContinuity, codexCurrentTurnTrigger, codexStaleAnnotationReply, RECOVERY_TAIL_BYTES } = await import(pathToFileURL(path.join(hooks, 'codex-continuity-recovery.mjs')));
const { codexGoalCompactionContext } = await import(pathToFileURL(path.join(hooks, 'codex-native-goal-context.mjs')));
const { inspectCodexPlan } = await import(pathToFileURL(path.join(hooks, 'codex-plan-binding.mjs')));
const authority = 'Canonical owners: plan `docs/work-items.json`; progress `docs/state.json`.\n';
await fs.writeFile(path.join(repo, 'docs/source-of-truth-registry.md'), authority);
const plan = { baselineId: 'fixture-v1', items: Array.from({ length: 205 }, (_, i) => ({ id: `work-${i+1}`, dependencies: i ? [`work-${i}`] : [], acceptance: ['verified evidence'] })) };
await fs.writeFile(path.join(repo, 'docs/work-items.json'), JSON.stringify(plan));
const writeProgress = async (count, gate = 'passed') => fs.writeFile(path.join(repo, 'docs/state.json'), JSON.stringify({ baselineId: plan.baselineId,
  itemStates: Object.fromEntries(plan.items.map((item, i) => [item.id, { status: i < count ? 'verified' : 'pending', evidenceRefs: i < count ? ['docs/evidence.md'] : [] }])), gateStates: { release: { status: gate } } }));
await fs.writeFile(path.join(repo, 'docs/evidence.md'), 'Verified fixture acceptance.');
const whole = '/goal Implement the whole finite project plan across multiple phases and verify every phase. Automatically proceed through the entire plan.';
const transcript = async (session, messages, { turn = `${session}-turn`, padding = false } = {}) => {
  const file = path.join(temp, `${session}.jsonl`);
  const rows = [{ type: 'session_meta', payload: { id: session, cwd: repo } },
    { type: 'turn_context', payload: { turn_id: turn, cwd: repo } },
    ...messages.map((text) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }))];
  if (padding) rows.splice(3, 0, { type: 'response_item', payload: { type: 'function_call_output', output: 'x'.repeat(9 * 1024 * 1024) } });
  await fs.writeFile(file, rows.map((row) => JSON.stringify(row)).join('\n')+'\n');
  return { session_id: session, turn_id: turn, transcript_path: file, cwd: repo };
};
const state = async (id) => (await currentWorkflowLiveness({ repo, sessionKey: id, homeDir: home })).state;
const receipt = (phase, terminal = false) => `<devrules-progress phase-id="r${phase}" remaining-ids="${terminal ? '-' : 'requested-outcome,verification'}" evidence-refs="artifact:docs/evidence.md" next-action-id="native-ready-item" />${terminal ? '<devrules-workflow-complete evidence-refs="artifact:docs/evidence.md" />' : ''}`;
await writeProgress(58);
let legacy = await transcript('legacy', [whole, '继续R58'], { padding: true });
assert.equal(await state('legacy'), null);
let result = await codexLivenessStop({ ...legacy, last_assistant_message: 'R58 completed. Next Goal is active.' }, repo);
assert.equal(result.state, 'PENDING_NATIVE_CONTINUATION'); assert.equal(result.followupMessage, '');
assert.equal((await state('legacy')).crossPhase, true);
assert.equal((await state('legacy')).codexPlan.creditedItemRefs.length, 58);
for (let phase = 59; phase <= 205; phase++) {
  await writeProgress(phase);
  legacy = await transcript('legacy', [whole, '继续R58', '<codex_internal_context source="goal">Continue goal</codex_internal_context>'], { turn: `native-${phase}` });
  result = await codexLivenessStop({ ...legacy, stop_hook_active: true, last_assistant_message: phase < 200 ? `Phase ${phase} accepted in the native state; next phase is ready.` : receipt(phase, phase === 205) }, repo);
  assert.equal(result.state, phase === 205 ? 'COMPLETE' : 'PENDING_NATIVE_CONTINUATION', `phase ${phase}`);
}
assert.equal((await state('legacy')).status, 'completed');
assert.ok((await state('legacy')).progress.continuationCount > 140);
assert.deepEqual((await fs.readdir(path.join(repo, 'docs'))).sort(), ['evidence.md', 'source-of-truth-registry.md', 'state.json', 'work-items.json'], 'no parallel product plan');
for (const [id, messages] of [
  ['paused', [whole, '停止，先只分析，不要修改。']], ['analysis', [whole, '先分析这个问题，不要实施。']], ['resume-analysis', [whole, '继续，先只分析不要实施。']],
  ['ordinary', ['项目已有完整规划，请告诉我进度。']], ['synthetic', ['<codex_internal_context source="goal">Continue whole project</codex_internal_context>']],
  ['limited', [whole, '<codex_internal_context source="goal">budget_limited. Do not start new substantive work.</codex_internal_context>', '<codex_internal_context source="goal">Continue goal</codex_internal_context>']],
  ['delivery', ['<codex_task_communication>/goal Implement whole project</codex_task_communication>']],
]) {
  const payload = await transcript(id, messages);
  assert.equal((await codexLivenessStop({ ...payload, last_assistant_message: 'old final' }, repo)).allowStop, true, id);
  assert.equal(await state(id), null, id);
}
const mismatched = await transcript('identity', [whole]);
assert.equal((await recoverCodexContinuity({ ...mismatched, session_id: 'other' }, repo)).eligible, false);
assert.equal((await recoverCodexContinuity({ ...mismatched, turn_id: 'stale' }, repo)).eligible, false);
const resumed = await transcript('resumed', [whole, '停止', '现在回到原任务，继续推进']);
assert.equal((await recoverCodexContinuity(resumed, repo)).eligible, true);
const explicitTerminal = '继续推进，直至所有都准备好，中途无需总是停下来';
const terminalResume = await transcript('terminal-resume', [explicitTerminal, '继续推进']);
assert.equal((await recoverCodexContinuity(terminalResume, repo)).eligible, true, 'an older explicitly terminal task may resume after the hook upgrade');
assert.equal((await recoverCodexContinuity(terminalResume, repo)).crossPhase, false, 'terminal intent alone must not invent a canonical cross-phase plan');
const terminalReview = await transcript('terminal-review', [explicitTerminal, '先分析这个问题，不要实施。']);
assert.equal((await recoverCodexContinuity(terminalReview, repo)).eligible, false, 'a later read-only direction supersedes continuation');
await writeProgress(58);
const gate = await transcript('gate', [whole, '继续']);
assert.equal((await codexLivenessStop({ ...gate, last_assistant_message: receipt(58, true) }, repo)).state, 'PENDING_NATIVE_CONTINUATION', 'phase completion cannot close whole native plan');
await writeProgress(205, 'pending');
assert.equal((await codexLivenessStop({ ...gate, last_assistant_message: receipt(205, true) }, repo)).state, 'PENDING_NATIVE_CONTINUATION', 'pending gate is not terminal');
await interruptCodexLiveness(gate, repo);
assert.equal((await codexLivenessStop({ ...gate, last_assistant_message: 'another final' }, repo)).allowStop, true, 'upgrade recovery must not revive interrupted state');
const stalled = await transcript('stalled', [whole]); await writeProgress(58);
for (let i = 0; i < 4; i++) await codexLivenessStop({ ...stalled, last_assistant_message: receipt(i) }, repo);
assert.equal((await state('stalled')).status, 'active', 'native scheduling owns its continuation budget');
assert.ok((await state('stalled')).progress.noProgressTurns >= 3, 'phase renaming is no canonical progress');
const syntheticTurn = await transcript('synthetic-turn', [whole]);
await codexLivenessStop({ ...syntheticTurn, last_assistant_message: 'checkpoint' }, repo);
const nextTurn = await transcript('synthetic-turn', [whole, '<codex_internal_context source="goal">Continue goal</codex_internal_context>'], { turn: 'new-host-turn' });
assert.equal((await codexLivenessPrompt({ ...nextTurn, prompt: '<codex_internal_context source="goal">Continue goal</codex_internal_context>' }, repo)).rejected, undefined, 'verified same user generation survives host turn change');
const firstNativeTurn = await transcript('first-native-turn', [whole, '<codex_internal_context source="goal">Continue goal</codex_internal_context>']);
assert.equal(await state('first-native-turn'), null);
assert.equal((await codexLivenessPrompt({ ...firstNativeTurn, prompt: '<codex_internal_context source="goal">Continue goal</codex_internal_context>' }, repo)).rejected, undefined, 'upgrade at native host continuation must recover original direct-user authority');
assert.equal((await state('first-native-turn')).crossPhase, true);
const limitedActive = await transcript('active-limit', [whole]);
await codexLivenessStop({ ...limitedActive, last_assistant_message: 'checkpoint' }, repo);
assert.equal((await codexLivenessPrompt({ ...limitedActive, prompt: '<codex_internal_context source="goal">budget_limited. Do not start new substantive work.</codex_internal_context>' }, repo)).rejected, true);
assert.equal((await codexLivenessStop({ ...limitedActive, last_assistant_message: 'budget checkpoint' }, repo)).allowStop, true);
const narrowed = await transcript('narrowed', [whole]);
await codexLivenessStop({ ...narrowed, last_assistant_message: 'checkpoint' }, repo);
await codexLivenessPrompt({ ...narrowed, turn_id: 'narrowed-user-turn', prompt: '仅完成当前阶段，后续暂时不做。' }, repo);
assert.equal((await state('narrowed')).crossPhase, false, 'new phase-only scope cannot keep the whole project open');
const before = await state('synthetic-turn');
await fs.writeFile(path.join(repo, 'docs/work-items.json'), JSON.stringify({ ...plan, revision: 2 }));
assert.equal((await inspectCodexPlan(repo, '', before.codexPlan)).reason, 'canonical-plan-changed');
const rebind = '<devrules-plan-source authority-ref="docs/source-of-truth-registry.md" plan-ref="docs/work-items.json" progress-ref="docs/state.json" />';
assert.equal((await inspectCodexPlan(repo, rebind, before.codexPlan)).reconciledChange, true);
await fs.writeFile(path.join(repo, 'docs/source-of-truth-registry.md'), 'Conflicting sources: `docs/work-items.json` `docs/second.json` `docs/state.json`.');
await fs.writeFile(path.join(repo, 'docs/second.json'), JSON.stringify(plan));
assert.equal((await inspectCodexPlan(repo, '')).status, 'reconciliation-required');
await fs.writeFile(path.join(repo, 'docs/source-of-truth-registry.md'), '');
assert.equal((await inspectCodexPlan(repo, rebind)).reason, 'unregistered-plan-owner');
const missing = await transcript('missing-plan', [whole, '继续']);
result = await codexLivenessStop({ ...missing, last_assistant_message: 'R58 complete' }, repo);
assert.equal(result.state, 'PENDING_NATIVE_CONTINUATION'); assert.equal(result.followupMessage, '');
const concurrent = await transcript('concurrent-adoption', [whole]);
const raced = await Promise.all([1, 2].map(() => codexLivenessStop({ ...concurrent, last_assistant_message: 'one checkpoint' }, repo)));
assert.equal(raced.filter((value) => value.state === 'PENDING_NATIVE_CONTINUATION').length, 1);
const stored = JSON.stringify(await state('legacy'));
assert.doesNotMatch(stored, /Automatically proceed|继续R58|session_id|turn_id|dependencies|acceptance/);
// Real multi-gigabyte Goal transcripts: identity from the head, authority from
// the last compaction inside the bounded tail, oversized rows skipped.
const userRow = (text) => ({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
const annotation = '# Response annotations:\n<response-annotations>[{"annotation":"这种情况你应该自动处理"}]</response-annotations>\n## My request:\n';
const goalPrompt = '<codex_internal_context source="goal">Continue working toward the active thread goal.</codex_internal_context>';
const longFile = path.join(temp, 'long.jsonl');
await fs.writeFile(longFile, `${JSON.stringify({ type: 'session_meta', payload: { id: 'long', cwd: repo } })}\n`);
const filler = `${JSON.stringify({ type: 'response_item', payload: { type: 'function_call_output', output: 'x'.repeat(4 * 1024 * 1024) } })}\n`;
for (let i = 0; i < Math.ceil(RECOVERY_TAIL_BYTES / (4 * 1024 * 1024)) + 2; i++) await fs.appendFile(longFile, filler);
const tailRows = [
  { type: 'compacted', payload: { message: '', replacement_history: [userRow(whole), userRow('<hook_prompt hook_run_id="stop:5">devrules completion check</hook_prompt>'),
    userRow('我没懂你阻塞在哪里啊？'), userRow(annotation)] } },
  { type: 'turn_context', payload: { turn_id: 'long-turn', cwd: repo } },
  { type: 'response_item', payload: userRow(goalPrompt) },
  { type: 'response_item', payload: { type: 'function_call_output', output: 'y'.repeat(3 * 1024 * 1024) } },
];
await fs.appendFile(longFile, tailRows.map((row) => `${JSON.stringify(row)}\n`).join(''));
const longPayload = { session_id: 'long', turn_id: 'long-turn', transcript_path: longFile, cwd: repo };
assert.ok((await fs.stat(longFile)).size > RECOVERY_TAIL_BYTES, 'fixture exceeds the tail window');
const longRecovered = await recoverCodexContinuity(longPayload, repo);
assert.equal(longRecovered.eligible, true, 'questions, annotations and hook feedback do not revoke a standing initiative');
assert.equal(longRecovered.crossPhase, true);
assert.equal(longRecovered.requestDigest, (await recoverCodexContinuity(longPayload, repo)).requestDigest);
assert.deepEqual(await codexCurrentTurnTrigger(longFile), { kind: 'goal', hostLimited: false });
assert.equal(codexStaleAnnotationReply({ kind: 'goal' }, '你说得对。:codex-annotation{index="1"}'), true, 'a Goal turn never carries annotations');
assert.equal(codexStaleAnnotationReply({ kind: 'direct', annotation: true }, 'ok :codex-annotation{index="1"}'), false);
assert.equal(codexStaleAnnotationReply({ kind: 'direct', annotation: false }, 'ok :codex-annotation{index="1"}'), true);
assert.equal(codexStaleAnnotationReply({ kind: 'goal' }, 'Implemented ST-02.'), false);
assert.match(codexGoalCompactionContext({ kind: 'goal' }), /already answered[\s\S]*not progress[\s\S]*empty ready queue[\s\S]*mark the Goal blocked and list those items/);
assert.equal(codexGoalCompactionContext({ kind: 'direct' }), '');
const noCompaction = path.join(temp, 'no-compaction.jsonl');
await fs.writeFile(noCompaction, `${JSON.stringify({ type: 'session_meta', payload: { id: 'nc', cwd: repo } })}\n${JSON.stringify({ type: 'response_item', payload: userRow(whole) })}\n`);
for (let i = 0; i < Math.ceil(RECOVERY_TAIL_BYTES / (4 * 1024 * 1024)) + 2; i++) await fs.appendFile(noCompaction, filler);
await fs.appendFile(noCompaction, `${JSON.stringify({ type: 'turn_context', payload: { turn_id: 'nc-turn', cwd: repo } })}\n`);
assert.equal((await recoverCodexContinuity({ session_id: 'nc', turn_id: 'nc-turn', transcript_path: noCompaction }, repo)).reason, 'transcript-window-without-compaction', 'authority outside the window is never guessed');
for (const [id, messages, eligible] of [
  ['side-question', [whole, '我没懂你阻塞在哪里啊？'], true],
  ['inserted-task', [whole, '这种情况你应该自动处理，把规则也修一下'], true],
  ['directed-resume', [whole, '继续仓库内部独立开发，ready 为空时先定义下一项切片'], true],
  ['no-implement', [whole, '先分析这个问题，不要实施。'], false],
  ['hook-feedback', [whole, '<hook_prompt hook_run_id="stop:5">devrules completion check</hook_prompt>'], true],
]) assert.equal((await recoverCodexContinuity(await transcript(id, messages), repo)).eligible, eligible, id);
await fs.rm(temp, { recursive: true, force: true });
console.log('codex-continuity-upgrade-selftest: PASS (existing R58/205, exact transcript recovery, native owners, gates, preemption, bounded recovery and stale-plan reconciliation)');
