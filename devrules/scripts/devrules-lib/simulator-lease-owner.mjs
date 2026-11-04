function sameProjectId(left, right) {
  return String(left || '').trim().toLowerCase() === String(right || '').trim().toLowerCase();
}

function ownerMatchesLease(owner, lease) {
  if (owner.projectId && !sameProjectId(owner.projectId, lease.projectId)) return false;
  if (owner.projectIds.length > 0 && !owner.projectIds.some((projectId) => sameProjectId(projectId, lease.projectId))) return false;
  if (owner.taskId && owner.taskId !== lease.taskId) return false;
  if (owner.taskIds.length > 0 && !owner.taskIds.includes(lease.taskId)) return false;
  if (lease.ownerPid !== null && lease.ownerPid !== undefined && owner.pid === lease.ownerPid) {
    if (lease.ownerStartedAt && owner.startedAt) return lease.ownerStartedAt === owner.startedAt;
    return true;
  }
  return Boolean(owner.projectId || owner.projectIds.length > 0) && (!owner.taskId && owner.taskIds.length === 0
    ? true : owner.taskId === lease.taskId || owner.taskIds.includes(lease.taskId));
}

function ownerAttribution(owner, lease) {
  const projectIds = [owner.projectId, ...owner.projectIds].filter(Boolean);
  const taskIds = [owner.taskId, ...owner.taskIds].filter(Boolean);
  return {
    project: projectIds.length === 0
      ? 'unknown'
      : projectIds.some((projectId) => sameProjectId(projectId, lease.projectId)) ? 'same-project' : 'other-project',
    task: taskIds.length === 0
      ? 'unknown'
      : taskIds.includes(lease.taskId) ? 'same-task' : 'other-task',
  };
}

export function snapshotSimulatorOwners(owners, lease) {
  const targeted = owners.filter((owner) => owner.udids.includes(String(lease.udid).toUpperCase()));
  const unresolved = owners.filter((owner) => owner.udids.length === 0);
  const conflictingPid = targeted.some((owner) => (
    lease.ownerPid !== null && lease.ownerPid !== undefined && owner.pid === lease.ownerPid
      && lease.ownerStartedAt && owner.startedAt && lease.ownerStartedAt !== owner.startedAt
  ));
  const attributions = targeted.map((owner) => ownerAttribution(owner, lease));
  return {
    targeted,
    unresolved,
    trusted: targeted.some((owner) => ownerMatchesLease(owner, lease)),
    conflictingPid,
    summary: {
      exactOwnerCount: targeted.length,
      unresolvedOwnerCount: unresolved.length,
      sameProjectOwnerCount: attributions.filter((owner) => owner.project === 'same-project').length,
      otherProjectOwnerCount: attributions.filter((owner) => owner.project === 'other-project').length,
      sameTaskOwnerCount: attributions.filter((owner) => owner.task === 'same-task').length,
      otherTaskOwnerCount: attributions.filter((owner) => owner.task === 'other-task').length,
      unknownAttributionOwnerCount: attributions.filter((owner) => owner.project === 'unknown' || owner.task === 'unknown').length,
    },
  };
}
