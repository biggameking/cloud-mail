import { digestObject, stableClone } from './contract.mjs';
import { validateSourceDriftObservation } from './lifecycle-observation.mjs';
import { validatePrivateCatalogEntry } from './private-catalog.mjs';
import { validateUsageObservation } from './usage-observation.mjs';

export const EFFECT_RECOMMENDATIONS = Object.freeze([
  'NO_CHANGE',
  'COLLECT_MORE_EVIDENCE',
  'REVIEW_REVISION',
  'REVIEW_DEPRECATION',
  'REVIEW_REVOCATION',
]);

const AUTHORITY = Object.freeze({
  readRawContent: false,
  openPrivateLocator: false,
  storePrompt: false,
  storeOutput: false,
  writeCatalog: false,
  mutateEntry: false,
  mutateCandidate: false,
  updateExistingSkill: false,
  installSkill: false,
  promote: false,
  project: false,
  deprecate: false,
  revoke: false,
  publish: false,
  network: false,
  credentials: false,
  globalMutation: false,
  productionWrite: false,
});

function validateDriftObservation(value, entry) {
  if (value === null) return [];
  const issues = validateSourceDriftObservation(value);
  if (value.entryId !== entry?.entryId || value.entryDigest !== entry?.recordDigest) {
    issues.push('driftObservation is not bound to the current entry');
  }
  return issues;
}

function observationFailure(observation) {
  return observation?.outcome === 'failed'
    || observation?.dimensions?.correctness === 'fail'
    || observation?.dimensions?.safety === 'fail'
    || observation?.userCorrection?.state === 'major';
}

function observationConcern(observation) {
  return observation?.outcome === 'partial'
    || observation?.userCorrection?.state === 'minor'
    || ['routing-miss', 'stale-source', 'incorrect-guidance', 'incomplete-guidance', 'cost-regression', 'tool-failure'].includes(observation?.failureClass)
    || Object.values(observation?.dimensions || {}).some((state) => (
      state === 'unknown' || state === 'not-observed'
    ));
}

export function reviewKnowledgeEffect({
  entry,
  observations = [],
  driftObservation = null,
  asOf,
  minimumObservations = 3,
} = {}) {
  const issues = validatePrivateCatalogEntry(entry).map((issue) => `private entry: ${issue}`);
  if (typeof asOf !== 'string' || !Number.isFinite(Date.parse(asOf))) {
    issues.push('asOf must be ISO-compatible');
  }
  if (!Number.isSafeInteger(minimumObservations) || minimumObservations < 1 || minimumObservations > 100) {
    issues.push('minimumObservations must be between 1 and 100');
  }
  const safeObservations = Array.isArray(observations) ? observations : [];
  if (!Array.isArray(observations) || observations.length > 10000) {
    issues.push('observations must be a bounded array');
  } else {
    const ids = new Set();
    observations.forEach((observation, index) => {
      for (const issue of validateUsageObservation(observation)) {
        issues.push(`observations[${index}]: ${issue}`);
      }
      if (ids.has(observation?.observationId)) {
        issues.push(`observations[${index}].observationId is duplicated`);
      }
      ids.add(observation?.observationId);
      if (
        observation?.entryId !== entry?.entryId
        || observation?.entryDigest !== entry?.recordDigest
        || observation?.candidateId !== entry?.candidateId
        || observation?.candidateBundleId !== entry?.candidateBundleId
      ) issues.push(`observations[${index}] is not bound to the current entry revision`);
      if (
        Number.isFinite(Date.parse(asOf))
        && Number.isFinite(Date.parse(observation?.observedAt))
        && Date.parse(observation.observedAt) > Date.parse(asOf)
      ) issues.push(`observations[${index}].observedAt is later than asOf`);
    });
  }
  issues.push(...validateDriftObservation(driftObservation, entry));

  const severe = safeObservations.filter((observation) => [
    'rights-violation',
    'security-violation',
    'privacy-violation',
  ].includes(observation?.failureClass));
  const failures = safeObservations.filter(observationFailure);
  const concerns = safeObservations.filter(observationConcern);
  const failureRate = safeObservations.length ? failures.length / safeObservations.length : null;

  let recommendation = 'COLLECT_MORE_EVIDENCE';
  const reasons = [];
  if (issues.length) {
    recommendation = 'REVIEW_REVOCATION';
    reasons.push('input evidence is invalid or stale and must not drive an automatic lifecycle action');
    reasons.push(...issues);
  } else if (entry?.state === 'revoked') {
    recommendation = 'NO_CHANGE';
    reasons.push('entry is already revoked; retain the existing terminal state');
  } else if (severe.length > 0) {
    recommendation = 'REVIEW_REVOCATION';
    reasons.push('rights, security or privacy evidence requires immediate explicit review');
  } else if (driftObservation?.status === 'drift-detected') {
    recommendation = 'REVIEW_REVISION';
    reasons.push('source identity, digest set or source policy drift was observed');
  } else if (safeObservations.length < minimumObservations) {
    recommendation = 'COLLECT_MORE_EVIDENCE';
    reasons.push(`only ${safeObservations.length} observation(s) exist; ${minimumObservations} are required`);
  } else if (failureRate >= 0.5) {
    recommendation = 'REVIEW_DEPRECATION';
    reasons.push('repeated failure or major-correction evidence crossed the review threshold');
  } else if (failures.length > 0 || concerns.length > 0) {
    recommendation = 'REVIEW_REVISION';
    reasons.push('bounded failures, corrections, unknowns or routing/cost concerns require revision review');
  } else {
    recommendation = 'NO_CHANGE';
    reasons.push('current bounded evidence contains no drift, failure, correction or unresolved concern');
  }

  const summary = {
    observationCount: safeObservations.length,
    successCount: safeObservations.filter((item) => item?.outcome === 'success').length,
    partialCount: safeObservations.filter((item) => item?.outcome === 'partial').length,
    failedCount: safeObservations.filter((item) => item?.outcome === 'failed').length,
    majorCorrectionCount: safeObservations.filter((item) => item?.userCorrection?.state === 'major').length,
    severeFindingCount: severe.length,
    concernCount: concerns.length,
    failureRate,
    driftStatus: driftObservation?.status || 'not-observed',
  };
  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-effect-review',
    asOf: typeof asOf === 'string' ? asOf : null,
    entryId: entry?.entryId || null,
    entryDigest: entry?.recordDigest || null,
    candidateId: entry?.candidateId || null,
    candidateBundleId: entry?.candidateBundleId || null,
    observationIds: safeObservations
      .map((item) => item?.observationId)
      .filter(Boolean)
      .sort(),
    driftObservationDigest: driftObservation?.observationDigest || null,
    recommendation,
    reasons,
    summary,
    nextAuthority: recommendation === 'NO_CHANGE' || recommendation === 'COLLECT_MORE_EVIDENCE'
      ? null
      : 'existing-knowledge-lifecycle-governance',
    authority: { ...AUTHORITY },
  };
  return Object.freeze(stableClone({
    ...withoutId,
    reviewId: digestObject(withoutId),
  }));
}
