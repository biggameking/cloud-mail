import {
  assertEvaluation,
  digestObject,
  portableReferenceIssue,
  stableClone,
} from './contract.mjs';
import { validatePrivateCandidateBundle } from './candidate-renderer.mjs';
import { validatePrivateCatalogEntry } from './private-catalog.mjs';

const DESTINATIONS = new Set([
  'private-maintained-review',
  'project-specific-review',
  'public-maintained-review',
]);
const PUBLIC_RIGHTS = new Set(['user-authored', 'openly-licensed', 'public-domain']);
const REVIEW_FIELDS = new Set([
  'schemaVersion', 'recordType', 'reviewedAt', 'reviewedBy', 'entryDigest',
  'candidateId', 'bundleId', 'evaluationId', 'destination', 'candidateReviewed',
  'comparisonReviewed', 'rightsReviewed', 'privateDataReviewed', 'testsReviewed',
  'existingOwnerReviewed', 'evidenceRefs', 'receiptDigest',
]);
const REVIEWER = /^(?:person|role):[a-z0-9][a-z0-9._:-]{0,120}$/;
const EVIDENCE = /^(?:artifact|receipt|review|test|repo|sha256|user):[A-Za-z0-9._:/#@-]+$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;

const DECISION_AUTHORITY = Object.freeze({
  mutateCatalog: false,
  updateExistingSkill: false,
  installSkill: false,
  promote: false,
  project: false,
  publish: false,
  network: false,
  credentials: false,
  globalMutation: false,
  productionWrite: false,
});

function semanticReceipt(receipt) {
  const copy = stableClone(receipt);
  delete copy.receiptDigest;
  return copy;
}

export function validatePromotionReviewReceipt(receipt) {
  const issues = [];
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
    return ['reviewReceipt must be an object'];
  }
  for (const key of Object.keys(receipt)) {
    if (!REVIEW_FIELDS.has(key)) issues.push(`reviewReceipt.${key} is not allowed`);
  }
  if (receipt.schemaVersion !== 1) issues.push('reviewReceipt.schemaVersion is unsupported');
  if (receipt.recordType !== 'devrules-skill-promotion-review-receipt') {
    issues.push('reviewReceipt.recordType is unsupported');
  }
  if (
    typeof receipt.reviewedAt !== 'string'
    || receipt.reviewedAt.length > 64
    || !Number.isFinite(Date.parse(receipt.reviewedAt))
  ) issues.push('reviewReceipt.reviewedAt is invalid');
  if (!REVIEWER.test(String(receipt.reviewedBy || ''))) issues.push('reviewReceipt.reviewedBy is invalid');
  for (const key of ['entryDigest', 'candidateId', 'bundleId', 'evaluationId']) {
    if (!DIGEST.test(String(receipt[key] || ''))) issues.push(`reviewReceipt.${key} is invalid`);
  }
  if (!DESTINATIONS.has(receipt.destination)) issues.push('reviewReceipt.destination is unsupported');
  for (const key of [
    'candidateReviewed', 'comparisonReviewed', 'rightsReviewed',
    'privateDataReviewed', 'testsReviewed', 'existingOwnerReviewed',
  ]) {
    if (typeof receipt[key] !== 'boolean') issues.push(`reviewReceipt.${key} must be boolean`);
  }
  if (
    !Array.isArray(receipt.evidenceRefs)
    || receipt.evidenceRefs.length < 1
    || receipt.evidenceRefs.length > 64
    || new Set(receipt.evidenceRefs).size !== receipt.evidenceRefs.length
    || receipt.evidenceRefs.some((entry) => (
      typeof entry !== 'string'
      || entry.length > 500
      || !EVIDENCE.test(entry)
      || SECRET.test(entry)
      || PRIVATE_PATH.test(entry)
      || portableReferenceIssue(entry.replace(/^[^:]+:/, '')) !== null
    ))
  ) issues.push('reviewReceipt.evidenceRefs is invalid');
  if (
    Array.isArray(receipt.evidenceRefs)
    && JSON.stringify(receipt.evidenceRefs) !== JSON.stringify([...receipt.evidenceRefs].sort())
  ) issues.push('reviewReceipt.evidenceRefs must be sorted');
  if (receipt.receiptDigest !== digestObject(semanticReceipt(receipt))) {
    issues.push('reviewReceipt.receiptDigest is stale or invalid');
  }
  return [...new Set(issues)];
}

export function sealPromotionReviewReceipt(input) {
  const receipt = {
    schemaVersion: 1,
    recordType: 'devrules-skill-promotion-review-receipt',
    reviewedAt: input.reviewedAt,
    reviewedBy: input.reviewedBy,
    entryDigest: input.entryDigest,
    candidateId: input.candidateId,
    bundleId: input.bundleId,
    evaluationId: input.evaluationId,
    destination: input.destination,
    candidateReviewed: input.candidateReviewed,
    comparisonReviewed: input.comparisonReviewed,
    rightsReviewed: input.rightsReviewed,
    privateDataReviewed: input.privateDataReviewed,
    testsReviewed: input.testsReviewed,
    existingOwnerReviewed: input.existingOwnerReviewed,
    evidenceRefs: [...new Set(input.evidenceRefs || [])].sort(),
  };
  receipt.receiptDigest = digestObject(receipt);
  const issues = validatePromotionReviewReceipt(receipt);
  if (issues.length) throw new Error(`invalid promotion review receipt:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(receipt));
}

function publicReviewEligible(entry, manifest) {
  if (manifest.sourceBound === true) return false;
  if (entry.classification !== 'private') return false;
  if (entry.generalizationReview.state !== 'pass') return false;
  if (!entry.generalizationReview.rightsCleared || !entry.generalizationReview.privateDataScan) {
    return false;
  }
  if (!['none', 'bounded-cleared'].includes(entry.generalizationReview.provenanceExposure)) {
    return false;
  }
  return entry.sourcePolicies.every((policy) => (
    PUBLIC_RIGHTS.has(policy.rightsClass)
    && policy.confidentialityClass === 'public'
    && policy.egressPolicy === 'explicit-provider-only'
  ));
}

function completeReview(receipt) {
  return [
    receipt.candidateReviewed,
    receipt.comparisonReviewed,
    receipt.rightsReviewed,
    receipt.privateDataReviewed,
    receipt.testsReviewed,
  ].every(Boolean);
}

export function evaluatePromotionEligibility({
  entry,
  candidateBundle,
  evaluation,
  destination,
  reviewReceipt,
} = {}) {
  const issues = [];
  issues.push(...validatePrivateCatalogEntry(entry).map((issue) => `private entry: ${issue}`));
  issues.push(...validatePrivateCandidateBundle(candidateBundle).map((issue) => `candidate bundle: ${issue}`));
  try {
    assertEvaluation(evaluation);
  } catch (error) {
    issues.push(`evaluation: ${error.message}`);
  }
  issues.push(...validatePromotionReviewReceipt(reviewReceipt).map((issue) => `review receipt: ${issue}`));
  if (!DESTINATIONS.has(destination)) issues.push('destination is unsupported');

  if (!issues.length) {
    if (entry.recordDigest !== reviewReceipt.entryDigest) issues.push('review receipt entry binding is stale');
    if (entry.candidateId !== candidateBundle.candidatePackage.candidateId) {
      issues.push('private entry is not bound to this candidate');
    }
    if (entry.candidateBundleId !== candidateBundle.bundleId) {
      issues.push('private entry is not bound to this candidate bundle');
    }
    if (entry.evaluationId !== evaluation.evaluationId) {
      issues.push('private entry is not bound to this evaluation');
    }
    if (evaluation.candidateId !== candidateBundle.candidatePackage.candidateId) {
      issues.push('evaluation is not bound to this candidate');
    }
    if (reviewReceipt.candidateId !== entry.candidateId) issues.push('review receipt candidate binding is stale');
    if (reviewReceipt.bundleId !== entry.candidateBundleId) issues.push('review receipt bundle binding is stale');
    if (reviewReceipt.evaluationId !== entry.evaluationId) issues.push('review receipt evaluation binding is stale');
    if (reviewReceipt.destination !== destination) issues.push('review receipt destination binding is stale');
  }

  let decision = 'DEFER';
  const reasons = [];
  if (issues.length) {
    decision = 'REJECT';
    reasons.push(...issues);
  } else if (entry.state === 'revoked' || candidateBundle.candidatePackage.state === 'revoked') {
    decision = 'REJECT';
    reasons.push('entry or candidate is revoked');
  } else if (!['candidate-reviewed', 'eligible-for-promotion-review', 'private-only'].includes(entry.state)) {
    decision = 'DEFER';
    reasons.push('private entry has not reached candidate review');
  } else if (candidateBundle.candidatePackage.state !== 'verified') {
    decision = 'DEFER';
    reasons.push('candidate package is not verified');
  } else if (evaluation.overallState !== 'pass') {
    decision = 'DEFER';
    reasons.push('comparative evaluation is not passing');
  } else if (!completeReview(reviewReceipt)) {
    decision = 'DEFER';
    reasons.push('promotion review receipt has incomplete gates');
  } else if (entry.formationOutcome === 'UPDATE_EXISTING') {
    decision = reviewReceipt.existingOwnerReviewed ? 'UPDATE_EXISTING_REVIEW' : 'DEFER';
    reasons.push('existing maintained owner remains the update target');
  } else if (
    destination === 'public-maintained-review'
    && entry.state === 'private-only'
  ) {
    decision = 'PRIVATE_ONLY';
    reasons.push('the private catalog lifecycle explicitly retains this entry as private-only');
  } else if (
    destination === 'public-maintained-review'
    && entry.state !== 'eligible-for-promotion-review'
  ) {
    decision = 'DEFER';
    reasons.push('public review requires an explicit eligible-for-promotion-review transition');
  } else if (destination === 'public-maintained-review' && !publicReviewEligible(
    entry,
    JSON.parse(candidateBundle.files.find((file) => file.path === 'manifest.json').content),
  )) {
    decision = 'PRIVATE_ONLY';
    reasons.push('source rights, confidentiality, egress, source binding or generalization prohibit public review');
  } else if (
    destination === 'project-specific-review'
    && JSON.parse(candidateBundle.files.find((file) => file.path === 'manifest.json').content).targetLane !== 'project-specific-candidate'
  ) {
    decision = 'DEFER';
    reasons.push('candidate is not scoped to a project-specific lane');
  } else {
    decision = 'ELIGIBLE_FOR_REVIEW';
    reasons.push('all declared review gates pass for the requested destination');
  }

  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-skill-promotion-eligibility-decision',
    entryDigest: entry?.recordDigest || null,
    candidateId: candidateBundle?.candidatePackage?.candidateId || null,
    bundleId: candidateBundle?.bundleId || null,
    evaluationId: evaluation?.evaluationId || null,
    destination,
    decision,
    reasons,
    reviewReceiptDigest: reviewReceipt?.receiptDigest || null,
    nextAuthority: decision === 'ELIGIBLE_FOR_REVIEW'
      ? 'existing-maintained-skill-governance'
      : null,
    authority: { ...DECISION_AUTHORITY },
  };
  return Object.freeze(stableClone({
    ...withoutId,
    decisionDigest: digestObject(withoutId),
  }));
}
