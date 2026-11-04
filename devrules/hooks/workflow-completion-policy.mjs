const ENFORCED_LEVELS = new Set(['gate', 'hard']);
const COMPLETION_MODES = new Set(['advisory', 'enforced']);
const SHA256 = /^sha256:[a-f0-9]{64}$/;

export function resolveCompletionGateMode({
  explicitMode = '',
  enforcement = 'advisory',
  topLevelEnforcement = '',
} = {}) {
  if (ENFORCED_LEVELS.has(String(topLevelEnforcement || ''))
    || ENFORCED_LEVELS.has(String(enforcement || 'advisory'))) return 'enforced';
  const requested = String(explicitMode || '');
  if (COMPLETION_MODES.has(requested)) return requested;
  return 'advisory';
}

export function enforcedRouteIds(plan) {
  return new Set((plan?.activations || [])
    .filter(({ governance }) => governance?.completionGateMode === 'enforced')
    .map(({ routeId }) => routeId));
}

export function hasEnforcedCompletionRoute(plan) {
  return enforcedRouteIds(plan).size > 0;
}

export function isSealedSkillReceipt(observation, obligation) {
  if (!observation || observation.status !== 'satisfied' || observation.proofKind !== 'skill-receipt') return false;
  if (!SHA256.test(String(observation.digest || ''))) return false;
  const reference = String(observation.reference || '');
  return reference === `receipt:skills-dispatch/${obligation.id}`
    || reference.startsWith(`receipt:skills-dispatch/${obligation.id}@`);
}

export function completionCapabilityCoverage(plan, evidence, {
  stage = 'before_completion',
  requiredAtRank,
} = {}) {
  const routeIds = enforcedRouteIds(plan);
  if (!routeIds.size) {
    return {
      required: false,
      status: 'not-required',
      unresolved: [],
      substitutions: [],
    };
  }
  const rank = requiredAtRank instanceof Map
    ? requiredAtRank
    : new Map([['activation', 0], ['before_completion', 1], ['pre_release', 2]]);
  const stageRank = rank.get(stage) ?? 1;
  const observations = new Map((evidence?.observations || []).map((item) => [item.obligationId, item]));
  const dueObligations = (plan?.obligations || []).filter((item) => (
    routeIds.has(item.routeId)
    && item.requirement === 'required'
    && (rank.get(item.requiredAt) ?? 1) <= stageRank
  ));
  const unresolved = [];
  const substitutions = [];

  const hostCompletion = plan?.host?.guarantees?.completionGate === true;
  if (!hostCompletion) unresolved.push({ capability: 'completion-gate', reason: 'host-missing-completion-gate' });

  for (const capability of plan?.host?.missingCapabilities || []) {
    if (capability === 'skill-dispatch') {
      const skills = dueObligations.filter((item) => item.kind === 'skill');
      const missing = skills.filter((item) => !isSealedSkillReceipt(observations.get(item.obligationId), item));
      if (skills.length && missing.length === 0) {
        substitutions.push({
          capability,
          mode: 'sealed-receipt-fallback',
          obligations: skills.map(({ obligationId }) => obligationId),
        });
      } else {
        unresolved.push({
          capability,
          reason: skills.length ? 'missing-sealed-skill-receipt' : 'required-skill-obligation-not-found',
          obligations: missing.map(({ obligationId }) => obligationId),
        });
      }
      continue;
    }
    if (capability === 'context-injection') {
      const reads = dueObligations.filter((item) => item.kind === 'read');
      const missing = reads.filter((item) => {
        const observation = observations.get(item.obligationId);
        return !observation
          || observation.status !== 'satisfied'
          || !['workflow-read', 'host-event', 'command-receipt'].includes(observation.proofKind);
      });
      if (reads.length && missing.length === 0) {
        substitutions.push({
          capability,
          mode: 'recorded-read-fallback',
          obligations: reads.map(({ obligationId }) => obligationId),
        });
      } else {
        unresolved.push({
          capability,
          reason: reads.length ? 'missing-read-receipt' : 'required-read-obligation-not-found',
          obligations: missing.map(({ obligationId }) => obligationId),
        });
      }
      continue;
    }
    unresolved.push({ capability, reason: 'no-safe-capability-fallback' });
  }
  for (const capability of plan?.host?.missingCanonicalCapabilities || []) {
    unresolved.push({ capability, reason: 'canonical-capability-unavailable' });
  }
  for (const capability of plan?.host?.degradedCanonicalCapabilities || []) {
    unresolved.push({ capability, reason: 'canonical-capability-degraded' });
  }
  return {
    required: true,
    status: unresolved.length ? 'blocked' : substitutions.length ? 'receipt-backed' : 'native',
    unresolved,
    substitutions,
  };
}
