import {
  WORKFLOW_ACTIVATION_SCHEMA_VERSION,
  WORKFLOW_REQUIRED_AT_RANK as REQUIRED_AT_RANK,
  workflowStableDigest as stableDigest,
} from './workflow-activation-contract.mjs';
import * as engine from './workflow-activation-engine.mjs';
import {
  completionCapabilityCoverage,
  hasEnforcedCompletionRoute,
  resolveCompletionGateMode,
} from './workflow-completion-policy.mjs';
import {
  createAdaptiveAssuranceFallback,
  mergeAdaptiveAssuranceReceipts,
  resolveAdaptiveAssurance,
  validateAdaptiveAssuranceReceipt,
} from './adaptive-assurance-core.mjs';
import { applyAdaptiveAssuranceToPlan } from './adaptive-assurance-plan.mjs';

const MACHINE_COMPLETION_PROOF_KINDS = new Set([
  'skill-receipt', 'command-receipt', 'test-receipt', 'host-event',
]);


/** Routing receipts are internal bookkeeping; every host context that shows one repeats this note. */
export const ROUTING_REPLY_PRIVACY_NOTE = 'Keep routing receipts out of user replies.';

export * from './workflow-activation-engine.mjs';

function routeCompletionMode(route) {
  const governance = route?.governance && typeof route.governance === 'object'
    ? route.governance
    : {};
  return resolveCompletionGateMode({
    explicitMode: governance.completionGateMode || route?.completionGate?.mode || '',
    enforcement: governance.enforcement || 'advisory',
    topLevelEnforcement: route?.enforcement || '',
  });
}

function routingIdentity(plan) {
  return {
    assessment: plan.routing?.assessment || null,
    ...(plan.routing?.promptIntent ? { promptIntent: plan.routing.promptIntent } : {}),
    routes: (plan.activations || []).map(({ routeId, domain, target, dependency, governance }) => ({
      id: routeId,
      domain,
      target,
      dependency: dependency === true,
      governance,
    })),
  };
}

function semanticPlan(plan) {
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    stage: plan.stage,
    host: plan.host,
    routing: routingIdentity(plan),
    obligations: (plan.obligations || []).map((entry) => {
      const { state, ...semantic } = entry;
      return semantic;
    }),
  };
}

function refreshPlanGuarantees(plan) {
  const enforced = hasEnforcedCompletionRoute(plan);
  const missing = (plan.host?.missingCapabilities || []).length > 0
    || (plan.host?.missingCanonicalCapabilities || []).length > 0
    || (plan.host?.degradedCanonicalCapabilities || []).length > 0;
  const completionGate = plan.host?.guarantees?.completionGate === true;
  const sessionObserved = plan.host?.evidenceScope === 'session-constrained-registry';
  const endToEndEnforced = enforced && !missing && completionGate && sessionObserved;
  const enforcementLevel = !plan.activations?.length
    ? 'unprotected'
    : missing || (enforced && !completionGate)
      ? 'degraded'
      : enforced
        ? 'enforced'
        : 'instrumented';
  plan.host.guarantees = {
    ...(plan.host?.guarantees || {}),
    completionGateRequested: enforced,
    endToEndEnforced,
    enforcementLevel: enforced && !sessionObserved && !missing && completionGate
      ? 'registry-only' : enforcementLevel,
  };
  plan.enforcement = enforcementLevel;
  if (enforced && !completionGate && plan.status === 'active') plan.status = 'degraded';
  return plan;
}

function bindCompletionPolicy(plan, routes) {
  const sourceById = new Map((Array.isArray(routes) ? routes : [])
    .filter(({ id }) => id)
    .map((route) => [route.id, route]));
  for (const activation of plan.activations || []) {
    const route = sourceById.get(activation.routeId);
    if (!route) continue;
    activation.governance = {
      ...(activation.governance || {}),
      completionGateMode: routeCompletionMode(route),
    };
  }
  refreshPlanGuarantees(plan);
  const identity = routingIdentity(plan);
  plan.routing.receiptDigest = stableDigest(identity);
  plan.planId = stableDigest(semanticPlan(plan));
  return plan;
}

export function buildWorkflowActivationPlan(routes, options = {}) {
  const authoredRoutes = Array.isArray(routes) ? routes : [];
  const base = bindCompletionPolicy(engine.buildWorkflowActivationPlan(authoredRoutes, options), authoredRoutes);
  const receipt = resolveAdaptiveAssurance({
    routes: authoredRoutes,
    facts: options.assuranceFacts || options.assuranceSignals || {},
    stage: options.stage || 'activation',
    explicitProfile: options.assuranceProfile,
  });
  return bindCompletionPolicy(applyAdaptiveAssuranceToPlan(base, authoredRoutes, receipt), authoredRoutes);
}

export function mergeWorkflowActivationPlans(plans) {
  const values = (Array.isArray(plans) ? plans : []).filter(Boolean);
  const merged = engine.mergeWorkflowActivationPlans(values);
  const routes = (merged.activations || []).map((activation) => ({
    id: activation.routeId,
    routeId: activation.routeId,
    domain: activation.domain,
    target: activation.target,
    dependency: activation.dependency === true,
    governance: activation.governance,
  }));
  const receipts = values.map((plan) => plan.assurance).filter(Boolean);
  const receipt = receipts.length === values.length
    ? mergeAdaptiveAssuranceReceipts(receipts)
    : createAdaptiveAssuranceFallback({ routes, stage: merged.stage }, 'missing-source-assurance-receipts');
  return bindCompletionPolicy(applyAdaptiveAssuranceToPlan(merged, routes, receipt), routes);
}

function dueAt(requiredAt, stage) {
  return REQUIRED_AT_RANK.get(requiredAt) <= REQUIRED_AT_RANK.get(stage);
}

function completionGateObligation(plan, obligation) {
  const activation = (plan.activations || []).find(({ routeId }) => routeId === obligation.routeId);
  return activation?.governance?.completionGateMode === 'enforced'
    && (obligation.requiredAt !== 'activation' || obligation.kind === 'skill')
    && obligation.proofKinds.some((kind) => MACHINE_COMPLETION_PROOF_KINDS.has(kind));
}

export function verifyWorkflowActivationPlan(plan, evidence, {
  stage = 'before_completion',
  completionGateOnly = false,
} = {}) {
  if (!REQUIRED_AT_RANK.has(stage)) throw new Error(`unsupported workflow stage: ${stage}`);
  const issues = [
    ...engine.validateWorkflowActivationPlan(plan),
    ...engine.validateWorkflowEvidence(evidence, plan),
    ...(plan?.assurance
      ? validateAdaptiveAssuranceReceipt(plan.assurance).errors.map((issue) => `adaptive assurance: ${issue}`)
      : []),
  ];
  if (issues.length) return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    planId: plan?.planId || '',
    status: 'invalid',
    stage,
    issues,
    missing: [],
    requiredFollowupRoutes: [],
  };
  const observations = new Map(evidence.observations.map((entry) => [entry.obligationId, entry]));
  const missing = [];
  const requiredFollowupRoutes = [];
  const activeRoutes = new Set(plan.routing?.selectedRoutes || []);
  let consideredObligations = 0;
  for (const obligation of plan.obligations || []) {
    if (!dueAt(obligation.requiredAt, stage) || obligation.requirement !== 'required') continue;
    if (completionGateOnly && !completionGateObligation(plan, obligation)) continue;
    consideredObligations += 1;
    const observation = observations.get(obligation.obligationId);
    if (!observation) {
      missing.push({ obligationId: obligation.obligationId, reason: 'missing-observation' });
      continue;
    }
    if (observation.status === 'skipped'
      && !(obligation.allowedSkipReasons || []).includes(observation.reasonCode)) {
      missing.push({ obligationId: obligation.obligationId, reason: 'skip-not-allowed' });
      continue;
    }
    if (completionGateOnly && observation.status === 'satisfied'
      && !MACHINE_COMPLETION_PROOF_KINDS.has(observation.proofKind)) {
      missing.push({ obligationId: obligation.obligationId, reason: 'machine-observable-proof-required' });
      continue;
    }
    if (obligation.kind === 'decision' && observation.status === 'satisfied') {
      const transition = obligation.activateRoute;
      if (transition?.whenOutcomes?.includes(observation.outcome)
        && !activeRoutes.has(transition.routeId)) {
        requiredFollowupRoutes.push({
          routeId: transition.routeId,
          decisionId: obligation.id,
          fact: obligation.fact,
          outcome: observation.outcome,
        });
      }
    }
  }
  const verificationStatus = missing.length || requiredFollowupRoutes.length ? 'incomplete' : 'pass';
  const capabilityCoverage = completionCapabilityCoverage(plan, evidence, {
    stage,
    requiredAtRank: REQUIRED_AT_RANK,
  });
  const obligationCapabilities = capabilityCoverage.unresolved
    .some(({ capability }) => capability !== 'completion-gate')
    ? 'degraded'
    : 'satisfied';
  const endToEndEnforcement = capabilityCoverage.unresolved
    .some(({ capability }) => capability === 'completion-gate')
    ? 'unavailable'
    : capabilityCoverage.required
      ? plan.host?.evidenceScope === 'session-constrained-registry' ? 'enforced' : 'unobserved'
      : 'not-required';
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    planId: plan.planId,
    status: verificationStatus,
    stage,
    hostGuarantee: obligationCapabilities === 'degraded'
      ? 'degraded'
      : endToEndEnforcement === 'enforced'
        ? 'full'
        : 'partial',
    guarantee: {
      obligationCapabilities,
      endToEndEnforcement,
      obligationRecords: verificationStatus === 'pass' ? 'satisfied' : 'incomplete',
      productOutcomeProof: 'not-evaluated',
    },
    capabilityCoverage,
    issues: [],
    missing,
    requiredFollowupRoutes,
    summary: {
      obligations: completionGateOnly ? consideredObligations : plan.obligations?.length || 0,
      observations: observations.size,
      missing: missing.length,
      followupRoutes: requiredFollowupRoutes.length,
    },
  };
}

export function evaluateWorkflowCompletionGate(plan, evidence, {
  now = Date.now(),
  maxAgeMs = 15 * 60 * 1000,
  stage = 'before_completion',
  completionScope = 'all-obligations',
} = {}) {
  const enforced = hasEnforcedCompletionRoute(plan);
  const verification = verifyWorkflowActivationPlan(plan, evidence, {
    stage,
    completionGateOnly: completionScope === 'risk-scoped',
  });
  const capabilityCoverage = completionCapabilityCoverage(plan, evidence, {
    stage,
    requiredAtRank: REQUIRED_AT_RANK,
  });
  if (plan?.host?.guarantees?.completionGate !== true) {
    return {
      schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
      continuationAllowed: true,
      blockingScope: 'completion-claim',
      status: enforced ? 'blocked' : 'degraded',
      blocked: enforced,
      coverage: enforced ? 'required-but-unavailable' : 'instrumented',
      reason: 'host-missing-completion-gate',
      capabilityCoverage,
      verification,
    };
  }
  const observedAt = Date.parse(String(evidence?.observedAt || ''));
  const freshnessIssues = [];
  if (!Number.isFinite(observedAt)) freshnessIssues.push('completion evidence observedAt is missing or invalid');
  else if (Math.max(0, Number(now) - observedAt) > maxAgeMs) freshnessIssues.push('completion evidence is stale');
  if (evidence?.routingReceiptDigest !== plan?.routing?.receiptDigest) {
    freshnessIssues.push('completion evidence is not bound to the current routing receipt');
  }
  const unresolvedCapabilities = capabilityCoverage.unresolved
    .filter(({ capability }) => capability !== 'completion-gate');
  if (freshnessIssues.length || verification.status !== 'pass' || unresolvedCapabilities.length) {
    return {
      schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
      continuationAllowed: true,
      blockingScope: 'completion-claim',
      status: 'blocked',
      blocked: true,
      coverage: 'enforced',
      reason: freshnessIssues[0]
        || (unresolvedCapabilities.length ? 'host-capability-gap' : 'required-workflow-obligations-incomplete'),
      freshnessIssues,
      capabilityCoverage,
      verification,
    };
  }
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    continuationAllowed: true,
    blockingScope: '',
    status: 'pass',
    blocked: false,
    coverage: capabilityCoverage.status === 'receipt-backed'
      ? 'receipt-backed-enforced'
      : completionScope === 'risk-scoped'
        ? 'risk-scoped-machine-evidence'
        : 'obligation-records',
    reason: completionScope === 'risk-scoped' && verification.summary.obligations === 0
      ? 'no-enforced-machine-obligations'
      : 'current-workflow-obligations-satisfied',
    freshnessIssues: [],
    capabilityCoverage,
    verification,
  };
}
