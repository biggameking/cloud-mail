import {
  DESIGN_PAIRWISE_CAPABILITY,
  SAFE_ID,
  BLIND_LABEL,
  fail,
  exact,
  string,
  enumValue,
  array,
  stringArray,
  safeId,
  digest,
  datetime,
} from './critique-contract-primitives.mjs';
import { designHubDigest } from './contract.mjs';
import { validateCandidateEligibility } from './critique-contract-bundle.mjs';

export function validatePairwiseComparisonRequest(value) {
  exact(value, [
    'schemaVersion', 'requestId', 'candidateSetDigest', 'critiqueBundleDigest',
    'leftCandidateId', 'rightCandidateId', 'contextDigest',
    'selectionOwner', 'policies',
  ], [
    'schemaVersion', 'requestId', 'candidateSetDigest', 'critiqueBundleDigest',
    'leftCandidateId', 'rightCandidateId', 'contextDigest',
    'selectionOwner', 'policies',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.requestId, '$.requestId');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.critiqueBundleDigest, '$.critiqueBundleDigest');
  safeId(value.leftCandidateId, '$.leftCandidateId');
  safeId(value.rightCandidateId, '$.rightCandidateId');
  if (value.leftCandidateId === value.rightCandidateId) fail('pair-identical', '$');
  digest(value.contextDigest, '$.contextDigest');
  enumValue(value.selectionOwner, ['user', 'project'], '$.selectionOwner');
  exact(value.policies, [
    'blind', 'randomized', 'allowTie', 'allowRejectBoth',
    'criticalVeto', 'preferencePersistence',
  ], [
    'blind', 'randomized', 'allowTie', 'allowRejectBoth',
    'criticalVeto', 'preferencePersistence',
  ], '$.policies');
  if (value.policies.blind !== true || value.policies.randomized !== true) {
    fail('blind-randomized-required', '$.policies');
  }
  if (value.policies.allowTie !== true || value.policies.allowRejectBoth !== true) {
    fail('tie-reject-both-required', '$.policies');
  }
  if (value.policies.criticalVeto !== 'non-overridable') {
    fail('critical-veto-policy', '$.policies.criticalVeto');
  }
  if (value.policies.preferencePersistence !== 'forbidden-phase-4') {
    fail('preference-persistence-policy', '$.policies.preferencePersistence');
  }
}

export function validateBlindPairwiseBoard(value) {
  exact(value, [
    'schemaVersion', 'boardId', 'requestDigest', 'candidateSetDigest',
    'critiqueBundleDigest', 'contextDigest', 'presentationOrder',
    'orderDigest', 'eligibility', 'policies', 'status',
  ], [
    'schemaVersion', 'boardId', 'requestDigest', 'candidateSetDigest',
    'critiqueBundleDigest', 'contextDigest', 'presentationOrder',
    'orderDigest', 'eligibility', 'policies', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.boardId, '$.boardId');
  digest(value.requestDigest, '$.requestDigest');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.critiqueBundleDigest, '$.critiqueBundleDigest');
  digest(value.contextDigest, '$.contextDigest');
  const labels = new Set();
  const candidateIds = new Set();
  array(value.presentationOrder, '$.presentationOrder', { min: 2, max: 2 })
    .forEach((entry, index) => {
      const contractPath = `$.presentationOrder[${index}]`;
      exact(entry, ['label', 'candidateId'], ['label', 'candidateId'], contractPath);
      string(entry.label, `${contractPath}.label`, { pattern: BLIND_LABEL, max: 1 });
      safeId(entry.candidateId, `${contractPath}.candidateId`);
      if (labels.has(entry.label)) fail('blind-label-duplicate', `${contractPath}.label`);
      if (candidateIds.has(entry.candidateId)) fail('pair-identical', contractPath);
      labels.add(entry.label);
      candidateIds.add(entry.candidateId);
    });
  if (!labels.has('A') || !labels.has('B')) {
    fail('blind-label-coverage', '$.presentationOrder');
  }
  digest(value.orderDigest, '$.orderDigest');
  if (value.orderDigest !== designHubDigest(value.presentationOrder)) {
    fail('order-digest-mismatch', '$.orderDigest');
  }
  const ids = new Set();
  array(value.eligibility, '$.eligibility', { min: 2, max: 2 })
    .forEach((entry, index) => {
      validateCandidateEligibility(entry, `$.eligibility[${index}]`);
      if (!candidateIds.has(entry.candidateId)) {
        fail('eligibility-candidate-unknown', `$.eligibility[${index}]`);
      }
      if (ids.has(entry.candidateId)) {
        fail('eligibility-candidate-duplicate', `$.eligibility[${index}]`);
      }
      ids.add(entry.candidateId);
    });
  exact(value.policies, [
    'blind', 'randomized', 'allowTie', 'allowRejectBoth',
    'criticalVeto', 'preferencePersistence',
  ], [
    'blind', 'randomized', 'allowTie', 'allowRejectBoth',
    'criticalVeto', 'preferencePersistence',
  ], '$.policies');
  if (value.policies.blind !== true
    || value.policies.randomized !== true
    || value.policies.allowTie !== true
    || value.policies.allowRejectBoth !== true
    || value.policies.criticalVeto !== 'non-overridable'
    || value.policies.preferencePersistence !== 'forbidden-phase-4') {
    fail('pairwise-policy', '$.policies');
  }
  if (value.status !== 'ready') fail('board-status', '$.status');
}

export function validatePairwiseDecisionInput(value) {
  exact(value, [
    'schemaVersion', 'decisionId', 'boardDigest', 'choice', 'reasons',
    'rejectedTraits', 'selectionOwner', 'observedAt',
  ], [
    'schemaVersion', 'decisionId', 'boardDigest', 'choice', 'reasons',
    'rejectedTraits', 'selectionOwner', 'observedAt',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.decisionId, '$.decisionId');
  digest(value.boardDigest, '$.boardDigest');
  enumValue(value.choice, ['A', 'B', 'tie', 'reject-both'], '$.choice');
  stringArray(value.reasons, '$.reasons', { min: 1, unique: true, itemMax: 1200 });
  stringArray(value.rejectedTraits, '$.rejectedTraits', { unique: true, itemMax: 500 });
  enumValue(value.selectionOwner, ['user', 'project'], '$.selectionOwner');
  datetime(value.observedAt, '$.observedAt');
}

export function validatePairwiseDecisionReceipt(value) {
  exact(value, [
    'schemaVersion', 'decisionId', 'capability', 'boardDigest',
    'candidateSetDigest', 'critiqueBundleDigest', 'contextDigest',
    'presentationOrder', 'choice', 'outcome', 'selectedCandidateId',
    'selectionOwner', 'reasons', 'rejectedTraits', 'eligibility',
    'criticalVetoPolicy', 'promotion', 'preferencePersistence',
    'observedAt', 'status',
  ], [
    'schemaVersion', 'decisionId', 'capability', 'boardDigest',
    'candidateSetDigest', 'critiqueBundleDigest', 'contextDigest',
    'presentationOrder', 'choice', 'outcome', 'selectedCandidateId',
    'selectionOwner', 'reasons', 'rejectedTraits', 'eligibility',
    'criticalVetoPolicy', 'promotion', 'preferencePersistence',
    'observedAt', 'status',
  ], '$');
  if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  safeId(value.decisionId, '$.decisionId');
  if (value.capability !== DESIGN_PAIRWISE_CAPABILITY) {
    fail('capability-mismatch', '$.capability');
  }
  digest(value.boardDigest, '$.boardDigest');
  digest(value.candidateSetDigest, '$.candidateSetDigest');
  digest(value.critiqueBundleDigest, '$.critiqueBundleDigest');
  digest(value.contextDigest, '$.contextDigest');
  const labels = new Map();
  const candidates = new Set();
  array(value.presentationOrder, '$.presentationOrder', { min: 2, max: 2 })
    .forEach((entry, index) => {
      const contractPath = `$.presentationOrder[${index}]`;
      exact(entry, ['label', 'candidateId'], ['label', 'candidateId'], contractPath);
      string(entry.label, `${contractPath}.label`, { pattern: BLIND_LABEL, max: 1 });
      safeId(entry.candidateId, `${contractPath}.candidateId`);
      if (labels.has(entry.label)) fail('blind-label-duplicate', `${contractPath}.label`);
      if (candidates.has(entry.candidateId)) fail('pair-identical', contractPath);
      labels.set(entry.label, entry.candidateId);
      candidates.add(entry.candidateId);
    });
  if (!labels.has('A') || !labels.has('B')) {
    fail('blind-label-coverage', '$.presentationOrder');
  }
  enumValue(value.choice, ['A', 'B', 'tie', 'reject-both'], '$.choice');
  enumValue(value.outcome, ['candidate', 'tie', 'reject-both', 'blocked'], '$.outcome');
  string(value.selectedCandidateId, '$.selectedCandidateId', {
    allowEmpty: true,
    min: 0,
    max: 120,
    pattern: value.selectedCandidateId ? SAFE_ID : null,
  });
  enumValue(value.selectionOwner, ['user', 'project'], '$.selectionOwner');
  stringArray(value.reasons, '$.reasons', { min: 1, unique: true, itemMax: 1200 });
  stringArray(value.rejectedTraits, '$.rejectedTraits', { unique: true, itemMax: 500 });
  const eligibility = new Map();
  array(value.eligibility, '$.eligibility', { min: 2, max: 2 })
    .forEach((entry, index) => {
      validateCandidateEligibility(entry, `$.eligibility[${index}]`);
      if (!candidates.has(entry.candidateId)) {
        fail('eligibility-candidate-unknown', `$.eligibility[${index}]`);
      }
      if (eligibility.has(entry.candidateId)) {
        fail('eligibility-candidate-duplicate', `$.eligibility[${index}]`);
      }
      eligibility.set(entry.candidateId, entry.eligible);
    });
  if (value.criticalVetoPolicy !== 'non-overridable') {
    fail('critical-veto-policy', '$.criticalVetoPolicy');
  }
  if (value.promotion !== 'candidate-observation-only') {
    fail('pairwise-promotion-policy', '$.promotion');
  }
  if (value.preferencePersistence !== 'forbidden-phase-4') {
    fail('preference-persistence-policy', '$.preferencePersistence');
  }
  datetime(value.observedAt, '$.observedAt');
  enumValue(value.status, ['recorded', 'blocked'], '$.status');

  const bothEligible = [...candidates].every((candidateId) => eligibility.get(candidateId) === true);
  if (['A', 'B'].includes(value.choice)) {
    const expectedCandidateId = labels.get(value.choice);
    const selectedEligible = eligibility.get(expectedCandidateId) === true;
    if (selectedEligible) {
      if (value.outcome !== 'candidate'
        || value.status !== 'recorded'
        || value.selectedCandidateId !== expectedCandidateId) {
        fail('decision-outcome-mismatch', '$');
      }
    } else if (value.outcome !== 'blocked'
      || value.status !== 'blocked'
      || value.selectedCandidateId) {
      fail('decision-outcome-mismatch', '$');
    }
  } else if (value.choice === 'tie') {
    if (bothEligible) {
      if (value.outcome !== 'tie' || value.status !== 'recorded' || value.selectedCandidateId) {
        fail('decision-outcome-mismatch', '$');
      }
    } else if (value.outcome !== 'blocked'
      || value.status !== 'blocked'
      || value.selectedCandidateId) {
      fail('decision-outcome-mismatch', '$');
    }
  } else if (value.outcome !== 'reject-both'
    || value.status !== 'recorded'
    || value.selectedCandidateId) {
    fail('decision-outcome-mismatch', '$');
  }
}
