import {
  ENTRY_IDENTITY_FIELDS,
  IMMUTABLE_ENTRY_IDENTITY_FIELDS,
  validLifecyclePhaseHandoffRegistry,
  validGoalTransferReceipt,
} from './lifecycle-phase-handoff-contract.mjs';
import {
  lifecycleHandoffFingerprint,
  lifecycleHandoffIdentifier,
  lifecycleHandoffText,
  lifecycleHandoffTextList,
  normalizeLifecycleDispatch,
  normalizeLifecycleEntryIdentity,
  normalizeLifecyclePendingAttempts,
  requireCurrentLifecycleMain,
  requireLifecycleHandoffSchema,
} from './lifecycle-phase-handoff-input.mjs';
import { evaluateProgressContinuation } from './progress-convergence.mjs';
import { contextHandoffDigest, contextHandoffState, verifyContextHandoffEntry, verifyContextHandoffRefresh, verifyContextHandoffContinuation } from './context-management/handoff.mjs';

function handoffById(registry, input) {
  const handoffId = lifecycleHandoffIdentifier(input?.handoffId, 'handoffId');
  const handoff = registry.handoffs.find((candidate) => candidate.id === handoffId);
  if (!handoff) throw new Error(`handoff not found: ${handoffId}`);
  return handoff;
}

function replaceHandoff(registry, handoff, timestamp) {
  return {
    ...registry,
    updatedAt: timestamp,
    handoffs: registry.handoffs.map((candidate) => candidate.id === handoff.id ? handoff : candidate),
  };
}

function plan(registry, fields = {}) {
  return {
    status: 'planned',
    mutates: true,
    hostAction: null,
    currentTaskAction: 'continue',
    successorTaskAction: '',
    registry,
    ...fields,
  };
}

function goalDirective(progress) {
  if (progress.executeBlockedAction) return 'execute';
  if (progress.continueIndependentWork) return 'continue-independent-work';
  return 'suspend';
}

function fallbackTaskAction(record) {
  return record.continuationIntent === 'same_phase' ? record.hostOutcome === 'ambiguous' ? 'suspend' : 'continue' : 'complete';
}

function acceptedTaskAction(record) {
  return (record.requireContinuationReceipt || record.continuationActivation) && record.continuationActivation?.status !== 'continued' ? 'suspend' : 'complete';
}

function acceptedSuccessorAction(record) {
  return acceptedTaskAction(record) === 'complete' ? 'continue' : 'await-host-continuation';
}

function waitingProgress(record, { runnableIndependentWork = false } = {}) {
  const progress = evaluateProgressContinuation({
    previousAttemptKey: record.dispatchAttemptKey,
    attemptKey: record.dispatchAttemptKey,
    blocker: 'external-state',
    runnableIndependentWork,
  });
  return { ...progress, hostGoalDirective: goalDirective(progress) };
}

function planExistingDispatch(registry, record, normalized) {
  // The unavailable branch never emitted creation. Fresh availability can
  // admit the first creation while preserving the same transfer identity.
  if (record.continuationIntent === 'same_phase' && record.state === 'continuation-only' && record.hostOutcome === 'unavailable'
    && normalized.hostCapabilities.createTask && normalized.hostCapabilities.returnTaskIdentity) {
    verifyContextHandoffRefresh(record.handoffPacket, normalized.handoffPacket);
    if (record.transitionKey !== normalized.transitionKey) throw new Error('availability recovery cannot change the transfer identity');
    pendingAttemptContinuations(record.pendingAttempts, normalized.pendingAttempts);
    const remaining = { ...registry, handoffs: registry.handoffs.filter(handoff => handoff.id !== record.id) };
    return planNewDispatch(remaining, { ...normalized, availabilityAttemptKey: record.dispatchAttemptKey }, normalized.createdAt);
  }
  if (record.dispatchAttemptKey !== normalized.dispatchAttemptKey) {
    throw new Error('handoff identity changed after dispatch; reconcile the existing host outcome before deriving another transition');
  }
  if (record.state === 'awaiting-host-confirmation') {
    return plan(registry, {
      status: 'waiting',
      mutates: false,
      handoffId: record.id,
      state: record.state,
      currentTaskAction: 'suspend',
      progress: waitingProgress(record),
      reason: 'unchanged successor creation attempt is awaiting a changed host result; no repeated host action was emitted',
    });
  }
  return plan(registry, {
    status: 'current',
    mutates: false,
    handoffId: record.id,
    state: record.state,
    currentTaskAction: record.state === 'continuation-only' ? fallbackTaskAction(record)
      : record.handoffPacket && record.state === 'confirmed' ? 'suspend'
        : ['confirmed', 'entered'].includes(record.state) ? acceptedTaskAction(record) : 'continue',
    successorTaskAction: record.state === 'entered' ? acceptedSuccessorAction(record) : '',
    reason: record.state === 'continuation-only'
      ? 'host fallback already recorded; use the continuation artifact without repeating task creation'
      : 'lifecycle handoff is already recorded',
  });
}

function planDispatch(registry, input, timestamp) {
  const normalized = normalizeLifecycleDispatch(input, timestamp);
  const existingById = registry.handoffs.find((handoff) => handoff.id === normalized.id);
  if (existingById) return planExistingDispatch(registry, existingById, normalized);
  const existingTransition = registry.handoffs.find((handoff) => handoff.transitionKey === normalized.transitionKey);
  if (existingTransition) {
    throw new Error(`phase transition already belongs to handoff ${existingTransition.id}`);
  }
  if (normalized.continuationIntent === 'same_phase') {
    const prior = registry.handoffs.filter(record => record.continuationIntent === 'same_phase'
      && record.initiativeId === normalized.initiativeId && record.currentPhaseId === normalized.currentPhaseId).at(-1);
    if (prior) {
      if (prior.state !== 'entered' || prior.successorTaskId !== normalized.currentTaskId
        || ((prior.requireContinuationReceipt || prior.continuationActivation) && prior.continuationActivation?.status !== 'continued')) throw new Error('previous transfer must finish with this exact executor before another rotation');
      verifyContextHandoffContinuation(prior.handoffPacket, normalized.handoffPacket, { successorTaskId: prior.successorTaskId, accounting: prior.acceptedHandoff.accounting });
    }
  }
  return planNewDispatch(registry, normalized, timestamp);
}

function planNewDispatch(registry, normalized, timestamp) {
  const canCreateAndConfirm = normalized.hostCapabilities.createTask
    && normalized.hostCapabilities.returnTaskIdentity;
  if (!canCreateAndConfirm) {
    const missing = [];
    if (!normalized.hostCapabilities.createTask) missing.push('createTask');
    if (!normalized.hostCapabilities.returnTaskIdentity) missing.push('returnTaskIdentity');
    const fallback = {
      ...normalized,
      state: 'continuation-only',
      hostOutcome: 'unavailable',
      reason: `host capabilities unavailable: ${missing.join(', ')}`,
      deferredAt: timestamp,
    };
    return plan({ ...registry, updatedAt: timestamp, handoffs: [...registry.handoffs, fallback] }, {
      handoffId: fallback.id,
      state: fallback.state,
      currentTaskAction: fallbackTaskAction(fallback),
      reason: normalized.continuationIntent === 'same_phase' ? `${fallback.reason}; keep the unfinished phase with its current executor` : `${fallback.reason}; current accepted phase closes with the ready continuation artifact`,
    });
  }

  const progress = evaluateProgressContinuation({ attemptKey: normalized.dispatchAttemptKey });
  const nextRegistry = {
    ...registry,
    updatedAt: timestamp,
    handoffs: [...registry.handoffs, normalized],
  };
  return plan(nextRegistry, {
    handoffId: normalized.id,
    state: normalized.state,
    progress: { ...progress, hostGoalDirective: goalDirective(progress) },
    ...(normalized.handoffPacket ? { currentTaskAction: 'suspend' } : {}),
    hostAction: {
      kind: 'create-successor-task',
      host: normalized.successor.host,
      targetRef: normalized.successor.targetRef,
      interrupt: false,
      handoffId: normalized.id,
      dispatchAttemptKey: normalized.dispatchAttemptKey,
      title: normalized.successor.title,
      goal: normalized.successor.goal,
      prompt: normalized.successor.prompt,
      expectedEntryIdentity: normalized.expectedEntryIdentity,
      pendingAttempts: normalized.pendingAttempts,
      hostCapabilities: normalized.hostCapabilities,
      ...(normalized.handoffPacket ? { handoffPacket: normalized.handoffPacket, entryRequired: true, nativeGoalTransferred: false } : {}),
      ...(normalized.continuationIntent === 'same_phase' ? { continuationIntent: 'same_phase', phaseAccepted: false } : {}),
      ...(normalized.requireContinuationReceipt ? { requireContinuationReceipt: true } : {}),
    },
    reason: normalized.continuationIntent === 'same_phase' ? 'same-phase recovery recorded at a safe boundary; the host authority owner may create one successor without passing the phase' : 'accepted phase recorded; host adapter may create exactly one compact successor task',
  });
}

function requireDispatchAttempt(input, record) {
  const attemptKey = lifecycleHandoffText(input?.dispatchAttemptKey, 'dispatchAttemptKey', 2048);
  if (attemptKey !== record.dispatchAttemptKey) throw new Error('dispatchAttemptKey is stale or belongs to another handoff');
}

function planConfirm(registry, input, timestamp) {
  requireLifecycleHandoffSchema(input);
  const record = handoffById(registry, input);
  requireCurrentLifecycleMain(input, record.currentTaskId);
  requireDispatchAttempt(input, record);
  const successorTaskId = lifecycleHandoffText(input.successorTaskId, 'successorTaskId', 256);
  const successorGoal = lifecycleHandoffText(input.successorGoal, 'successorGoal', 1024);
  if (successorTaskId === record.currentTaskId) throw new Error('successorTaskId must identify a fresh task');
  if (successorGoal !== record.successor.goal) throw new Error('successorGoal does not match the dispatched next phase goal');
  if (['confirmed', 'entered'].includes(record.state)) {
    if (successorTaskId !== record.successorTaskId || successorGoal !== record.confirmedGoal) {
      throw new Error('confirmed successor identity cannot be replaced');
    }
    return plan(registry, {
      status: 'current',
      mutates: false,
      handoffId: record.id,
      state: record.state,
      currentTaskAction: record.handoffPacket && record.state === 'confirmed' ? 'suspend' : acceptedTaskAction(record),
      reason: 'successor identity is already confirmed',
    });
  }
  if (record.state !== 'awaiting-host-confirmation'
    && !(record.continuationIntent === 'same_phase' && record.state === 'continuation-only' && record.hostOutcome === 'ambiguous')) {
    throw new Error(`handoff state ${record.state} cannot confirm a host-created successor`);
  }
  const confirmed = {
    ...record,
    state: 'confirmed',
    successorTaskId,
    confirmedGoal: successorGoal,
    hostOutcome: 'created',
    confirmedAt: timestamp,
  };
  const confirmationAttemptKey = lifecycleHandoffFingerprint('lifecycle-confirmation', {
    dispatchAttemptKey: record.dispatchAttemptKey,
    successorTaskId,
    successorGoal,
  });
  const progress = evaluateProgressContinuation({
    previousAttemptKey: record.dispatchAttemptKey,
    attemptKey: confirmationAttemptKey,
  });
  return plan(replaceHandoff(registry, confirmed, timestamp), {
    handoffId: record.id,
    state: confirmed.state,
    currentTaskAction: record.handoffPacket ? 'suspend' : 'complete',
    progress: { ...progress, hostGoalDirective: record.handoffPacket ? 'suspend' : 'complete-current-task' },
    reason: record.handoffPacket ? 'successor identity confirmed; execution remains suspended until structured entry is verified'
      : 'host-returned successor task identifier and goal confirmed; current accepted task may end',
  });
}

function planDefer(registry, input, timestamp) {
  requireLifecycleHandoffSchema(input);
  const record = handoffById(registry, input);
  requireCurrentLifecycleMain(input, record.currentTaskId);
  requireDispatchAttempt(input, record);
  const hostOutcome = lifecycleHandoffText(input.hostOutcome, 'hostOutcome', 64);
  if (!['unavailable', 'failed', 'ambiguous'].includes(hostOutcome)) {
    throw new Error('hostOutcome must be unavailable, failed, or ambiguous');
  }
  const reason = lifecycleHandoffText(input.reason, 'reason', 1024);
  if (record.state === 'continuation-only') {
    if (record.continuationIntent === 'same_phase' && record.hostOutcome === 'ambiguous' && hostOutcome === 'failed') {
      if (!/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(input.creationAbsenceReceiptRef || '')) throw new Error('resolving ambiguous creation as failed requires an exact host absence receipt');
      const resolved = { ...record, hostOutcome: 'failed', creationAbsenceReceiptRef: input.creationAbsenceReceiptRef, reason, deferredAt: timestamp };
      return plan(replaceHandoff(registry, resolved, timestamp), { handoffId: record.id, state: record.state, currentTaskAction: 'continue', reason });
    }
    return plan(registry, {
      status: 'current',
      mutates: false,
      handoffId: record.id,
      state: record.state,
      currentTaskAction: fallbackTaskAction(record),
      reason: 'host fallback is already recorded; no repeated creation attempt is allowed',
    });
  }
  if (record.state !== 'awaiting-host-confirmation') {
    throw new Error(`handoff state ${record.state} cannot be deferred`);
  }
  const deferred = {
    ...record,
    state: 'continuation-only',
    hostOutcome,
    reason,
    deferredAt: timestamp,
  };
  const progress = waitingProgress(record, { runnableIndependentWork: record.continuationIntent === 'same_phase' && hostOutcome !== 'ambiguous' });
  return plan(replaceHandoff(registry, deferred, timestamp), {
    handoffId: record.id,
    state: deferred.state,
    currentTaskAction: fallbackTaskAction(deferred),
    progress: { ...progress, hostGoalDirective: record.continuationIntent === 'same_phase' ? goalDirective(progress) : 'complete-current-task' },
    reason: record.continuationIntent === 'same_phase' ? `host outcome ${hostOutcome} recorded; the unfinished phase is retained without repeating creation` : `host outcome ${hostOutcome} recorded; current accepted phase closes with the continuation artifact and no retry side effect`,
  });
}

function identityMismatches(expected, observed) {
  return ENTRY_IDENTITY_FIELDS
    .filter((field) => expected[field] !== observed[field])
    .map((field) => ({
      field,
      expected: expected[field],
      observed: observed[field],
      kind: IMMUTABLE_ENTRY_IDENTITY_FIELDS.has(field) ? 'immutable' : 'revalidatable',
    }));
}

function pendingAttemptContinuations(expected, observed) {
  const expectedIds = expected.map((item) => item.actionId).sort();
  const observedIds = observed.map((item) => item.actionId).sort();
  if (JSON.stringify(expectedIds) !== JSON.stringify(observedIds)) {
    throw new Error('observedPendingAttempts must contain exactly the carried actionId values');
  }
  return observed.map((item) => {
    const previous = expected.find((candidate) => candidate.actionId === item.actionId);
    const progress = evaluateProgressContinuation({
      previousAttemptKey: previous.attemptKey,
      attemptKey: item.attemptKey,
      blocker: item.blocker,
      runnableIndependentWork: item.runnableIndependentWork,
      resumeEvent: item.resumeEvent,
    });
    return {
      actionId: item.actionId,
      ...progress,
      hostGoalDirective: goalDirective(progress),
    };
  });
}

function planEnter(registry, input, timestamp) {
  requireLifecycleHandoffSchema(input);
  const record = handoffById(registry, input);
  if (input.actorRole !== 'successor') throw new Error('actorRole must be successor');
  const actorTaskId = lifecycleHandoffText(input.actorTaskId, 'actorTaskId', 256);
  const observedGoal = lifecycleHandoffText(input.observedGoal, 'observedGoal', 1024);
  if (!['confirmed', 'entered'].includes(record.state)) {
    throw new Error(`handoff state ${record.state} has no confirmed successor entry`);
  }
  if (actorTaskId !== record.successorTaskId) throw new Error('actorTaskId does not match the confirmed successor task');
  if (observedGoal !== record.confirmedGoal) throw new Error('observedGoal does not match the confirmed successor goal');
  const observedEntryIdentity = normalizeLifecycleEntryIdentity(input.observedEntryIdentity, 'observedEntryIdentity');
  const observedPendingAttempts = normalizeLifecyclePendingAttempts(input.observedPendingAttempts, 'observedPendingAttempts');
  let handoffVerification = null;
  if (record.handoffPacket) {
    handoffVerification = verifyContextHandoffEntry(record.handoffPacket, input.observedHandoff);
    if (contextHandoffDigest(input.observedHandoff.entryIdentity) !== contextHandoffDigest(observedEntryIdentity)) throw new Error('observed handoff and entry identities disagree');
    if (handoffVerification.status !== 'pass') return plan(registry, {
      status: 'revalidation-required', mutates: false, handoffId: record.id, state: record.state,
      currentTaskAction: 'suspend', successorTaskAction: 'continue-revalidation', handoffVerification,
      reason: 'structured entry lost or changed carried state; reconcile it before successor execution',
    });
  }
  const mismatches = identityMismatches(record.expectedEntryIdentity, observedEntryIdentity);
  const immutable = mismatches.filter((item) => item.kind === 'immutable');
  if (immutable.length > 0) {
    throw new Error(`immutable successor entry identity mismatch: ${immutable.map((item) => item.field).join(', ')}`);
  }
  const attemptContinuations = pendingAttemptContinuations(record.pendingAttempts, observedPendingAttempts);
  if (record.state === 'entered') {
    if (record.handoffPacket && contextHandoffDigest(record.acceptedHandoff) !== contextHandoffDigest(input.observedHandoff)) throw new Error('accepted handoff entry cannot be replaced');
    if (observedPendingAttempts.some((item) => item.resumeEvent !== '')) {
      throw new Error('successor entry resume event was already consumed');
    }
    if (JSON.stringify(record.acceptedEntryIdentity) !== JSON.stringify(observedEntryIdentity)
      || JSON.stringify(record.enteredPendingAttempts) !== JSON.stringify(observedPendingAttempts)) {
      throw new Error('entered successor identity cannot be replaced');
    }
    return plan(registry, {
      status: 'current',
      mutates: false,
      handoffId: record.id,
      state: record.state,
      currentTaskAction: acceptedTaskAction(record),
      successorTaskAction: acceptedSuccessorAction(record),
      entryMismatches: mismatches,
      attemptContinuations,
      reason: 'successor entry is already accepted',
    });
  }
  const revalidationEvidence = lifecycleHandoffTextList(input.revalidationEvidence, 'revalidationEvidence');
  if (mismatches.length > 0 && revalidationEvidence.length === 0) {
    return plan(registry, {
      status: 'revalidation-required',
      mutates: false,
      handoffId: record.id,
      state: record.state,
      currentTaskAction: 'complete',
      successorTaskAction: 'continue-revalidation',
      entryMismatches: mismatches,
      attemptContinuations,
      reason: 'entry identity changed at the normal convergence boundary; rerun only affected entry evidence and re-enter without asking for routine direction',
    });
  }
  const entered = {
    ...record,
    state: 'entered',
    enteredAt: timestamp,
    acceptedEntryIdentity: observedEntryIdentity,
    revalidationEvidence,
    enteredPendingAttempts: observedPendingAttempts.map((item) => ({ ...item, resumeEvent: '' })),
    ...(record.handoffPacket ? { acceptedHandoff: JSON.parse(JSON.stringify(input.observedHandoff)) } : {}),
  };
  return plan(replaceHandoff(registry, entered, timestamp), {
    handoffId: record.id,
    state: entered.state,
    currentTaskAction: acceptedTaskAction(entered),
    successorTaskAction: acceptedSuccessorAction(entered),
    entryMismatches: mismatches,
    attemptContinuations,
    handoffVerification,
    reason: mismatches.length > 0
      ? 'changed runtime or authority identity was revalidated with bounded evidence; successor entry accepted'
      : 'successor revalidated exact repository, runtime, truth, phase-goal, and continuation identities',
  });
}

function planRefresh(registry, input, timestamp) {
  requireLifecycleHandoffSchema(input);
  const record = handoffById(registry, input);
  requireCurrentLifecycleMain(input, record.currentTaskId);
  requireDispatchAttempt(input, record);
  if (!record.handoffPacket || record.state !== 'confirmed') throw new Error('refresh requires a confirmed structured handoff before entry');
  if (input.previousPacketDigest !== record.handoffPacket.packetDigest) throw new Error('refresh packet identity is stale');
  verifyContextHandoffRefresh(record.handoffPacket, input.handoffPacket);
  const state = contextHandoffState(input.handoffPacket);
  const refreshed = { ...record, handoffPacket: JSON.parse(JSON.stringify(input.handoffPacket)), expectedEntryIdentity: state.entryIdentity };
  return plan(replaceHandoff(registry, refreshed, timestamp), {
    handoffId: record.id, state: record.state, currentTaskAction: 'suspend', successorTaskAction: 'continue-revalidation',
    reason: 'canonical snapshot refreshed for the same confirmed successor; no creation or message action emitted',
  });
}

function planActivation(registry, input, timestamp, finish = false) {
  requireLifecycleHandoffSchema(input);
  const record = handoffById(registry, input);
  requireCurrentLifecycleMain(input, record.currentTaskId);
  requireDispatchAttempt(input, record);
  if (record.continuationIntent !== 'same_phase' || record.state !== 'entered') throw new Error('continuation activation requires verified same-phase entry');
  const nextActionId = contextHandoffState(record.handoffPacket).nextActions[0].id;
  const attemptKey = lifecycleHandoffFingerprint('lifecycle-continue', { dispatchAttemptKey: record.dispatchAttemptKey, successorTaskId: record.successorTaskId, packetDigest: record.handoffPacket.packetDigest, nextActionId });
  let activation = record.continuationActivation;
  if (finish) {
    if (!activation || input.continuationAttemptKey !== attemptKey || input.successorTaskId !== record.successorTaskId || input.nextActionId !== nextActionId) throw new Error('continuation receipt does not match the accepted executor and action');
    if (!/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(input.receiptRef || '')) throw new Error('continuation needs a bounded host receipt reference');
    if (activation.status === 'continued' && activation.receiptRef !== input.receiptRef) throw new Error('accepted continuation receipt cannot be replaced');
    if (input.goalTransfer && !validGoalTransferReceipt(input.goalTransfer, record)) throw new Error('Goal transfer receipt does not match this executor');
    if (activation.status === 'continued' && JSON.stringify(activation.goalTransfer) !== JSON.stringify(input.goalTransfer)) throw new Error('accepted Goal transfer receipt cannot be replaced');
    activation = { ...activation, status: 'continued', receiptRef: input.receiptRef, completedAt: timestamp,
      ...(input.goalTransfer ? { goalTransfer: structuredClone(input.goalTransfer) } : {}) };
  } else if (!activation) {
    activation = { status: 'awaiting', attemptKey, successorTaskId: record.successorTaskId, nextActionId, startedAt: timestamp };
  }
  const done = activation.status === 'continued';
  const unchanged = record.continuationActivation?.status === activation.status;
  return plan(unchanged ? registry : replaceHandoff(registry, { ...record, continuationActivation: activation }, timestamp), {
    mutates: !unchanged, handoffId: record.id, state: record.state, status: done ? 'current' : 'waiting',
    currentTaskAction: done ? 'complete' : 'suspend', successorTaskAction: done ? 'continue' : '',
    reason: done ? 'host continuation receipt accepted; retire the old executor' : 'verified executor awaits an idempotent host continuation receipt',
  });
}

export function planLifecyclePhaseHandoffMutation(registry, command, input = {}, now = new Date()) {
  if (!validLifecyclePhaseHandoffRegistry(registry)) {
    throw new Error('lifecycle phase handoff state schema is invalid');
  }
  const timestamp = now.toISOString();
  if (command === 'dispatch') return planDispatch(registry, input, timestamp);
  if (command === 'confirm') return planConfirm(registry, input, timestamp);
  if (command === 'defer') return planDefer(registry, input, timestamp);
  if (command === 'enter') return planEnter(registry, input, timestamp);
  if (command === 'refresh') return planRefresh(registry, input, timestamp);
  if (command === 'activate') return planActivation(registry, input, timestamp);
  if (command === 'finish') return planActivation(registry, input, timestamp, true);
  throw new Error(`unsupported lifecycle phase handoff command: ${command}`);
}
