export function withMaintenanceEvidence(plan) {
  const deferredChecks = [
    ['managedProcesses', 'cleanManagedProcesses'],
    ['taskArtifacts', 'cleanTaskArtifacts'],
    ['hostCompanion', 'cleanHostCompanionProcesses'],
  ].filter(([owner, enabled]) => plan.policy?.[enabled] === true && plan[owner]?.available !== true)
    .map(([owner]) => ({ owner, reason: plan[owner]?.error || 'audit evidence unavailable' }));
  if (deferredChecks.length) return { ...plan, deferredChecks };
  if (!Object.hasOwn(plan, 'deferredChecks')) return plan;
  const { deferredChecks: _previousChecks, ...current } = plan;
  return current;
}

export function blockedMaintenancePlan(plan, detail) {
  return {
    ...plan,
    applied: false,
    status: 'blocked',
    results: plan.actions.map((action) => ({
      ...action,
      applied: false,
      deferred: true,
      detail,
    })),
  };
}
