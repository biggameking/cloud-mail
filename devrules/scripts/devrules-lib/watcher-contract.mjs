import crypto from 'node:crypto';

export const WATCHER_SCHEMA_VERSION = 2;
export const MISSION_STATES = ['draft', 'active', 'paused', 'stopped', 'completed'];
export const ITEM_STATES = ['queued', 'claimed', 'waiting', 'completed', 'blocked', 'uncertain', 'verifying'];
export const TERMINAL_STATES = ['stopped', 'completed'];

export function digest(value) {
  function canonical(v) {
    if (Array.isArray(v)) return v.map(canonical);
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.keys(v).sort().map((key) => [key, canonical(v[key])]));
  }
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}

export function text(value, field, max = 2_000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\r\n\0]/u.test(value)) {
    throw new Error(`${field} must be one non-empty line (max ${max})`);
  }
  return value.trim();
}
export const optionalText = (value, field, max) => value == null || value === '' ? '' : text(value, field, max);
export function safeId(value, field = 'id') {
  const id = text(value, field, 120);
  if (!/^[a-z0-9][a-z0-9._-]*$/u.test(id) || ['__proto__', 'constructor', 'prototype'].includes(id)) throw new Error(`invalid ${field}`);
  return id;
}
export function integer(value, field, minimum, maximum) {
  const number = typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) throw new Error(`${field} must be an integer from ${minimum} to ${maximum}`);
  return number;
}
export function stringList(value, field, { required = false, ids = false } = {}) {
  if (!Array.isArray(value) || (required && !value.length)) throw new Error(`${field} must be an array${required ? ' with at least one entry' : ''}`);
  const result = value.map((entry) => ids ? safeId(entry, field) : text(entry, field, 1_000));
  if (new Set(result).size !== result.length) throw new Error(`${field} must not contain duplicates`);
  return result;
}
export function atTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error('watcher timestamp is invalid');
  return date;
}
export function contractDigest(mission) {
  return digest({ id: mission.id, objective: mission.objective, goalRef: mission.goalRef, criteria: mission.criteria, revision: mission.contractRevision });
}
export function planningSubjectDigest(mission) {
  return digest({ contract: contractDigest(mission), controlEpoch: mission.controlEpoch ?? 0,
    status: mission.status, work: mission.workItems.map(({ updatedAt, ...item }) => item),
    planNoProgress: mission.planNoProgress });
}
export const criterionIds = (mission) => mission.criteria.map((_, index) => `c${index + 1}`);
export function itemById(mission, id) {
  const result = mission.workItems.find((item) => item.id === safeId(id, 'item'));
  if (!result) throw new Error(`unknown watcher work item: ${id}`);
  return result;
}
export function missionById(registry, id) {
  const result = registry.missions.find((mission) => mission.id === safeId(id, 'mission'));
  if (!result) throw new Error(`unknown watcher mission: ${id}`);
  return result;
}
export function requireActive(mission) {
  if (mission.status !== 'active') throw new Error(`mission must be active; current state is ${mission.status}`);
}
export function requireLease(mission, options, now) {
  requireActive(mission);
  const item = itemById(mission, options.item || mission.lease?.itemId);
  const lease = mission.lease;
  if (!lease || lease.itemId !== item.id || lease.token !== text(options.lease, 'lease', 100)
    || lease.fence !== item.lastAttempt?.fence || Date.parse(lease.expiresAt) <= now.getTime()) throw new Error('stale or foreign watcher lease');
  if (item.status !== 'claimed') throw new Error(`work item is ${item.status}, not claimed`);
  return item;
}
export function budgetAvailable(item) {
  return item.attempts < item.maxAttempts && item.noProgress < 3;
}
export function missionSummary(mission) {
  const counts = Object.fromEntries(ITEM_STATES.map((state) => [state, 0]));
  for (const item of mission.workItems) counts[item.status] += 1;
  const lease = mission.lease;
  return { id: mission.id, name: mission.name, status: mission.status, objectiveDigest: mission.objectiveDigest,
    contractDigest: contractDigest(mission), goalRef: mission.goalRef, counts, updatedAt: mission.updatedAt,
    lease: lease ? { owner: lease.owner, itemId: lease.itemId, fence: lease.fence, expiresAt: lease.expiresAt } : null };
}

// The subject excludes bookkeeping timestamps and lease renewal, but includes
// authority state, the full contract, attempt identity and accepted results.
export function verificationSubject(mission, command, options) {
  const item = command === 'complete' ? null : itemById(mission, options.item || mission.lease?.itemId);
  const subject = { schemaVersion: 1, command, missionId: mission.id, status: mission.status,
    contractDigest: contractDigest(mission), controlEpoch: mission.controlEpoch ?? 0, goalRef: mission.goalRef, criteria: mission.criteria, itemId: item?.id || null,
    criterionIds: item ? item.criterionIds : criterionIds(mission),
    work: item ? { ...item, updatedAt: undefined } : mission.workItems.map(({ updatedAt, ...entry }) => entry),
    lease: item && mission.lease ? { token: mission.lease.token, fence: mission.lease.fence, contextId: mission.lease.contextId } : null };
  return { ...subject, subjectDigest: digest(subject) };
}

export function validateVerification(result, subject, now) {
  if (!result || typeof result !== 'object' || result.schemaVersion !== 1 || result.decision !== 'pass') throw new Error('independent verification did not pass');
  if (result.subjectDigest !== subject.subjectDigest) throw new Error('verification subject is stale or foreign');
  const ids = stringList(result.criterionIds, 'verified criterionIds', { required: true, ids: true });
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...subject.criterionIds].sort())) throw new Error('verification must cover exactly the requested criteria');
  const verifierId = text(result.verifierId, 'verifierId', 300);
  const verifierContextId = text(result.verifierContextId, 'verifierContextId', 300);
  const work = Array.isArray(subject.work) ? subject.work : [subject.work];
  if (work.some((item) => [item?.lastAttempt?.contextId, item?.lastAttempt?.executionContextId].includes(verifierContextId))) {
    throw new Error('executor cannot accept its own result or final mission');
  }
  const observedAt = atTime(result.observedAt).getTime();
  const expiresAt = atTime(result.expiresAt).getTime();
  if (observedAt > now.getTime() || expiresAt <= now.getTime() || expiresAt <= observedAt) throw new Error('verification evidence is stale or future-dated');
  text(result.subjectRevision, 'subjectRevision', 1_000);
  if (!Array.isArray(result.evidence) || !result.evidence.length) throw new Error('verification requires observed evidence');
  const evidence = result.evidence.map((entry) => {
    text(entry?.ref, 'evidence.ref', 2_000);
    if (!/^sha256:[a-f0-9]{64}$/u.test(entry.digest)) throw new Error('evidence requires a content digest');
    return { ref: entry.ref, digest: entry.digest };
  });
  return { schemaVersion: 1, subjectDigest: subject.subjectDigest, contractDigest: subject.contractDigest,
    criterionIds: ids, verifierId, verifierContextId, subjectRevision: result.subjectRevision,
    observedAt: result.observedAt, expiresAt: result.expiresAt, evidence };
}

export function validateReconciliation(result, subject, now) {
  if (!result || result.schemaVersion !== 1 || result.subjectDigest !== subject.subjectDigest
    || !['applied', 'not-applied', 'unknown'].includes(result.outcome)) throw new Error('invalid or stale reconciliation');
  if (result.outcome === 'unknown') return { outcome: 'unknown' };
  if (result.quiesced !== true) throw new Error('old execution must be proven quiescent before recovery');
  const observedAt = atTime(result.observedAt).getTime();
  if (observedAt > now.getTime() || now.getTime() - observedAt > 300_000) throw new Error('reconciliation readback is not current');
  text(result.verifierContextId, 'reconciliation verifier', 300);
  if ([subject.work?.lastAttempt?.contextId, subject.work?.lastAttempt?.executionContextId].includes(result.verifierContextId)) throw new Error('executor cannot reconcile its own uncertain effects');
  text(result.evidence?.ref, 'reconciliation evidence', 2_000);
  if (!/^sha256:[a-f0-9]{64}$/u.test(result.evidence.digest)) throw new Error('reconciliation requires a readback digest');
  return { outcome: result.outcome, quiesced: true, observedAt: result.observedAt,
    verifierContextId: result.verifierContextId, evidence: structuredClone(result.evidence) };
}
