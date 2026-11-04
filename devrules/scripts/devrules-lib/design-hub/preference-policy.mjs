import fs from 'node:fs/promises';
import {readBoundedProjectSource} from './bounded-project-source.mjs';
import path from 'node:path';

import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import {
  DESIGN_PREFERENCE_CAPABILITY,
  PREFERENCE_SCOPES,
  DesignPreferenceContractError,
} from './preference-contract.mjs';

const POLICY_PATH = 'design-hub/preference-policy.json';
const MAX_POLICY_BYTES = 2 * 1024 * 1024;

function fail(code, contractPath = '$policy') {
  throw new DesignPreferenceContractError(code, contractPath);
}
function object(value, contractPath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('object-required', contractPath);
  }
  return value;
}
function finite(value, contractPath, { min = -Infinity, max = Infinity } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)
    || value < min || value > max) {
    fail('number-range', contractPath);
  }
}
function exactKeys(value, keys, contractPath) {
  object(value, contractPath);
  if (JSON.stringify(Object.keys(value).sort()) !== JSON.stringify([...keys].sort())) {
    fail('policy-key-set', contractPath);
  }
}

export function validatePreferencePolicy(policy) {
  assertDesignHubPublicSafe(policy);
  exactKeys(policy, [
    'schemaVersion', 'id', 'capability', 'storage', 'precedence', 'promotion',
    'confidence', 'conflicts', 'application', 'privacy',
  ], '$policy');
  if (policy.schemaVersion !== 1) fail('schema-version', '$policy.schemaVersion');
  if (policy.capability !== DESIGN_PREFERENCE_CAPABILITY) {
    fail('capability-mismatch', '$policy.capability');
  }
  exactKeys(policy.storage, [
    'rootPolicy', 'sharedGitWrites', 'projectRepositoryWrites',
    'rawScreenshotStorage', 'rawProductContentStorage',
    'repositoryIdentityStorage', 'eventMode', 'physicalPurge',
  ], '$policy.storage');
  const storageExpected = {
    rootPolicy: '<device-private>/design-hub/preferences',
    sharedGitWrites: 'forbidden',
    projectRepositoryWrites: 'forbidden',
    rawScreenshotStorage: 'forbidden',
    rawProductContentStorage: 'forbidden',
    repositoryIdentityStorage: 'pseudonymous-project-ref-only',
    eventMode: 'append-only-versioned',
    physicalPurge: 'explicit-plan-and-apply-only',
  };
  for (const [key, expected] of Object.entries(storageExpected)) {
    if (policy.storage[key] !== expected) {
      fail('storage-policy', `$policy.storage.${key}`);
    }
  }
  const expectedPrecedence = [
    'current-explicit-user-instruction',
    'current-project-approved-authority',
    'exact-task-preference',
    'exact-project-and-surface-preference',
    'user-domain-preference',
    'user-global-hypothesis',
    'shared-mechanism-candidate',
  ];
  if (!Array.isArray(policy.precedence)
    || JSON.stringify(policy.precedence) !== JSON.stringify(expectedPrecedence)) {
    fail('precedence-policy', '$policy.precedence');
  }
  exactKeys(policy.promotion, [
    'independenceUnit', 'broadScopeExplicitUserRequired', ...PREFERENCE_SCOPES,
  ], '$policy.promotion');
  if (policy.promotion.independenceUnit !== 'decision-receipt-digest') {
    fail('promotion-independence-unit', '$policy.promotion.independenceUnit');
  }
  if (policy.promotion.broadScopeExplicitUserRequired !== true) {
    fail('broad-scope-explicit-user-required', '$policy.promotion');
  }
  for (const scope of PREFERENCE_SCOPES) {
    const threshold = object(policy.promotion[scope], `$policy.promotion.${scope}`);
    if (scope === 'shared-candidate') {
      exactKeys(threshold, [
        'automaticPromotion', 'independentAuditRequired', 'maximumApplyMode',
      ], `$policy.promotion.${scope}`);
      if (threshold.automaticPromotion !== 'forbidden'
        || threshold.independentAuditRequired !== true
        || threshold.maximumApplyMode !== 'never-auto') {
        fail('shared-promotion-policy', `$policy.promotion.${scope}`);
      }
      continue;
    }
    exactKeys(threshold, [
      'minimumIndependentObservations', 'minimumExplicitConfirmations',
      'minimumProjects', 'minimumDomains', 'minimumConfidence',
      'maximumApplyMode',
    ], `$policy.promotion.${scope}`);
    for (const key of [
      'minimumIndependentObservations', 'minimumExplicitConfirmations',
      'minimumProjects', 'minimumDomains',
    ]) {
      finite(threshold[key], `$policy.promotion.${scope}.${key}`, {
        min: 0, max: 100000,
      });
      if (!Number.isSafeInteger(threshold[key])) {
        fail('integer-required', `$policy.promotion.${scope}.${key}`);
      }
    }
    finite(threshold.minimumConfidence, `$policy.promotion.${scope}.minimumConfidence`, {
      min: 0.05, max: 0.95,
    });
    if (![
      'never-auto', 'suggestion-only', 'eligible-within-exact-scope',
    ].includes(threshold.maximumApplyMode)) {
      fail('promotion-apply-mode', `$policy.promotion.${scope}.maximumApplyMode`);
    }
  }
  const minimums = {task:[1,1,1,1], project:[2,1,1,1], 'user-domain':[3,2,2,1], 'global-hypothesis':[5,3,3,2]};
  for (const [scope, floors] of Object.entries(minimums)) {
    for (const [index, key] of ['minimumIndependentObservations','minimumExplicitConfirmations','minimumProjects','minimumDomains'].entries()) {
      if (policy.promotion[scope][key] < floors[index]) fail('promotion-minimum-safety', `$policy.promotion.${scope}.${key}`);
    }
    const modes = scope === 'global-hypothesis' ? ['never-auto'] : scope === 'project' ? ['never-auto','suggestion-only','eligible-within-exact-scope'] : ['never-auto','suggestion-only'];
    if (!modes.includes(policy.promotion[scope].maximumApplyMode)) fail('promotion-maximum-apply-mode', `$policy.promotion.${scope}`);
  }

  const confidence = policy.confidence;
  exactKeys(confidence, [
    'baseBySource', 'supportIncrement', 'explicitConfirmationIncrement',
    'crossProjectIncrement', 'crossDomainIncrement', 'conflictPenalty',
    'maximum', 'minimum', 'decay',
  ], '$policy.confidence');
  exactKeys(confidence.baseBySource, [
    'explicit-user', 'project-authority', 'pairwise-derived', 'model-inference',
  ], '$policy.confidence.baseBySource');
  for (const [key, value] of Object.entries(confidence.baseBySource)) {
    finite(value, `$policy.confidence.baseBySource.${key}`, {
      min: 0.05, max: 0.95,
    });
  }
  if (confidence.baseBySource['model-inference'] > 0.35) {
    fail('model-confidence-policy', '$policy.confidence.baseBySource.model-inference');
  }
  for (const key of [
    'supportIncrement', 'explicitConfirmationIncrement',
    'crossProjectIncrement', 'crossDomainIncrement', 'conflictPenalty',
  ]) {
    finite(confidence[key], `$policy.confidence.${key}`, { min: 0, max: 1 });
  }
  finite(confidence.minimum, '$policy.confidence.minimum', { min: 0.05, max: 0.95 });
  finite(confidence.maximum, '$policy.confidence.maximum', { min: 0.05, max: 0.95 });
  if (confidence.minimum > confidence.maximum) {
    fail('confidence-range', '$policy.confidence');
  }
  exactKeys(confidence.decay, [
    'graceDays', 'intervalDays', 'multiplierPerInterval', 'minimumMultiplier',
  ], '$policy.confidence.decay');
  finite(confidence.decay.graceDays, '$policy.confidence.decay.graceDays', {
    min: 0, max: 10000,
  });
  finite(confidence.decay.intervalDays, '$policy.confidence.decay.intervalDays', {
    min: 1, max: 10000,
  });
  finite(confidence.decay.multiplierPerInterval,
    '$policy.confidence.decay.multiplierPerInterval', { min: 0.1, max: 1 });
  finite(confidence.decay.minimumMultiplier,
    '$policy.confidence.decay.minimumMultiplier', { min: 0.1, max: 1 });

  exactKeys(policy.conflicts, [
    'strategy', 'scalarWinner', 'silentOverwrite',
    'explicitInstructionOverride', 'projectAuthorityOverride',
    'unresolvedBehavior',
  ], '$policy.conflicts');
  if (policy.conflicts.strategy !== 'preserve-conditions'
    || policy.conflicts.scalarWinner !== 'forbidden'
    || policy.conflicts.silentOverwrite !== 'forbidden'
    || policy.conflicts.explicitInstructionOverride !== true
    || policy.conflicts.projectAuthorityOverride !== true) {
    fail('conflict-policy', '$policy.conflicts');
  }
  exactKeys(policy.application, [
    'modelInferenceDefault', 'singleObservationGlobalPromotion',
    'globalHypothesisAutoApply', 'sharedCandidateAutoApply',
    'contestedRecordAutoApply', 'candidateRecordAutoApply',
    'expiredRecordAutoApply', 'unknownScopeAutoApply',
  ], '$policy.application');
  for (const key of [
    'singleObservationGlobalPromotion', 'globalHypothesisAutoApply',
    'sharedCandidateAutoApply', 'contestedRecordAutoApply',
    'candidateRecordAutoApply', 'expiredRecordAutoApply',
    'unknownScopeAutoApply',
  ]) {
    if (policy.application[key] !== 'forbidden') {
      fail('application-policy', `$policy.application.${key}`);
    }
  }
  if (policy.application.modelInferenceDefault !== 'candidate-only') {
    fail('model-application-policy', '$policy.application.modelInferenceDefault');
  }
  exactKeys(policy.privacy, [
    'externalTrainingExport', 'thirdPartyUpload', 'privateUiExport',
    'rawPreferenceReasonExport', 'inspect', 'correct', 'revoke', 'delete',
    'physicalPurge',
  ], '$policy.privacy');
  for (const key of [
    'externalTrainingExport', 'thirdPartyUpload', 'privateUiExport',
  ]) {
    if (policy.privacy[key] !== 'forbidden') {
      fail('privacy-export-policy', `$policy.privacy.${key}`);
    }
  }
  if (policy.privacy.rawPreferenceReasonExport !== 'user-explicit-only') fail('privacy-reason-export-policy', '$policy.privacy');
  if (policy.conflicts.unresolvedBehavior !== 'return-multiple-candidates-or-request-user-decision') fail('conflict-unresolved-policy', '$policy.conflicts');
  for (const key of ['inspect', 'correct', 'revoke', 'delete', 'physicalPurge']) {
    if (policy.privacy[key] !== 'required') {
      fail('privacy-control-required', `$policy.privacy.${key}`);
    }
  }
  return canonicalDesignHubValue(policy);
}

export async function loadPreferencePolicy(templateRoot) {
  const target = path.join(path.resolve(templateRoot), POLICY_PATH);
  const root = await fs.realpath(path.resolve(templateRoot));
  const {bytes} = await readBoundedProjectSource(root, target, MAX_POLICY_BYTES);
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes)); }
  catch { fail('preference-policy-invalid', '$policy'); }
  const policy = validatePreferencePolicy(value);
  return {
    policy,
    policyDigest: designHubDigest(policy),
    source: POLICY_PATH,
  };
}
