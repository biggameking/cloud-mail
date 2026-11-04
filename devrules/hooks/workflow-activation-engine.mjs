import {
  WORKFLOW_ACTIVATION_SCHEMA_VERSION,
  WORKFLOW_DEFAULT_PROOFS as DEFAULT_PROOFS,
  WORKFLOW_PROOF_KINDS,
  WORKFLOW_REQUIRED_AT,
  WORKFLOW_REQUIRED_AT_RANK as REQUIRED_AT_RANK,
  activationSummary,
  normalizeActivationContract,
  uniqueWorkflowValues as unique,
  validateActivationContract,
  workflowStableDigest as stableDigest,
} from './workflow-activation-contract.mjs';
import { resolveWorkflowCapabilitySlice } from './workflow-capability-slice.mjs';
import { resolveCompletionGateMode } from './workflow-completion-policy.mjs';
import {
  evaluateWorkflowCompletionGate,
  validateWorkflowActivationPlan,
  validateWorkflowEvidence,
  verifyWorkflowActivationPlan,
} from './workflow-activation-verification.mjs';

export {
  WORKFLOW_ACTIVATION_SCHEMA_VERSION,
  WORKFLOW_PROOF_KINDS,
  WORKFLOW_REQUIRED_AT,
  activationSummary,
  normalizeActivationContract,
  validateActivationContract,
} from './workflow-activation-contract.mjs';

export {
  evaluateWorkflowCompletionGate,
  validateWorkflowActivationPlan,
  validateWorkflowEvidence,
  verifyWorkflowActivationPlan,
} from './workflow-activation-verification.mjs';

function routeObligations(route, { writeScope = '' } = {}) {
  const obligations = [];
  const add = (kind, item) => obligations.push({
    obligationId: `${route.id}:${item.id}`,
    routeId: route.id,
    domain: route.domain,
    kind,
    ...item,
  });
  const reads = [];
  const readKeys = new Set();
  for (const target of [route.target, ...(route.requiredReads || []), ...(route.conditionalRoutes || [])]) {
    const key = String(target || '').replace(/^\.\//, '').replace(/^devrules\//, '');
    if (!key || readKeys.has(key)) continue;
    readKeys.add(key);
    reads.push(target);
  }
  for (const [index, target] of reads.entries()) add('read', {
    id: `read-${index + 1}`,
    target,
    requirement: 'required',
    requiredAt: 'activation',
    proofKinds: DEFAULT_PROOFS.read,
    allowedSkipReasons: route.skipPolicy?.allowedReasons || [],
  });
  const contract = normalizeActivationContract(route.activationContract);
  if (!contract) return obligations;
  for (const item of contract.requiredSkills) add('skill', item);
  for (const item of contract.requiredActions) add('action', item);
  for (const item of contract.requiredArtifacts) add('artifact', item);
  for (const item of contract.requiredEvidence) {
    if (!writeScope || !(item.skipForWriteScopes || []).includes(writeScope)) add('evidence', item);
  }
  for (const item of contract.decisions) add('decision', item);
  return obligations;
}

function capabilityForObligation(kind) {
  if (kind === 'read') return 'context-injection';
  if (kind === 'skill') return 'skill-dispatch';
  return 'receipt-verification';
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

function dueAt(requiredAt, stage) {
  return REQUIRED_AT_RANK.get(requiredAt) <= REQUIRED_AT_RANK.get(stage);
}

function routeGovernance(route) {
  const governance = route?.governance && typeof route.governance === 'object'
    ? route.governance
    : {};
  const enforcement = String(governance.enforcement || route?.enforcement || 'advisory');
  const topLevelEnforcement = String(route?.enforcement || '');
  const effectiveEnforcement = ['gate', 'hard'].includes(topLevelEnforcement)
    ? topLevelEnforcement
    : enforcement;
  const governs = String(governance.governs || route?.governs || 'agent');
  const sideEffects = String(governance.sideEffects || route?.sideEffects || route?.side_effects || 'none');
  return {
    enforcement: effectiveEnforcement,
    governs,
    sideEffects,
    completionGateMode: resolveCompletionGateMode({
      explicitMode: governance.completionGateMode || route?.completionGate?.mode || '',
      enforcement: governance.enforcement || 'advisory',
      topLevelEnforcement,
    }),
    completionEvidence: 'machine-observable',
  };
}

export function buildWorkflowActivationPlan(routes, {
  routingReceipt = null,
  hostProfile,
  stage = 'activation',
} = {}) {
  if (!REQUIRED_AT_RANK.has(stage)) throw new Error(`unsupported workflow stage: ${stage}`);
  const selectedRoutes = (Array.isArray(routes) ? routes : []).filter((route) => route?.id);
  const adapter = hostProfile || {
    id: 'generic',
    tier: 0,
    capabilities: ['context-injection', 'receipt-verification'],
    events: ['onPrompt'],
  };
  const activations = selectedRoutes.map((route) => ({
    routeId: route.id,
    domain: route.domain,
    target: route.target,
    dependency: route.dependency === true,
    activation: activationSummary(route.activationContract),
    governance: routeGovernance(route),
  }));
  return finalizeWorkflowActivationPlan({
    activations,
    obligations: selectedRoutes.flatMap((route) => routeObligations(route, {
      writeScope: routingReceipt?.promptIntent?.outcomeMode?.writeScope || '',
    })),
    adapter,
    routingAssessment: routingReceipt?.assessment || null,
    promptIntent: routingReceipt?.promptIntent,
    stage,
  });
}

function finalizeWorkflowActivationPlan({
  activations,
  obligations,
  adapter,
  routingAssessment,
  promptIntent,
  stage,
}) {
  const normalizedObligations = obligations.map((obligation) => {
    const semantic = { ...obligation };
    delete semantic.state;
    return {
      ...semantic,
      state: dueAt(obligation.requiredAt, stage) ? 'pending' : 'deferred',
    };
  });
  const capabilitySet = new Set(adapter.capabilities || []);
  const requiredCapabilities = unique(normalizedObligations.map(({ kind }) => capabilityForObligation(kind)));
  const missingCapabilities = requiredCapabilities.filter((capability) => !capabilitySet.has(capability));
  const capabilitySlice = resolveWorkflowCapabilitySlice(adapter.id, activations.map((route) => ({
    routeId: route.routeId,
    capabilities: route.activation?.requiredCapabilities || [],
  })), adapter.sessionCapabilityModes);
  const missingCanonicalCapabilities = [
    ...capabilitySlice.capabilities
      .filter(({ requirement, mode }) => requirement === 'required' && mode === 'unavailable')
      .map(({ capability }) => capability.identity),
    ...capabilitySlice.unknown.map(({ id, version }) => `${id}@${version}`),
  ];
  const degradedCanonicalCapabilities = capabilitySlice.capabilities
    .filter(({ requirement, mode }) => requirement === 'required' && mode === 'degraded')
    .map(({ capability }) => capability.identity);
  const canonicalCapabilitiesSatisfied = capabilitySlice.status === 'not-required' || capabilitySlice.status === 'pass';
  const hasActivations = activations.length > 0;
  const hostIdentity = {
    id: adapter.id,
    tier: adapter.tier,
    adapterStatus: adapter.adapterStatus || 'reference',
    limitations: unique(adapter.limitations),
    capabilities: unique(adapter.capabilities),
    events: unique(adapter.events),
    evidenceScope: adapter.evidenceScope || 'registry-only',
    ...(adapter.sessionEvidenceDigest ? {
      sessionEvidenceDigest: adapter.sessionEvidenceDigest,
      sessionCapabilityModes: adapter.sessionCapabilityModes,
    } : {}),
    requiredCapabilities,
    missingCapabilities,
    capabilitySlice,
    missingCanonicalCapabilities,
    degradedCanonicalCapabilities,
    verificationPath: missingCapabilities.map((capability) => ({
      capability,
      instruction: capabilityVerificationPath(capability),
    })),
    guarantees: {
      evidenceScope: adapter.evidenceScope || 'registry-only',
      detection: capabilitySet.has('prompt-routing'),
      injection: capabilitySet.has('context-injection'),
      dispatch: capabilitySet.has('skill-dispatch'),
      verification: capabilitySet.has('receipt-verification'),
      completionGate: capabilitySet.has('completion-gate'),
      obligationCapabilitiesSatisfied: missingCapabilities.length === 0,
      canonicalCapabilitiesSatisfied,
      endToEndEnforced: hasActivations
        && adapter.evidenceScope === 'session-constrained-registry'
        && missingCapabilities.length === 0
        && canonicalCapabilitiesSatisfied
        && capabilitySet.has('completion-gate'),
      enforcementLevel: !hasActivations
        ? 'unprotected'
        : missingCapabilities.length > 0 || !canonicalCapabilitiesSatisfied
          ? 'degraded'
          : capabilitySet.has('completion-gate')
            ? 'enforced'
            : 'instrumented',
    },
  };
  const routingIdentity = {
    assessment: routingAssessment,
    ...(promptIntent ? { promptIntent } : {}),
    routes: activations.map(({ routeId, domain, target, dependency, governance }) => ({
      id: routeId, domain, target, dependency: dependency === true, governance,
    })),
  };
  const semanticPlan = {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    stage,
    host: hostIdentity,
    routing: routingIdentity,
    obligations: normalizedObligations.map((entry) => {
      const { state, ...semantic } = entry;
      return semantic;
    }),
  };
  const planId = stableDigest(semanticPlan);
  const plan = {
    schemaVersion: WORKFLOW_ACTIVATION_SCHEMA_VERSION,
    planId,
    status: activations.length === 0
      ? 'no-match'
      : capabilitySlice.status === 'blocked'
        ? 'blocked'
        : missingCapabilities.length || capabilitySlice.status === 'degraded'
          ? 'degraded'
          : 'active',
    enforcement: hostIdentity.guarantees.enforcementLevel,
    stage,
    routing: {
      assessment: routingAssessment,
      ...(promptIntent ? { promptIntent } : {}),
      receiptDigest: stableDigest(routingIdentity),
      selectedRoutes: activations.map(({ routeId }) => routeId),
    },
    host: hostIdentity,
    activations,
    obligations: normalizedObligations,
    summary: {
      routeCount: activations.length,
      obligationCount: normalizedObligations.length,
      pending: normalizedObligations.filter(({ state }) => state === 'pending').length,
      deferred: normalizedObligations.filter(({ state }) => state === 'deferred').length,
      requiredSkills: unique(normalizedObligations.filter(({ kind }) => kind === 'skill').map(({ id }) => id)),
      requiredEvidence: unique(normalizedObligations.filter(({ kind }) => kind === 'evidence').map(({ id }) => id)),
    },
  };
  return plan;
}

function hostAdapterIdentity(plan) {
  return {
    id: plan.host.id,
    tier: plan.host.tier,
    adapterStatus: plan.host.adapterStatus,
    limitations: plan.host.limitations || [],
    capabilities: plan.host.capabilities || [],
    events: plan.host.events || [],
    evidenceScope: plan.host.evidenceScope || 'registry-only',
    ...(plan.host.sessionEvidenceDigest ? {
      sessionEvidenceDigest: plan.host.sessionEvidenceDigest,
      sessionCapabilityModes: plan.host.sessionCapabilityModes,
    } : {}),
  };
}

function mergedRoutingAssessment(plans) {
  const assessments = plans.map((plan) => plan.routing?.assessment || null);
  const present = assessments.filter(Boolean);
  if (!present.length) return null;
  if (present.every((value) => stableDigest(value) === stableDigest(present[0]))) return present[0];
  const rank = new Map([['direct', 0], ['uncertain', 1], ['unresolved', 2]]);
  const status = present.reduce((worst, value) => (
    (rank.get(value.status) ?? 1) > (rank.get(worst) ?? 1) ? value.status : worst
  ), 'direct');
  return { status, reason: 'multi-observation-routing', advisory: true };
}

export function mergeWorkflowActivationPlans(plans) {
  const values = (Array.isArray(plans) ? plans : []).filter(Boolean);
  if (!values.length) throw new Error('workflow plan merge requires at least one plan');
  for (const plan of values) {
    const issues = validateWorkflowActivationPlan(plan);
    if (issues.length) throw new Error(`workflow plan merge received an invalid plan: ${issues[0]}`);
  }
  const stage = values[0].stage;
  if (values.some((plan) => plan.stage !== stage)) throw new Error('workflow plan merge requires one workflow stage');
  const adapter = hostAdapterIdentity(values[0]);
  const adapterDigest = stableDigest(adapter);
  if (values.some((plan) => stableDigest(hostAdapterIdentity(plan)) !== adapterDigest)) {
    throw new Error('workflow plan merge requires one host adapter identity');
  }

  const activations = new Map();
  const obligations = new Map();
  for (const plan of values) {
    const routeIds = new Set(plan.activations.map(({ routeId }) => routeId));
    for (const routeId of routeIds) obligations.delete(routeId);
    for (const activation of plan.activations) activations.set(activation.routeId, structuredClone(activation));
    for (const obligation of plan.obligations) {
      if (!obligations.has(obligation.routeId)) obligations.set(obligation.routeId, []);
      obligations.get(obligation.routeId).push(structuredClone(obligation));
    }
  }
  const orderedActivations = [...activations.values()];
  const orderedObligations = orderedActivations.flatMap(({ routeId }) => obligations.get(routeId) || []);
  return finalizeWorkflowActivationPlan({
    activations: orderedActivations,
    obligations: orderedObligations,
    adapter,
    routingAssessment: mergedRoutingAssessment(values),
    promptIntent: values.map((plan) => plan.routing?.promptIntent)
      .filter((intent) => intent?.semanticValidation === 'agent-required').at(-1),
    stage,
  });
}

export function formatActivationDirective(route) {
  const summary = activationSummary(route?.activationContract);
  if (!summary) return '';
  const fields = [];
  if (summary.requiredSkills.length) fields.push(`required-skills=${summary.requiredSkills.join(',')}`);
  if (summary.requiredCapabilities.length) {
    fields.push(`required-capabilities=${summary.requiredCapabilities.map(({ id, version }) => `${id}@${version}`).join(',')}`);
  }
  if (summary.requiredActions.length) fields.push(`actions=${summary.requiredActions.join(',')}`);
  if (summary.requiredArtifacts.length) fields.push(`artifacts=${summary.requiredArtifacts.join(',')}`);
  if (summary.requiredEvidence.length) fields.push(`evidence=${summary.requiredEvidence.join(',')}`);
  if (summary.decisions.length) fields.push(`decisions=${summary.decisions.map(({ id }) => id).join(',')}`);
  return fields.join('; ');
}

export function formatActivationClosure(routes, { maxChars = 280 } = {}) {
  const entries = [];
  for (const route of Array.isArray(routes) ? routes : []) {
    const summary = activationSummary(route?.activationContract);
    if (!summary) continue;
    const compactIds = (values, limit = 1) => (
      `${values.slice(0, limit).join(',')}${values.length > limit ? `,+${values.length - limit}` : ''}`
    );
    const fields = [route.id];
    if (summary.requiredSkills.length) fields.push(`skills=${compactIds(summary.requiredSkills, 2)}`);
    if (summary.requiredActions.length) {
      fields.push(`actions=${compactIds(summary.requiredActions)}`);
    }
    if (summary.requiredArtifacts.length) {
      fields.push(`artifacts=${compactIds(summary.requiredArtifacts)}`);
    }
    if (summary.requiredEvidence.length) {
      fields.push(`evidence=${compactIds(summary.requiredEvidence)}`);
    }
    if (summary.decisions.length) fields.push(`decisions=${summary.decisions.map(({ id }) => id).slice(0, 2).join(',')}`);
    entries.push({
      text: fields.join(' '),
      priority: summary.requiredSkills.length
        ? 3
        : summary.requiredActions.length || summary.requiredArtifacts.length
          ? 2
          : summary.decisions.length ? 1 : 0,
    });
  }
  entries.sort((left, right) => right.priority - left.priority);
  const accepted = [];
  for (const entry of entries) {
    const suffix = entries.length - accepted.length - 1 > 0
      ? ` | +${entries.length - accepted.length - 1} routes`
      : '';
    if ([...accepted, entry.text].join(' | ').length + suffix.length > maxChars) {
      if (accepted.length === 0) accepted.push(entry.text.slice(0, Math.max(1, maxChars - 12)));
      break;
    }
    accepted.push(entry.text);
  }
  const remaining = entries.length - accepted.length;
  return accepted.length
    ? `${accepted.join(' | ')}${remaining > 0 ? ` | +${remaining} routes` : ''}`
    : '';
}
