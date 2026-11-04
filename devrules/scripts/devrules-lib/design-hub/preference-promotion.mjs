import crypto from 'node:crypto';
import { assertDesignHubPublicSafe, canonicalDesignHubValue, designHubDigest } from './contract.mjs';
import { DESIGN_PREFERENCE_CAPABILITY, validateDesignPreferenceContract } from './preference-contract.mjs';
import { loadPreferencePolicy } from './preference-policy.mjs';
import { fail, sortedDigests, exactDigestSet, unique, signalFor, mechanismFor, matchingConfirmation, contextValues, assertScopeEvidence, constraintsFor, uniqueDecisionGroups, assertScopeSuggestion, assertConfirmationBindings } from './preference-evidence.mjs';

function round(value) {
  return Number(value.toFixed(6));
}

function daysBetween(leftDate, rightDate) {
  return Math.floor((Date.parse(`${rightDate}T00:00:00Z`)
    - Date.parse(`${leftDate}T00:00:00Z`)) / 86400000);
}

function addDays(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function sourceRank(sourceKind) {
  return {
    'model-inference': 1,
    'pairwise-derived': 2,
    'project-authority': 3,
    'explicit-user': 4,
  }[sourceKind] || 0;
}

function decayMultiplier(policy, latestDate, asOf) {
  const elapsed = daysBetween(latestDate, asOf);
  if (elapsed < 0) fail('promotion-as-of-before-observation', '$request.asOf');
  const decay = policy.confidence.decay;
  if (elapsed <= decay.graceDays) return 1;
  const intervals = Math.floor((elapsed - decay.graceDays) / decay.intervalDays) + 1;
  return Math.max(
    decay.minimumMultiplier,
    decay.multiplierPerInterval ** intervals,
  );
}

function strongestSource(signals, confirmations) {
  const sources = signals.map(({ sourceKind }) => sourceKind);
  for (const confirmation of confirmations) {
    if (confirmation.actorType === 'user') sources.push('explicit-user');
    else if (confirmation.actorType === 'project-owner') {
      sources.push('project-authority');
    }
  }
  return sources.sort((left, right) => sourceRank(right) - sourceRank(left))[0]
    || 'pairwise-derived';
}

function recordIdentity(request) {
  return `preference-${crypto.createHash('sha256').update([
    request.userRef,
    request.targetScope,
    request.scopeRef,
    request.mechanismKey,
    request.polarity,
  ].join('\0')).digest('hex').slice(0, 32)}`;
}

function disposition(request, eligible, contested) {
  if (contested) return { status: 'contested', applyMode: 'never-auto' };
  if (request.targetScope === 'global-hypothesis') {
    return { status: 'hypothesis', applyMode: 'never-auto' };
  }
  if (request.targetScope === 'shared-candidate') {
    return { status: 'candidate', applyMode: 'never-auto' };
  }
  if (!eligible) return { status: 'candidate', applyMode: 'never-auto' };
  if (request.targetScope === 'project') {
    return { status: 'active', applyMode: 'eligible-within-exact-scope' };
  }
  return { status: 'active', applyMode: 'suggestion-only' };
}

export async function planPreferencePromotion({
  templateRoot,
  request,
  observations,
  confirmations = [],
  existingRecords = [],
}) {
  validateDesignPreferenceContract('preference-promotion-request', request);
  if (!Array.isArray(observations) || observations.length > 1024 || !Array.isArray(confirmations) || confirmations.length > 1024 || !Array.isArray(existingRecords) || existingRecords.length > 1024) fail('promotion-input-array-limit', '$');
  observations.forEach((entry) => (
    validateDesignPreferenceContract('preference-observation', entry)
  ));
  confirmations.forEach((entry) => (
    validateDesignPreferenceContract('preference-attribution', entry)
  ));
  existingRecords.forEach((entry) => (
    validateDesignPreferenceContract('preference-record', entry)
  ));
  const loaded = await loadPreferencePolicy(templateRoot);
  exactDigestSet(
    request.observationDigests,
    sortedDigests(observations),
    '$request.observationDigests',
  );
  exactDigestSet(
    request.existingRecordDigests,
    sortedDigests(existingRecords),
    '$request.existingRecordDigests',
  );
  exactDigestSet(
    request.explicitConfirmationDigests,
    sortedDigests(confirmations),
    '$request.explicitConfirmationDigests',
  );
  if (observations.some(({ context }) => context.userRef !== request.userRef)
    || existingRecords.some(({ userRef }) => userRef !== request.userRef)) {
    fail('promotion-user-binding', '$request.userRef');
  }

  const groups = uniqueDecisionGroups(
    observations,
    request.mechanismKey,
    request.polarity,
  );
  const supportGroups = groups.filter(({ support }) => support);
  const conflictGroups = groups.filter(({ conflict }) => conflict);
  const neutralGroups = groups.filter(({ support, conflict }) => !support && !conflict);
  if (!supportGroups.length) fail('promotion-support-required', '$observations');

  // Independent decisions count once, but every supporting attribution retains
  // its scope and context. Neutral observations cannot confer preference authority.
  const supportObservations = supportGroups.flatMap(({ observations: values }) => (
    values.filter(value => signalFor(value, request.mechanismKey).polarity === request.polarity)
  ));
  const conflictObservations = conflictGroups.flatMap(({ observations: values }) => values);
  exactDigestSet(
    request.conflictObservationDigests,
    sortedDigests(conflictObservations),
    '$request.conflictObservationDigests',
  );
  const validConfirmations = confirmations.filter((entry) => (
    matchingConfirmation(entry, request.mechanismKey, request.polarity)
  ));
  if (validConfirmations.length !== confirmations.length) {
    fail('promotion-confirmation-mismatch', '$confirmations');
  }
  assertConfirmationBindings(validConfirmations, supportObservations, request);
  assertScopeSuggestion(request, supportObservations);
  assertScopeEvidence(request, supportObservations);

  const mechanisms = supportObservations.map(value => mechanismFor(value, request.mechanismKey));
  const mechanismConsistent = unique(mechanisms.map((entry) => designHubDigest({
    dimension: entry.dimension,
    mechanism: entry.mechanism,
  }))).length === 1;
  const projects = contextValues(supportObservations, 'projectRef');
  const domains = contextValues(supportObservations, 'productDomain');
  const sourceSignals = supportObservations.map(value => signalFor(value, request.mechanismKey));
  const sourceKind = strongestSource(sourceSignals, validConfirmations);
  const userConfirmed = validConfirmations.some(({ actorType }) => actorType === 'user')
    || sourceSignals.some(({ sourceKind: kind }) => kind === 'explicit-user');
  const projectAuthorityConfirmed = validConfirmations
    .some(({ actorType }) => actorType === 'project-owner')
    || sourceSignals.some(({ sourceKind: kind }) => kind === 'project-authority');
  if (loaded.policy.promotion.broadScopeExplicitUserRequired
    && ['user-domain', 'global-hypothesis', 'shared-candidate']
      .includes(request.targetScope)
    && !userConfirmed) {
    fail('broad-scope-explicit-user-required', '$request.targetScope');
  }

  const distinctConfirmationDecisions = unique(
    validConfirmations.map(({ decisionReceiptDigest }) => decisionReceiptDigest),
  );
  const latestDate = supportObservations
    .map(({ decision }) => decision.observedAt.slice(0, 10))
    .sort()
    .at(-1);
  const decay = decayMultiplier(loaded.policy, latestDate, request.asOf);
  const confidencePolicy = loaded.policy.confidence;
  const raw = (
    confidencePolicy.baseBySource[sourceKind]
    + confidencePolicy.supportIncrement * Math.max(0, supportGroups.length - 1)
    + confidencePolicy.explicitConfirmationIncrement
      * distinctConfirmationDecisions.length
    + confidencePolicy.crossProjectIncrement * Math.max(0, projects.length - 1)
    + confidencePolicy.crossDomainIncrement * Math.max(0, domains.length - 1)
    - confidencePolicy.conflictPenalty * conflictGroups.length
  ) * decay;
  const confidence = round(Math.min(
    confidencePolicy.maximum,
    Math.max(confidencePolicy.minimum, raw),
  ));
  const threshold = loaded.policy.promotion[request.targetScope];
  const eligible = request.targetScope !== 'shared-candidate'
    && supportGroups.length >= threshold.minimumIndependentObservations
    && distinctConfirmationDecisions.length
      >= threshold.minimumExplicitConfirmations
    && projects.length >= threshold.minimumProjects
    && domains.length >= threshold.minimumDomains
    && confidence >= threshold.minimumConfidence;
  const existingConflict = existingRecords.some((record) => (
    record.mechanismKey === request.mechanismKey
    && record.scope === request.targetScope
    && record.scopeRef === request.scopeRef
    && record.polarity !== request.polarity
    && record.status === 'active'
  ));
  const contested = conflictGroups.length > 0
    || existingConflict
    || !mechanismConsistent;
  const state = disposition(request, eligible, contested);
  const modes = ['never-auto','suggestion-only','eligible-within-exact-scope'];
  state.applyMode = modes[Math.min(modes.indexOf(state.applyMode), modes.indexOf(threshold.maximumApplyMode))];
  const mechanism = mechanisms[0];
  const recordIdentityValue = recordIdentity(request);
  const orderedExisting = existingRecords
    .filter((record) => record.recordId === recordIdentityValue)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  const latestExisting = orderedExisting[0] || null;
  if (latestExisting && orderedExisting.slice(1).some(record => (
    Date.parse(record.updatedAt) === Date.parse(latestExisting.updatedAt)
    && designHubDigest(record) !== designHubDigest(latestExisting)
  ))) fail('promotion-existing-record-time-conflict', '$existingRecords');
  const updatedAt = new Date(Math.max(Date.parse(`${request.asOf}T00:00:00Z`),
    ...supportObservations.map(({ decision }) => Date.parse(decision.observedAt)))).toISOString();
  if (latestExisting && Date.parse(updatedAt) < Date.parse(latestExisting.updatedAt)) {
    fail('promotion-updated-before-existing-record', '$request.asOf');
  }
  const record = {
    schemaVersion: 1,
    recordId: recordIdentityValue,
    capability: DESIGN_PREFERENCE_CAPABILITY,
    userRef: request.userRef,
    mechanismKey: request.mechanismKey,
    dimension: mechanism.dimension,
    mechanism: mechanism.mechanism,
    polarity: request.polarity,
    scope: request.targetScope,
    scopeRef: request.scopeRef,
    constraints: constraintsFor(request.targetScope, supportObservations),
    supportObservationDigests: sortedDigests(supportObservations),
    independentDecisionDigests: supportGroups
      .map(({ decisionDigest }) => decisionDigest)
      .sort(),
    explicitConfirmationDigests: sortedDigests(validConfirmations),
    conflictObservationDigests: sortedDigests(conflictObservations),
    confidence,
    confidenceBasis: {
      sourceKind,
      observationCount: supportObservations.length,
      independentDecisionCount: supportGroups.length,
      explicitConfirmationCount: distinctConfirmationDecisions.length,
      conflictCount: conflictGroups.length,
      projectCount: projects.length,
      domainCount: domains.length,
      decayMultiplier: round(decay),
      asOf: request.asOf,
    },
    provenance: {
      origin: sourceKind,
      modelInference: sourceKind === 'model-inference',
      userConfirmed,
      projectAuthorityConfirmed,
    },
    status: state.status,
    applyMode: state.applyMode,
    createdAt: latestExisting?.createdAt
      || supportObservations.map(({ decision }) => decision.observedAt)
        .sort((left, right) => Date.parse(left) - Date.parse(right) || left.localeCompare(right))[0],
    updatedAt,
    reviewAfter: addDays(
      request.asOf,
      loaded.policy.confidence.decay.graceDays,
    ),
    supersedesRecordDigest: latestExisting
      ? designHubDigest(latestExisting)
      : '',
  };
  validateDesignPreferenceContract('preference-record', record);
  const result = {
    schemaVersion: 1,
    command: 'design-hub preference promote plan',
    status: contested
      ? 'contested'
      : eligible
        ? 'eligible'
        : 'insufficient-evidence',
    policyDigest: loaded.policyDigest,
    requestDigest: designHubDigest(request),
    threshold: canonicalDesignHubValue(threshold),
    observed: {
      observationCount: observations.length,
      independentDecisionCount: groups.length,
      supportDecisionCount: supportGroups.length,
      neutralDecisionCount: neutralGroups.length,
      conflictDecisionCount: conflictGroups.length,
      explicitConfirmationCount: distinctConfirmationDecisions.length,
      projectCount: projects.length,
      domainCount: domains.length,
      mechanismConsistent,
      broadScopeExplicitUserSatisfied: userConfirmed,
    },
    record,
    recordDigest: designHubDigest(record),
    writeCount: 0,
    limitations: [
      'promotion-plan-only',
      'declaration-based-evidence-not-actor-authentication-or-write-authorization',
      'confidence-is-an-uncalibrated-policy-heuristic-not-measured-probability',
      'same-decision-receipt-counts-once',
      'target-scope-cannot-exceed-attribution-scope',
      'no-silent-overwrite',
      'global-and-shared-records-never-auto-apply',
      'conflicts-remain-contested',
      'device-private-store-apply-is-separate',
    ],
  };
  assertDesignHubPublicSafe(result);
  return result;
}
