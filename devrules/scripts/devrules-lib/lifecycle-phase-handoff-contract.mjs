import { contextHandoffState, verifyContextHandoffEntry } from './context-management/handoff.mjs';
import { assessContextCapacity } from './context-management/capacity.mjs';

const SCHEMA_VERSION = 1;

function validPacketRecord(record) {
  if (record.handoffPacket === undefined) return true;
  try {
    const state = contextHandoffState(record.handoffPacket);
    return state.initiativeId === record.initiativeId && state.sourceTaskId === record.currentTaskId && state.phaseId === record.nextPhaseId
      && (record.continuationIntent !== 'same_phase' || record.successor.goal === state.objective.text)
      && (record.state !== 'entered' || verifyContextHandoffEntry(record.handoffPacket, record.acceptedHandoff).status === 'pass');
  } catch { return false; }
}

function validContinuation(record) {
  if (record.continuationIntent === undefined) return validAcceptance(record.acceptance) && record.currentPhaseId !== record.nextPhaseId;
  if (record.continuationIntent !== 'same_phase' || record.acceptance !== null || record.currentPhaseId !== record.nextPhaseId || !record.handoffPacket) return false;
  try { return assessContextCapacity(record.capacity).recommendation === 'handoff-at-boundary'; } catch { return false; }
}

export const LIFECYCLE_HANDOFF_STATES = new Set([
  'awaiting-host-confirmation',
  'confirmed',
  'continuation-only',
  'entered',
]);

export const ENTRY_IDENTITY_FIELDS = Object.freeze([
  'repository',
  'git',
  'devrulesRuntime',
  'projectTruth',
  'phaseGoal',
  'continuationArtifact',
]);

export const IMMUTABLE_ENTRY_IDENTITY_FIELDS = new Set([
  'repository',
  'continuationArtifact',
]);

export function isLifecycleHandoffText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validTextList(value) {
  return Array.isArray(value) && value.every(isLifecycleHandoffText);
}

function validEntryIdentity(value) {
  return isObject(value)
    && ENTRY_IDENTITY_FIELDS.every((field) => isLifecycleHandoffText(value[field]));
}

function validPendingAttempt(value) {
  return isObject(value)
    && isLifecycleHandoffText(value.actionId)
    && isLifecycleHandoffText(value.attemptKey)
    && isLifecycleHandoffText(value.blocker)
    && typeof value.runnableIndependentWork === 'boolean'
    && (value.resumeEvent === '' || value.resumeEvent === 'resource-ready');
}

function validAcceptance(value) {
  return isObject(value)
    && value.status === 'passed'
    && isLifecycleHandoffText(value.acceptedAt)
    && validTextList(value.evidence)
    && value.evidence.length > 0;
}

function validSuccessor(value) {
  return isObject(value)
    && isLifecycleHandoffText(value.host)
    && isLifecycleHandoffText(value.targetRef)
    && isLifecycleHandoffText(value.goal)
    && isLifecycleHandoffText(value.prompt)
    && typeof value.title === 'string';
}

function validHostCapabilities(value) {
  return isObject(value)
    && typeof value.createTask === 'boolean'
    && typeof value.returnTaskIdentity === 'boolean';
}

function validRecord(value) {
  return isObject(value)
    && isLifecycleHandoffText(value.id)
    && isLifecycleHandoffText(value.transitionKey)
    && isLifecycleHandoffText(value.initiativeId)
    && isLifecycleHandoffText(value.currentTaskId)
    && isLifecycleHandoffText(value.currentPhaseId)
    && isLifecycleHandoffText(value.nextPhaseId)
    && validContinuation(value)
    && validEntryIdentity(value.expectedEntryIdentity)
    && validSuccessor(value.successor)
    && validHostCapabilities(value.hostCapabilities)
    && Array.isArray(value.pendingAttempts)
    && value.pendingAttempts.every(validPendingAttempt)
    && isLifecycleHandoffText(value.dispatchAttemptKey)
    && LIFECYCLE_HANDOFF_STATES.has(value.state)
    && typeof value.successorTaskId === 'string'
    && typeof value.confirmedGoal === 'string'
    && typeof value.hostOutcome === 'string'
    && typeof value.reason === 'string'
    && isLifecycleHandoffText(value.createdAt)
    && typeof value.confirmedAt === 'string'
    && typeof value.deferredAt === 'string'
    && typeof value.enteredAt === 'string'
    && (value.acceptedEntryIdentity === null || validEntryIdentity(value.acceptedEntryIdentity))
    && validTextList(value.revalidationEvidence)
    && Array.isArray(value.enteredPendingAttempts)
    && value.enteredPendingAttempts.every(validPendingAttempt)
    && validPacketRecord(value)
    && (value.requireContinuationReceipt === undefined || (value.continuationIntent === 'same_phase' && typeof value.requireContinuationReceipt === 'boolean'))
    && (value.continuationActivation === undefined || validActivation(value));
}

function validActivation(record) {
  const activation = record.continuationActivation;
  return record.continuationIntent === 'same_phase' && record.state === 'entered' && isObject(activation)
    && ['awaiting', 'continued'].includes(activation.status)
    && isLifecycleHandoffText(activation.attemptKey)
    && activation.successorTaskId === record.successorTaskId
    && activation.nextActionId === contextHandoffState(record.handoffPacket).nextActions[0].id
    && isLifecycleHandoffText(activation.startedAt)
    && (activation.status !== 'continued' || (/^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(activation.receiptRef || '') && isLifecycleHandoffText(activation.completedAt)))
    && (activation.goalTransfer === undefined || validGoalTransferReceipt(activation.goalTransfer, record));
}

export function validGoalTransferReceipt(receipt, record) {
  return isObject(receipt) && receipt.status === 'transferred' && receipt.sourceTaskId === record.currentTaskId
    && receipt.successorTaskId === record.successorTaskId && isLifecycleHandoffText(receipt.goalId)
    && /^sha256:[a-f0-9]{64}$/.test(receipt.stateDigest || '')
    && ['host-native', 'devrules-adapter'].includes(receipt.carrier)
    && /^host-receipt:[A-Za-z0-9._:-]{1,256}$/.test(receipt.receiptRef || '');
}

export function emptyLifecyclePhaseHandoffRegistry() {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: '',
    handoffs: [],
  };
}

export function validLifecyclePhaseHandoffRegistry(value) {
  if (!isObject(value)
    || value.schemaVersion !== SCHEMA_VERSION
    || typeof value.updatedAt !== 'string'
    || !Array.isArray(value.handoffs)
    || !value.handoffs.every(validRecord)) {
    return false;
  }
  const ids = value.handoffs.map((handoff) => handoff.id);
  const transitionKeys = value.handoffs.map((handoff) => handoff.transitionKey);
  return new Set(ids).size === ids.length
    && new Set(transitionKeys).size === transitionKeys.length;
}
