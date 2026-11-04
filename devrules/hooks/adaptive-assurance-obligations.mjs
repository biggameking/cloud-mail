import {
  bindAssuranceObligationSummary,
  readRequirementForRoute,
  skillRequirementForRoute,
} from './adaptive-assurance-core.mjs';

const STAGE_RANK = new Map([
  ['activation', 0],
  ['before_completion', 1],
  ['pre_release', 2],
]);
const REQUIREMENT_RANK = new Map([
  ['recommended', 0],
  ['required', 1],
]);

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function normalizeTarget(value) {
  return String(value || '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.\//, '')
    .replace(/^devrules\//, '');
}

function normalizedDescription(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function obligationKind(obligation) {
  return String(obligation?.kind || obligation?.type || '').trim();
}

function obligationProofKinds(obligation) {
  if (Array.isArray(obligation?.proofKinds)) {
    return unique(obligation.proofKinds.map(String));
  }
  if (Array.isArray(obligation?.allowedProofKinds)) {
    return unique(obligation.allowedProofKinds.map(String));
  }
  return [];
}

function canonicalObligation(obligation) {
  const output = {
    ...obligation,
    kind: obligationKind(obligation),
    proofKinds: obligationProofKinds(obligation),
  };
  delete output.type;
  delete output.allowedProofKinds;
  return output;
}

function obligationRouteIds(obligation) {
  return unique([
    ...(obligation.sourceRouteIds || []),
    obligation.routeId,
    obligation.sourceRouteId,
  ].filter(Boolean).map(String));
}

function obligationSourceIds(obligation) {
  return unique([
    ...(obligation.sourceObligationIds || []),
    obligation.obligationId,
  ].filter(Boolean).map(String));
}

function routeRelationForObligation(obligation, route) {
  const kind = obligationKind(obligation);
  const target = normalizeTarget(
    obligation.target || obligation.path || obligation.id,
  );
  const explicit = String(
    obligation.assuranceRelation || obligation.relation || '',
  )
    .trim()
    .toLowerCase()
    .replace(/[._\s]+/g, '-');

  if (explicit === 'direct' || explicit === 'primary') return 'direct';
  if (explicit === 'dependency' || explicit === 'dependency-only') {
    return 'dependency';
  }
  if (explicit === 'supplemental' || explicit === 'supporting') {
    return 'supplemental';
  }
  if (!route) return 'unknown';

  if (target && normalizeTarget(route.target) === target) {
    return route.dependencyOnly ? 'dependency' : 'direct';
  }
  if (
    target
    && (route.requiredReads || []).some(
      (item) => normalizeTarget(item) === target,
    )
  ) {
    return 'dependency';
  }
  if (kind === 'skill') {
    const skillId = String(obligation.id || obligation.target || '').trim();
    if ((route.requiredSkills || []).includes(skillId)) {
      return route.direct ? 'direct' : 'supplemental';
    }
  }
  if (route.direct) return 'direct';
  if (route.dependencyOnly) return 'dependency';
  if (route.supplemental) return 'supplemental';
  return 'unknown';
}

export function obligationIdentity(obligation) {
  const kind = obligationKind(obligation);
  if (kind === 'read') {
    return `read:${normalizeTarget(obligation.target)}`;
  }
  if (kind === 'skill') {
    return `skill:${String(obligation.id || obligation.target || '').trim()}`;
  }
  if (kind === 'artifact') {
    return `artifact:${normalizeTarget(obligation.target || obligation.id)}`;
  }
  if (kind === 'decision') {
    const fact = String(obligation.fact || '').trim();
    const outcomes = [...(obligation.allowedOutcomes || [])]
      .map(String)
      .sort()
      .join(',');
    const transition = obligation.activateRoute
      ? [
          obligation.activateRoute.routeId || '',
          [...(obligation.activateRoute.whenOutcomes || [])]
            .map(String)
            .sort()
            .join(','),
        ].join(':')
      : '';
    return `decision:${fact}:${outcomes}:${transition}`;
  }
  const target = normalizeTarget(obligation.target || '');
  const semanticId = normalizedDescription(
    obligation.description || obligation.id || '',
  );
  return `${kind}:${target}:${semanticId}`;
}

function intersect(left = [], right = []) {
  const set = new Set(right);
  return unique(left.filter((value) => set.has(value)));
}

function baselineRequirement(obligation) {
  if (
    Array.isArray(obligation.assuranceOriginalRequirements)
    && obligation.assuranceOriginalRequirements.includes('required')
  ) {
    return 'required';
  }
  return obligation.requirement === 'recommended'
    ? 'recommended'
    : 'required';
}

function ownerRank(obligation, routes) {
  const routeIds = obligationRouteIds(obligation);
  const routeDecisions = routeIds
    .map((routeId) => routes.get(routeId))
    .filter(Boolean);
  return [
    routeDecisions.some((route) => route.nonDowngradable) ? 1 : 0,
    routeDecisions.some((route) => route.direct) ? 1 : 0,
    REQUIREMENT_RANK.get(obligation.requirement) || 0,
    -(STAGE_RANK.get(obligation.requiredAt) || 0),
  ];
}

function compareRank(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function mergeObligations(currentInput, incomingInput, routes) {
  const current = canonicalObligation(currentInput);
  const incoming = canonicalObligation(incomingInput);
  const currentProof = obligationProofKinds(current);
  const incomingProof = obligationProofKinds(incoming);
  let selectedProofKinds = currentProof;
  if (currentProof.length > 0 && incomingProof.length > 0) {
    selectedProofKinds = intersect(currentProof, incomingProof);
    if (selectedProofKinds.length === 0) return null;
  } else if (incomingProof.length > 0) {
    selectedProofKinds = incomingProof;
  }

  const selected = (
    compareRank(ownerRank(incoming, routes), ownerRank(current, routes)) > 0
      ? incoming
      : current
  );
  const other = selected === current ? incoming : current;
  const requirement = (
    (REQUIREMENT_RANK.get(selected.requirement) || 0)
    >= (REQUIREMENT_RANK.get(other.requirement) || 0)
      ? selected.requirement
      : other.requirement
  );
  const requiredAt = (
    (STAGE_RANK.get(selected.requiredAt) || 0)
    <= (STAGE_RANK.get(other.requiredAt) || 0)
      ? selected.requiredAt
      : other.requiredAt
  );

  const currentSkip = Array.isArray(current.allowedSkipReasons)
    ? current.allowedSkipReasons
    : [];
  const incomingSkip = Array.isArray(incoming.allowedSkipReasons)
    ? incoming.allowedSkipReasons
    : [];

  return {
    ...other,
    ...selected,
    requirement,
    requiredAt,
    proofKinds: selectedProofKinds,
    allowedSkipReasons: intersect(currentSkip, incomingSkip),
    sourceRouteIds: unique([
      ...obligationRouteIds(current),
      ...obligationRouteIds(incoming),
    ]),
    sourceObligationIds: unique([
      ...obligationSourceIds(current),
      ...obligationSourceIds(incoming),
    ]),
    assuranceDisposition: 'deduplicated',
    assuranceOriginalRequirements: unique([
      ...(current.assuranceOriginalRequirements || [
        baselineRequirement(current),
      ]),
      ...(incoming.assuranceOriginalRequirements || [
        baselineRequirement(incoming),
      ]),
    ]),
  };
}

function requirementForObligation(obligation, receipt) {
  const baseline = baselineRequirement(obligation);
  const routes = new Map(
    (receipt?.routes || []).map((route) => [route.routeId, route]),
  );
  const routeIds = obligationRouteIds(obligation);
  if (routeIds.length === 0 || !receipt || receipt.status === 'fallback') {
    return baseline;
  }

  const decisions = routeIds.map((routeId) => {
    const route = routes.get(routeId);
    const relation = routeRelationForObligation(obligation, route);
    const context = {
      currentRequirement: baseline,
      authoredRequirement: baseline,
      originalRequirements: obligation.assuranceOriginalRequirements,
      relation,
      direct: relation === 'direct',
      dependencyOnly: relation === 'dependency',
      supplemental: relation === 'supplemental',
      userRequired: (
        obligation.userRequired === true
        || obligation.requirementSource
          === 'explicit-current-user-requirement'
      ),
      protectedOutcome: (
        obligation.protectedOutcome === true
        || obligation.protectedAction === true
      ),
      coreInvariant: obligation.coreInvariant === true,
      optional: obligation.optional === true,
    };
    return obligationKind(obligation) === 'skill'
      ? skillRequirementForRoute(receipt, routeId, context)
      : readRequirementForRoute(receipt, routeId, context);
  });
  return decisions.includes('required') ? 'required' : 'recommended';
}

function normalizeForProjection(obligation, { restoreBaseline = false } = {}) {
  const baseline = baselineRequirement(obligation);
  const requirement = restoreBaseline
    ? baseline
    : obligation.requirement === 'recommended'
      ? 'recommended'
      : 'required';
  return {
    ...canonicalObligation(obligation),
    requirement,
    sourceRouteIds: obligationRouteIds(obligation),
    sourceObligationIds: obligationSourceIds(obligation),
    assuranceDisposition: obligation.assuranceDisposition || 'retained',
    assuranceOriginalRequirements: unique([
      ...(obligation.assuranceOriginalRequirements || []),
      baseline,
    ]),
  };
}

export function applyAdaptiveAssuranceToObligations(
  obligations = [],
  receipt = null,
) {
  const normalized = obligations.map((obligation) => (
    normalizeForProjection(obligation, { restoreBaseline: true })
  ));
  if (!receipt || receipt.status === 'fallback') {
    const summary = summarizeAssuranceObligations(
      normalized,
      normalized.length,
    );
    return {
      obligations: normalized,
      ...summary,
      receipt: receipt
        ? bindAssuranceObligationSummary(receipt, summary)
        : null,
    };
  }

  const adjusted = normalized.map((obligation) => {
    const kind = obligationKind(obligation);
    if (!['read', 'skill'].includes(kind)) return obligation;
    const requirement = requirementForObligation(obligation, receipt);
    return {
      ...obligation,
      requirement,
      assuranceDisposition: (
        obligation.requirement === 'required'
        && requirement === 'recommended'
          ? 'downgraded-to-recommended'
          : obligation.assuranceDisposition
      ),
    };
  });

  return deduplicateAssuranceObligations(adjusted, receipt);
}

export function deduplicateAssuranceObligations(
  obligations = [],
  receipt = null,
) {
  const normalized = obligations.map((obligation) => (
    normalizeForProjection(obligation)
  ));
  if (!receipt || receipt.status === 'fallback') {
    const summary = summarizeAssuranceObligations(
      normalized,
      normalized.length,
    );
    return {
      obligations: normalized,
      ...summary,
      receipt: receipt
        ? bindAssuranceObligationSummary(receipt, summary)
        : null,
    };
  }

  const routes = new Map(
    (receipt.routes || []).map((route) => [route.routeId, route]),
  );
  const output = [];
  const positions = new Map();

  for (const obligation of normalized) {
    const key = obligationIdentity(obligation);
    if (!key || /^:+$/.test(key) || key.endsWith('::')) {
      output.push(obligation);
      continue;
    }
    const existingIndex = positions.get(key);
    if (existingIndex === undefined) {
      positions.set(key, output.length);
      output.push(obligation);
      continue;
    }
    const merged = mergeObligations(
      output[existingIndex],
      obligation,
      routes,
    );
    if (!merged) {
      output.push(obligation);
      continue;
    }
    output[existingIndex] = merged;
  }

  const summary = summarizeAssuranceObligations(
    output,
    normalized.length,
  );
  return {
    obligations: output,
    ...summary,
    receipt: bindAssuranceObligationSummary(receipt, summary),
  };
}

export function summarizeAssuranceObligations(
  obligations = [],
  beforeCount = obligations.length,
) {
  const afterCount = obligations.length;
  const downgradedCount = obligations.filter(
    (item) => item.assuranceDisposition === 'downgraded-to-recommended',
  ).length;
  return {
    beforeCount,
    afterCount,
    deduplicatedCount: Math.max(0, beforeCount - afterCount),
    requiredCount: obligations.filter(
      (item) => item.requirement === 'required',
    ).length,
    recommendedCount: obligations.filter(
      (item) => item.requirement === 'recommended',
    ).length,
    downgradedCount,
    retainedCount: Math.max(0, afterCount - downgradedCount),
  };
}
