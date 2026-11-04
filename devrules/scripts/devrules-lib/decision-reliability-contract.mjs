const CONTROL_KINDS = Object.freeze([
  'command-verdict',
  'process-state',
  'retry-eligibility',
  'ownership-state',
  'schema-validity',
  'artifact-presence',
  'revision-equality',
  'verification-verdict',
  'routing-decision',
  'capability-state',
  'permission-state',
]);

const CONTROL_KIND_SET = new Set(CONTROL_KINDS);
const VERDICTS = new Set(['allow', 'deny', 'unknown']);
const MODEL_RECOMMENDATIONS = new Set(['allow', 'deny', 'none']);
const RESOLUTION_BASES = new Set([
  'precedence',
  'scope',
  'ownership',
  'revision',
  'evidence',
]);

function requiredText(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required`);
  return value.trim();
}

function optionalText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function uniqueTextArray(value, name) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new Error(`${name} must be an array of non-empty strings`);
  }
  return [...new Set(value.map((item) => item.trim()))];
}

function normalizeAuthorityInputs(value) {
  if (!Array.isArray(value) || value.length < 2) {
    throw new Error('authoritativeInputs must contain at least two entries');
  }
  const normalized = value.map((entry, index) => ({
    id: requiredText(entry?.id, `authoritativeInputs[${index}].id`),
    authority: requiredText(entry?.authority, `authoritativeInputs[${index}].authority`),
    claim: requiredText(entry?.claim, `authoritativeInputs[${index}].claim`),
    revision: optionalText(entry?.revision),
  }));
  if (new Set(normalized.map((entry) => entry.id)).size !== normalized.length) {
    throw new Error('authoritativeInputs ids must be unique');
  }
  return normalized;
}

function freezeFailureMode(entry) {
  return Object.freeze({
    ...entry,
    preventedBy: Object.freeze([...entry.preventedBy]),
    detectedBy: Object.freeze([...entry.detectedBy]),
  });
}

export const RELIABILITY_FAILURE_MODES = Object.freeze([
  freezeFailureMode({
    id: 'FM-REL-001',
    slug: 'deterministic-state-substitution',
    severity: 'high',
    status: 'active',
    owner: 'rules/first-principles-development.md#deterministic-control-boundary',
    preventedBy: [
      'always-readme.md',
      'rules/first-principles-development.md',
      'scripts/devrules-lib/decision-reliability-contract.mjs',
    ],
    detectedBy: ['scripts/decision-reliability-selftest.mjs'],
  }),
  freezeFailureMode({
    id: 'FM-REL-002',
    slug: 'authority-conflict-averaging',
    severity: 'high',
    status: 'active',
    owner: 'rules/first-principles-development.md#conflict-preservation-contract',
    preventedBy: [
      'always-readme.md',
      'rules/first-principles-development.md',
      'scripts/devrules-lib/decision-reliability-contract.mjs',
    ],
    detectedBy: ['scripts/decision-reliability-selftest.mjs'],
  }),
  freezeFailureMode({
    id: 'FM-REL-003',
    slug: 'false-completion',
    severity: 'high',
    status: 'active',
    owner: 'rules/first-principles-development.md#verification',
    preventedBy: [
      'always-readme.md',
      'rules/first-principles-development.md',
      'scripts/devrules-lib/agent-execution-contract.mjs',
    ],
    detectedBy: ['scripts/agent-execution-contract-selftest.mjs'],
  }),
  freezeFailureMode({
    id: 'FM-REL-004',
    slug: 'silent-partial-failure',
    severity: 'high',
    status: 'active',
    owner: 'scripts/devrules-lib/agent-execution-contract.mjs',
    preventedBy: [
      'rules/first-principles-development.md',
      'scripts/devrules-lib/agent-execution-contract.mjs',
    ],
    detectedBy: ['scripts/agent-execution-contract-selftest.mjs'],
  }),
  freezeFailureMode({
    id: 'FM-REL-005',
    slug: 'required-check-weakening',
    severity: 'high',
    status: 'active',
    owner: 'rules/first-principles-development.md#unacceptable-unblocking',
    preventedBy: [
      'always-readme.md',
      'rules/first-principles-development.md',
    ],
    detectedBy: ['scripts/blocker-resolution-governance-selftest.mjs'],
  }),
  freezeFailureMode({
    id: 'FM-REL-006',
    slug: 'unchanged-retry-loop',
    severity: 'high',
    status: 'active',
    owner: 'rules/first-principles-development.md#progress-convergence-contract',
    preventedBy: [
      'always-readme.md',
      'rules/first-principles-development.md',
      'scripts/devrules-lib/progress-convergence.mjs',
    ],
    detectedBy: ['scripts/progress-convergence-selftest.mjs'],
  }),
]);

export function evaluateDeterministicControlDecision({
  decisionId,
  controlKind,
  deterministicOwner = '',
  deterministicEvidence = [],
  deterministicVerdict = 'unknown',
  modelRecommendation = 'none',
} = {}) {
  const normalizedDecisionId = requiredText(decisionId, 'decisionId');
  const normalizedKind = requiredText(controlKind, 'controlKind');
  if (!CONTROL_KIND_SET.has(normalizedKind)) {
    throw new Error(`unsupported controlKind: ${normalizedKind}`);
  }
  if (!VERDICTS.has(deterministicVerdict)) {
    throw new Error(`unsupported deterministicVerdict: ${deterministicVerdict}`);
  }
  if (!MODEL_RECOMMENDATIONS.has(modelRecommendation)) {
    throw new Error(`unsupported modelRecommendation: ${modelRecommendation}`);
  }
  const owner = optionalText(deterministicOwner);
  const evidence = uniqueTextArray(deterministicEvidence, 'deterministicEvidence');
  const modelConflict = (
    modelRecommendation !== 'none'
    && deterministicVerdict !== 'unknown'
    && modelRecommendation !== deterministicVerdict
  );

  let reason = '';
  if (!owner) reason = 'deterministic-owner-required';
  else if (!evidence.length) reason = 'deterministic-evidence-required';
  else if (deterministicVerdict === 'unknown') reason = 'deterministic-verdict-unresolved';

  const resolved = reason === '';
  const actionAllowed = resolved && deterministicVerdict === 'allow';
  return {
    schemaVersion: 1,
    decisionId: normalizedDecisionId,
    controlKind: normalizedKind,
    status: actionAllowed ? 'pass' : 'blocked',
    state: actionAllowed ? 'resolved' : 'blocked',
    reason: actionAllowed ? '' : (reason || 'deterministic-gate-denied'),
    deterministicOwner: owner,
    deterministicEvidence: evidence,
    deterministicVerdict,
    effectiveVerdict: resolved ? deterministicVerdict : 'unknown',
    modelRecommendation,
    modelRecommendationAdvisory: true,
    modelConflict,
    actionAllowed,
    resumeCondition: actionAllowed
      ? ''
      : !owner
        ? 'identify the owning deterministic contract'
        : !evidence.length
          ? 'obtain fresh evidence from the owning deterministic contract'
          : deterministicVerdict === 'unknown'
            ? 'resolve the owning deterministic verdict'
            : 'change the owning evidence or authorization state',
  };
}

export function evaluateAuthoritativeConflict({
  conflictId,
  authoritativeInputs,
  resolutionBasis = '',
  selectedInputId = '',
  resolutionReference = '',
  proposedCompromise = false,
  runnableIndependentWork = false,
} = {}) {
  const normalizedConflictId = requiredText(conflictId, 'conflictId');
  const inputs = normalizeAuthorityInputs(authoritativeInputs);
  const claims = new Set(inputs.map((entry) => entry.claim));
  const conflictDetected = claims.size > 1;

  if (!conflictDetected) {
    return {
      schemaVersion: 1,
      conflictId: normalizedConflictId,
      status: 'pass',
      state: 'resolved',
      reason: 'no-conflict',
      conflictDetected: false,
      actionAllowed: true,
      selectedInputId: inputs[0].id,
      preservedInputs: inputs,
      proposedCompromiseRejected: false,
      continueIndependentWork: false,
      suspendGoal: false,
      resumeCondition: '',
    };
  }

  const basis = optionalText(resolutionBasis);
  const selected = optionalText(selectedInputId);
  const reference = optionalText(resolutionReference);
  if (basis && !RESOLUTION_BASES.has(basis)) {
    throw new Error(`unsupported resolutionBasis: ${basis}`);
  }
  const selectedEntry = inputs.find((entry) => entry.id === selected);
  const resolved = Boolean(basis && selectedEntry && reference);
  if (resolved) {
    return {
      schemaVersion: 1,
      conflictId: normalizedConflictId,
      status: 'pass',
      state: 'resolved',
      reason: `resolved-by-${basis}`,
      conflictDetected: true,
      actionAllowed: true,
      selectedInputId: selectedEntry.id,
      resolutionBasis: basis,
      resolutionReference: reference,
      preservedInputs: inputs,
      proposedCompromiseRejected: false,
      continueIndependentWork: false,
      suspendGoal: false,
      resumeCondition: '',
    };
  }

  const continueIndependentWork = Boolean(runnableIndependentWork);
  return {
    schemaVersion: 1,
    conflictId: normalizedConflictId,
    status: 'blocked',
    state: 'awaiting-authority',
    reason: proposedCompromise
      ? 'unauthorized-compromise-rejected'
      : 'unresolved-authoritative-conflict',
    conflictDetected: true,
    actionAllowed: false,
    selectedInputId: '',
    resolutionBasis: basis,
    resolutionReference: reference,
    preservedInputs: inputs,
    proposedCompromiseRejected: Boolean(proposedCompromise),
    continueIndependentWork,
    suspendGoal: !continueIndependentWork,
    resumeCondition: 'resolve through precedence, scope, ownership, revision, evidence, or the exact missing authority',
  };
}
