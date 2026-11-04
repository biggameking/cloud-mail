import { assessContextCapacity } from './context-management/capacity.mjs';
import { buildContextHandoffPacket, contextHandoffState } from './context-management/handoff.mjs';
import { verifyContextHandoffSources } from './context-evaluation/segment-source-check.mjs';
import { hostCapabilityRegistry } from '../../hooks/host-capability-registry.mjs';

const HOST_PORT_METHODS = ['authorizeRotation', 'createSuccessor', 'findSuccessor', 'observeSuccessor', 'readContinuation', 'ensureContinued'];
const GOAL_STATES = new Set(['absent', 'active', 'paused', 'unknown', 'unsupported']);
const GOAL_CARRIERS = new Set(['none', 'host-native', 'devrules-adapter', 'unknown']);

function hasGoalReader(host) {
  return typeof host.readGoalState === 'function' || typeof host.readNativeGoalState === 'function';
}

function hasRotationPort(host) {
  return HOST_PORT_METHODS.every(key => typeof host?.[key] === 'function') && hasGoalReader(host)
    && host.capabilities?.quiescentCreation === true && host.capabilities?.idempotentContinuation === true;
}

// Existing hook/Goal support is not evidence that this rotation port is bound.
// Supplied bindings are declarations only; live acceptance needs host receipts.
export function contextRotationHostCoverage({ bindings = {} } = {}) {
  return Object.values(hostCapabilityRegistry().hosts).map(profile => ({
    hostId: profile.id, hostIntegration: profile.adapterStatus,
    existingContextSupport: profile.support['conversation.context-management']?.mode ?? 'unavailable',
    existingGoalSupport: profile.support['goal.persistence']?.mode ?? 'unavailable',
    sourceBindings: profile.id === 'pi' ? ['sdk-owned-session', 'sdk-to-native-cli-continuation'] : [],
    rotationPort: hasRotationPort(bindings[profile.id]) ? 'declared-unverified' : 'unbound',
    automaticRotationVerified: false,
  }));
}

async function readRotationGoalState(host, request) {
  if (typeof host.readGoalState === 'function') {
    const observed = await host.readGoalState(request);
    const exact = observed?.schemaVersion === 1 && observed.hostId === request.hostId
      && observed.sourceTaskId === request.sourceTaskId && GOAL_STATES.has(observed.state) && GOAL_CARRIERS.has(observed.carrier)
      && /^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(observed.evidenceRef || '');
    const absent = exact && observed.state === 'absent' && observed.carrier === 'none';
    const transfer = exact && observed.state === 'active' && ['host-native', 'devrules-adapter'].includes(observed.carrier) && observed.canRebind === true
      && host.capabilities?.goalExecutionTransfer === true && typeof host.rebindGoalExecution === 'function'
      && typeof observed.goalId === 'string' && observed.goalId.trim() && /^sha256:[a-f0-9]{64}$/.test(observed.stateDigest || '');
    return { canRotate: Boolean(absent || transfer), needsTransfer: Boolean(transfer), goalId: observed?.goalId, stateDigest: observed?.stateDigest,
      hostId: request.hostId, state: exact ? observed.state : 'unknown', carrier: exact ? observed.carrier : 'unknown',
      reason: absent ? 'host-bound read proves no persistent Goal carrier is active' : transfer ? 'host can release and independently verify the existing Goal executor at this settled boundary'
        : 'persistent Goal state must keep its current owner until this host proves execution can be rebound without resetting state or budget' };
  }
  // Preserve the already published port; only source-bound observed absence
  // qualifies. Third-party adapters need not implement this legacy method.
  const observed = await host.readNativeGoalState({ sourceTaskId: request.sourceTaskId });
  return { canRotate: observed?.state === 'absent' && observed.sourceTaskId === request.sourceTaskId,
    hostId: request.hostId, state: GOAL_STATES.has(observed?.state) ? observed.state : 'unknown', reason: 'legacy source-bound Goal read; active or unknown carriers retain their owner' };
}

// The lifecycle registry owns persistence. This executor receives that owner's
// locked commands, and a host port; it does not own a scheduler or Goal store.
export async function executeContextRotationCycle(input = {}, { host = {}, apply = false, enabled = false, repo, runCommand, readRegistry } = {}) {
  const result = (outcome, reason, fields = {}) => ({ schemaVersion: 1, outcome, reason, phaseAccepted: false,
    nativeGoalTransferred: goalTransferVerified ? true : goalTransferAttempted ? null : false, currentTaskAction: 'continue', ...fields });
  let record;
  let goalTransferAttempted = false, goalTransferVerified = false;
  try {
    const stored = await readRegistry();
    if (!stored.available) return result('fail', stored.error, { currentTaskAction: 'suspend' });
    record = stored.registry.handoffs.find(item => item.id === input.handoffId);
    if (record && (record.continuationIntent !== 'same_phase' || record.currentTaskId !== input.state.sourceTaskId
      || record.initiativeId !== input.state.initiativeId || record.currentPhaseId !== input.state.phaseId)) return result('fail', 'rotation identity does not own the recorded transfer', { currentTaskAction: 'suspend' });
    // A saved effect is reconciled before evaluating new pressure or stop flags.
    // Disabling policy cannot turn an unknown old creation into a safe replay.
    if (record?.continuationActivation?.status === 'continued') return result('continued', 'accepted continuation already completed', { currentTaskAction: 'complete', successorTaskId: record.successorTaskId, handoffId: record.id,
      dispatchAttemptKey: record.dispatchAttemptKey, continuationAttemptKey: record.continuationActivation.attemptKey,
      nextActionId: record.continuationActivation.nextActionId, nativeGoalTransferred: Boolean(record.continuationActivation.goalTransfer) });
    if (record?.state === 'continuation-only' && ['failed', 'unavailable'].includes(record.hostOutcome)) return result('continue-current', record.reason, { handoffId: record.id });
    if (!record) {
      if (input.phaseAccepted && (input.explicitStopAfterPhase || !input.nextPhaseAuthorized)) return result('stop-after-current-phase', 'accepted phase has no authorized next work', { phaseAccepted: true, currentTaskAction: 'complete' });
      if (input.phaseAccepted) return result('lifecycle-phase-handoff', 'accepted phases use the existing cross-phase owner', { phaseAccepted: true });
      const capacity = assessContextCapacity(input.capacity);
      if (capacity.recommendation !== 'handoff-at-boundary') return result(capacity.recommendation, capacity.reason, { capacity });
      if (input.freshWorkingSetTokens !== undefined && input.freshWorkingSetTokens !== null) {
        if (!Number.isSafeInteger(input.freshWorkingSetTokens) || input.freshWorkingSetTokens < 0) throw new Error('freshWorkingSetTokens must be a nonnegative integer or null');
        if (capacity.ceilingTokens !== null && input.capacity.nextWorkTokens !== null && input.capacity.handoffReserveTokens !== null
          && input.freshWorkingSetTokens + input.capacity.nextWorkTokens + input.capacity.handoffReserveTokens >= capacity.ceilingTokens) return result('split-work', 'the next atomic work does not fit even after a fresh-context transfer', { capacity });
      }
      if (!enabled) return result('prepared', 'rotation policy is disabled; no host operation was issued', { packet: buildContextHandoffPacket(input.state), capacity });
      if (!apply) return result('dry-run', 'execution requires apply; no registry or host mutation', { packet: buildContextHandoffPacket(input.state), capacity });
    } else if (!apply) return result('dry-run', 'saved transfer needs reconciliation; dry-run performs no host operation', { currentTaskAction: record.hostOutcome === 'failed' || record.hostOutcome === 'unavailable' ? 'continue' : 'suspend', handoffId: record.id });
    const ready = hasRotationPort(host);
    if (!ready) return result('host-unavailable', 'host must provide exact creation reconciliation, quiescent entry and idempotent continuation', { currentTaskAction: record && !['failed', 'unavailable'].includes(record.hostOutcome) ? 'suspend' : 'continue' });
    const authority = await host.authorizeRotation({ handoffId: input.handoffId, sourceTaskId: input.state.sourceTaskId,
      initiativeId: input.state.initiativeId, targetRef: record?.successor.targetRef ?? input.successor.targetRef, operation: record ? 'recover' : 'create' });
    if (authority?.authorized !== true || authority.sourceTaskId !== input.state.sourceTaskId
      || authority.initiativeId !== input.state.initiativeId || authority.targetRef !== (record?.successor.targetRef ?? input.successor.targetRef)) return result('authority-required', 'host authority does not match this exact source and target', { currentTaskAction: record ? 'suspend' : 'continue' });
    const goalState = await readRotationGoalState(host, { hostId: record?.successor.host ?? input.successor.host, sourceTaskId: input.state.sourceTaskId,
      handoffId: input.handoffId, dispatchAttemptKey: record?.dispatchAttemptKey });
    if (!goalState.canRotate) return result('retain-native-goal-owner', goalState.reason, { currentTaskAction: record || goalState.state === 'paused' ? 'suspend' : 'continue', goalState });
    const command = async (name, values) => {
      const output = await runCommand(name, values);
      if (output.status === 'fail') throw new Error(output.error || output.reason || 'transfer command failed');
      record = output.handoffs.find(item => item.id === input.handoffId);
      return output;
    };
    const main = () => ({ schemaVersion: 1, handoffId: record.id, actorRole: 'main', actorTaskId: record.currentTaskId, dispatchAttemptKey: record.dispatchAttemptKey });
    let creation;
    if (!record) {
      const state = structuredClone(input.state);
      state.accounting.handoffs += 1;
      const packet = buildContextHandoffPacket(state);
      const dispatched = await command('dispatch', { schemaVersion: 1, handoffId: input.handoffId, initiativeId: state.initiativeId,
        continuationIntent: 'same_phase', actorRole: 'main', actorTaskId: state.sourceTaskId, currentPhaseId: state.phaseId, nextPhaseId: state.phaseId,
        acceptance: null, capacity: input.capacity, requireContinuationReceipt: true, entryIdentity: state.entryIdentity, successor: { ...input.successor, goal: state.objective.text },
        hostCapabilities: { createTask: true, returnTaskIdentity: true }, pendingAttempts: input.pendingAttempts ?? [], handoffPacket: packet });
      if (dispatched.hostAction) {
        // Intent is durable before the one non-idempotent creation call. Any
        // exception or malformed result is ambiguous, never proof of absence.
        try { creation = await host.createSuccessor(dispatched.hostAction); } catch { creation = { status: 'unknown' }; }
      }
    }
    if (record.state === 'awaiting-host-confirmation' || record.state === 'continuation-only') {
      creation ??= await host.findSuccessor({ handoffId: record.id, dispatchAttemptKey: record.dispatchAttemptKey });
      const exact = creation?.dispatchAttemptKey === record.dispatchAttemptKey;
      if (exact && creation.status === 'created' && typeof creation.taskId === 'string' && creation.taskId.trim()
        && creation.goal === record.successor.goal) {
        await command('confirm', { ...main(), successorTaskId: creation.taskId, successorGoal: creation.goal });
      } else {
        const knownFailure = exact && creation.status === 'failed' && creation.definitelyNotCreated === true
          && /^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(creation.receiptRef || '');
        if (record.state === 'awaiting-host-confirmation') await command('defer', { ...main(), hostOutcome: knownFailure ? 'failed' : 'ambiguous',
          reason: knownFailure ? 'Host proves no successor was created.' : 'Creation outcome needs exact host readback; no creation replay is allowed.' });
        else if (knownFailure) await command('defer', { ...main(), hostOutcome: 'failed', creationAbsenceReceiptRef: creation.receiptRef, reason: 'Host readback proves the ambiguous request created no successor.' });
        return result(knownFailure ? 'continue-current' : 'await-host-confirmation', record.reason, { currentTaskAction: knownFailure ? 'continue' : 'suspend', handoffId: record.id });
      }
    }
    if (record.state === 'confirmed') {
      const freshPacket = buildContextHandoffPacket({ ...input.state, accounting: {
        ...input.state.accounting, handoffs: Math.max(input.state.accounting.handoffs, contextHandoffState(record.handoffPacket).accounting.handoffs),
      } });
      if (freshPacket.packetDigest !== record.handoffPacket.packetDigest) await command('refresh', { ...main(), previousPacketDigest: record.handoffPacket.packetDigest, handoffPacket: freshPacket });
      const observation = await host.observeSuccessor({ handoffId: record.id, dispatchAttemptKey: record.dispatchAttemptKey, successorTaskId: record.successorTaskId,
        packet: record.handoffPacket, pendingAttempts: record.pendingAttempts });
      if (observation?.successorTaskId !== record.successorTaskId || observation?.dispatchAttemptKey !== record.dispatchAttemptKey) return result('revalidation-required', 'entry readback is not from the confirmed successor', { currentTaskAction: 'suspend', successorTaskId: record.successorTaskId });
      const entered = await command('enter', { schemaVersion: 1, handoffId: record.id, actorRole: 'successor', actorTaskId: observation.successorTaskId,
        observedGoal: observation.goal, observedEntryIdentity: observation.entryIdentity, observedPendingAttempts: observation.pendingAttempts,
        revalidationEvidence: observation.revalidationEvidence ?? [], observedHandoff: observation.handoff });
      if (entered.state !== 'entered') return result('revalidation-required', entered.reason, { currentTaskAction: 'suspend', handoffVerification: entered.handoffVerification });
    }
    if (!record.continuationActivation) {
      if ((await verifyContextHandoffSources(record.handoffPacket, { repo })).status !== 'pass') return result('revalidation-required', 'workspace changed after entry and before continuation', { currentTaskAction: 'suspend' });
      await command('activate', main());
    }
    const activation = record.continuationActivation;
    // The host port MUST deduplicate by this persisted key and independently
    // read back continuation. A plain send_message callback is insufficient.
    const request = { handoffId: record.id, dispatchAttemptKey: record.dispatchAttemptKey, continuationAttemptKey: activation.attemptKey,
      successorTaskId: record.successorTaskId, nextActionId: activation.nextActionId };
    let receipt = await host.readContinuation(request);
    let goalTransfer = null;
    if (receipt?.status !== 'continued') {
      if ((await verifyContextHandoffSources(record.handoffPacket, { repo })).status !== 'pass') return result('revalidation-required', 'changed workspace needs a host continuation readback before replay', { currentTaskAction: 'suspend' });
      if (goalState.needsTransfer) {
        goalTransferAttempted = true;
        goalTransfer = await host.rebindGoalExecution({ ...request, sourceTaskId: input.state.sourceTaskId,
          goalId: goalState.goalId, stateDigest: goalState.stateDigest });
        if (goalTransfer?.status !== 'transferred' || goalTransfer.sourceTaskId !== input.state.sourceTaskId
          || goalTransfer.successorTaskId !== record.successorTaskId || goalTransfer.goalId !== goalState.goalId
          || goalTransfer.stateDigest !== goalState.stateDigest || goalTransfer.carrier !== goalState.carrier
          || !/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(goalTransfer.receiptRef || '')) return result('await-goal-transfer', 'Goal executor transfer lacks exact source and successor readback', { currentTaskAction: 'suspend', successorTaskId: record.successorTaskId });
        goalTransferVerified = true;
      }
      receipt = await host.ensureContinued(request);
    }
    // Host continuation readback carries the already completed transfer after
    // an interruption; it must not rely on a now changed Goal working state.
    goalTransfer ??= receipt?.goalTransfer ?? null;
    if (goalState.needsTransfer && receipt?.status === 'continued') goalTransferAttempted = true;
    if (goalState.needsTransfer && (!goalTransfer || goalTransfer.status !== 'transferred' || goalTransfer.sourceTaskId !== input.state.sourceTaskId
      || goalTransfer.successorTaskId !== record.successorTaskId || goalTransfer.goalId !== goalState.goalId
      || goalTransfer.stateDigest !== goalState.stateDigest || goalTransfer.carrier !== goalState.carrier
      || !/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(goalTransfer.receiptRef || ''))) return result('await-goal-transfer', 'continued executor has no exact Goal ownership receipt', { currentTaskAction: 'suspend' });
    if (goalState.needsTransfer) goalTransferVerified = true;
    if (receipt?.status !== 'continued' || receipt.continuationAttemptKey !== activation.attemptKey
      || receipt.successorTaskId !== record.successorTaskId || receipt.nextActionId !== activation.nextActionId) return result('await-continuation', 'verified entry awaits exact idempotent host continuation readback', { currentTaskAction: 'suspend', successorTaskId: record.successorTaskId });
    // Entry freshness was proven before activation; never re-enter an accepted
    // snapshot after the new executor has legitimately changed the files.
    await command('finish', { ...main(), continuationAttemptKey: receipt.continuationAttemptKey, successorTaskId: receipt.successorTaskId,
      nextActionId: receipt.nextActionId, receiptRef: receipt.receiptRef, ...(goalTransfer ? { goalTransfer } : {}) });
    return result('continued', 'fresh executor verified and continuation read back', { currentTaskAction: 'complete', successorTaskId: record.successorTaskId, handoffId: record.id,
      dispatchAttemptKey: record.dispatchAttemptKey, continuationAttemptKey: activation.attemptKey, nextActionId: activation.nextActionId, nativeGoalTransferred: Boolean(goalTransfer) });
  } catch (error) {
    return result('fail', error.message || 'rotation failed', { currentTaskAction: record ? 'suspend' : 'continue', handoffId: record?.id ?? input?.handoffId });
  }
}
