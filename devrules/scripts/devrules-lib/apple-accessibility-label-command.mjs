import fs from 'node:fs/promises';
import path from 'node:path';

export const APPLE_ACCESSIBILITY_FEATURE_IDS = [
  'voiceover',
  'voice-control',
  'larger-text',
  'dark-interface',
  'differentiate-without-color-alone',
  'sufficient-contrast',
  'reduced-motion',
  'captions',
  'audio-descriptions',
];

const POLICY_SOURCE_IDS = ['overview', ...APPLE_ACCESSIBILITY_FEATURE_IDS];
const DIRECT_RESPONSE_MODES = new Set(['direct', 'inherited']);
const SCOPE_DECISIONS = new Set(['pending', 'included', 'excluded']);
const RESPONSE_DECISIONS = new Set(['pending', 'support', 'do-not-claim']);
const APPROVAL_STATES = new Set(['pending', 'approved']);
const EVIDENCE_LEVELS = new Set([
  'none',
  'source-only',
  'simulator-partial',
  'simulator-complete',
  'exact-candidate-physical',
]);
const PROVIDER_STATES = new Set(['get-started', 'draft', 'published']);
const PLACEHOLDER = /^(?:replace(?:-|_with|-with)|todo|tbd)/i;

function addFinding(findings, severity, code, pathLabel, message) {
  findings.push({ severity, code, path: pathLabel, message });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isResolvedText(value) {
  return typeof value === 'string' && value.trim() !== '' && !PLACEHOLDER.test(value.trim());
}

function uniqueResolvedStrings(values, { allowEmpty = false } = {}) {
  return Array.isArray(values)
    && (allowEmpty || values.length > 0)
    && values.every((value) => isResolvedText(value))
    && new Set(values).size === values.length;
}

function sameSet(left, right) {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function validDate(value) {
  return isResolvedText(value) && Number.isFinite(new Date(value).getTime());
}

function validateApproval(findings, value, pathLabel, stage) {
  if (!APPROVAL_STATES.has(value)) {
    addFinding(findings, 'error', 'invalid_approval_state', pathLabel, `${pathLabel} must be pending or approved.`);
  } else if (stage === 'submission' && value !== 'approved') {
    addFinding(findings, 'blocker', 'approval_pending', pathLabel, `${pathLabel} must be approved before publishing an accessibility response.`);
  }
}

function validatePolicySources(findings, sources) {
  if (!Array.isArray(sources)) {
    addFinding(findings, 'error', 'missing_policy_sources', 'policySources', 'policySources must contain the current Apple overview and every feature criterion.');
    return;
  }
  const ids = sources.map((source) => source?.id);
  if (!uniqueResolvedStrings(ids) || !sameSet(POLICY_SOURCE_IDS, ids)) {
    addFinding(findings, 'error', 'policy_source_coverage_mismatch', 'policySources', 'policySources must cover the overview and all nine Apple accessibility features exactly once.');
  }
  sources.forEach((source, index) => {
    const base = `policySources[${index}]`;
    let parsed;
    try {
      parsed = new URL(source?.url);
    } catch {
      parsed = null;
    }
    if (parsed?.protocol !== 'https:' || parsed.hostname !== 'developer.apple.com') {
      addFinding(findings, 'error', 'invalid_policy_source_url', `${base}.url`, `${base}.url must use an official HTTPS developer.apple.com page.`);
    }
    if (!validDate(source?.checkedAt) || !validDate(source?.validUntil)) {
      addFinding(findings, 'error', 'invalid_policy_source_freshness', base, `${base} must include valid checkedAt and validUntil dates.`);
    } else if (new Date(source.validUntil) < new Date(source.checkedAt)) {
      addFinding(findings, 'error', 'invalid_policy_source_window', base, `${base}.validUntil must not precede checkedAt.`);
    }
  });
}

function validateFeaturePlan(findings, feature, base, commonTaskIds, stage) {
  if (!APPLE_ACCESSIBILITY_FEATURE_IDS.includes(feature?.featureId)) {
    addFinding(findings, 'error', 'invalid_feature_id', `${base}.featureId`, `${base}.featureId is not a supported App Accessibility feature.`);
  }
  if (!RESPONSE_DECISIONS.has(feature?.response)) {
    addFinding(findings, 'error', 'invalid_feature_response', `${base}.response`, `${base}.response must be pending, support, or do-not-claim.`);
    return;
  }
  if (!EVIDENCE_LEVELS.has(feature?.currentEvidenceLevel)) {
    addFinding(findings, 'error', 'invalid_evidence_level', `${base}.currentEvidenceLevel`, `${base}.currentEvidenceLevel is unsupported.`);
  }
  if (!uniqueResolvedStrings(feature?.evidenceRefs || [], { allowEmpty: true })) {
    addFinding(findings, 'error', 'invalid_evidence_refs', `${base}.evidenceRefs`, `${base}.evidenceRefs must be a unique list of resolved references.`);
  }
  validateApproval(findings, feature?.specialistReview, `${base}.specialistReview`, stage);
  validateApproval(findings, feature?.ownerApproval, `${base}.ownerApproval`, stage);

  if (stage === 'submission' && feature.response === 'pending') {
    addFinding(findings, 'blocker', 'feature_response_pending', `${base}.response`, `${base}.response must be support or do-not-claim before publishing.`);
  }
  if (feature.response === 'do-not-claim') {
    if (!isResolvedText(feature.rationale)) {
      addFinding(findings, 'error', 'missing_nonclaim_rationale', `${base}.rationale`, `${base}.rationale must explain why the feature is not claimed.`);
    }
    if (stage === 'submission' && feature.currentEvidenceLevel === 'exact-candidate-physical') {
      addFinding(findings, 'error', 'contradictory_nonclaim_evidence', `${base}.currentEvidenceLevel`, `${base} cannot pair do-not-claim with exact-candidate-physical support evidence.`);
    }
  }
  if (feature.response !== 'support') return;

  const coverage = feature.commonTaskIds || [];
  if (!uniqueResolvedStrings(coverage) || !sameSet(commonTaskIds, coverage)) {
    addFinding(findings, 'error', 'common_task_coverage_mismatch', `${base}.commonTaskIds`, `${base}.commonTaskIds must cover every declared common task exactly once for a support claim.`);
  }
  if (!uniqueResolvedStrings(feature.evidenceRefs || [])) {
    addFinding(findings, 'error', 'support_evidence_missing', `${base}.evidenceRefs`, `${base} needs resolved support evidence.`);
  }
  if (stage === 'submission') {
    if (feature.currentEvidenceLevel !== 'exact-candidate-physical') {
      addFinding(findings, 'blocker', 'exact_candidate_feature_evidence_missing', `${base}.currentEvidenceLevel`, `${base} must reach exact-candidate-physical before the support claim is published.`);
    }
    if (!uniqueResolvedStrings(feature.physicalEvidenceRefs || [])) {
      addFinding(findings, 'blocker', 'physical_feature_evidence_missing', `${base}.physicalEvidenceRefs`, `${base} needs physical-device evidence for the exact candidate.`);
    }
  } else if (!uniqueResolvedStrings(feature.physicalEvidenceRefs || [], { allowEmpty: true })) {
    addFinding(findings, 'error', 'invalid_physical_evidence_refs', `${base}.physicalEvidenceRefs`, `${base}.physicalEvidenceRefs must be a unique list of resolved references.`);
  }
}

function validateDirectDevice(findings, device, base, commonTaskIds, stage) {
  const features = Array.isArray(device.features) ? device.features : [];
  const featureIds = features.map((feature) => feature?.featureId);
  if (!uniqueResolvedStrings(featureIds) || !sameSet(APPLE_ACCESSIBILITY_FEATURE_IDS, featureIds)) {
    addFinding(findings, 'error', 'feature_coverage_mismatch', `${base}.features`, `${base}.features must cover all nine App Accessibility features exactly once.`);
  }
  features.forEach((feature, index) => {
    validateFeaturePlan(findings, feature, `${base}.features[${index}]`, commonTaskIds, stage);
  });
}

function validateDevicePlan(findings, device, base, commonTaskIds, stage) {
  if (!isResolvedText(device?.deviceId)) {
    addFinding(findings, 'error', 'missing_device_id', `${base}.deviceId`, `${base}.deviceId must be resolved.`);
  }
  if (!SCOPE_DECISIONS.has(device?.scopeDecision)) {
    addFinding(findings, 'error', 'invalid_scope_decision', `${base}.scopeDecision`, `${base}.scopeDecision must be pending, included, or excluded.`);
  }
  if (!DIRECT_RESPONSE_MODES.has(device?.responseMode)) {
    addFinding(findings, 'error', 'invalid_response_mode', `${base}.responseMode`, `${base}.responseMode must be direct or inherited.`);
    return;
  }
  validateApproval(findings, device?.scopeOwnerApproval, `${base}.scopeOwnerApproval`, stage);
  if (stage === 'submission' && device.scopeDecision === 'pending') {
    addFinding(findings, 'blocker', 'device_scope_pending', `${base}.scopeDecision`, `${base}.scopeDecision must be included or excluded before submission.`);
  }

  if (device.responseMode === 'direct') {
    const featureStage = stage === 'submission' && device.scopeDecision === 'included'
      ? 'submission'
      : 'draft';
    validateDirectDevice(findings, device, base, commonTaskIds, featureStage);
    if (stage === 'submission' && device.scopeDecision === 'included' && device.exactCandidateDeviceEvidence !== 'passed') {
      addFinding(findings, 'blocker', 'device_physical_evidence_missing', `${base}.exactCandidateDeviceEvidence`, `${base} needs a passing exact-candidate physical-device accessibility ledger.`);
    }
  } else {
    if (!uniqueResolvedStrings(device.inheritsFrom || [])) {
      addFinding(findings, 'error', 'missing_inherited_devices', `${base}.inheritsFrom`, `${base}.inheritsFrom must identify the direct device responses inherited by this compatibility destination.`);
    }
    if (Array.isArray(device.features) && device.features.length > 0) {
      addFinding(findings, 'error', 'inherited_features_present', `${base}.features`, `${base} must not duplicate feature responses when Apple inherits them from another device family.`);
    }
  }
}

export function auditAppleAccessibilityLabelPlan(plan, { stage = 'submission' } = {}) {
  const findings = [];
  if (!['draft', 'submission'].includes(stage)) {
    return {
      schemaVersion: 1,
      stage,
      status: 'blocked',
      findings: [{ severity: 'error', code: 'invalid_stage', path: 'stage', message: 'stage must be draft or submission.' }],
      summary: { errors: 1, blockers: 0, warnings: 0 },
    };
  }
  if (!isObject(plan)) {
    return {
      schemaVersion: 1,
      stage,
      status: 'blocked',
      findings: [{ severity: 'error', code: 'invalid_plan', path: '$', message: 'Accessibility label plan must be a JSON object.' }],
      summary: { errors: 1, blockers: 0, warnings: 0 },
    };
  }

  if (plan.schemaVersion !== 1) addFinding(findings, 'error', 'unsupported_schema', 'schemaVersion', 'schemaVersion must be 1.');
  if (!isResolvedText(plan.planId)) addFinding(findings, 'error', 'missing_plan_id', 'planId', 'planId must be a resolved project-owned identifier.');
  if (plan.platform !== 'app-store-connect') addFinding(findings, 'error', 'invalid_platform', 'platform', 'platform must be app-store-connect.');
  if (!isResolvedText(plan.candidateId)) addFinding(findings, 'error', 'missing_candidate_id', 'candidateId', 'candidateId must bind the plan to a release candidate.');

  const policy = plan.policy || {};
  const requiredPolicyFlags = [
    'commonTasksMustAllPass',
    'perDeviceEvaluationRequired',
    'exactCandidateRequired',
    'physicalInteractionRequired',
    'ownerApprovalRequired',
    'providerMutationRequiresSeparateAuthorization',
  ];
  for (const key of requiredPolicyFlags) {
    if (policy[key] !== true) addFinding(findings, 'error', 'policy_gate_disabled', `policy.${key}`, `policy.${key} must remain true.`);
  }
  validatePolicySources(findings, plan.policySources);

  const commonTasks = Array.isArray(plan.commonTasks) ? plan.commonTasks : [];
  const commonTaskIds = commonTasks.map((task) => task?.id);
  if (!uniqueResolvedStrings(commonTaskIds)) {
    addFinding(findings, 'error', 'invalid_common_tasks', 'commonTasks', 'commonTasks must be a non-empty list of unique resolved task IDs.');
  }
  commonTasks.forEach((task, index) => {
    if (!isResolvedText(task?.description)) {
      addFinding(findings, 'error', 'missing_common_task_description', `commonTasks[${index}].description`, `commonTasks[${index}].description must be resolved.`);
    }
  });

  const devices = Array.isArray(plan.devices) ? plan.devices : [];
  const deviceIds = devices.map((device) => device?.deviceId);
  if (!uniqueResolvedStrings(deviceIds)) {
    addFinding(findings, 'error', 'invalid_devices', 'devices', 'devices must be a non-empty list of unique resolved device IDs.');
  }
  devices.forEach((device, index) => {
    validateDevicePlan(findings, device, `devices[${index}]`, commonTaskIds, stage);
  });

  const baseline = plan.providerBaseline || {};
  const observedDeviceScopes = baseline.observedDeviceScopes || [];
  if (baseline.noWrite !== true || !validDate(baseline.checkedAt) || !isResolvedText(baseline.evidenceRef)) {
    addFinding(findings, 'error', 'invalid_provider_baseline', 'providerBaseline', 'providerBaseline must record a dated no-write observation with evidence.');
  }
  if (!PROVIDER_STATES.has(baseline.accessibilityState)) {
    addFinding(findings, 'error', 'invalid_provider_accessibility_state', 'providerBaseline.accessibilityState', 'providerBaseline.accessibilityState must be get-started, draft, or published.');
  }
  if (!uniqueResolvedStrings(observedDeviceScopes) || !sameSet(deviceIds, observedDeviceScopes)) {
    addFinding(findings, 'error', 'provider_device_scope_mismatch', 'providerBaseline.observedDeviceScopes', 'Every provider-observed device scope must have exactly one device plan, with no extras.');
  }

  const candidate = plan.candidateEvidence || {};
  if (candidate.candidateId !== plan.candidateId) {
    addFinding(findings, 'error', 'candidate_binding_mismatch', 'candidateEvidence.candidateId', 'candidateEvidence.candidateId must match candidateId.');
  }
  if (!['unfrozen', 'frozen'].includes(candidate.sourceIdentityStatus)) {
    addFinding(findings, 'error', 'invalid_source_identity_status', 'candidateEvidence.sourceIdentityStatus', 'sourceIdentityStatus must be unfrozen or frozen.');
  }
  if (!['missing', 'available'].includes(candidate.signedCandidateStatus)) {
    addFinding(findings, 'error', 'invalid_signed_candidate_status', 'candidateEvidence.signedCandidateStatus', 'signedCandidateStatus must be missing or available.');
  }
  if (!['missing', 'passed'].includes(candidate.physicalAccessibilityStatus)) {
    addFinding(findings, 'error', 'invalid_physical_accessibility_status', 'candidateEvidence.physicalAccessibilityStatus', 'physicalAccessibilityStatus must be missing or passed.');
  }
  if (stage === 'submission') {
    if (candidate.sourceIdentityStatus !== 'frozen' || candidate.signedCandidateStatus !== 'available') {
      addFinding(findings, 'blocker', 'exact_candidate_missing', 'candidateEvidence', 'A frozen source identity and signed candidate are required before publishing accessibility responses.');
    }
    if (candidate.physicalAccessibilityStatus !== 'passed' || !uniqueResolvedStrings(candidate.evidenceRefs || [])) {
      addFinding(findings, 'blocker', 'physical_accessibility_ledger_missing', 'candidateEvidence', 'A passing exact-candidate physical accessibility ledger with evidence is required.');
    }
  }

  if (stage === 'submission') {
    const mutation = plan.providerMutation || {};
    if (mutation.status !== 'applied' || !isResolvedText(mutation.authorizationRef) || !validDate(mutation.appliedAt)) {
      addFinding(findings, 'blocker', 'provider_authorization_missing', 'providerMutation', 'Publishing App Accessibility responses requires a separately authorized and applied provider mutation.');
    }
    const readback = plan.providerReadback || {};
    const directIncluded = devices
      .filter((device) => device.scopeDecision === 'included' && device.responseMode === 'direct')
      .map((device) => device.deviceId);
    const responseKeys = isObject(readback.deviceResponses) ? Object.keys(readback.deviceResponses) : [];
    if (readback.status !== 'passed' || !isResolvedText(readback.evidenceRef) || !validDate(readback.checkedAt)) {
      addFinding(findings, 'blocker', 'terminal_provider_readback_missing', 'providerReadback', 'A dated passing provider readback is required after publishing.');
    }
    if (!sameSet(directIncluded, responseKeys)
      || responseKeys.some((key) => readback.deviceResponses[key] !== 'published')) {
      addFinding(findings, 'blocker', 'provider_device_response_missing', 'providerReadback.deviceResponses', 'Every included direct-response device must have a published terminal readback exactly once.');
    }
  }

  const errors = findings.filter((finding) => finding.severity === 'error').length;
  const blockers = findings.filter((finding) => finding.severity === 'blocker').length;
  const warnings = findings.filter((finding) => finding.severity === 'warning').length;
  return {
    schemaVersion: 1,
    stage,
    status: errors === 0 && blockers === 0 ? 'pass' : 'blocked',
    summary: {
      errors,
      blockers,
      warnings,
      deviceCount: devices.length,
      directDeviceCount: devices.filter((device) => device?.responseMode === 'direct').length,
      commonTaskCount: commonTasks.length,
      featureAssessmentCount: devices
        .filter((device) => device?.responseMode === 'direct')
        .reduce((total, device) => total + (device.features?.length || 0), 0),
    },
    findings,
  };
}

function resolvePlanPath(repo, requested) {
  if (!requested) throw new Error('apple accessibility audit requires --plan <path>');
  const target = path.resolve(repo, String(requested));
  const relative = path.relative(repo, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('apple accessibility plan must stay inside --repo');
  }
  return target;
}

export async function runAppleAccessibilityLabelCommand(action, options = {}) {
  if (action !== 'audit') throw new Error(`unknown apple accessibility action: ${action}`);
  const repo = path.resolve(String(options.repo || process.cwd()));
  const planPath = resolvePlanPath(repo, options.plan);
  const plan = JSON.parse(await fs.readFile(planPath, 'utf8'));
  const stage = String(options.stage || 'submission');
  return {
    command: 'apple accessibility audit',
    repo,
    planPath: path.relative(repo, planPath),
    ...auditAppleAccessibilityLabelPlan(plan, { stage }),
  };
}

export function renderAppleAccessibilityLabelResult(result) {
  const lines = [
    `Apple accessibility label audit (${result.stage}): ${result.status.toUpperCase()}`,
    `Plan: ${result.planPath}`,
    `Devices: ${result.summary?.deviceCount || 0}; direct responses: ${result.summary?.directDeviceCount || 0}; common tasks: ${result.summary?.commonTaskCount || 0}; feature assessments: ${result.summary?.featureAssessmentCount || 0}`,
    `Errors: ${result.summary?.errors || 0}; blockers: ${result.summary?.blockers || 0}; warnings: ${result.summary?.warnings || 0}`,
  ];
  for (const finding of result.findings || []) {
    lines.push(`- ${finding.severity.toUpperCase()} ${finding.code} ${finding.path}: ${finding.message}`);
  }
  return lines.join('\n');
}

export function appleAccessibilityLabelCommandFailed(result) {
  return result.status !== 'pass';
}
