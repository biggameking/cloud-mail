import {
  WORKFLOW_REQUIRED_AT_RANK,
} from './workflow-activation-contract.mjs';
import {
  applyAdaptiveAssuranceToObligations,
} from './adaptive-assurance-obligations.mjs';

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function dueAt(requiredAt, stage) {
  const requiredRank = WORKFLOW_REQUIRED_AT_RANK.get(requiredAt);
  const stageRank = WORKFLOW_REQUIRED_AT_RANK.get(stage);
  return Number.isInteger(requiredRank)
    && Number.isInteger(stageRank)
    && requiredRank <= stageRank;
}

function capabilityForObligation(kind) {
  if (kind === 'read') return 'context-injection';
  if (kind === 'skill') return 'skill-dispatch';
  return 'receipt-verification';
}

function routeIdentifier(route) {
  return String(route?.routeId || route?.id || '').trim();
}

function routeMap(routes) {
  return new Map(
    (Array.isArray(routes) ? routes : [])
      .filter((route) => routeIdentifier(route))
      .map((route) => [routeIdentifier(route), route]),
  );
}

function capabilityVerificationPath(capability) {
  if (capability === 'skill-dispatch') {
    return 'Resolve every required governed Skill by exact id with `devrules skills dispatch resolve --skill <id> --json` and attach its sealed receipt.';
  }
  if (capability === 'context-injection') {
    return 'Read every required target from the activation plan and attach workflow-read receipts before continuing.';
  }
  return 'Run `devrules workflow verify --plan <plan.json> --evidence <evidence.json> --json` and retain the current obligation receipt. This closes workflow records only; the owning acceptance gate must still verify any claimed product outcome.';
}

function refreshHost(plan) {
  const host = {
    ...(plan.host || {}),
  };
  const capabilitySet = new Set(host.capabilities || []);
  const requiredCapabilities = unique(
    (plan.obligations || [])
      .filter(({ requirement }) => requirement === 'required')
      .map(({ kind }) => capabilityForObligation(kind)),
  );
  const missingCapabilities = requiredCapabilities.filter(
    (capability) => !capabilitySet.has(capability),
  );
  const canonicalStatus = host.capabilitySlice?.status || 'not-required';
  const canonicalSatisfied = ['not-required', 'pass'].includes(
    canonicalStatus,
  );
  const completionGate = host.guarantees?.completionGate === true;
  const hasActivations = (plan.activations || []).length > 0;

  host.assuranceDigest = plan.assurance?.digest || '';
  const existingVerificationPath = new Map(
    (host.verificationPath || []).map((entry) => [
      entry.capability,
      entry,
    ]),
  );
  host.requiredCapabilities = requiredCapabilities;
  host.missingCapabilities = missingCapabilities;
  host.verificationPath = missingCapabilities.map((capability) => (
    existingVerificationPath.get(capability) || {
      capability,
      instruction: capabilityVerificationPath(capability),
    }
  ));
  host.guarantees = {
    ...(host.guarantees || {}),
    obligationCapabilitiesSatisfied: missingCapabilities.length === 0,
    canonicalCapabilitiesSatisfied: canonicalSatisfied,
    endToEndEnforced: (
      hasActivations
      && missingCapabilities.length === 0
      && canonicalSatisfied
      && completionGate
    ),
    enforcementLevel: !hasActivations
      ? 'unprotected'
      : missingCapabilities.length > 0 || !canonicalSatisfied
        ? 'degraded'
        : completionGate
          ? 'enforced'
          : 'instrumented',
  };

  plan.host = host;
  if (!hasActivations) {
    plan.status = 'no-match';
  } else if (canonicalStatus === 'blocked') {
    plan.status = 'blocked';
  } else if (
    missingCapabilities.length > 0
    || canonicalStatus === 'degraded'
  ) {
    plan.status = 'degraded';
  } else {
    plan.status = 'active';
  }
  plan.enforcement = host.guarantees.enforcementLevel;
}

function refreshSummary(plan) {
  const obligations = plan.obligations || [];
  plan.summary = {
    ...(plan.summary || {}),
    obligationCount: obligations.length,
    pending: obligations.filter(({ state }) => state === 'pending').length,
    deferred: obligations.filter(({ state }) => state === 'deferred').length,
    recommended: obligations.filter(
      ({ state }) => state === 'recommended',
    ).length,
    requiredSkills: unique(
      obligations
        .filter(
          ({ kind, requirement }) => (
            kind === 'skill' && requirement === 'required'
          ),
        )
        .map(({ id }) => id),
    ),
    recommendedSkills: unique(
      obligations
        .filter(
          ({ kind, requirement }) => (
            kind === 'skill' && requirement === 'recommended'
          ),
        )
        .map(({ id }) => id),
    ),
    requiredEvidence: unique(
      obligations
        .filter(
          ({ kind, requirement }) => (
            kind === 'evidence' && requirement === 'required'
          ),
        )
        .map(({ id }) => id),
    ),
    recommendedEvidence: unique(
      obligations
        .filter(
          ({ kind, requirement }) => (
            kind === 'evidence' && requirement === 'recommended'
          ),
        )
        .map(({ id }) => id),
    ),
  };
}

export function applyAdaptiveAssuranceToPlan(plan, routes, receipt) {
  const output = structuredClone(plan);
  const adjusted = applyAdaptiveAssuranceToObligations(
    output.obligations || [],
    receipt,
  );

  output.obligations = adjusted.obligations.map((obligation) => ({
    ...obligation,
    state: !dueAt(obligation.requiredAt, output.stage)
      ? 'deferred'
      : obligation.requirement === 'required'
        ? 'pending'
        : 'recommended',
  }));
  output.assurance = adjusted.receipt;
  output.assuranceSummary = adjusted.receipt
    ? {
        status: adjusted.receipt.status,
        profile: adjusted.receipt.profile,
        stage: adjusted.receipt.stage,
        requiredCount: adjusted.requiredCount,
        recommendedCount: adjusted.recommendedCount,
        downgradedCount: adjusted.downgradedCount,
        deduplicatedCount: adjusted.deduplicatedCount,
        routeIdentityPreserved: true,
      }
    : null;

  const sourceRoutes = routeMap(
    adjusted.receipt?.routes?.length
      ? adjusted.receipt.routes
      : routes,
  );
  output.activations = (output.activations || []).map((activation) => {
    const route = sourceRoutes.get(activation.routeId);
    if (!route) return activation;
    return {
      ...activation,
      assurance: {
        profile: route.profile,
        direct: route.direct === true,
        dependencyOnly: route.dependencyOnly === true,
        supplemental: route.supplemental === true,
        nonDowngradable: route.nonDowngradable === true,
        reasonCodes: [...(route.reasonCodes || [])],
      },
    };
  });

  refreshHost(output);
  refreshSummary(output);
  return output;
}
