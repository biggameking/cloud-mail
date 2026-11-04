function leaseKind(lease) {
  return lease?.leaseKind || 'persistent';
}

export function renderSimulatorLeaseResult(result) {
  const lines = [
    `Simulator lease ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.filePath || 'unknown'}`,
    `Leases: ${(result.leases || []).length}`,
  ];
  const ownership = result.ownership;
  if (ownership) {
    const requested = ownership.requested || {};
    const requester = [requested.projectId, requested.taskId, requested.udid].filter(Boolean).join('/') || 'none';
    lines.push(`Requester: ${requester}`);
    if (ownership.scope === 'unscoped') {
      lines.push('Ownership view: UNSCOPED — do not describe any lease as another task without requester identity.');
    } else {
      const exact = ownership.exactActive;
      lines.push(`Ownership view: active=${ownership.activeLeaseCount}, current-task=${ownership.currentTaskActiveLeaseCount}, same-project=${ownership.sameProjectActiveLeaseCount}, other-project=${ownership.otherProjectActiveLeaseCount}, project-wide-task-mutex=${ownership.projectWideTaskMutex ? 'yes' : 'no'}`);
      if (exact) lines.push(`Exact UDID ${exact.udid}: ${exact.relation}${ownership.exactResourceConflict ? ' — blocks this exact resource only' : ' — no exact-resource conflict'}`);
      else if (requested.udid) lines.push(`Exact UDID ${requested.udid}: no active lease; history-only records do not count as occupancy.`);
      if ((ownership.exactActiveRecords || []).length > 1) {
        const records = ownership.exactActiveRecords.map((record) => `${record.relation}=${record.projectId || 'unknown'}/${record.taskId || 'unknown'}`).join('; ');
        lines.push(`Exact UDID active records: ${records}`);
      }
      if (ownership.sameProjectOtherResourceActive) lines.push('Parallelism: same-project lease(s) on another UDID are not a project-wide mutex; check declared project-family capacity before claiming another slot.');
    }
  }
  if (result.reason) lines.push(result.reason);
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.errorCode) lines.push(`Conflict code: ${result.errorCode}`);
  if (result.conflict?.scope) lines.push(`Conflict scope: ${result.conflict.scope}`);
  for (const state of result.states || []) {
    lines.push(`- ${state.projectId}/${state.taskId}: ${state.udid} [${state.leaseState}] ${state.reason}`);
    if (state.ownerSummary && (state.ownerSummary.exactOwnerCount > 0 || state.ownerSummary.unresolvedOwnerCount > 0)) {
      lines.push(`  owner evidence: exact=${state.ownerSummary.exactOwnerCount}, same-project=${state.ownerSummary.sameProjectOwnerCount}, other-project=${state.ownerSummary.otherProjectOwnerCount}, same-task=${state.ownerSummary.sameTaskOwnerCount}, other-task=${state.ownerSummary.otherTaskOwnerCount}, unresolved=${state.ownerSummary.unresolvedOwnerCount}`);
    }
  }
  if (result.lease) lines.push(`- ${result.lease.projectId}/${result.lease.taskId}: ${result.lease.udid} (${result.lease.deviceFamily || 'legacy-unknown-family'}, ${leaseKind(result.lease)}, ${result.lease.state})`);
  if (result.releasedLeases?.length) lines.push(`Released leases: ${result.releasedLeases.length}`);
  if (result.recoveryPlans?.length) lines.push(`Recovery plans: ${result.recoveryPlans.length}`);
  if (!result.applied && result.status === 'dry-run') lines.push('Dry-run only; pass --apply to mutate the device-local lease registry.');
  return lines.join('\n');
}
