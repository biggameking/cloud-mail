const INACTIVE_STATES = new Set(['PROVEN_INACTIVE', 'INTERRUPTED']);

export const SIMULATOR_LEASE_RELATIONS = Object.freeze({
  UNSCOPED: 'unscoped',
  SAME_TASK_EXACT_UDID: 'same-task-exact-udid',
  SAME_PROJECT_EXACT_UDID: 'same-project-exact-udid',
  OTHER_PROJECT_EXACT_UDID: 'other-project-exact-udid',
  EXACT_UDID_UNATTRIBUTED: 'exact-udid-unattributed',
  SAME_TASK_OTHER_UDID: 'same-task-other-udid',
  SAME_PROJECT_OTHER_UDID: 'same-project-other-udid',
  OTHER_PROJECT: 'other-project',
  UNATTRIBUTED: 'unattributed',
});

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizedUdid(value) {
  return String(value || '').trim().toUpperCase();
}

function sameUdid(left, right) {
  const a = normalizedUdid(left);
  const b = normalizedUdid(right);
  return a.length > 0 && a === b;
}

function sameProjectId(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function leaseKind(lease) {
  return lease?.leaseKind || 'persistent';
}

function normalizedRequester(input = {}) {
  return {
    projectId: nonEmpty(input.projectId) ? String(input.projectId).trim() : null,
    taskId: nonEmpty(input.taskId) ? String(input.taskId).trim() : null,
    udid: nonEmpty(input.udid) ? normalizedUdid(input.udid) : null,
  };
}

function leaseRelation(lease, requester) {
  const exactUdid = Boolean(requester.udid) && sameUdid(lease.udid, requester.udid);
  const sameProject = Boolean(requester.projectId) && sameProjectId(lease.projectId, requester.projectId);
  const sameTask = sameProject && Boolean(requester.taskId) && lease.taskId === requester.taskId;

  if (!requester.projectId && !requester.taskId && !requester.udid) return SIMULATOR_LEASE_RELATIONS.UNSCOPED;
  if (exactUdid) {
    if (sameTask) return SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID;
    if (sameProject) return SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_EXACT_UDID;
    if (requester.projectId) return SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT_EXACT_UDID;
    return SIMULATOR_LEASE_RELATIONS.EXACT_UDID_UNATTRIBUTED;
  }
  if (sameTask) return SIMULATOR_LEASE_RELATIONS.SAME_TASK_OTHER_UDID;
  if (sameProject) return SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_OTHER_UDID;
  if (requester.projectId) return SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT;
  return SIMULATOR_LEASE_RELATIONS.UNATTRIBUTED;
}

function activeLeaseRecord(lease) {
  return !lease.releasedAt && !INACTIVE_STATES.has(lease.state);
}

/**
 * Build a requester-scoped view without changing lease ownership or recovery
 * policy. This is deliberately diagnostic: it makes exact-resource conflicts
 * distinguishable from same-project work on another resource and from an
 * unscoped registry report.
 */
export function summarizeSimulatorLeaseOwnership(leases = [], input = {}) {
  const requester = normalizedRequester(input);
  const records = Array.isArray(leases) ? leases.map((lease) => ({
    projectId: lease.projectId,
    taskId: lease.taskId,
    udid: lease.udid,
    deviceFamily: lease.deviceFamily || '',
    leaseKind: leaseKind(lease),
    state: lease.state,
    active: activeLeaseRecord(lease),
    relation: leaseRelation(lease, requester),
  })) : [];
  const active = records.filter((record) => record.active);
  const exactActiveRecords = requester.udid
    ? active.filter((record) => sameUdid(record.udid, requester.udid))
    : [];
  // A malformed or hand-merged registry can contain more than one active
  // record for an exact UDID. Prefer a conflicting record for the compact
  // summary so the renderer cannot hide it behind the current task's record.
  const exactConflictingRecords = exactActiveRecords.filter((record) => (
    record.relation !== SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID
  ));
  const exactActive = exactConflictingRecords[0] || exactActiveRecords[0] || null;
  const sameProjectRelations = new Set([
    SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID,
    SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_EXACT_UDID,
    SIMULATOR_LEASE_RELATIONS.SAME_TASK_OTHER_UDID,
    SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_OTHER_UDID,
  ]);
  const currentTaskRelations = new Set([
    SIMULATOR_LEASE_RELATIONS.SAME_TASK_EXACT_UDID,
    SIMULATOR_LEASE_RELATIONS.SAME_TASK_OTHER_UDID,
  ]);
  const otherProjectRelations = new Set([
    SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT_EXACT_UDID,
    SIMULATOR_LEASE_RELATIONS.OTHER_PROJECT,
  ]);
  const sameProjectOtherResource = active.some((record) => [
    SIMULATOR_LEASE_RELATIONS.SAME_TASK_OTHER_UDID,
    SIMULATOR_LEASE_RELATIONS.SAME_PROJECT_OTHER_UDID,
  ].includes(record.relation));
  const exactResourceConflict = requester.udid === null
    ? null
    : exactConflictingRecords.length > 0;

  return {
    requested: requester,
    scope: requester.udid ? 'exact-udid' : requester.projectId || requester.taskId ? 'project-task' : 'unscoped',
    exactActive,
    exactActiveRecords,
    exactConflictingRecords,
    exactResourceConflict,
    activeLeaseCount: active.length,
    currentTaskActiveLeaseCount: active.filter((record) => currentTaskRelations.has(record.relation)).length,
    sameProjectActiveLeaseCount: active.filter((record) => sameProjectRelations.has(record.relation)).length,
    otherProjectActiveLeaseCount: active.filter((record) => otherProjectRelations.has(record.relation)).length,
    sameProjectOtherResourceActive: sameProjectOtherResource,
    projectWideTaskMutex: false,
    records,
  };
}
