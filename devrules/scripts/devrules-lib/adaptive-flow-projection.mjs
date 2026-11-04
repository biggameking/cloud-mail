import {
  buildFlowProjection,
} from './flow-projection-core.mjs';

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function targetOf(obligation) {
  return String(
    obligation.target
      || obligation.description
      || obligation.id
      || '',
  );
}

function recommendation(obligation) {
  return {
    id: obligation.obligationId,
    routeId: obligation.routeId,
    kind: obligation.kind,
    target: targetOf(obligation),
    requiredAt: obligation.requiredAt,
    proofKinds: [...(obligation.proofKinds || [])],
    sourceRouteIds: [
      ...(obligation.sourceRouteIds || [obligation.routeId]),
    ],
    blocking: false,
  };
}

function requiredOnlyPlan(plan) {
  if (!plan) return plan;
  const copy = structuredClone(plan);
  copy.obligations = (copy.obligations || [])
    .filter(({ requirement }) => requirement === 'required');
  copy.summary = {
    ...(copy.summary || {}),
    obligationCount: copy.obligations.length,
    pending: copy.obligations.filter(
      ({ state }) => state === 'pending',
    ).length,
    deferred: copy.obligations.filter(
      ({ state }) => state === 'deferred',
    ).length,
    recommended: 0,
    requiredSkills: unique(
      copy.obligations
        .filter(({ kind }) => kind === 'skill')
        .map(({ id }) => id),
    ),
    recommendedSkills: [],
    requiredEvidence: unique(
      copy.obligations
        .filter(({ kind }) => kind === 'evidence')
        .map(({ id }) => id),
    ),
    recommendedEvidence: [],
  };
  return copy;
}

export function buildAdaptiveFlowProjection(input) {
  const plan = input.plan;
  const recommended = (plan?.obligations || [])
    .filter(({ requirement }) => requirement === 'recommended')
    .map(recommendation);
  const result = buildFlowProjection({
    ...input,
    plan: requiredOnlyPlan(plan),
  });
  result.assurance = plan?.assurance || null;
  result.nonBlockingRecommendations = recommended;
  result.obligations = {
    ...result.obligations,
    recommendedReads: recommended.filter(
      ({ kind }) => kind === 'read',
    ),
    recommendedSkills: recommended.filter(
      ({ kind }) => kind === 'skill',
    ),
    recommendedEvidence: recommended.filter(
      ({ kind }) => ['action', 'artifact', 'evidence'].includes(kind),
    ),
    recommendedDecisions: recommended.filter(
      ({ kind }) => kind === 'decision',
    ),
  };
  result.limitations = unique([
    ...(result.limitations || []),
    ...(recommended.length
      ? ['recommended-obligations-are-non-blocking']
      : []),
  ]);
  return result;
}
