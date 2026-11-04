import { designHubDigest } from './contract.mjs';
import { DesignPreferenceContractError, preferenceScopeRank } from './preference-contract.mjs';

export function fail(code, contractPath = '$') {
  throw new DesignPreferenceContractError(code, contractPath);
}

export function sortedDigests(values) {
  return values.map((value) => designHubDigest(value)).sort();
}

export function exactDigestSet(expected, actual, contractPath) {
  if (JSON.stringify([...expected].sort()) !== JSON.stringify([...actual].sort())) {
    fail('digest-set-binding', contractPath);
  }
}

export function unique(values) {
  return [...new Set(values)].sort();
}

export function signalFor(observation, mechanismKey) {
  return observation.signals.find((entry) => entry.mechanismKey === mechanismKey) || null;
}

export function mechanismFor(observation, mechanismKey) {
  return observation.mechanismCandidates
    .find((entry) => entry.mechanismKey === mechanismKey) || null;
}

export function matchingConfirmation(attribution, mechanismKey, polarity) {
  if (attribution.explicitness !== 'explicit'
    || attribution.actorType === 'model') return false;
  return polarity === 'prefer'
    ? attribution.likedMechanismKeys.includes(mechanismKey)
    : attribution.rejectedMechanismKeys.includes(mechanismKey);
}

export function contextValues(observations, key) {
  return unique(observations.map(({ context }) => context[key]));
}

export function assertScopeEvidence(request, observations) {
  const projects = contextValues(observations, 'projectRef');
  const domains = contextValues(observations, 'productDomain');
  if (request.targetScope === 'task') {
    for (const key of [
      'projectRef', 'productDomain', 'surfaceType', 'taskType', 'platform',
      'locale', 'appearance', 'sessionId',
    ]) {
      if (contextValues(observations, key).length !== 1) {
        fail('task-scope-evidence-not-exact', `$observations.context.${key}`);
      }
    }
    const surfaceSets = unique(observations.map(({ context }) => (
      JSON.stringify([...context.surfaceIds].sort())
    )));
    if (surfaceSets.length !== 1) {
      fail('task-scope-surface-evidence-not-exact', '$observations.context.surfaceIds');
    }
    if (request.scopeRef !== observations[0].context.sessionId) {
      fail('task-scope-ref-binding', '$request.scopeRef');
    }
  } else if (request.targetScope === 'project') {
    if (projects.length !== 1 || request.scopeRef !== projects[0]) {
      fail('project-scope-ref-binding', '$request.scopeRef');
    }
  } else if (request.targetScope === 'user-domain') {
    if (domains.length !== 1 || request.scopeRef !== domains[0]) {
      fail('domain-scope-ref-binding', '$request.scopeRef');
    }
  } else if (request.targetScope === 'global-hypothesis') {
    if (request.scopeRef !== 'global') {
      fail('global-scope-ref-binding', '$request.scopeRef');
    }
  } else if (request.targetScope === 'shared-candidate'
    && request.scopeRef !== 'shared') {
    fail('shared-scope-ref-binding', '$request.scopeRef');
  }
}

export function constraintsFor(scope, observations) {
  const contexts = observations.map(({ context }) => context);
  const value = {
    projectRefs: [],
    productDomains: [],
    surfaceIds: [],
    surfaceTypes: [],
    taskTypes: [],
    platforms: [],
    locales: [],
    appearances: [],
    excludedProjectRefs: [],
    excludedProductDomains: [],
  };
  if (scope === 'task') {
    value.projectRefs = unique(contexts.map(({ projectRef }) => projectRef));
    value.productDomains = unique(contexts.map(({ productDomain }) => productDomain));
    value.surfaceIds = unique(contexts.flatMap(({ surfaceIds }) => surfaceIds));
    value.surfaceTypes = unique(contexts.map(({ surfaceType }) => surfaceType));
    value.taskTypes = unique(contexts.map(({ taskType }) => taskType));
    value.platforms = unique(contexts.map(({ platform }) => platform));
    value.locales = unique(contexts.map(({ locale }) => locale));
    value.appearances = unique(contexts.map(({ appearance }) => appearance));
  } else if (scope === 'project') {
    value.projectRefs = unique(contexts.map(({ projectRef }) => projectRef));
    value.productDomains = unique(contexts.map(({ productDomain }) => productDomain));
    value.surfaceIds = unique(contexts.flatMap(({ surfaceIds }) => surfaceIds));
    value.surfaceTypes = unique(contexts.map(({ surfaceType }) => surfaceType));
    value.platforms = unique(contexts.map(({ platform }) => platform));
  } else if (scope === 'user-domain') {
    value.productDomains = unique(contexts.map(({ productDomain }) => productDomain));
  }
  return value;
}

export function uniqueDecisionGroups(observations, mechanismKey, polarity) {
  const groups = new Map();
  for (const observation of observations) {
    const signal = signalFor(observation, mechanismKey);
    const mechanism = mechanismFor(observation, mechanismKey);
    if (!signal || !mechanism) {
      fail('promotion-mechanism-unavailable', '$observations');
    }
    const decisionDigest = observation.decisionProof.decisionReceiptDigest;
    const current = groups.get(decisionDigest) || {
      decisionDigest,
      observations: [],
      support: false,
      conflict: false,
      neutral: false,
    };
    const prior = current.observations[0];
    if (prior && (prior.context.projectRef !== observation.context.projectRef
      || prior.context.productDomain !== observation.context.productDomain
      || designHubDigest(prior.decisionProof) !== designHubDigest(observation.decisionProof)
      || designHubDigest(prior.decision) !== designHubDigest(observation.decision))) {
      fail('promotion-decision-context-conflict', '$observations');
    }
    current.observations.push(observation);
    if (signal.polarity === polarity) current.support = true;
    else if (['prefer', 'avoid'].includes(signal.polarity)) current.conflict = true;
    else current.neutral = true;
    groups.set(decisionDigest, current);
  }
  for (const group of groups.values()) {
    group.observations.sort((left, right) => designHubDigest(left).localeCompare(designHubDigest(right)));
    if (group.support && group.conflict) {
      group.support = false;
      group.conflict = true;
    }
  }
  return [...groups.values()].sort((left, right) => (
    left.decisionDigest.localeCompare(right.decisionDigest)
  ));
}

export function assertScopeSuggestion(request, supportObservations) {
  const targetRank = preferenceScopeRank(request.targetScope);
  for (const observation of supportObservations) {
    if (targetRank > preferenceScopeRank(observation.attribution.scopeSuggestion)) {
      fail('promotion-exceeds-attribution-scope', '$request.targetScope');
    }
  }
}

export function assertConfirmationBindings(confirmations, supportObservations, request) {
  for (const confirmation of confirmations) {
    if (preferenceScopeRank(request.targetScope) > preferenceScopeRank(confirmation.scopeSuggestion)) {
      fail('promotion-exceeds-confirmation-scope', '$confirmations');
    }
    // Authority belongs to the exact decision snapshot, not the last observation
    // for its project: independent decisions can span authority revisions.
    const bound = supportObservations.some((observation) => (
      observation.decisionProof.decisionReceiptDigest === confirmation.decisionReceiptDigest
      && observation.context.projectRef === confirmation.projectRef
      && observation.context.authority.projectAuthorityDigest === confirmation.projectAuthorityDigest
    ));
    if (!bound) fail('confirmation-decision-binding', '$confirmations');
    if (confirmation.userRef !== request.userRef) {
      fail('confirmation-user-binding', '$confirmations');
    }
  }
}
