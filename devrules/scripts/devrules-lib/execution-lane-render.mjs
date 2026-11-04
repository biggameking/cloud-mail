function formatWeight(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(1) : 'unknown';
}

export function renderExecutionLaneResult(result) {
  const lines = [
    `Execution lane ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.filePath || 'unknown'}`,
  ];
  for (const [lane, capacity] of Object.entries(result.capacities || {})) {
    const mode = result.capacityModes?.[lane] ? ` mode=${result.capacityModes[lane]}` : '';
    lines.push(`- ${lane}: capacity=${capacity}${mode}`);
  }
  if (result.reason) lines.push(result.reason);
  if (result.resourceCapacity) {
    const resource = result.resourceCapacity;
    const memory = resource.memory || {};
    const processSlots = resource.processSlots || {};
    const limiting = Array.isArray(resource.limitingSignals) && resource.limitingSignals.length
      ? `; limiting=${resource.limitingSignals.join(',')}`
      : '';
    lines.push(
      `Resource admission: ${resource.startAllowed ? 'available' : 'blocked'}; requested=${formatWeight(resource.requestedUnits)}, live=${formatWeight(resource.capacity)}, remaining=${formatWeight(resource.remainingCapacity)}, target=${resource.targetCapacity ?? 'unknown'}, soft-upper=${resource.softUpperCapacity ?? 'unknown'}; memory-free=${memory.freePercent ?? 'unknown'}%, headroom=${formatWeight(resource.memoryHeadroomUnits)} units (${resource.memoryHeadroomSufficient ? 'fits' : 'insufficient'}); process-slots=${processSlots.startAllowed ? 'available' : 'blocked'}; observed-heavy=${formatWeight(resource.observedHeavyCount)}; foreign-heavy=${formatWeight(resource.foreignHeavyCount)}; expired-ready=${resource.expiredReadyCount ?? 0}${limiting}`,
    );
    const inventory = resource.heavyProcessInventory;
    if (inventory) {
      lines.push(`Process lifecycle: active-units=${inventory.safety?.activeUnitCount ?? inventory.units?.length ?? 0}, residual-processes=${inventory.safety?.residualProcessCount ?? inventory.residualProcesses?.length ?? 0}, unknown-activity=${inventory.safety?.unknownActivityCount ?? 0}`);
    }
  }
  if (result.migration?.changed) {
    lines.push(`Registry migration pending: schema ${result.migration.fromSchemaVersion} -> 2; next applied lane command will persist it.`);
  }
  if (result.trustInitialization) {
    lines.push(`Dispatch trust: ${result.trustInitialization.status}; initialized=${result.trustInitialization.initialized ? 'yes' : 'no'}`);
  }
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.entry) {
    const owner = result.entry.ownerProjectId || result.entry.projectId;
    const workload = result.entry.workloadProjectId ? ` workload=${result.entry.workloadProjectId}` : '';
    const processBinding = result.entry.processIdentity ? ` pid=${result.entry.processIdentity.pid}` : '';
    const parkedReason = result.entry.parkedReason ? ` parked-reason=${result.entry.parkedReason}` : '';
    lines.push(`Attempt: owner=${owner}${workload} task=${result.entry.taskId} ${result.entry.lane} state=${result.state} weight=${formatWeight(result.entry.resourceWeight || 1)} kind=${result.entry.workloadKind || 'legacy-heavy'}${processBinding}${parkedReason} priority=${result.entry.priority?.score ?? 4}/10 band=${result.entry.priority?.band || 'standard'}`);
  }
  for (const entry of result.entries || []) {
    const owner = entry.ownerProjectId || entry.projectId;
    const workload = entry.workloadProjectId ? ` workload=${entry.workloadProjectId}` : '';
    const state = entry.effectiveState || entry.state;
    const occupancy = entry.occupiesCapacity === false ? ' occupies-capacity=no' : '';
    const processBinding = entry.processIdentity ? ` pid=${entry.processIdentity.pid}` : '';
    const parkedReason = entry.parkedReason ? ` parked-reason=${entry.parkedReason}` : '';
    lines.push(`- ${entry.lane} owner=${owner}${workload} task=${entry.taskId}: ${state}${occupancy} weight=${formatWeight(entry.resourceWeight || 1)} kind=${entry.workloadKind || 'legacy-heavy'}${processBinding}${parkedReason} priority=${entry.priority?.score ?? 4}/10 band=${entry.priority?.band || 'standard'}${entry.yieldRequest ? ' yield-requested=yes' : ''}`);
  }
  for (const candidate of result.resumeCandidates || []) {
    lines.push(`Resource ready: ${candidate.projectId}/${candidate.taskId} lane=${candidate.lane}`);
  }
  for (const request of result.yieldRequests || []) {
    lines.push(`Safe yield requested: ${request.ownerProjectId}/${request.ownerTaskId} -> ${request.requesterProjectId}/${request.requesterTaskId}`);
  }
  if (result.yieldRequested) lines.push('Safe yield pending: finish the current atomic command, then run matching lane-yield.');
  if (result.command === 'lane-claim') {
    lines.push(`Start allowed: ${result.startAllowed ? 'yes' : 'no'}`);
  }
  if (!result.applied && result.status === 'dry-run') {
    lines.push('Dry-run only; pass --apply to mutate the device-local execution lane registry.');
  }
  return lines.join('\n');
}
