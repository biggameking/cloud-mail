import {
  WORKFLOW_ACTIVATION_SCHEMA_VERSION,
  WORKFLOW_PROOF_KIND_SET as PROOF_KINDS,
  WORKFLOW_REQUIRED_AT_RANK as REQUIRED_AT_RANK,
  WORKFLOW_REQUIREMENTS as REQUIREMENTS,
  issueUnknownWorkflowKeys as issueUnknownKeys,
  stableWorkflowId as stableId,
  workflowStableDigest as stableDigest,
} from './workflow-activation-contract.mjs';

const MACHINE_COMPLETION_PROOF_KINDS = new Set([
  'skill-receipt', 'command-receipt', 'test-receipt', 'host-event',
]);

function dueAt(requiredAt, stage) {
  return REQUIRED_AT_RANK.get(requiredAt) <= REQUIRED_AT_RANK.get(stage);
}

function safeEvidenceReference(value) {
  const text = String(value || '');
  const match = /^(?:receipt|artifact|test|repo|host):([A-Za-z0-9][A-Za-z0-9._:/@+-]{0,480})$/.exec(text);
  if (!match) return false;
  const reference = match[1].replace(/\\/g, '/');
  return !/^(?:\/|~|[A-Za-z]:\/)/.test(reference)
    && !reference.split('/').includes('..');
}

function semanticPlanFromOutput(plan) {
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    stage: plan.stage,
    host: plan.host,
    routing: {
      assessment: plan.routing?.assessment || null,
      ...(plan.routing?.promptIntent ? { promptIntent: plan.routing.promptIntent } : {}),
      routes: (plan.activations || []).map(({ routeId, domain, target, dependency, governance }) => ({
        id: routeId,
        domain,
        target,
        dependency: dependency === true,
        governance,
      })),
    },
    obligations: (plan.obligations || []).map((entry) => {
      const { state, ...semantic } = entry;
      return semantic;
    }),
  };
}

export function validateWorkflowActivationPlan(plan) {
  const issues = [];
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return ['workflow activation plan must be an object'];
  if (plan.schemaVersion !== WORKFLOW_ACTIVATION_SCHEMA_VERSION) {
    issues.push(`workflow activation plan schemaVersion must be ${WORKFLOW_ACTIVATION_SCHEMA_VERSION}`);
  }
  if (!REQUIRED_AT_RANK.has(plan.stage)) issues.push('workflow activation plan has an unsupported stage');
  if (!plan.host || typeof plan.host !== 'object' || !stableId(plan.host.id)) {
    issues.push('workflow activation plan needs a stable host identity');
  }
  if (!Array.isArray(plan.activations)) issues.push('workflow activation plan activations must be an array');
  if (!Array.isArray(plan.obligations)) issues.push('workflow activation plan obligations must be an array');
  const ids = new Set();
  for (const [index, obligation] of (plan.obligations || []).entries()) {
    const label = `workflow activation plan obligations[${index}]`;
    if (!obligation || typeof obligation !== 'object' || Array.isArray(obligation)) {
      issues.push(`${label} must be an object`);
      continue;
    }
    if (!stableId(obligation.routeId) || !stableId(obligation.id)
      || obligation.obligationId !== `${obligation.routeId}:${obligation.id}`) {
      issues.push(`${label} has an invalid stable identity`);
    }
    if (ids.has(obligation.obligationId)) issues.push(`${label} duplicates ${obligation.obligationId}`);
    ids.add(obligation.obligationId);
    if (!['read', 'skill', 'action', 'artifact', 'evidence', 'decision'].includes(obligation.kind)) {
      issues.push(`${label}.kind is unsupported`);
    }
    if (!REQUIREMENTS.has(obligation.requirement)) issues.push(`${label}.requirement is unsupported`);
    if (!REQUIRED_AT_RANK.has(obligation.requiredAt)) issues.push(`${label}.requiredAt is unsupported`);
    if (!Array.isArray(obligation.proofKinds) || obligation.proofKinds.length === 0
      || obligation.proofKinds.some((kind) => !PROOF_KINDS.has(kind))) {
      issues.push(`${label}.proofKinds is invalid`);
    }
  }
  if (!issues.length && plan.planId !== stableDigest(semanticPlanFromOutput(plan))) {
    issues.push('workflow activation plan digest does not match its semantic content');
  }
  return issues;
}

export function validateWorkflowEvidence(evidence, plan) {
  const issues = [];
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return ['workflow evidence must be an object'];
  }
  if (evidence.schemaVersion !== WORKFLOW_ACTIVATION_SCHEMA_VERSION) {
    issues.push(`workflow evidence schemaVersion must be ${WORKFLOW_ACTIVATION_SCHEMA_VERSION}`);
  }
  if (evidence.planId !== plan?.planId) issues.push('workflow evidence planId does not match the activation plan');
  if (!Array.isArray(evidence.observations)) issues.push('workflow evidence observations must be an array');
  const obligations = new Map((Array.isArray(plan?.obligations) ? plan.obligations : [])
    .map((entry) => [entry.obligationId, entry]));
  const seen = new Set();
  for (const [index, observation] of (evidence.observations || []).entries()) {
    const label = `workflow evidence observations[${index}]`;
    if (!observation || typeof observation !== 'object' || Array.isArray(observation)) {
      issues.push(`${label} must be an object`);
      continue;
    }
    const allowedKeys = new Set(['obligationId', 'status', 'proofKind', 'reference', 'digest', 'reasonCode', 'outcome']);
    issueUnknownKeys(observation, allowedKeys, label, issues);
    if (!obligations.has(observation.obligationId)) issues.push(`${label} references an unknown obligation`);
    if (seen.has(observation.obligationId)) issues.push(`${label} duplicates obligation ${observation.obligationId}`);
    seen.add(observation.obligationId);
    if (!['satisfied', 'skipped'].includes(observation.status)) issues.push(`${label}.status must be satisfied or skipped`);
    if (observation.status === 'satisfied') {
      const obligation = obligations.get(observation.obligationId);
      if (!PROOF_KINDS.has(observation.proofKind)
        || !obligation?.proofKinds?.includes(observation.proofKind)) {
        issues.push(`${label}.proofKind is not accepted by the obligation`);
      }
      if (!safeEvidenceReference(observation.reference) && !/^sha256:[a-f0-9]{64}$/.test(String(observation.digest || ''))) {
        issues.push(`${label} needs a privacy-safe reference or sha256 digest`);
      }
      if (obligation?.kind === 'decision'
        && !obligation.allowedOutcomes?.includes(observation.outcome)) {
        issues.push(`${label}.outcome is not allowed by the decision`);
      }
    } else if (!stableId(observation.reasonCode)) {
      issues.push(`${label}.reasonCode must be a stable reason id`);
    }
  }
  return issues;
}

function completionGateObligation(plan, obligation) {
  const activation = (plan.activations || []).find(({ routeId }) => routeId === obligation.routeId);
  return activation?.governance?.completionGateMode === 'enforced'
    && obligation.requiredAt !== 'activation'
    && obligation.proofKinds.some((kind) => MACHINE_COMPLETION_PROOF_KINDS.has(kind));
}

export function verifyWorkflowActivationPlan(plan, evidence, {
  stage = 'before_completion',
  completionGateOnly = false,
} = {}) {
  if (!REQUIRED_AT_RANK.has(stage)) throw new Error(`unsupported workflow stage: ${stage}`);
  const issues = [
    ...validateWorkflowActivationPlan(plan),
    ...validateWorkflowEvidence(evidence, plan),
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
  const obligationCapabilities = plan.host?.missingCapabilities?.length
    || plan.host?.missingCanonicalCapabilities?.length
    || plan.host?.degradedCanonicalCapabilities?.length
    ? 'degraded'
    : 'satisfied';
  const endToEndEnforcement = plan.host?.guarantees?.endToEndEnforced ? 'enforced' : 'unavailable';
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
  if (plan?.host?.guarantees?.completionGate !== true) {
    return {
      schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
      status: 'degraded',
      blocked: false,
      coverage: 'instrumented',
      reason: 'host-missing-completion-gate',
      verification: verifyWorkflowActivationPlan(plan, evidence, { stage }),
    };
  }
  const observedAt = Date.parse(String(evidence?.observedAt || ''));
  const freshnessIssues = [];
  if (!Number.isFinite(observedAt)) freshnessIssues.push('completion evidence observedAt is missing or invalid');
  else if (Math.max(0, Number(now) - observedAt) > maxAgeMs) freshnessIssues.push('completion evidence is stale');
  if (evidence?.routingReceiptDigest !== plan?.routing?.receiptDigest) {
    freshnessIssues.push('completion evidence is not bound to the current routing receipt');
  }
  const verification = verifyWorkflowActivationPlan(plan, evidence, {
    stage,
    completionGateOnly: completionScope === 'risk-scoped',
  });
  if (freshnessIssues.length || verification.status !== 'pass') {
    return {
      schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
      status: 'blocked',
      blocked: true,
      coverage: 'enforced',
      reason: freshnessIssues[0] || 'required-workflow-obligations-incomplete',
      freshnessIssues,
      verification,
    };
  }
  return {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    status: 'pass',
    blocked: false,
    coverage: completionScope === 'risk-scoped' ? 'risk-scoped-machine-evidence' : 'obligation-records',
    reason: completionScope === 'risk-scoped' && verification.summary.obligations === 0
      ? 'no-enforced-machine-obligations'
      : 'current-workflow-obligations-satisfied',
    freshnessIssues: [],
    verification,
  };
}
