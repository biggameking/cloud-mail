import { createHash } from 'node:crypto';
import { contextHandoffDigest, contextHandoffState, renderContextHandoff } from './context-management/handoff.mjs';
import { assessContextCapacity } from './context-management/capacity.mjs';

import {
  ENTRY_IDENTITY_FIELDS,
  isLifecycleHandoffText,
} from './lifecycle-phase-handoff-contract.mjs';

const IDENTIFIER = /^[A-Za-z0-9._-]{1,128}$/;
const PENDING_ATTEMPT_BLOCKERS = new Set([
  'none',
  'resource',
  'user-presence',
  'external-state',
  'authority',
  'safety',
  'unresolved',
]);

function object(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${name} must be an object`);
  }
  return value;
}

export function lifecycleHandoffText(value, name, maxLength = 512, { oneLine = true } = {}) {
  if (!isLifecycleHandoffText(value)) throw new Error(`${name} is required`);
  const normalized = value.trim();
  if (oneLine && (normalized.includes('\n') || normalized.includes('\r'))) {
    throw new Error(`${name} must be one line`);
  }
  if (normalized.length > maxLength) throw new Error(`${name} must be at most ${maxLength} characters`);
  return normalized;
}

export function lifecycleHandoffIdentifier(value, name) {
  const normalized = lifecycleHandoffText(value, name, 128);
  if (!IDENTIFIER.test(normalized)) {
    throw new Error(`${name} must use 1-128 letters, numbers, dots, underscores, or hyphens`);
  }
  return normalized;
}

export function lifecycleHandoffTextList(value, name, { required = false, maxItems = 50 } = {}) {
  const values = value ?? [];
  if (!Array.isArray(values)) throw new Error(`${name} must be an array`);
  if (required && values.length === 0) throw new Error(`${name} must contain at least one item`);
  if (values.length > maxItems) throw new Error(`${name} must contain at most ${maxItems} items`);
  return values.map((item, index) => lifecycleHandoffText(item, `${name}[${index}]`, 1024));
}

export function requireLifecycleHandoffSchema(input) {
  if (input?.schemaVersion !== 1) throw new Error('input schemaVersion must be 1');
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, stableValue(value[key])]),
  );
}

export function lifecycleHandoffFingerprint(kind, value) {
  const digest = createHash('sha256')
    .update(JSON.stringify(stableValue(value)))
    .digest('hex');
  return `${kind}:v1:${digest}`;
}

export function normalizeLifecycleEntryIdentity(value, name = 'entryIdentity') {
  const source = object(value, name);
  return Object.fromEntries(
    ENTRY_IDENTITY_FIELDS.map((field) => [
      field,
      lifecycleHandoffText(source[field], `${name}.${field}`, 2048),
    ]),
  );
}

function normalizeAcceptance(value) {
  const source = object(value, 'acceptance');
  if (source.status !== 'passed') throw new Error('acceptance.status must be passed');
  const acceptedAt = lifecycleHandoffText(source.acceptedAt, 'acceptance.acceptedAt', 128);
  if (Number.isNaN(Date.parse(acceptedAt))) throw new Error('acceptance.acceptedAt must be an ISO-compatible date');
  return {
    status: 'passed',
    acceptedAt,
    evidence: lifecycleHandoffTextList(source.evidence, 'acceptance.evidence', { required: true }),
  };
}

function normalizeSuccessor(value) {
  const source = object(value, 'successor');
  const prompt = boundedSuccessorPrompt(source.prompt);
  return {
    host: lifecycleHandoffText(source.host, 'successor.host', 128),
    targetRef: lifecycleHandoffText(source.targetRef, 'successor.targetRef', 512),
    title: source.title == null || source.title === ''
      ? ''
      : lifecycleHandoffText(source.title, 'successor.title', 256),
    goal: lifecycleHandoffText(source.goal, 'successor.goal', 1024),
    prompt,
  };
}

function boundedSuccessorPrompt(value) {
  const prompt = lifecycleHandoffText(value, 'successor.prompt', 16 * 1024, { oneLine: false });
  if (Buffer.byteLength(prompt) > 16 * 1024) throw new Error('successor.prompt must fit 16 KiB without clipping handoff semantics');
  return prompt;
}

function normalizeHostCapabilities(value) {
  const source = object(value, 'hostCapabilities');
  for (const field of ['createTask', 'returnTaskIdentity']) {
    if (typeof source[field] !== 'boolean') throw new Error(`hostCapabilities.${field} must be boolean`);
  }
  return {
    createTask: source.createTask,
    returnTaskIdentity: source.returnTaskIdentity,
  };
}

export function normalizeLifecyclePendingAttempts(value, name = 'pendingAttempts') {
  const values = value ?? [];
  if (!Array.isArray(values)) throw new Error(`${name} must be an array`);
  if (values.length > 50) throw new Error(`${name} must contain at most 50 items`);
  const normalized = values.map((item, index) => {
    const source = object(item, `${name}[${index}]`);
    const actionId = lifecycleHandoffIdentifier(source.actionId, `${name}[${index}].actionId`);
    const attemptKey = lifecycleHandoffText(source.attemptKey, `${name}[${index}].attemptKey`, 2048);
    const blocker = lifecycleHandoffText(source.blocker, `${name}[${index}].blocker`, 64);
    if (!PENDING_ATTEMPT_BLOCKERS.has(blocker)) {
      throw new Error(`${name}[${index}].blocker is unsupported`);
    }
    if (typeof source.runnableIndependentWork !== 'boolean') {
      throw new Error(`${name}[${index}].runnableIndependentWork must be boolean`);
    }
    const resumeEvent = source.resumeEvent == null
      ? ''
      : lifecycleHandoffText(source.resumeEvent, `${name}[${index}].resumeEvent`, 64);
    if (resumeEvent !== '' && resumeEvent !== 'resource-ready') {
      throw new Error(`${name}[${index}].resumeEvent is unsupported`);
    }
    return {
      actionId,
      attemptKey,
      blocker,
      runnableIndependentWork: source.runnableIndependentWork,
      resumeEvent,
    };
  });
  if (new Set(normalized.map((item) => item.actionId)).size !== normalized.length) {
    throw new Error(`${name}.actionId values must be unique`);
  }
  return normalized.sort((a, b) => a.actionId.localeCompare(b.actionId));
}

export function requireCurrentLifecycleMain(input, currentTaskId = '') {
  if (input?.actorRole !== 'main') throw new Error('actorRole must be main');
  const actorTaskId = lifecycleHandoffText(input.actorTaskId, 'actorTaskId', 256);
  if (currentTaskId && actorTaskId !== currentTaskId) {
    throw new Error('actorTaskId does not own the current lifecycle phase');
  }
  return actorTaskId;
}

export function normalizeLifecycleDispatch(input, timestamp) {
  requireLifecycleHandoffSchema(input);
  const currentTaskId = requireCurrentLifecycleMain(input);
  const samePhase = input.continuationIntent === 'same_phase';
  if (!samePhase && input.continuationIntent !== 'cross_phase') throw new Error('continuationIntent must be cross_phase or same_phase');
  const handoffId = lifecycleHandoffIdentifier(input.handoffId, 'handoffId');
  const initiativeId = lifecycleHandoffIdentifier(input.initiativeId, 'initiativeId');
  const currentPhaseId = lifecycleHandoffIdentifier(input.currentPhaseId, 'currentPhaseId');
  const nextPhaseId = lifecycleHandoffIdentifier(input.nextPhaseId, 'nextPhaseId');
  if (samePhase ? currentPhaseId !== nextPhaseId : currentPhaseId === nextPhaseId) throw new Error(samePhase ? 'same-phase recovery must retain phase identity' : 'nextPhaseId must differ from currentPhaseId');
  const recoveryFields = {};
  if (samePhase) {
    if (input.acceptance !== null || input.handoffPacket === undefined) throw new Error('same-phase recovery requires a structured packet and acceptance=null; it cannot pass an unfinished phase');
    if (assessContextCapacity(input.capacity).recommendation !== 'handoff-at-boundary') throw new Error('same-phase recovery requires observed pressure or context regression at a safe boundary');
    recoveryFields.continuationIntent = 'same_phase';
    recoveryFields.capacity = JSON.parse(JSON.stringify(input.capacity));
    if (input.requireContinuationReceipt !== undefined) {
      if (typeof input.requireContinuationReceipt !== 'boolean') throw new Error('requireContinuationReceipt must be boolean');
      recoveryFields.requireContinuationReceipt = input.requireContinuationReceipt;
    }
  }
  const acceptance = samePhase ? null : normalizeAcceptance(input.acceptance);
  const expectedEntryIdentity = normalizeLifecycleEntryIdentity(input.entryIdentity);
  const successor = normalizeSuccessor(input.successor);
  const hostCapabilities = normalizeHostCapabilities(input.hostCapabilities);
  const pendingAttempts = normalizeLifecyclePendingAttempts(input.pendingAttempts);
  const packetFields = {};
  if (input.handoffPacket !== undefined) {
    const state = contextHandoffState(input.handoffPacket);
    if (state.initiativeId !== initiativeId || state.sourceTaskId !== currentTaskId || state.phaseId !== nextPhaseId
      || contextHandoffDigest(state.entryIdentity) !== contextHandoffDigest(expectedEntryIdentity)) throw new Error('handoff packet does not match the dispatched initiative, owner, phase or entry');
    if (samePhase && successor.goal !== state.objective.text) throw new Error('same-phase recovery must retain the canonical objective');
    packetFields.handoffPacket = JSON.parse(JSON.stringify(input.handoffPacket));
    successor.prompt = boundedSuccessorPrompt(`${successor.prompt}\n\n接手前读取既有交接记录 ${handoffId} 的最新交接包并核对现场；接手验证通过前不要修改项目。\n${renderContextHandoff(input.handoffPacket)}`);
  }
  const transitionKey = lifecycleHandoffFingerprint('lifecycle-transition', {
    initiativeId,
    currentTaskId,
    currentPhaseId,
    nextPhaseId,
  });
  const dispatchAttemptKey = lifecycleHandoffFingerprint('lifecycle-dispatch', {
    handoffId,
    transitionKey,
    acceptance,
    expectedEntryIdentity,
    successor,
    hostCapabilities,
    pendingAttempts,
    ...packetFields,
    ...recoveryFields,
  });
  return {
    id: handoffId,
    transitionKey,
    initiativeId,
    currentTaskId,
    currentPhaseId,
    nextPhaseId,
    acceptance,
    expectedEntryIdentity,
    successor,
    hostCapabilities,
    pendingAttempts,
    ...packetFields,
    ...recoveryFields,
    dispatchAttemptKey,
    state: 'awaiting-host-confirmation',
    successorTaskId: '',
    confirmedGoal: '',
    hostOutcome: '',
    reason: '',
    createdAt: timestamp,
    confirmedAt: '',
    deferredAt: '',
    enteredAt: '',
    acceptedEntryIdentity: null,
    revalidationEvidence: [],
    enteredPendingAttempts: [],
  };
}
