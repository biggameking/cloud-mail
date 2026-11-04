#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { goalExtensionHarness as harness, lastGoalEvent, stageGoalExtension } from './pi-goal-test-harness.mjs';

function wakeParams(ticket) {
  return {
    wait_id: ticket.waitId,
    wait_sequence: ticket.sequence,
    branch_epoch: ticket.branchEpoch,
    session_generation: ticket.sessionGeneration,
    session_id: ticket.sessionId,
    owner_id: ticket.ownerId,
  };
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-advanced-'));
try {
  await stageGoalExtension(root);
  const extension = await import(`${pathToFileURL(path.join(root, 'goal-extension.ts')).href}?v=${Date.now()}`);
  const controllerModule = await import(`${pathToFileURL(path.join(root, 'pi-goal-controller.mjs')).href}?v=${Date.now()}`);
  const kernel = await import(`${pathToFileURL(path.join(root, 'goal', 'index.mjs')).href}?v=${Date.now()}`);

  const dueTimer = harness();
  dueTimer.setActiveTools([...dueTimer.getActiveTools(), 'get_goal', 'record_goal_checkpoint', 'update_goal']);
  const dueController = controllerModule.createGoalController(dueTimer.pi);
  dueController.reconstruct(dueTimer.ctx);
  dueController.persist(kernel.createGoalCreatedEvent(dueController.getState(), {
    id: 'due-goal', objective: 'Wake once when absolute deadline is due',
    acceptanceCriteria: ['Receipt-backed completion'], at: controllerModule.nowSeconds(),
  }), dueTimer.ctx);
  assert.equal(dueController.ensureSessionClaim(dueTimer.ctx, 'due timer test claim'), true);
  const deadlineAt = controllerModule.nowSeconds() + 1;
  dueController.persist(kernel.createGoalWaitStartedEvent(dueController.getState(), {
    waitId: 'due-wait', reason: 'wait until deterministic test deadline', deadlineAt,
    ownerId: 'due-owner', sessionId: dueTimer.ctx.sessionManager.getSessionId(), at: controllerModule.nowSeconds(),
  }), dueTimer.ctx);
  assert.deepEqual(dueController.evaluateWaitDeadline(dueTimer.ctx, deadlineAt), { due: true, woken: true });
  assert.equal(dueTimer.messages.length, 1);
  assert.deepEqual(dueController.evaluateWaitDeadline(dueTimer.ctx, deadlineAt + 1), { due: false, woken: false });
  assert.equal(dueTimer.messages.length, 1, 'deadline evaluation is single-flight');

  const waiting = harness();
  extension.default(waiting.pi);
  await waiting.emit('session_start', { type: 'session_start', reason: 'new' });
  await waiting.tools.get('create_goal').execute('wait-create', {
    objective: 'Wait without losing lineage', acceptance_criteria: ['Receipt-backed completion'],
  }, new AbortController().signal, () => {}, waiting.ctx);
  const beforeWaitMessages = waiting.messages.length;
  const waitResult = await waiting.tools.get('wait_goal').execute('wait-start', {
    reason: 'external build is pending', deadline_at: Math.trunc(Date.now() / 1000) + 3_600,
  }, new AbortController().signal, () => {}, waiting.ctx);
  assert.equal(waitResult.isError, undefined);
  const oldTicket = structuredClone(waitResult.details.waiting);
  const waitingEntries = structuredClone(waiting.entries);
  await waiting.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(waiting.messages.length, beforeWaitMessages, 'waiting stops the continuation loop');
  assert.equal(lastGoalEvent(waiting.entries, 'goal_status_changed')?.status, undefined, 'waiting is not a status or blocker transition');

  const reloaded = harness();
  reloaded.entries.push(...structuredClone(waitingEntries));
  extension.default(reloaded.pi);
  await reloaded.emit('session_start', { type: 'session_start', reason: 'reload' });
  const reloadedState = (await reloaded.tools.get('get_goal').execute()).details;
  assert.equal(reloadedState.waiting.sessionGeneration, oldTicket.sessionGeneration + 1);
  assert.equal(reloadedState.waiting.branchEpoch, oldTicket.branchEpoch + 1);
  assert.equal(reloaded.messages.length, 0, 'reload re-arms the absolute timer without queuing work early');
  const staleWake = await reloaded.tools.get('wake_goal').execute(
    'stale-wake', wakeParams(oldTicket), new AbortController().signal, () => {}, reloaded.ctx,
  );
  assert.equal(staleWake.isError, true, 'an external wake captured before reload cannot wake the new generation');
  const currentTicket = reloadedState.waiting;
  const exactWake = await reloaded.tools.get('wake_goal').execute(
    'exact-wake', wakeParams(currentTicket), new AbortController().signal, () => {}, reloaded.ctx,
  );
  assert.equal(exactWake.isError, undefined);
  assert.equal(reloaded.messages.length, 1, 'an exact external wake queues one continuation');
  const duplicateWake = await reloaded.tools.get('wake_goal').execute(
    'duplicate-wake', wakeParams(currentTicket), new AbortController().signal, () => {}, reloaded.ctx,
  );
  assert.equal(duplicateWake.isError, true);
  assert.equal(reloaded.messages.length, 1, 'duplicate wake remains single-flight');

  const forked = harness();
  forked.entries.push(...structuredClone(waitingEntries));
  extension.default(forked.pi);
  await forked.emit('session_start', { type: 'session_start', reason: 'fork' });
  const forkState = (await forked.tools.get('get_goal').execute()).details;
  assert.equal(forkState.goal.status, 'paused');
  assert.equal(forkState.waiting, null, 'fork pause invalidates inherited wait ownership');

  const managed = harness();
  extension.default(managed.pi);
  await managed.emit('session_start', { type: 'session_start', reason: 'new' });
  await managed.tools.get('create_goal').execute('run-create', {
    objective: 'Managed run remains evidence-gated', acceptance_criteria: ['Real verification passes'],
  }, new AbortController().signal, () => {}, managed.ctx);
  let runState = (await managed.tools.get('get_goal').execute()).details;
  const disabledStart = await managed.tools.get('manage_goal_run').execute('run-disabled', {
    operation: 'start', run_id: 'run-1', adapter_id: 'test-adapter', session_generation: runState.sessionGeneration,
  }, new AbortController().signal, () => {}, managed.ctx);
  assert.equal(disabledStart.isError, true, 'managed-run is disabled by default');
  await managed.commands.get('goal').handler('managed-run on', managed.ctx);
  runState = (await managed.tools.get('get_goal').execute()).details;
  const started = await managed.tools.get('manage_goal_run').execute('run-start', {
    operation: 'start', run_id: 'run-1', adapter_id: 'test-adapter', session_generation: runState.sessionGeneration,
  }, new AbortController().signal, () => {}, managed.ctx);
  assert.equal(started.isError, undefined);
  const collision = await managed.tools.get('manage_goal_run').execute('run-collision', {
    operation: 'start', run_id: 'run-2', adapter_id: 'test-adapter', session_generation: runState.sessionGeneration,
  }, new AbortController().signal, () => {}, managed.ctx);
  assert.equal(collision.isError, true);
  const succeeded = await managed.tools.get('manage_goal_run').execute('run-success', {
    operation: 'state', run_id: 'run-1', session_generation: runState.sessionGeneration,
    status: 'succeeded', summary: 'summary-only success',
  }, new AbortController().signal, () => {}, managed.ctx);
  assert.equal(succeeded.isError, undefined);
  const falseComplete = await managed.tools.get('update_goal').execute(
    'run-false-complete', { status: 'complete' }, new AbortController().signal, () => {}, managed.ctx,
  );
  assert.equal(falseComplete.isError, true);
  assert.match(falseComplete.content[0].text, /missing current evidence/);

  const toolLoss = harness();
  extension.default(toolLoss.pi);
  await toolLoss.emit('session_start', { type: 'session_start', reason: 'new' });
  await toolLoss.tools.get('create_goal').execute('tool-create', {
    objective: 'Pause if proof tools disappear', acceptance_criteria: ['Tools remain available'],
  }, new AbortController().signal, () => {}, toolLoss.ctx);
  toolLoss.setActiveTools(toolLoss.getActiveTools().filter((name) => name !== 'update_goal'));
  await toolLoss.emit('agent_settled', { type: 'agent_settled' });
  assert.equal((await toolLoss.tools.get('get_goal').execute()).details.goal.status, 'active');
  assert.equal(toolLoss.getActiveTools().includes('update_goal'), true, 'restore registered Goal bookkeeping tools');

  const repeated = harness();
  extension.default(repeated.pi);
  await repeated.emit('session_start', { type: 'session_start', reason: 'new' });
  await repeated.tools.get('create_goal').execute('repeat-create', {
    objective: 'Bound repeated visible output', acceptance_criteria: ['Meaningful progress'],
  }, new AbortController().signal, () => {}, repeated.ctx);
  for (let turn = 0; turn < 1; turn += 1) {
    await repeated.emit('turn_start', { type: 'turn_start' });
    await repeated.emit('turn_end', {
      type: 'turn_end', message: { content: [{ type: 'text', text: 'unchanged visible output' }], usage: {} },
    });
  }
  assert.equal(lastGoalEvent(repeated.entries, 'goal_progress_observed').guard.noProgressTurnCount, 1);
  await repeated.emit('session_start', { type: 'session_start', reason: 'reload' });
  assert.equal(
    (await repeated.tools.get('get_goal').execute()).details.continuationProgressGuard.noProgressTurnCount,
    1,
    'session reconstruction must preserve the no-progress window',
  );
  for (let turn = 0; turn < 2; turn += 1) {
    await repeated.emit('turn_start', { type: 'turn_start' });
    await repeated.emit('turn_end', {
      type: 'turn_end', message: { content: [{ type: 'text', text: `rephrased unchanged output ${turn}` }], usage: {} },
    });
  }
  assert.equal((await repeated.tools.get('get_goal').execute()).details.goal.status, 'active');
  const messagesAtFuse = repeated.messages.length;
  await repeated.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(repeated.messages.length, messagesAtFuse + 1, 'an unchanged cycle schedules diagnosis rather than pausing the task');
  assert.match(repeated.messages.at(-1).message.content, /Diagnose the cause, change the next executable approach/);
  assert.equal(repeated.messages.at(-1).message.display, false);

  // Incident regression: Pi emits turn_end for every intermediate toolUse.
  // None of those events is an exhausted automatic continuation cycle.
  const working = harness();
  extension.default(working.pi);
  await working.emit('session_start', { type: 'session_start', reason: 'new' });
  await working.commands.get('goal').handler('Finish a multi-step implementation', working.ctx);
  for (let turn = 0; turn < 9; turn += 1) {
    await working.emit('turn_start', { type: 'turn_start' });
    await working.emit('tool_call', { toolName: 'bash' });
    await working.emit('turn_end', {
      message: { stopReason: 'toolUse', content: [{ type: 'toolCall', name: 'bash', arguments: {} }], usage: {} },
    });
    assert.equal((await working.tools.get('get_goal').execute()).details.goal.status, 'active',
      'intermediate tool turns must not pause an unfinished work cycle');
  }
  assert.equal(lastGoalEvent(working.entries, 'goal_progress_observed'), undefined);
  for (let cycle = 1; cycle <= 3; cycle += 1) {
    await working.emit('turn_start', {});
    await working.emit('turn_end', { message: { stopReason: 'stop', content: [{ type: 'text', text: 'Still unchanged.' }], usage: {} } });
    assert.equal(lastGoalEvent(working.entries, 'goal_progress_observed').guard.noProgressTurnCount, cycle);
    await working.emit('agent_settled', {});
    assert.equal((await working.tools.get('get_goal').execute()).details.goal.status, 'active',
      'one completed cycle records one observation without manufacturing a global blocker');
  }

  // Resume retains the fuse, but actual shell changes open a fresh window.
  await working.commands.get('goal').handler('resume', working.ctx);
  for (let cycle = 1; cycle <= 5; cycle += 1) {
    await working.emit('turn_start', {});
    await working.emit('tool_call', { toolName: 'bash' });
    await working.emit('turn_end', { message: { stopReason: 'toolUse', content: [], usage: {} } });
    assert.equal((await working.tools.get('get_goal').execute()).details.goal.status, 'active');
    working.git.snapshots = [`# branch.oid ${String(cycle).repeat(40)}\0`];
    await working.emit('turn_start', {});
    await working.emit('turn_end', { message: { stopReason: 'stop', content: [], usage: {} } });
    const observation = lastGoalEvent(working.entries, 'goal_progress_observed');
    assert.equal(observation.reason, 'authoritative-state-advanced');
    assert.equal(observation.guard.noProgressTurnCount, 0);
    await working.emit('agent_settled', {});
    assert.equal((await working.tools.get('get_goal').execute()).details.goal.status, 'active',
      'fresh shell progress must survive the settled-event fallback guard');
  }

  const humanPresence = harness();
  extension.default(humanPresence.pi);
  await humanPresence.emit('session_start', { type: 'session_start', reason: 'new' });
  await humanPresence.tools.get('create_goal').execute('presence-create', {
    objective: 'Continue after App Store Connect authentication', acceptance_criteria: ['Authenticated state is observed'],
  }, new AbortController().signal, () => {}, humanPresence.ctx);
  const presenceState = (await humanPresence.tools.get('get_goal').execute()).details;
  await humanPresence.emit('turn_start', { type: 'turn_start' });
  const presenceCheckpoint = await humanPresence.tools.get('record_goal_checkpoint').execute('presence-checkpoint', {
    phase: 'authenticate',
    summary: 'Foreground credential entry requires the user.',
    alignment: {
      objective_digest: kernel.goalContractDigest(presenceState.goal),
      phase_id: 'authenticate',
      criterion_ids: [presenceState.goal.acceptanceCriteria[0].id],
      planned_action: 'Resume only after authenticated state is observed.',
      scope_delta: 'none',
    },
    attempt: {
      key: 'app-store-connect:login-unavailable:hypothesis-user-session',
      outcome: 'blocked',
      blocker_kind: 'user-presence',
      blocker_key: 'app-store-connect-login',
      reason: 'The user must enter credentials in the foreground.',
      runnable_independent_work: false,
    },
  }, new AbortController().signal, () => {}, humanPresence.ctx);
  assert.equal(presenceCheckpoint.isError, undefined);
  assert.equal(presenceCheckpoint.details.goal.autonomyDecision.disposition, 'reject-blocker',
    'an unproved presence label must not pause the Goal');
  await humanPresence.emit('turn_end', { message: { stopReason: 'toolUse', content: [], usage: {} } });
  assert.equal((await humanPresence.tools.get('get_goal').execute()).details.goal.status, 'active');
  const diagnosedPresence = await humanPresence.tools.get('record_goal_checkpoint').execute('presence-diagnosed', {
    phase: 'authenticate', summary: 'Observed login prompt; independent work and alternatives are exhausted.',
    alignment: {
      objective_digest: kernel.goalContractDigest(presenceState.goal), phase_id: 'authenticate',
      criterion_ids: [presenceState.goal.acceptanceCriteria[0].id],
      planned_action: 'Resume after the user completes the observed interaction.', scope_delta: 'none',
    },
    attempt: {
      key: 'app-store-connect:observed-login-prompt', outcome: 'blocked',
      obstacle: {
        obstacleId: 'app-store-connect-login', classification: 'user-presence-required',
        blockedAction: 'Authenticate the selected App Store Connect session.', reason: 'Synthetic fixture requires foreground interaction.',
        criterionId: presenceState.goal.acceptanceCriteria[0].id, owner: 'user',
        resumeCondition: 'Authenticated session observed after deliberate user interaction.',
        diagnosticEvidenceRefs: ['fixture:login-prompt'],
        authority: { actorKind: 'human', authorityClass: 'credential' },
        independentWork: [{ id: 'safe-preflight', status: 'completed', evidenceRef: 'fixture:preflight' }],
        alternatives: [{ id: 'existing-session', kind: 'authentication', status: 'attempted-failed', evidenceRef: 'fixture:session-expired' }],
      },
    },
  }, new AbortController().signal, () => {}, humanPresence.ctx);
  assert.equal(diagnosedPresence.isError, undefined);
  assert.equal(diagnosedPresence.details.goal.autonomyDecision.disposition, 'await-user-presence');
  await humanPresence.emit('turn_end', {
    type: 'turn_end', message: { stopReason: 'toolUse', content: [{ type: 'text', text: 'Waiting for foreground login.' }], usage: {} },
  });
  const presencePause = lastGoalEvent(humanPresence.entries, 'goal_status_changed');
  assert.equal(presencePause.status, 'paused');
  assert.match(presencePause.reason, /awaiting user presence/);
  const messagesAtPresenceWait = humanPresence.messages.length;
  await humanPresence.emit('agent_settled', { type: 'agent_settled' });
  assert.equal(humanPresence.messages.length, messagesAtPresenceWait, 'human presence never schedules a retry turn');

  process.stdout.write('Pi Goal advanced selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
