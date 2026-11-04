import {
  DESIGN_CRITIQUE_CAPABILITY,
  CRITIC_ROLE_IDS,
  CRITIQUE_DIMENSIONS,
  CRITICAL_VETO_CLASSES,
  SAFE_ID,
  fail,
  exact,
  string,
  booleanValue,
  numberValue,
  enumValue,
  array,
  stringArray,
  safeId,
  digest,
  datetime,
} from './critique-contract-primitives.mjs';
import { assertDesignHubRelativePath } from './contract.mjs';
import { validateCriticObservation } from './critique-contract-observation.mjs';

function validateCriticalVeto(value, contractPath) {
  exact(value, [
    'id', 'candidateId', 'class', 'role', 'findingId',
    'evidenceRefs', 'reason', 'overrideAllowed',
  ], [
    'id', 'candidateId', 'class', 'role', 'findingId',
    'evidenceRefs', 'reason', 'overrideAllowed',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  enumValue(value.class, CRITICAL_VETO_CLASSES, `${contractPath}.class`);
  enumValue(value.role, CRITIC_ROLE_IDS, `${contractPath}.role`);
  safeId(value.findingId, `${contractPath}.findingId`);
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  string(value.reason, `${contractPath}.reason`, { min: 12, max: 1600 });
  if (value.overrideAllowed !== false) {
    fail('critical-veto-override', `${contractPath}.overrideAllowed`);
  }
}

function validateContradiction(value, contractPath) {
  exact(value, [
    'id', 'candidateId', 'dimension', 'roles', 'findingIds',
    'evidenceRefs', 'status',
  ], [
    'id', 'candidateId', 'dimension', 'roles', 'findingIds',
    'evidenceRefs', 'status',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  enumValue(value.dimension, CRITIQUE_DIMENSIONS, `${contractPath}.dimension`);
  stringArray(value.roles, `${contractPath}.roles`, { min: 2, unique: true })
    .forEach((entry, index) => {
      enumValue(entry, CRITIC_ROLE_IDS, `${contractPath}.roles[${index}]`);
    });
  stringArray(value.findingIds, `${contractPath}.findingIds`, {
    min: 2, unique: true, pattern: SAFE_ID,
  });
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  if (value.status !== 'unresolved') {
    fail('contradiction-status', `${contractPath}.status`);
  }
}

function validateRepairHypothesis(value, contractPath) {
  exact(value, [
    'id', 'candidateId', 'residualFamily', 'findingIds', 'hypothesis',
    'evidenceRefs', 'priority',
  ], [
    'id', 'candidateId', 'residualFamily', 'findingIds', 'hypothesis',
    'evidenceRefs', 'priority',
  ], contractPath);
  safeId(value.id, `${contractPath}.id`);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  safeId(value.residualFamily, `${contractPath}.residualFamily`);
  stringArray(value.findingIds, `${contractPath}.findingIds`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  string(value.hypothesis, `${contractPath}.hypothesis`, { min: 12, max: 1600 });
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  numberValue(value.priority, `${contractPath}.priority`, {
    min: 1, max: 999, integer: true,
  });
}

export function validateCandidateEligibility(value, contractPath) {
  exact(value, ['candidateId', 'eligible', 'reasons'], [
    'candidateId', 'eligible', 'reasons',
  ], contractPath);
  safeId(value.candidateId, `${contractPath}.candidateId`);
  booleanValue(value.eligible, `${contractPath}.eligible`);
  stringArray(value.reasons, `${contractPath}.reasons`, {
    unique: true, itemMax: 1000,
  });
  if (value.eligible && value.reasons.length) {
    fail('eligible-with-blocking-reasons', contractPath);
  }
  if (!value.eligible && !value.reasons.length) {
    fail('ineligible-reasons-required', contractPath);
  }
}

export function validateEvidenceBoundCritiqueBundle(value) {
  exact(value, [
    'schemaVersion', 'critiqueBundleId', 'capability', 'candidateSetId',
    'candidateSetDigest', 'evidenceBundleId', 'evidenceBundleDigest',
    'evidenceVerificationDigest', 'criticRegistryDigest', 'requestDigest',
    'observationSetDigest', 'deterministicChecks', 'roleCoverage',
    'candidateCritiques', 'contradictions', 'criticalVetoes',
    'repairHypotheses', 'candidateEligibility', 'aggregationPolicy', 'status',
  ], [
    'schemaVersion', 'critiqueBundleId', 'capability', 'candidateSetId',
    'candidateSetDigest', 'evidenceBundleId', 'evidenceBundleDigest',
    'evidenceVerificationDigest', 'criticRegistryDigest', 'requestDigest',
    'observationSetDigest', 'deterministicChecks', 'roleCoverage',
    'candidateCritiques', 'contradictions', 'criticalVetoes',
    'repairHypotheses', 'candidateEligibility', 'aggregationPolicy', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.critiqueBundleId, '$.critiqueBundleId');
  if (value.capability !== DESIGN_CRITIQUE_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  safeId(value.candidateSetId, '$.candidateSetId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  safeId(value.evidenceBundleId, '$.evidenceBundleId');
  digest(value.evidenceBundleDigest, '$.evidenceBundleDigest');
  digest(value.evidenceVerificationDigest, '$.evidenceVerificationDigest');
  digest(value.criticRegistryDigest, '$.criticRegistryDigest');
  digest(value.requestDigest, '$.requestDigest');
  digest(value.observationSetDigest, '$.observationSetDigest');
  array(value.deterministicChecks, '$.deterministicChecks', {
    min: 1, max: 128,
  }).forEach((entry, index) => {
    const contractPath = `$.deterministicChecks[${index}]`;
    exact(entry, ['id', 'status', 'detail'], ['id', 'status', 'detail'], contractPath);
    safeId(entry.id, `${contractPath}.id`);
    enumValue(entry.status, ['pass', 'fail', 'not-observed'], `${contractPath}.status`);
    string(entry.detail, `${contractPath}.detail`, { min: 4, max: 1000 });
  });
  exact(value.roleCoverage, [
    'requiredRoles', 'observedRoles', 'notObservedRoles', 'missingRoles',
  ], [
    'requiredRoles', 'observedRoles', 'notObservedRoles', 'missingRoles',
  ], '$.roleCoverage');
  for (const key of ['requiredRoles', 'observedRoles', 'notObservedRoles', 'missingRoles']) {
    stringArray(value.roleCoverage[key], `$.roleCoverage.${key}`, { unique: true })
      .forEach((entry, index) => {
        enumValue(entry, CRITIC_ROLE_IDS, `$.roleCoverage.${key}[${index}]`);
      });
  }
  const keys = new Set();
  array(value.candidateCritiques, '$.candidateCritiques', { min: 1, max: 2048 })
    .forEach((entry, index) => {
      validateCriticObservation(entry, `$.candidateCritiques[${index}]`);
      const key = `${entry.role}:${entry.candidateId}`;
      if (keys.has(key)) {
        fail('critic-candidate-observation-duplicate', `$.candidateCritiques[${index}]`);
      }
      keys.add(key);
    });
  array(value.contradictions, '$.contradictions', { max: 512 })
    .forEach((entry, index) => validateContradiction(entry, `$.contradictions[${index}]`));
  const vetoIds = new Set();
  array(value.criticalVetoes, '$.criticalVetoes', { max: 512 })
    .forEach((entry, index) => {
      validateCriticalVeto(entry, `$.criticalVetoes[${index}]`);
      if (vetoIds.has(entry.id)) {
        fail('critical-veto-id-duplicate', `$.criticalVetoes[${index}].id`);
      }
      vetoIds.add(entry.id);
    });
  array(value.repairHypotheses, '$.repairHypotheses', { max: 512 })
    .forEach((entry, index) => validateRepairHypothesis(entry, `$.repairHypotheses[${index}]`));
  const eligibilityIds = new Set();
  array(value.candidateEligibility, '$.candidateEligibility', { min: 1, max: 16 })
    .forEach((entry, index) => {
      validateCandidateEligibility(entry, `$.candidateEligibility[${index}]`);
      if (eligibilityIds.has(entry.candidateId)) {
        fail('candidate-eligibility-duplicate', `$.candidateEligibility[${index}].candidateId`);
      }
      eligibilityIds.add(entry.candidateId);
    });
  exact(value.aggregationPolicy, [
    'scalarScore', 'criticalVeto', 'contradiction', 'userMayOverrideVeto',
  ], [
    'scalarScore', 'criticalVeto', 'contradiction', 'userMayOverrideVeto',
  ], '$.aggregationPolicy');
  if (value.aggregationPolicy.scalarScore !== 'forbidden') {
    fail('scalar-score-policy', '$.aggregationPolicy.scalarScore');
  }
  if (value.aggregationPolicy.criticalVeto !== 'non-overridable') {
    fail('critical-veto-policy', '$.aggregationPolicy.criticalVeto');
  }
  if (value.aggregationPolicy.contradiction !== 'preserve') {
    fail('contradiction-policy', '$.aggregationPolicy.contradiction');
  }
  if (value.aggregationPolicy.userMayOverrideVeto !== false) {
    fail('veto-override-policy', '$.aggregationPolicy.userMayOverrideVeto');
  }
  enumValue(value.status, [
    'complete', 'complete-with-not-observed', 'blocked',
  ], '$.status');
  const hasVeto = value.criticalVetoes.length > 0;
  const hasMissing = value.roleCoverage.missingRoles.length > 0;
  const hasNotObserved = value.roleCoverage.notObservedRoles.length > 0;
  if ((hasVeto || hasMissing) && value.status !== 'blocked') {
    fail('critique-status-mismatch', '$.status');
  }
  if (!hasVeto && !hasMissing && hasNotObserved
    && value.status !== 'complete-with-not-observed') {
    fail('critique-status-mismatch', '$.status');
  }
  if (!hasVeto && !hasMissing && !hasNotObserved && value.status !== 'complete') {
    fail('critique-status-mismatch', '$.status');
  }
}

export function validateRepairCyclePlan(value) {
  exact(value, [
    'schemaVersion', 'repairPlanId', 'candidateSetDigest',
    'critiqueBundleDigest', 'candidateId', 'dominantResidualFamily',
    'findingIds', 'repairHypothesis', 'previousEvidenceBundleDigest',
    'requiredFreshEvidence', 'iteration', 'scopePolicy', 'status',
  ], [
    'schemaVersion', 'repairPlanId', 'candidateSetDigest',
    'critiqueBundleDigest', 'candidateId', 'dominantResidualFamily',
    'findingIds', 'repairHypothesis', 'previousEvidenceBundleDigest',
    'requiredFreshEvidence', 'iteration', 'scopePolicy', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.repairPlanId, '$.repairPlanId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.critiqueBundleDigest, '$.critiqueBundleDigest');
  safeId(value.candidateId, '$.candidateId');
  safeId(value.dominantResidualFamily, '$.dominantResidualFamily');
  stringArray(value.findingIds, '$.findingIds', {
    min: 1, unique: true, pattern: SAFE_ID,
  });
  string(value.repairHypothesis, '$.repairHypothesis', { min: 12, max: 1600 });
  digest(value.previousEvidenceBundleDigest, '$.previousEvidenceBundleDigest');
  if (value.requiredFreshEvidence !== true) {
    fail('fresh-evidence-required', '$.requiredFreshEvidence');
  }
  numberValue(value.iteration, '$.iteration', {
    min: 1, max: 100, integer: true,
  });
  if (value.scopePolicy !== 'one-dominant-residual-family') {
    fail('repair-scope-policy', '$.scopePolicy');
  }
  if (value.status !== 'repair-required') fail('repair-status', '$.status');
}

export function validateReviewWorkspaceReceipt(value) {
  exact(value, [
    'schemaVersion', 'workspaceId', 'workspaceRootDigest',
    'candidateSetDigest', 'evidenceVerificationDigest', 'critiqueBundleDigest',
    'boardDigest', 'decisionReceiptDigest', 'createdAt', 'rootPolicy',
    'files', 'writeMode', 'projectWriteCount', 'authorityPromotion',
    'preferencePersistence', 'status',
  ], [
    'schemaVersion', 'workspaceId', 'workspaceRootDigest',
    'candidateSetDigest', 'evidenceVerificationDigest', 'critiqueBundleDigest',
    'boardDigest', 'decisionReceiptDigest', 'createdAt', 'rootPolicy',
    'files', 'writeMode', 'projectWriteCount', 'authorityPromotion',
    'preferencePersistence', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.workspaceId, '$.workspaceId');
  digest(value.workspaceRootDigest, '$.workspaceRootDigest');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.evidenceVerificationDigest, '$.evidenceVerificationDigest');
  digest(value.critiqueBundleDigest, '$.critiqueBundleDigest');
  digest(value.boardDigest, '$.boardDigest');
  digest(value.decisionReceiptDigest, '$.decisionReceiptDigest', { allowEmpty: true });
  datetime(value.createdAt, '$.createdAt');
  if (value.rootPolicy !== '<device-private>/design-hub/reviews') {
    fail('review-workspace-root-policy', '$.rootPolicy');
  }
  const paths = new Set();
  array(value.files, '$.files', { min: 5, max: 32 }).forEach((entry, index) => {
    const contractPath = `$.files[${index}]`;
    exact(entry, ['path', 'digest', 'bytes'], ['path', 'digest', 'bytes'], contractPath);
    assertDesignHubRelativePath(entry.path, `${contractPath}.path`);
    if (paths.has(entry.path)) fail('workspace-file-duplicate', `${contractPath}.path`);
    paths.add(entry.path);
    digest(entry.digest, `${contractPath}.digest`);
    numberValue(entry.bytes, `${contractPath}.bytes`, {
      min: 1, max: 67108864, integer: true,
    });
  });
  enumValue(value.writeMode, ['dry-run', 'create-only'], '$.writeMode');
  if (value.projectWriteCount !== 0) {
    fail('project-write-boundary', '$.projectWriteCount');
  }
  if (value.authorityPromotion !== 'forbidden') {
    fail('authority-promotion-boundary', '$.authorityPromotion');
  }
  if (value.preferencePersistence !== 'forbidden-phase-4') {
    fail('preference-persistence-policy', '$.preferencePersistence');
  }
  enumValue(value.status, ['planned', 'applied', 'current'], '$.status');
  if (value.status === 'planned' && value.writeMode !== 'dry-run') {
    fail('workspace-write-state', '$');
  }
  if (['applied', 'current'].includes(value.status) && value.writeMode !== 'create-only') {
    fail('workspace-write-state', '$');
  }
}
