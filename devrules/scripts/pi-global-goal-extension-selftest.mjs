#!/usr/bin/env node
import assert from 'node:assert/strict';
import { testStructuredMutationEvidence, testWorkspaceMutationEvidence } from './pi-goal-mutation-evidence-tests.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { goalExtensionHarness as harness, lastGoalEvent, stageGoalExtension, templateRoot } from './pi-goal-test-harness.mjs';
import { goalContractDigest } from './devrules-lib/goal/contract.mjs';

const lastTicketSeq = (h, kind) => lastGoalEvent(h.entries, kind)?.ticket?.sequence;
const lastConsumedSeq = (h) => lastGoalEvent(h.entries, 'continuation_consumed')?.ticket?.sequence;
const lastStatus = (h) => lastGoalEvent(h.entries, 'goal_status_changed')?.status;

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-extension-'));
  try {
    await stageGoalExtension(root);
    const module = await import(`${pathToFileURL(path.join(root, 'goal-extension.ts')).href}?v=${Date.now()}`);
    const h = harness();
    let routedObjective = '';
    module.default(h.pi, {
      continuationContext: (objective) => {
        routedObjective = objective;
        return '## DevRules skill routing receipt\nSELECT code-reviewer -> /authority/code-reviewer/SKILL.md';
      },
    });
    assert.ok(h.commands.has('goal'));
    assert.ok(h.commands.has('devrules-goal'));
    assert.deepEqual([...h.tools.keys()].sort(), [
      'create_goal', 'get_goal', 'manage_goal_run', 'record_goal_checkpoint',
      'update_goal', 'wait_goal', 'wake_goal',
    ]);
    assert.ok(
      h.tools.get('record_goal_checkpoint').parameters.required.includes('alignment'),
      'new Pi checkpoint calls must provide a structured goal-alignment receipt',
    );

    const unbounded = harness();
    module.default(unbounded.pi);
    await unbounded.emit('session_start', { type: 'session_start', reason: 'new' });
    const unboundedResult = await unbounded.tools.get('create_goal').execute('create-unbounded', {
      objective: 'Keep improving until every possible risk is gone',
    }, new AbortController().signal, () => {}, unbounded.ctx);
    assert.equal(unboundedResult.isError, true, 'objective-only durable Goals must fail closed');
    assert.match(unboundedResult.content[0].text, /explicit acceptance_criteria/);

    await h.emit('session_start', { type: 'session_start', reason: 'new' });
    assert.equal(h.statuses.get('devrules-goal'), undefined);
    const created = await h.tools.get('create_goal').execute('create-1', {
      objective: 'Deliver two verified phases', acceptance_criteria: ['Phase one passes', 'Phase two recovery passes'],
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(created.isError, undefined);
    assert.equal(routedObjective, 'Deliver two verified phases');
    assert.equal(lastGoalEvent(h.entries, 'goal_created').goal.status, 'active');
    assert.equal(h.messages.length, 1, 'creating a goal must queue exactly one continuation');
    const ticket = lastGoalEvent(h.entries, 'continuation_scheduled').ticket;
    assert.equal(ticket.sequence, 1);

    const prompt = h.messages[0].message.content;
    assert.match(prompt, /SELECT code-reviewer/, 'hidden Goal continuations must retain the current skill route');
    const before = (await h.emit('before_agent_start', { type: 'before_agent_start', prompt, systemPrompt: 'base', systemPromptOptions: {} })).at(-1);
    assert.match(before.systemPrompt, /Active DevRules Goal/);
    assert.equal(lastGoalEvent(h.entries, 'continuation_consumed').ticket.sequence, 1);

    const proofOneResult = (await h.emit('tool_result', {
      type: 'tool_result', toolCallId: 'bash-1', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'phase one test: PASS' }], details: undefined,
    })).at(-1);
    const proofOne = lastGoalEvent(h.entries, 'proof_observed').receipt.id;
    assert.match(proofOneResult.content.at(-1).text, new RegExp(proofOne));

    let checkpoint = await h.tools.get('record_goal_checkpoint').execute('checkpoint-1', {
      phase: 'P1', summary: 'Phase one passed',
      acceptance_evidence: [{
        criterion_id: 'criterion-1', receipt_id: proofOne, summary: 'Phase one test passed', verifier: 'node phase-one.mjs', artifact: 'phase-one output',
      }],
      attempt: { key: 'phase-one-test-v1', outcome: 'progress' },
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(checkpoint.isError, undefined);
    let complete = await h.tools.get('update_goal').execute('complete-1', { status: 'complete' }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(complete.isError, true, 'completion without every criterion must fail closed');

    const proofTwoResult = (await h.emit('tool_result', {
      type: 'tool_result', toolCallId: 'bash-2', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'phase two recovery test: PASS' }], details: undefined,
    })).at(-1);
    const proofTwo = lastGoalEvent(h.entries, 'proof_observed').receipt.id;
    assert.match(proofTwoResult.content.at(-1).text, new RegExp(proofTwo));
    checkpoint = await h.tools.get('record_goal_checkpoint').execute('checkpoint-2', {
      phase: 'P2', summary: 'Phase two passed',
      acceptance_evidence: [{
        criterion_id: 'criterion-2', receipt_id: proofTwo, summary: 'Phase two recovery passed', verifier: 'node phase-two.mjs', artifact: 'phase-two output',
      }],
      attempt: { key: 'phase-two-test-v1', outcome: 'progress' },
    }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(checkpoint.isError, undefined);
    complete = await h.tools.get('update_goal').execute('complete-2', { status: 'complete' }, new AbortController().signal, () => {}, h.ctx);
    assert.equal(complete.isError, undefined);
    assert.equal(lastGoalEvent(h.entries, 'goal_status_changed').status, 'complete');
    const messagesBeforeSettled = h.messages.length;
    await h.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(h.messages.length, messagesBeforeSettled, 'completed goals must never auto-continue');

    const reloaded = harness();
    reloaded.entries.push(...structuredClone(h.entries));
    module.default(reloaded.pi);
    await reloaded.emit('session_start', { type: 'session_start', reason: 'resume' });
    const get = await reloaded.tools.get('get_goal').execute('get-1', {}, new AbortController().signal, () => {}, reloaded.ctx);
    assert.equal(get.details.goal.status, 'complete', 'session replay must preserve the terminal goal');
    assert.equal(reloaded.messages.length, 0);

    const budgeted = harness();
    module.default(budgeted.pi);
    await budgeted.commands.get('goal').handler('Continue after a live budget edit', budgeted.ctx);
    assert.equal(budgeted.messages.length, 1);
    await budgeted.commands.get('goal').handler('budget 5000', budgeted.ctx);
    assert.equal(budgeted.messages.length, 2, 'editing an active budget must replace the invalidated continuation');
    assert.equal(lastGoalEvent(budgeted.entries, 'continuation_scheduled').ticket.sequence, 2);

    const forked = harness();
    await module.default(forked.pi);
    await forked.commands.get('goal').handler('Fork-safe objective', forked.ctx);
    await forked.emit('session_before_fork', { type: 'session_before_fork', entryId: 'x', position: 'at' });
    assert.equal(lastGoalEvent(forked.entries, 'goal_status_changed').status, 'paused');
    assert.ok(forked.notifications.some(({ message }) => /exactly one lineage/.test(message)));

    const blocked = harness();
    module.default(blocked.pi);
    await blocked.commands.get('goal').handler('Audit a persistent authority blocker', blocked.ctx);
    const releaseObstacle = {
      obstacleId: 'release-authority', classification: 'protected-authority',
      blockedAction: 'Publish the release.', reason: 'Remote publication is not authorized',
      authority: { authorityClass: 'public-release' },
    };
    for (let observation = 1; observation <= 3; observation += 1) {
      await blocked.emit('turn_start', { type: 'turn_start' });
      const result = await blocked.tools.get('record_goal_checkpoint').execute(`blocked-${observation}`, {
        phase: 'release', summary: `Authority audit ${observation}`,
        attempt: {
          key: `release-authority-${observation}`, outcome: 'blocked', blocker_kind: 'authority',
          blocker_key: 'release-authority', reason: 'Remote publication is not authorized', runnable_independent_work: false,
          obstacle: releaseObstacle,
        },
      }, new AbortController().signal, () => {}, blocked.ctx);
      assert.equal(result.isError, undefined);
      if (observation === 1) {
        const sameTurn = await blocked.tools.get('record_goal_checkpoint').execute('blocked-same-turn', {
          phase: 'release', summary: 'Same-turn duplicate observation',
          attempt: {
            key: 'release-authority-same-turn', outcome: 'blocked', blocker_kind: 'authority',
            blocker_key: 'release-authority', reason: 'Remote publication is not authorized', runnable_independent_work: false,
            obstacle: releaseObstacle,
          },
        }, new AbortController().signal, () => {}, blocked.ctx);
        assert.equal(sameTurn.isError, true, 'one model turn must not count the same blocker twice');
      }
    }
    const markedBlocked = await blocked.tools.get('update_goal').execute('mark-blocked', {
      status: 'blocked', reason: 'Remote publication is not authorized',
      blocker_audit: { independent_work_exhausted: true, alternatives_exhausted: true },
    }, new AbortController().signal, () => {}, blocked.ctx);
    assert.equal(markedBlocked.isError, undefined);
    assert.equal(lastGoalEvent(blocked.entries, 'goal_status_changed').status, 'blocked');

    const tree = harness();
    module.default(tree.pi);
    await tree.commands.get('goal').handler('Survive tree and reload recovery', tree.ctx);
    const stalePrompt = tree.messages[0].message.content;
    const staleTicket = lastGoalEvent(tree.entries, 'continuation_scheduled').ticket;
    await tree.emit('session_tree', { type: 'session_tree', newLeafId: 'new-leaf', oldLeafId: 'old-leaf' });
    const currentTicket = lastGoalEvent(tree.entries, 'continuation_scheduled').ticket;
    assert.equal(currentTicket.branchEpoch, staleTicket.branchEpoch + 1);
    assert.equal(tree.messages.length, 2, 'tree navigation must replace, not duplicate, the current continuation ticket');
    const stale = (await tree.emit('before_agent_start', {
      type: 'before_agent_start', prompt: stalePrompt, systemPrompt: 'base', systemPromptOptions: {},
    })).at(-1);
    assert.match(stale.systemPrompt, /Stale DevRules Goal continuation/);
    assert.equal(lastGoalEvent(tree.entries, 'continuation_consumed'), undefined);
    await tree.emit('before_agent_start', {
      type: 'before_agent_start', prompt: tree.messages[1].message.content, systemPrompt: 'base', systemPromptOptions: {},
    });
    assert.equal(lastGoalEvent(tree.entries, 'continuation_consumed').ticket.sequence, currentTicket.sequence);
    await tree.emit('session_start', { type: 'session_start', reason: 'reload' });
    assert.ok(lastGoalEvent(tree.entries, 'branch_epoch_changed').reason.includes('reload'));
    assert.equal(tree.messages.length, 3, 'reload must recover an active consumed continuation exactly once');

    await tree.emit('after_provider_response', { type: 'after_provider_response', status: 429, headers: {} });
    assert.equal(lastGoalEvent(tree.entries, 'goal_status_changed').status, 'usage_limited');
    const beforeLimitedSettled = tree.messages.length;
    await tree.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(tree.messages.length, beforeLimitedSettled, 'usage-limited goals wait for explicit user resume');

    // Real-Pi continuation model: sendMessage(triggerTurn) does NOT emit
    // before_agent_start, so the durable loop must advance purely through
    // agent_settled consuming the pending ticket and re-arming the next.
    const live = harness();
    module.default(live.pi);
    await live.emit('session_start', { type: 'session_start', reason: 'new' });
    await live.tools.get('create_goal').execute('live-create', {
      objective: 'Drive multiple continuation turns until complete',
      acceptance_criteria: ['The work is verified'],
    }, new AbortController().signal, () => {}, live.ctx);
    assert.equal(live.messages.length, 1, 'create_goal arms the first continuation');
    assert.equal(lastTicketSeq(live, 'continuation_scheduled'), 1);
    assert.equal(lastConsumedSeq(live), undefined, 'a continuation ticket is not consumed until its turn settles');

    await live.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(lastConsumedSeq(live), 1, 'agent_settled consumes the just-finished ticket');
    assert.equal(lastTicketSeq(live, 'continuation_scheduled'), 2, 'agent_settled re-arms the next continuation');
    assert.equal(live.messages.length, 2);

    await live.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(lastConsumedSeq(live), 2);
    assert.equal(lastTicketSeq(live, 'continuation_scheduled'), 3);
    assert.equal(live.messages.length, 3);

    // Completing the goal inside a turn stops the loop for good.
    await live.emit('tool_result', {
      type: 'tool_result', toolCallId: 'live-bash', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'work verified' }], details: undefined,
    });
    const liveProof = lastGoalEvent(live.entries, 'proof_observed').receipt.id;
    await live.tools.get('record_goal_checkpoint').execute('live-checkpoint', {
      phase: 'done', summary: 'Work verified',
      acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: liveProof, summary: 'verified', verifier: 'bash' }],
      attempt: { key: 'live-work-v1', outcome: 'progress' },
    }, new AbortController().signal, () => {}, live.ctx);
    const liveDone = await live.tools.get('update_goal').execute('live-complete', { status: 'complete' }, new AbortController().signal, () => {}, live.ctx);
    assert.equal(liveDone.isError, undefined, 'a fully-evidenced goal must complete');
    const beforeLiveSettle = live.messages.length;
    await live.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(live.messages.length, beforeLiveSettle, 'a completed goal never re-arms a continuation');

    // Continuation turns skip before_agent_start, so the continuation prompt
    // must carry the usable receipt ids itself.
    const self = harness();
    module.default(self.pi);
    await self.emit('session_start', { type: 'session_start', reason: 'new' });
    await self.tools.get('create_goal').execute('self-1', {
      objective: 'Self-contained continuation prompt', acceptance_criteria: ['It works'],
    }, new AbortController().signal, () => {}, self.ctx);
    await self.emit('tool_result', {
      type: 'tool_result', toolCallId: 'self-bash', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'ok' }], details: undefined,
    });
    const selfReceipt = lastGoalEvent(self.entries, 'proof_observed').receipt.id;
    await self.emit('agent_settled', { type: 'agent_settled' });
    const armedPrompt = self.messages.at(-1).message.content;
    assert.match(armedPrompt, /Observed proof receipts/, 'the continuation prompt enumerates receipts');
    assert.ok(armedPrompt.includes(selfReceipt), 'the continuation prompt surfaces usable receipt ids for a turn that skips before_agent_start');

    // Counts require a changed approach; they cannot certify that all useful work is blocked.
    module.__setGoalStallLimitForTests(3);
    const stalled = harness();
    module.default(stalled.pi);
    await stalled.emit('session_start', { type: 'session_start', reason: 'new' });
    await stalled.commands.get('goal').handler('Stall breaker objective', stalled.ctx);
    const originalGoalId = lastGoalEvent(stalled.entries, 'goal_created').goal.id;
    for (let settle = 0; settle < 6; settle += 1) await stalled.emit('agent_settled', { type: 'agent_settled' });
    let readback = await stalled.tools.get('get_goal').execute('diagnosis-read', {}, undefined, undefined, stalled.ctx);
    assert.equal(readback.details.goal.status, 'active', 'unchanged attempts cannot impose a whole-task pause');
    assert.equal(readback.details.goal.id, originalGoalId, 'diagnosis retains original Goal identity');
    assert.match(stalled.messages.at(-1).message.content, /Diagnose the cause, change the next executable approach/);
    assert.match(stalled.messages.at(-1).message.content, /Counters alone do not pause the Goal/);
    await stalled.commands.get('goal').handler('pause', stalled.ctx);
    assert.equal(lastStatus(stalled), 'paused', 'explicit user pause remains authoritative');
    const pausedMessages = stalled.messages.length;
    await stalled.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(stalled.messages.length, pausedMessages, 'a user-paused Goal does not re-arm');
    await stalled.commands.get('goal').handler('resume', stalled.ctx);
    assert.ok(stalled.messages.length > pausedMessages, 'resume re-arms a continuation');
    assert.equal(lastGoalEvent(stalled.entries, 'goal_progress_observed').reason, 'user-resume-fresh-window');
    for (let settle = 0; settle < 5; settle += 1) await stalled.emit('agent_settled', { type: 'agent_settled' });
    assert.equal(lastStatus(stalled), 'active', 'a fresh diagnosis window never substitutes for explicit stop authority');
    assert.match(stalled.messages.at(-1).message.content, /Diagnose the cause/);
    await stalled.commands.get('goal').handler('pause', stalled.ctx);
    // A direct "继续" message resumes a runtime-paused Goal without a command.
    await stalled.emit('before_agent_start', { prompt: '继续推进', systemPrompt: 'base' });
    assert.equal(lastStatus(stalled), 'active', 'a direct continue message resumes the stopped Goal');
    assert.equal(lastGoalEvent(stalled.entries, 'goal_status_changed').source, 'user');
    await stalled.commands.get('goal').handler('pause', stalled.ctx);
    await stalled.emit('before_agent_start', { prompt: '为什么这里一直卡住？', systemPrompt: 'base' });
    assert.equal(lastStatus(stalled), 'paused', 'a question does not resume a paused Goal');

    // A user-directed run answers the user and never spends the no-progress budget.
    const answering = harness();
    module.default(answering.pi);
    await answering.emit('session_start', { type: 'session_start', reason: 'new' });
    await answering.commands.get('goal').handler('User turns do not spend the Goal budget', answering.ctx);
    for (let question = 0; question < 5; question += 1) {
      await answering.emit('before_agent_start', { prompt: `第 ${question} 个问题：现在卡在哪里？`, systemPrompt: 'base' });
      await answering.emit('turn_start', {});
      await answering.emit('turn_end', { message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: `回答 ${question}` }] } });
      await answering.emit('agent_settled', { type: 'agent_settled' });
    }
    assert.notEqual(lastStatus(answering), 'paused', 'answering five user questions must not pause the Goal');
    const ledgerEntries = answering.entries.filter((entry) => entry.customType === 'devrules-directive');
    assert.ok(ledgerEntries.length >= 1, 'direct user messages are recorded in the directive ledger');
    assert.match(answering.messages.at(-1).message.content, /User message ledger[\s\S]*handled and closed[\s\S]*现在卡在哪里/, 'the continuation prompt lists answered questions as handled');
    const ledgerContext = (await answering.emit('before_agent_start', { prompt: '把登录页也修一下', systemPrompt: 'base' }))[0]?.systemPrompt || '';
    assert.match(ledgerContext, /handled and closed[\s\S]*把登录页也修一下[\s\S]*not answered yet/, 'the current message is open and earlier ones are closed');
    await answering.emit('turn_end', { message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: '已修复登录页，但回归测试还没跑完。' }] } });
    await answering.emit('agent_settled', { type: 'agent_settled' });
    const answeredInstruction = answering.entries.filter((entry) => entry.customType === 'devrules-directive').at(-1).data.entries.at(-1);
    assert.equal(answeredInstruction.status, 'answered', 'an instruction stays answered until its follow-up work is declared done');
    await answering.emit('before_agent_start', { prompt: '继续', systemPrompt: 'base' });
    await answering.emit('turn_end', { message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: '回归测试通过。' }] } });
    await answering.emit('agent_settled', { type: 'agent_settled' });
    const latestEntries = new Map(answering.entries.filter((entry) => entry.customType === 'devrules-directive').flatMap((entry) => entry.data.entries).map((entry) => [entry.id, entry]));
    assert.equal(latestEntries.get(answeredInstruction.id).status, 'answered', 'a later turn never reopens or re-answers an answered instruction');
    assert.doesNotMatch(answering.messages.at(-1).message.content, /devrules-directive-closed|<!--/, 'the ledger asks the Agent for no visible marker');
    // Real Pi Goals copied the whole objective as their only criterion, so no
    // progress could register before the very end.
    const restated = harness();
    module.default(restated.pi);
    await restated.emit('session_start', { type: 'session_start', reason: 'new' });
    const objective = '按你的建议主阶段推进,直至完美实现预期效果';
    const rejected = await restated.tools.get('create_goal').execute('c1', { objective, acceptance_criteria: [` ${objective} `] }, undefined, undefined, restated.ctx);
    assert.equal(rejected.isError, true);
    assert.match(rejected.content[0].text, /restate the objective/);
    const accepted = await restated.tools.get('create_goal').execute('c2', { objective, acceptance_criteria: ['登录与注册流程可用并有自动化测试', 'iOS 模拟器主路径截图验收通过'] }, undefined, undefined, restated.ctx);
    assert.notEqual(accepted.isError, true);
    assert.match(ledgerContext, /empty ready queue while the terminal outcome is unfinished is a planning step/);

    const progressing = harness();
    module.default(progressing.pi);
    await progressing.emit('session_start', { type: 'session_start', reason: 'new' });
    await progressing.commands.get('goal').handler('Acceptance evidence resets the sample budget', progressing.ctx);
    await progressing.emit('agent_settled', { type: 'agent_settled' });
    await progressing.emit('agent_settled', { type: 'agent_settled' });
    await progressing.emit('tool_result', {
      type: 'tool_result', toolCallId: 'progress-proof', toolName: 'bash', input: {}, isError: false,
      content: [{ type: 'text', text: 'criterion verified' }], details: undefined,
    });
    const progressProof = lastGoalEvent(progressing.entries, 'proof_observed').receipt.id;
    const progressCheckpoint = await progressing.tools.get('record_goal_checkpoint').execute('progress-cp', {
      phase: 'P1', summary: 'meaningful progress', attempt: { key: 'progress-v1', outcome: 'progress' },
      acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: progressProof, summary: 'verified', verifier: 'bash' }],
      alignment: {
        objective_digest: goalContractDigest(lastGoalEvent(progressing.entries, 'goal_created').goal),
        phase_id: 'P1', criterion_ids: ['criterion-1'], planned_action: 'Continue the bounded verified tranche', scope_delta: 'none',
      },
    }, new AbortController().signal, () => {}, progressing.ctx);
    assert.equal(progressCheckpoint.isError, undefined, JSON.stringify(progressCheckpoint));
    await progressing.emit('agent_settled', { type: 'agent_settled' });
    for (let settle = 0; settle < 2; settle += 1) {
      await progressing.emit('agent_settled', { type: 'agent_settled' });
      assert.notEqual(lastStatus(progressing), 'paused', 'new current criterion evidence resets the no-progress sample window');
    }
    await progressing.emit('agent_settled', { type: 'agent_settled' });
    assert.notEqual(lastStatus(progressing), 'paused', 'the reset sample window retains the Goal and triggers adaptation at N');
    assert.match(progressing.messages.at(-1).message.content, /Diagnose the cause/);
    module.__setGoalStallLimitForTests(null);

    await testStructuredMutationEvidence(module);

    // L2: empty edit/budget report current state instead of throwing
    const friendly = harness();
    friendly.ctx.mode = 'rpc';
    module.default(friendly.pi);
    await friendly.emit('session_start', { type: 'session_start', reason: 'new' });
    await friendly.commands.get('goal').handler('Friendly objective', friendly.ctx);
    await friendly.commands.get('goal').handler('budget 1000', friendly.ctx);
    const beforeBudgetView = friendly.notifications.length;
    await friendly.commands.get('goal').handler('budget', friendly.ctx);
    assert.ok(friendly.notifications.length > beforeBudgetView, 'budget with no arg reports the current budget');
    assert.match(friendly.notifications.at(-1).message, /Current budget:/);
    await friendly.commands.get('goal').handler('edit', friendly.ctx);
    assert.match(friendly.notifications.at(-1).message, /Current objective:/, 'edit with no arg reports the current objective');

    await testWorkspaceMutationEvidence(module);

    // Strict Goals expose the independent round tools, fail closed for an
    // unstructured reference-UI objective, and invalidate only claims whose
    // declared dependency closure intersects a known edit path.
    const strict = harness();
    module.default(strict.pi, {
      orchestrationController: {
        runtime: { store: {} },
        async invokeFreshRole() { throw new Error('not invoked by this contract test'); },
      },
    });
    await strict.emit('session_start', { type: 'session_start', reason: 'new' });
    assert.ok(strict.tools.has('run_goal_round'));
    const uiRejected = await strict.tools.get('create_goal').execute('strict-ui-reject', {
      objective: '复刻截图中的 UI',
    }, new AbortController().signal, () => {}, strict.ctx);
    assert.equal(uiRejected.isError, true);
    const strictCreated = await strict.tools.get('create_goal').execute('strict-create', {
      objective: 'Strict scoped mutation contract',
      strict_claims: [
        {
          criterionId: 'criterion-1', statement: 'source A remains valid', criticality: 'critical',
          requiredModalities: ['static-analysis'], dependencies: [{ kind: 'path', value: 'src/a.ts', match: 'exact' }],
          bindings: { project: 'fixture', revision: 'rev-1', candidate: 'candidate-1', environment: 'test', externalState: null },
          freshness: { mode: 'revision-bound' },
        },
        {
          criterionId: 'criterion-2', statement: 'source B remains valid', criticality: 'critical',
          requiredModalities: ['static-analysis'], dependencies: [{ kind: 'path', value: 'src/b.ts', match: 'exact' }],
          bindings: { project: 'fixture', revision: 'rev-1', candidate: 'candidate-1', environment: 'test', externalState: null },
          freshness: { mode: 'revision-bound' },
        },
      ],
    }, new AbortController().signal, () => {}, strict.ctx);
    assert.equal(strictCreated.isError, undefined, strictCreated.content?.[0]?.text);
    const strictContext = (await strict.emit('before_agent_start', { prompt: 'continue', systemPrompt: 'base' }))[0].systemPrompt;
    assert.match(strictContext, /run_goal_round/);
    await strict.emit('tool_result', {
      type: 'tool_result', toolCallId: 'strict-edit-a', toolName: 'edit', input: { path: 'src/a.ts' }, isError: false,
      content: [{ type: 'text', text: 'edited src/a.ts' }], details: undefined,
    });
    assert.deepEqual(lastGoalEvent(strict.entries, 'strict_evidence_stale').invalidatedCriterionIds, ['criterion-1']);


  // A shutdown/session-replacement race can hand the settled handler a stale ctx
  // (observed when a scheduled continuation turn fires at headless process exit).
  // The guard must swallow exactly that race and rethrow everything else.
  {
    const racy = harness();
    module.default(racy.pi);
    await racy.commands.get('devrules-goal').handler('Shutdown race objective', racy.ctx);
    assert.ok(lastGoalEvent(racy.entries, 'goal_created') || lastGoalEvent(racy.entries, 'continuation_scheduled'), 'active goal expected before the settled race');
    const settledHandlers = racy.handlers.get('agent_settled') || [];
    assert.equal(settledHandlers.length, 1, 'exactly one agent_settled handler expected');
    const staleError = new Error('This extension ctx is stale after session replacement or reload.');
    const throwingCtx = (error) => new Proxy({}, {
      get(_target, prop) {
        if (prop === 'isIdle') return () => { throw error; };
        return () => { throw error; };
      },
    });
    await assert.doesNotReject(settledHandlers[0]({}, throwingCtx(staleError)));
    const otherError = new Error('deterministic non-stale failure');
    await assert.rejects(settledHandlers[0]({}, throwingCtx(otherError)), (error) => error === otherError);
  }

    process.stdout.write('Pi global Goal extension selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`Pi global Goal extension selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
