import {
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
} from './contract.mjs';
import { validateDesignDirectionContract } from './direction-contract.mjs';
import {
  DESIGN_CRITIQUE_CAPABILITY,
  DesignReviewContractError,
  validateDesignReviewContract,
} from './critique-contract.mjs';

function fail(code, contractPath = '$') {
  throw new DesignReviewContractError(code, contractPath);
}

function sameSet(left, right) {
  return left.length === right.length
    && [...left].sort().every((entry, index) => entry === [...right].sort()[index]);
}

function check(id, status, detail) {
  return { id, status, detail };
}
function candidateIds(candidateSet) {
  return candidateSet.candidates.map(({ id }) => id);
}
function evidenceIndex(evidenceBundle) {
  return new Map(evidenceBundle.records.map((record) => [record.id, record]));
}
function roleIndex(registry) {
  return new Map(registry.roles.map((role) => [role.id, role]));
}
function requiredRoles(registry, risk) {
  return registry.roles.filter((role) => role.requiredForRisks.includes(risk))
    .map(({ id }) => id).sort();
}

function contextMatches(candidateSet, evidenceBundle) {
  const lock = candidateSet.contentLock;
  const context = evidenceBundle.contextLock;
  return candidateSet.contentLockDigest === context.contentLockDigest
    && sameSet(lock.surfaceIds, context.surfaceIds)
    && sameSet(lock.fixtureIds, context.fixtureIds)
    && sameSet(lock.states, context.states)
    && sameSet(lock.viewports, context.viewports)
    && lock.locale === context.locale
    && lock.appearance === context.appearance;
}

function evidenceFresh(record, evidenceBundle) {
  if (record.freshness !== 'current') return false;
  const observed = Date.parse(record.observedAt);
  const asOf = Date.parse(evidenceBundle.asOf);
  if (!Number.isFinite(observed) || !Number.isFinite(asOf) || observed > asOf) return false;
  return (asOf - observed) <= evidenceBundle.maxAgeHours * 60 * 60 * 1000;
}

function validateEvidenceCoverage(candidateSet, evidenceBundle, visualObservationMode) {
  const ids = new Set(candidateIds(candidateSet));
  if (evidenceBundle.records.some(({ candidateId }) => !ids.has(candidateId))) {
    fail('evidence-candidate-unknown', '$evidenceBundle.records');
  }
  const coverageByCandidate = new Map([...ids].map((id) => [id, new Set()]));
  for (const record of evidenceBundle.records) {
    const lock = evidenceBundle.contextLock;
    if (!lock.states.includes(record.state)
      || !lock.viewports.includes(record.viewport)
      || record.locale !== lock.locale
      || record.appearance !== lock.appearance) {
      fail('evidence-context-drift', `$evidenceBundle.records.${record.id}`);
    }
    if (!evidenceFresh(record, evidenceBundle)) {
      fail('evidence-stale', `$evidenceBundle.records.${record.id}`);
    }
    coverageByCandidate.get(record.candidateId).add(
      `${record.kind}:${record.state}:${record.viewport}:${record.locale}:${record.appearance}`,
    );
  }
  const baseline = [...coverageByCandidate.values()][0];
  for (const coverage of coverageByCandidate.values()) {
    if (!sameSet([...baseline], [...coverage])) {
      fail('candidate-evidence-coverage-mismatch', '$evidenceBundle.records');
    }
  }
  if (visualObservationMode === 'available') {
    if(evidenceBundle.status !== 'complete') fail('partial-evidence-for-visual-comparison', '$evidenceBundle.status');
    for (const [candidateId, coverage] of coverageByCandidate) {
      if (evidenceBundle.contextLock.states.some(state=>evidenceBundle.contextLock.viewports.some(viewport=>!coverage.has(`screenshot:${state}:${viewport}:${evidenceBundle.contextLock.locale}:${evidenceBundle.contextLock.appearance}`)))) fail('evidence-state-viewport-coverage', `$evidenceBundle.records.${candidateId}`);
      if (![...coverage].some((entry) => entry.startsWith('screenshot:'))) {
        fail('visual-evidence-required', `$evidenceBundle.records.${candidateId}`);
      }
    }
  }
  return coverageByCandidate;
}

function validateEvidenceVerification(evidenceBundle, evidenceVerification) {
  const evidenceBundleDigest = designHubDigest(evidenceBundle);
  if (evidenceVerification.evidenceBundleDigest !== evidenceBundleDigest) {
    fail('evidence-verification-bundle-binding', '$evidenceVerification.evidenceBundleDigest');
  }
  const verified = new Map(evidenceVerification.records.map((record) => [record.id, record]));
  if (verified.size !== evidenceBundle.records.length) {
    fail('evidence-verification-coverage', '$evidenceVerification.records');
  }
  for (const record of evidenceBundle.records) {
    const current = verified.get(record.id);
    if (!current
      || current.candidateId !== record.candidateId
      || current.kind !== record.kind
      || current.path !== record.path
      || current.digest !== record.digest) {
      fail('evidence-verification-record-binding', `$evidenceVerification.records.${record.id}`);
    }
  }
  return designHubDigest(evidenceVerification);
}

function requiredObservationKeys(candidateSet, request) {
  return new Set(request.selectedCriticRoles.flatMap((role) => (
    candidateIds(candidateSet).map((candidateId) => `${role}:${candidateId}`)
  )));
}

function validateObservations(candidateSet, evidenceBundle, registry, request, observationSet) {
  const candidates = new Set(candidateIds(candidateSet));
  const roles = roleIndex(registry);
  const records = evidenceIndex(evidenceBundle);
  const allowedActors = new Set(request.evaluatorSeparation.criticActorIds);
  const keys = new Set();
  const independentlyObservedCandidates = new Set();

  for (const observation of observationSet.observations) {
    if (!candidates.has(observation.candidateId)) {
      fail('observation-candidate-unknown', `$observationSet.${observation.candidateId}`);
    }
    if (!request.selectedCriticRoles.includes(observation.role)) {
      fail('observation-role-not-selected', `$observationSet.${observation.role}`);
    }
    const role = roles.get(observation.role);
    if (!role) fail('observation-role-unknown', `$observationSet.${observation.role}`);
    if (!allowedActors.has(observation.evaluatorActorId)) {
      fail('observation-actor-not-authorized', `$observationSet.${observation.evaluatorActorId}`);
    }
    if (observation.evaluatorActorId !== request.evaluatorSeparation.generatorActorId
      && observation.verdict !== 'not-observed' && observation.findings.some(f=>f.status==='observed')) {
      independentlyObservedCandidates.add(observation.candidateId);
    }
    const key = `${observation.role}:${observation.candidateId}`;
    if (keys.has(key)) fail('critic-candidate-observation-duplicate', `$observationSet.${key}`);
    keys.add(key);

    if (request.visualObservationMode === 'unavailable'
      && role.visualObservationRequired
      && observation.verdict !== 'not-observed') {
      fail('visual-critic-must-degrade', `$observationSet.${key}`);
    }
    for (const finding of observation.findings) {
      if (!role.dimensions.includes(finding.dimension)) {
        fail('critic-dimension-not-authorized', `$observationSet.${key}.${finding.id}`);
      }
      if (finding.vetoClass && !role.criticalVetoClasses.includes(finding.vetoClass)) {
        fail('critic-veto-not-authorized', `$observationSet.${key}.${finding.id}`);
      }
      let screenshotObserved = false;
      for (const evidenceRef of finding.evidenceRefs) {
        const record = records.get(evidenceRef);
        if (!record) fail('finding-evidence-unknown', `$observationSet.${key}.${evidenceRef}`);
        if (record.candidateId !== observation.candidateId) {
          fail('finding-evidence-candidate-mismatch', `$observationSet.${key}.${evidenceRef}`);
        }
        if (record.kind === 'screenshot') screenshotObserved = true;
      }
      if (finding.status === 'observed'
        && role.visualObservationRequired
        && !screenshotObserved) {
        fail('visual-finding-screenshot-required', `$observationSet.${key}.${finding.id}`);
      }
    }
  }
  if ([...candidates].some(id=>!independentlyObservedCandidates.has(id))) fail('independent-critic-not-observed', '$observationSet');
  return keys;
}

function contradictions(observations) {
  const grouped = new Map();
  for (const observation of observations) {
    for (const finding of observation.findings.filter(({ status }) => status === 'observed')) {
      const key = `${observation.candidateId}:${finding.dimension}`;
      const list = grouped.get(key) || [];
      list.push({ observation, finding });
      grouped.set(key, list);
    }
  }
  const result = [];
  for (const [key, items] of grouped) {
    const polarities = new Set(items.map(({ finding }) => finding.polarity));
    const roles = new Set(items.map(({ observation }) => observation.role));
    if (polarities.size < 2 || roles.size < 2) continue;
    const [candidateId, dimension] = key.split(':');
    result.push({
      id: `contradiction-${candidateId}-${dimension}`.slice(0, 120),
      candidateId,
      dimension,
      roles: [...roles].sort(),
      findingIds: items.map(({ finding }) => finding.id).sort(),
      evidenceRefs: [...new Set(items.flatMap(({ finding }) => finding.evidenceRefs))].sort(),
      status: 'unresolved',
    });
  }
  return result.sort((left, right) => left.id.localeCompare(right.id));
}

function criticalVetoes(observations) {
  const vetoes = [];
  for (const observation of observations) {
    for (const finding of observation.findings) {
      if (finding.status !== 'observed' || !finding.vetoClass) continue;
      vetoes.push({
        id: `veto-${observation.candidateId}-${observation.role}-${finding.id}`.slice(0, 120),
        candidateId: observation.candidateId,
        class: finding.vetoClass,
        role: observation.role,
        findingId: finding.id,
        evidenceRefs: [...finding.evidenceRefs],
        reason: finding.finding,
        overrideAllowed: false,
      });
    }
  }
  return vetoes.sort((left, right) => left.id.localeCompare(right.id));
}

const SEVERITY_PRIORITY = Object.freeze({ critical: 1, major: 2, minor: 3, info: 4 });

function repairHypotheses(observations) {
  const groups = new Map();
  for (const observation of observations) {
    for (const finding of observation.findings.filter((entry) => (
      entry.status === 'observed' && entry.polarity === 'concern' && entry.repairHypothesis
    ))) {
      const family = observation.largestResidualFamily || finding.dimension;
      const key = `${observation.candidateId}:${family}`;
      const group = groups.get(key) || [];
      group.push({ observation, finding });
      groups.set(key, group);
    }
  }
  const results = [];
  for (const [key, items] of groups) {
    const [candidateId, residualFamily] = key.split(':');
    items.sort((left, right) => (
      SEVERITY_PRIORITY[left.finding.severity] - SEVERITY_PRIORITY[right.finding.severity]
      || left.finding.id.localeCompare(right.finding.id)
    ));
    results.push({
      id: `repair-${candidateId}-${residualFamily}`.slice(0, 120),
      candidateId,
      residualFamily,
      findingIds: items.map(({ finding }) => finding.id).sort(),
      hypothesis: items[0].finding.repairHypothesis,
      evidenceRefs: [...new Set(items.flatMap(({ finding }) => finding.evidenceRefs))].sort(),
      priority: SEVERITY_PRIORITY[items[0].finding.severity],
    });
  }
  return results.sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
}

function roleCoverage(candidateSet, registry, request, observationKeys) {
  const required = requiredRoles(registry, request.risk);
  const selected = new Set(request.selectedCriticRoles);
  const missingSelected = required.filter((role) => !selected.has(role));
  const observed = new Set();
  for (const role of request.selectedCriticRoles) {
    const keys = candidateIds(candidateSet).map((candidateId) => `${role}:${candidateId}`);
    if (keys.every((key) => observationKeys.has(key))) observed.add(role);
  }
  return {
    requiredRoles: required,
    observedRoles: [...observed].sort(),
    notObservedRoles: [],
    missingRoles: missingSelected.sort(),
  };
}

function applyNotObservedCoverage(coverage, observations) {
  const notObserved = new Set();
  const observed = new Set();
  for (const role of coverage.observedRoles) {
    const roleObservations = observations.filter((entry) => entry.role === role);
    if (roleObservations.some(({ verdict }) => verdict === 'not-observed')) {
      notObserved.add(role);
    } else {
      observed.add(role);
    }
  }
  return {
    ...coverage,
    observedRoles: [...observed].sort(),
    notObservedRoles: [...notObserved].sort(),
  };
}

function candidateEligibility(candidateSet, vetoes, coverage) {
  const vetoed = new Map();
  for (const veto of vetoes) {
    const reasons = vetoed.get(veto.candidateId) || [];
    reasons.push(`critical-veto:${veto.class}`);
    vetoed.set(veto.candidateId, reasons);
  }
  return candidateIds(candidateSet).map((candidateId) => {
    const reasons = [...(vetoed.get(candidateId) || [])];
    if (coverage.missingRoles.length) reasons.push('required-critic-coverage-missing');
    return {
      candidateId,
      eligible: reasons.length === 0,
      reasons: [...new Set(reasons)].sort(),
    };
  });
}

export function compileEvidenceBoundCritique({
  candidateSet,
  evidenceBundle,
  evidenceVerification,
  criticRegistry,
  request,
  observationSet,
}) {
  validateDesignDirectionContract('direction-candidate-set', candidateSet);
  validateDesignReviewContract('candidate-evidence-bundle', evidenceBundle);
  validateDesignReviewContract('candidate-evidence-verification', evidenceVerification);
  validateDesignReviewContract('critic-registry', criticRegistry);
  validateDesignReviewContract('critique-request', request);
  validateDesignReviewContract('critic-observation-set', observationSet);

  const candidateSetDigest = designHubDigest(candidateSet);
  const evidenceBundleDigest = designHubDigest(evidenceBundle);
  const evidenceVerificationDigest = validateEvidenceVerification(
    evidenceBundle,
    evidenceVerification,
  );
  const criticRegistryDigest = designHubDigest(criticRegistry);
  const requestDigest = designHubDigest(request);
  if (evidenceBundle.candidateSetId !== candidateSet.candidateSetId
    || evidenceBundle.candidateSetDigest !== candidateSetDigest) {
    fail('evidence-candidate-set-binding', '$evidenceBundle');
  }
  if (request.candidateSetDigest !== candidateSetDigest
    || request.evidenceBundleDigest !== evidenceBundleDigest
    || request.evidenceVerificationDigest !== evidenceVerificationDigest
    || request.criticRegistryDigest !== criticRegistryDigest) {
    fail('critique-request-binding', '$request');
  }
  if (observationSet.requestDigest !== requestDigest
    || observationSet.candidateSetDigest !== candidateSetDigest
    || observationSet.evidenceBundleDigest !== evidenceBundleDigest) {
    fail('observation-set-binding', '$observationSet');
  }
  if (!contextMatches(candidateSet, evidenceBundle)) {
    fail('context-lock-mismatch', '$evidenceBundle.contextLock');
  }
  validateEvidenceCoverage(candidateSet, evidenceBundle, request.visualObservationMode);
  const observationKeys = validateObservations(
    candidateSet,
    evidenceBundle,
    criticRegistry,
    request,
    observationSet,
  );

  let coverage = roleCoverage(candidateSet, criticRegistry, request, observationKeys);
  const missingObservationKeys = [...requiredObservationKeys(candidateSet, request)]
    .filter((key) => !observationKeys.has(key));
  if (missingObservationKeys.length) {
    coverage = {
      ...coverage,
      missingRoles: [...new Set([
        ...coverage.missingRoles,
        ...missingObservationKeys.map((key) => key.split(':')[0]),
      ])].sort(),
    };
  }
  coverage = applyNotObservedCoverage(coverage, observationSet.observations);

  const vetoes = criticalVetoes(observationSet.observations);
  const contradictionList = contradictions(observationSet.observations);
  const repairs = repairHypotheses(observationSet.observations);
  const eligibility = candidateEligibility(candidateSet, vetoes, coverage);
  const deterministicChecks = [
    check('candidate-set-digest-binding', 'pass', candidateSetDigest),
    check('evidence-bundle-digest-binding', 'pass', evidenceBundleDigest),
    check('evidence-artifact-byte-verification', 'pass', evidenceVerificationDigest),
    check('same-context-lock', 'pass', candidateSet.contentLockDigest),
    check('evidence-freshness', 'pass', `${evidenceBundle.records.length} current records`),
    check(
      'required-role-coverage',
      coverage.missingRoles.length ? 'fail' : 'pass',
      coverage.missingRoles.length
        ? `Missing roles: ${coverage.missingRoles.join(', ')}`
        : `${coverage.requiredRoles.length} required roles covered`,
    ),
    check(
      'independent-evaluator-separation',
      'pass',
      `${request.evaluatorSeparation.criticActorIds.length} critic actor(s)`,
    ),
    check(
      'visual-observation',
      request.visualObservationMode === 'available' ? 'pass' : 'not-observed',
      request.visualObservationMode,
    ),
  ];

  let status = 'complete';
  if (vetoes.length || coverage.missingRoles.length) status = 'blocked';
  else if (coverage.notObservedRoles.length) status = 'complete-with-not-observed';

  const critiqueBundle = {
    schemaVersion: 1,
    critiqueBundleId: `critique-${candidateSet.candidateSetId}`.slice(0, 120),
    capability: DESIGN_CRITIQUE_CAPABILITY,
    candidateSetId: candidateSet.candidateSetId,
    candidateSetDigest,
    evidenceBundleId: evidenceBundle.evidenceBundleId,
    evidenceBundleDigest,
    evidenceVerificationDigest,
    criticRegistryDigest,
    requestDigest,
    observationSetDigest: designHubDigest(observationSet),
    deterministicChecks,
    roleCoverage: coverage,
    candidateCritiques: canonicalDesignHubValue(observationSet.observations),
    contradictions: contradictionList,
    criticalVetoes: vetoes,
    repairHypotheses: repairs,
    candidateEligibility: eligibility,
    aggregationPolicy: {
      scalarScore: 'forbidden',
      criticalVeto: 'non-overridable',
      contradiction: 'preserve',
      userMayOverrideVeto: false,
    },
    status,
  };
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  assertDesignHubPublicSafe(critiqueBundle);
  return {
    schemaVersion: 1,
    command: 'design-hub review critique compile',
    status,
    critiqueBundle,
    critiqueBundleDigest: designHubDigest(critiqueBundle),
    limitations: [
      'evidence-artifact-bytes-verified',
      'no-aggregate-aesthetic-score',
      'no-critical-veto-override',
      'no-candidate-selection',
      'no-preference-persistence',
      'no-project-authority-write',
      'no-production-ui-write',
    ],
  };
}

export function createRepairCyclePlan(critiqueBundle, candidateId, iteration = 1) {
  validateDesignReviewContract('evidence-bound-critique-bundle', critiqueBundle);
  if (!critiqueBundle.candidateEligibility.some((entry) => entry.candidateId === candidateId)) {
    fail('repair-candidate-unknown', '$candidateId');
  }
  const candidateRepairs = critiqueBundle.repairHypotheses
    .filter((entry) => entry.candidateId === candidateId)
    .sort((left, right) => left.priority - right.priority || left.id.localeCompare(right.id));
  if (!candidateRepairs.length) fail('repair-hypothesis-unavailable', '$candidateId');
  const selected = candidateRepairs[0];
  const plan = {
    schemaVersion: 1,
    repairPlanId: `repair-cycle-${candidateId}-${iteration}`.slice(0, 120),
    candidateSetDigest: critiqueBundle.candidateSetDigest,
    critiqueBundleDigest: designHubDigest(critiqueBundle),
    candidateId,
    dominantResidualFamily: selected.residualFamily,
    findingIds: [...selected.findingIds],
    repairHypothesis: selected.hypothesis,
    previousEvidenceBundleDigest: critiqueBundle.evidenceBundleDigest,
    requiredFreshEvidence: true,
    iteration,
    scopePolicy: 'one-dominant-residual-family',
    status: 'repair-required',
  };
  validateDesignReviewContract('repair-cycle-plan', plan);
  return plan;
}
