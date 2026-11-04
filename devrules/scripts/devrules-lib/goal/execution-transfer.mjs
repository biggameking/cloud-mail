import crypto from 'node:crypto';
import { assertGoal, emptyGoalRuntimeState, goalSnapshot, GOAL_SCHEMA_VERSION, requiredGoalText } from './contract.mjs';

const MAX_BYTES = 128 * 1024;
function digest(state) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(goalSnapshot(state))).digest('hex')}`;
}
function snapshot(state) {
  const value = goalSnapshot(state);
  assertGoal(value.goal);
  if (value.corrupt || value.schemaVersion !== GOAL_SCHEMA_VERSION) throw new Error('cannot transfer corrupt Goal state');
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_BYTES) throw new Error('Goal transfer exceeds bounded capacity');
  return value;
}
function identity(input) {
  const transfer = Object.fromEntries(['attemptKey', 'sourceSessionId', 'successorSessionId', 'receiptRef'].map(key =>
    [key, requiredGoalText(input[key], key, 300)]));
  if (transfer.sourceSessionId === transfer.successorSessionId) throw new Error('Goal transfer requires a fresh session');
  if (!/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(transfer.receiptRef)) throw new Error('Goal transfer needs a host receipt');
  return transfer;
}
export function goalExecutionStateDigest(state) { return digest(snapshot(state)); }
export function goalExecutionIsReleased(state) { return state?.executionTransfer?.status === 'released'; }

export function createGoalExecutionReleaseEvent(state, input) {
  const value = snapshot(state);
  const transfer = identity(input);
  if (goalExecutionIsReleased(value)) throw new Error('Goal execution already belongs to a successor');
  if (value.sessionId !== transfer.sourceSessionId) throw new Error('Goal transfer source does not own execution');
  if (value.continuation || value.waiting || ['running', 'cancelling'].includes(value.managedRun?.status)) {
    throw new Error('Goal transfer needs a settled boundary without pending execution or external wait');
  }
  return { schemaVersion: GOAL_SCHEMA_VERSION, kind: 'goal_execution_released', goalId: value.goal.id,
    transfer: { ...transfer, stateDigest: digest(value), status: 'released' } };
}

// The source branch release is persisted before this bounded checkpoint can be
// adopted. The host independently reads both native branches; this event is not
// permission to create another Goal or to resume a paused one.
export function createGoalExecutionImportEvent(releasedState, input) {
  const value = snapshot(releasedState);
  const transfer = identity(input);
  if (!goalExecutionIsReleased(value) || Object.entries(transfer).some(([key, item]) => value.executionTransfer[key] !== item)) {
    throw new Error('Goal import does not match the exact source release');
  }
  return { schemaVersion: GOAL_SCHEMA_VERSION, kind: 'goal_execution_imported', goalId: value.goal.id,
    snapshot: value, snapshotDigest: digest(value), transfer };
}

export function applyGoalExecutionTransferEvent(current, event) {
  if (event?.schemaVersion !== GOAL_SCHEMA_VERSION) throw new Error('invalid Goal transfer schema');
  if (event.kind === 'goal_execution_released') {
    const expected = createGoalExecutionReleaseEvent(current, event.transfer);
    if (JSON.stringify(expected) !== JSON.stringify(event)) throw new Error('Goal release does not match current canonical state');
    return { ...goalSnapshot(current), executionTransfer: structuredClone(event.transfer) };
  }
  if (event.kind !== 'goal_execution_imported' || current.goal) throw new Error('Goal import requires an empty target carrier');
  const value = snapshot(event.snapshot);
  if (event.goalId !== value.goal.id || event.snapshotDigest !== digest(value)
    || JSON.stringify(createGoalExecutionImportEvent(value, event.transfer)) !== JSON.stringify(event)) {
    throw new Error('Goal import checkpoint or release digest changed');
  }
  const next = { ...emptyGoalRuntimeState(), ...value, sessionId: event.transfer.successorSessionId,
    sessionGeneration: value.sessionGeneration + 1, branchEpoch: value.branchEpoch + 1,
    executionTransfer: { ...value.executionTransfer, status: 'adopted' } };
  return next;
}
