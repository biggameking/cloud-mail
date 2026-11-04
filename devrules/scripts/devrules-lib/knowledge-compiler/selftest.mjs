#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  digestObject,
  planKnowledgeCompilation,
  validateCandidatePackage,
  validateEvaluation,
  validateIntake,
  validateKnowledgeIr,
  validateLifecycleTransition,
  validatePlannerOutput,
} from './index.mjs';

const DIGEST_A = `sha256:${'a'.repeat(64)}`;
const DIGEST_B = `sha256:${'b'.repeat(64)}`;
const DIGEST_C = `sha256:${'c'.repeat(64)}`;

function makeIntake(overrides = {}) {
  const base = {
    schemaVersion: 1,
    requestId: 'request:knowledge-compiler-test',
    scope: 'corpus-bound',
    requestedOutcome: 'AUTO',
    targetTasks: ['apply the reviewed method to a recurring task'],
    reuseEvidence: {
      expectedRecurrence: 'recurrent',
      failureCost: 'medium',
      ordinaryRetrievalSufficient: false,
    },
    sources: [{
      sourceId: 'source:test-book',
      title: 'Test Book',
      sourceType: 'pdf',
      contentDigest: DIGEST_A,
      rightsClass: 'user-authored',
      confidentialityClass: 'internal',
      egressPolicy: 'local-only',
      processingStatus: 'ready',
      sourceRef: 'source-vault:test-book',
    }],
    operationality: {
      procedures: true,
      decisionRules: true,
      validations: true,
      stableTriggers: true,
      sourceBoundRequired: false,
      generalizable: true,
    },
    overlap: {
      relationship: 'none',
    },
    stateOwner: {
      kind: 'device-private',
      ref: 'device-private:knowledge-compiler-tests',
      writable: true,
    },
    destinations: {
      staging: 'run-store:knowledge-compiler-tests',
      output: 'private-candidates:knowledge-compiler-tests',
    },
    permissions: {
      allowPersistentState: true,
      allowModelEgress: false,
      allowProviderExecution: false,
      allowCandidateRendering: false,
      allowPromotion: false,
      allowPublication: false,
    },
  };

  return {
    ...base,
    ...overrides,
    reuseEvidence: {
      ...base.reuseEvidence,
      ...(overrides.reuseEvidence || {}),
    },
    operationality: {
      ...base.operationality,
      ...(overrides.operationality || {}),
    },
    overlap: overrides.overlap
      ? { ...overrides.overlap }
      : { ...base.overlap },
    stateOwner: overrides.stateOwner
      ? { ...overrides.stateOwner }
      : { ...base.stateOwner },
    destinations: {
      ...base.destinations,
      ...(overrides.destinations || {}),
    },
    permissions: {
      ...base.permissions,
      ...(overrides.permissions || {}),
    },
  };
}

function expectInvalid(result, fragment) {
  assert.equal(result.ok, false, 'expected validation failure');
  assert.ok(
    result.errors.some((entry) => entry.includes(fragment)),
    `expected error containing ${fragment}; got ${result.errors.join(' | ')}`,
  );
}

function refreshPlanId(plan) {
  const copy = structuredClone(plan);
  delete copy.planId;
  plan.planId = digestObject(copy);
  return plan;
}

const unknownField = makeIntake();
unknownField.unexpected = true;
expectInvalid(validateIntake(unknownField), '$.unexpected');

const duplicateSources = makeIntake();
duplicateSources.sources = [
  duplicateSources.sources[0],
  { ...duplicateSources.sources[0] },
];
expectInvalid(validateIntake(duplicateSources), 'must be unique');

const absoluteSource = makeIntake();
absoluteSource.sources[0].sourceRef = '/Users/private/book.pdf';
expectInvalid(validateIntake(absoluteSource), 'absolute private path');

const noneOwner = makeIntake({
  stateOwner: { kind: 'none', writable: false },
});
assert.equal(validateIntake(noneOwner).ok, true);

const generalized = planKnowledgeCompilation(makeIntake());
assert.equal(generalized.status, 'ready');
assert.equal(
  generalized.selectedOutcome,
  'GENERALIZED_OPERATIONAL_CANDIDATE',
);
assert.equal(generalized.selectedCandidateClass, 'operational-procedure');
assert.equal(generalized.readOnly, true);
for (const key of [
  'providerExecutionAuthorized',
  'candidateRenderingAuthorized',
  'promotionAuthorized',
  'projectionAuthorized',
  'publicationAuthorized',
]) {
  assert.equal(generalized[key], false);
}
assert.equal(validatePlannerOutput(generalized).ok, true);

const reordered = makeIntake({
  targetTasks: [
    'second recurring task',
    'apply the reviewed method to a recurring task',
  ],
  sources: [
    {
      sourceId: 'source:zeta',
      title: 'Zeta',
      sourceType: 'markdown',
      contentDigest: DIGEST_B,
      rightsClass: 'user-authored',
      confidentialityClass: 'internal',
      egressPolicy: 'local-only',
      processingStatus: 'ready',
    },
    {
      sourceId: 'source:alpha',
      title: 'Alpha',
      sourceType: 'markdown',
      contentDigest: DIGEST_A,
      rightsClass: 'user-authored',
      confidentialityClass: 'internal',
      egressPolicy: 'local-only',
      processingStatus: 'ready',
    },
  ],
});
const reversed = structuredClone(reordered);
reversed.targetTasks.reverse();
reversed.sources.reverse();
assert.equal(
  planKnowledgeCompilation(reordered).semanticDigest,
  planKnowledgeCompilation(reversed).semanticDigest,
);
assert.equal(
  planKnowledgeCompilation(reordered).planId,
  planKnowledgeCompilation(reversed).planId,
);

const analyzeOnly = planKnowledgeCompilation(makeIntake({
  reuseEvidence: { expectedRecurrence: 'one-off' },
  stateOwner: { kind: 'none', writable: false },
  permissions: { allowPersistentState: false },
}));
assert.equal(analyzeOnly.selectedOutcome, 'ANALYZE_ONLY');
assert.equal(analyzeOnly.status, 'ready');
assert.equal(analyzeOnly.stateOwner.selected, false);
assert.equal(analyzeOnly.requiredStages.includes('extraction'), false);

const reference = planKnowledgeCompilation(makeIntake({
  reuseEvidence: { ordinaryRetrievalSufficient: true },
  operationality: {
    procedures: false,
    decisionRules: false,
    validations: false,
    stableTriggers: false,
    sourceBoundRequired: false,
    generalizable: false,
  },
  stateOwner: { kind: 'none', writable: false },
  permissions: { allowPersistentState: false },
}));
assert.equal(reference.selectedOutcome, 'REFERENCE_PACKAGE');

const update = planKnowledgeCompilation(makeIntake({
  overlap: {
    relationship: 'exact',
    ownerId: 'skill:existing-owner',
    authorityDigest: DIGEST_C,
  },
}));
assert.equal(update.selectedOutcome, 'UPDATE_EXISTING');
assert.equal(update.status, 'ready');

const sourceBound = planKnowledgeCompilation(makeIntake({
  operationality: {
    procedures: false,
    decisionRules: false,
    validations: false,
    stableTriggers: false,
    sourceBoundRequired: true,
    generalizable: false,
  },
}));
assert.equal(
  sourceBound.selectedOutcome,
  'PRIVATE_SOURCE_BOUND_CANDIDATE',
);
assert.equal(
  sourceBound.selectedCandidateClass,
  'source-bound-reference',
);

const hybrid = planKnowledgeCompilation(makeIntake({
  operationality: {
    sourceBoundRequired: true,
    generalizable: false,
  },
}));
assert.equal(hybrid.selectedOutcome, 'HYBRID_CANDIDATE');
assert.equal(hybrid.selectedCandidateClass, 'hybrid');

const missingState = planKnowledgeCompilation(makeIntake({
  stateOwner: { kind: 'none', writable: false },
  permissions: { allowPersistentState: false },
}));
assert.equal(missingState.selectedOutcome, 'DEFER');
assert.equal(missingState.status, 'blocked');
assert.ok(
  missingState.blockers.some((entry) => entry.code === 'state-owner-required'),
);

const forbidden = planKnowledgeCompilation(makeIntake({
  destinations: { staging: 'core-skills/generated-book' },
}));
assert.equal(forbidden.selectedOutcome, 'REJECT');
assert.ok(
  forbidden.blockers.some((entry) => entry.code === 'forbidden-destination'),
);

const multipleForbidden = makeIntake({
  destinations: { staging: 'core-skills/staging', output: '.codex/skills/output' },
});
const rejectedDestinations = planKnowledgeCompilation(multipleForbidden);
assert.equal(rejectedDestinations.status, 'rejected');
assert.equal(rejectedDestinations.selectedOutcome, 'REJECT');
assert.equal(rejectedDestinations.blockers.filter(({ code }) => code === 'forbidden-destination').length, 1);
assert(rejectedDestinations.blockers.some(({ reason }) => reason.includes('core-skills/staging') && reason.includes('.codex/skills/output')));
assert(rejectedDestinations.deniedDestinations.includes('staging:core-skills/staging'));
assert(rejectedDestinations.deniedDestinations.includes('output:.codex/skills/output'));
const reversedDestinations = { ...multipleForbidden, destinations: Object.fromEntries(Object.entries(multipleForbidden.destinations).reverse()) };
assert.deepEqual(planKnowledgeCompilation(reversedDestinations), rejectedDestinations);

const normalizedForbidden = planKnowledgeCompilation(makeIntake({
  destinations: { staging: '././devrules/' },
}));
assert.equal(normalizedForbidden.selectedOutcome, 'REJECT');
assert.ok(
  normalizedForbidden.blockers.some((entry) => entry.code === 'forbidden-destination'),
);

const remoteForbidden = planKnowledgeCompilation(makeIntake({
  destinations: { output: 'https://example.com/upload' },
}));
assert.equal(remoteForbidden.selectedOutcome, 'REJECT');
assert.ok(
  remoteForbidden.blockers.some((entry) => entry.code === 'forbidden-destination'),
);

const absoluteForbidden = makeIntake({
  destinations: { output: '/tmp/knowledge-compiler-output' },
});
expectInvalid(validateIntake(absoluteForbidden), 'absolute private path');

const publicationBlocked = planKnowledgeCompilation(makeIntake({
  sources: [{
    ...makeIntake().sources[0],
    rightsClass: 'third-party-copyrighted',
  }],
  destinations: { publicationTarget: 'public:book-derived-skill' },
  permissions: { allowPublication: true },
}));
assert.equal(publicationBlocked.selectedOutcome, 'REJECT');
assert.ok(
  publicationBlocked.blockers.some(
    (entry) => entry.code === 'publication-rights-blocked',
  ),
);

const egressBlocked = planKnowledgeCompilation(makeIntake({
  sources: [{
    ...makeIntake().sources[0],
    confidentialityClass: 'confidential',
    egressPolicy: 'local-only',
  }],
  permissions: { allowModelEgress: true },
}));
assert.equal(egressBlocked.selectedOutcome, 'DEFER');
assert.ok(
  egressBlocked.blockers.some(
    (entry) => entry.code === 'egress-policy-blocked',
  ),
);

const unknownOverlap = planKnowledgeCompilation(makeIntake({
  overlap: { relationship: 'unknown' },
}));
assert.equal(unknownOverlap.selectedOutcome, 'DEFER');
assert.ok(
  unknownOverlap.blockers.some((entry) => entry.code === 'overlap-unknown'),
);

const invalidExplicit = planKnowledgeCompilation(makeIntake({
  requestedOutcome: 'GENERALIZED_OPERATIONAL_CANDIDATE',
  operationality: {
    procedures: true,
    decisionRules: false,
    validations: false,
    stableTriggers: false,
    sourceBoundRequired: false,
    generalizable: true,
  },
}));
assert.equal(invalidExplicit.selectedOutcome, 'DEFER');
assert.ok(
  invalidExplicit.blockers.some(
    (entry) => entry.code === 'operationality-insufficient',
  ),
);

const unit = {
  unitId: 'unit:chapter-1',
  sourceId: 'source:test-book',
  kind: 'chapter',
  ordinal: 1,
  contentDigest: DIGEST_B,
};
const ir = {
  schemaVersion: 1,
  irId: DIGEST_A,
  runId: DIGEST_B,
  compilerDigest: DIGEST_C,
  policyDigest: DIGEST_A,
  sourceIds: ['source:test-book'],
  units: [unit],
  claims: [{
    claimId: 'claim:one',
    claimType: 'author-claim',
    statement: 'A supported statement.',
    supportingUnitIds: ['unit:chapter-1'],
    evidenceState: 'supported',
    operationalUse: 'core',
  }],
  operationalization: {
    targetTasks: ['task'],
    triggers: ['trigger'],
    inputs: ['input'],
    outputs: ['output'],
    validations: ['validation'],
    stopConditions: ['stop'],
  },
  governance: {
    sourceBound: true,
    generatedExecutablePresent: false,
    securityFindings: [],
    rightsFindings: [],
    allowedPromotionTargets: ['none'],
  },
  coverage: [{
    unitId: 'unit:chapter-1',
    disposition: 'used-core',
  }],
};
assert.equal(validateKnowledgeIr(ir).ok, true);

const badIr = structuredClone(ir);
badIr.claims[0].supportingUnitIds = ['unit:missing'];
expectInvalid(validateKnowledgeIr(badIr), 'unknown unit');

const uncoveredIr = structuredClone(ir);
uncoveredIr.coverage = [];
expectInvalid(validateKnowledgeIr(uncoveredIr), 'missing disposition');

const candidate = {
  schemaVersion: 1,
  candidateId: DIGEST_A,
  state: 'candidate',
  candidateClass: 'source-bound-reference',
  sourceDigests: [DIGEST_B],
  files: ['candidate/SKILL.md'],
  provenance: {
    claimCount: 1,
    reachableClaimCount: 1,
    inferenceCount: 0,
  },
  coverage: {
    unitCount: 1,
    disposedUnitCount: 1,
    unresolvedUnitCount: 0,
  },
  security: {
    state: 'pass',
    findings: [],
    generatedExecutablePresent: false,
    generatedExecutableExecuted: false,
  },
  rights: {
    state: 'pass',
    allowedLanes: ['private-candidate'],
    findings: [],
  },
  evaluation: {
    state: 'unknown',
    baselineCompared: false,
    unknownMetrics: ['actual task value'],
  },
  publicationPolicy: {
    privateUseAllowed: true,
    maintainedPrivateReviewAllowed: false,
    publicReviewAllowed: false,
    reason: 'source-bound private candidate',
  },
  maintainedAuthority: false,
  hostProjection: false,
};
assert.equal(validateCandidatePackage(candidate).ok, true);

const invalidPublicationPolicy = structuredClone(candidate);
invalidPublicationPolicy.publicationPolicy.publicReviewAllowed = 'false';
expectInvalid(validateCandidatePackage(invalidPublicationPolicy), 'must be boolean');

const invalidRightsLane = structuredClone(candidate);
invalidRightsLane.rights.allowedLanes = ['host-projection'];
expectInvalid(validateCandidatePackage(invalidRightsLane), 'must be one of');

const unsafeCandidate = {
  ...candidate,
  maintainedAuthority: true,
};
expectInvalid(validateCandidatePackage(unsafeCandidate), 'must be false');

const falseVerified = structuredClone(candidate);
falseVerified.state = 'verified';
expectInvalid(
  validateCandidatePackage(falseVerified),
  'comparative baseline',
);

const evaluationRun = {
  taskFixtureIds: ['fixture:one'],
  modelId: 'model:test',
  toolProfileDigest: DIGEST_A,
  sourceSetDigest: DIGEST_B,
  observations: [{
    metric: 'correctness',
    state: 'pass',
    evidenceRefs: ['evidence:test'],
  }],
};
const evaluation = {
  schemaVersion: 1,
  evaluationId: DIGEST_C,
  candidateId: DIGEST_A,
  baseline: evaluationRun,
  candidate: structuredClone(evaluationRun),
  comparison: [{
    metric: 'correctness',
    state: 'improved',
    evidenceRefs: ['evidence:test'],
  }],
  overallState: 'pass',
};
assert.equal(validateEvaluation(evaluation).ok, true);

const vacuousEvaluation = structuredClone(evaluation);
vacuousEvaluation.baseline.observations = [];
vacuousEvaluation.candidate.observations = [];
vacuousEvaluation.comparison = [];
expectInvalid(validateEvaluation(vacuousEvaluation), 'must contain at least 1 items');

const mismatchedEvaluation = structuredClone(evaluation);
mismatchedEvaluation.candidate.observations[0].metric = 'latency';
expectInvalid(validateEvaluation(mismatchedEvaluation), 'same metrics as baseline');

const evidenceFreeEvaluation = structuredClone(evaluation);
delete evidenceFreeEvaluation.baseline.observations[0].evidenceRefs;
expectInvalid(validateEvaluation(evidenceFreeEvaluation), 'pass or fail requires evidence');

const unknownEvaluation = structuredClone(evaluation);
unknownEvaluation.comparison[0].state = 'unknown';
expectInvalid(validateEvaluation(unknownEvaluation), 'cannot hide');

const legalTransition = {
  schemaVersion: 1,
  transitionId: DIGEST_A,
  candidateId: DIGEST_B,
  from: 'candidate',
  to: 'verified',
  reason: 'All candidate verification gates passed.',
  evidenceRefs: ['evidence:verification'],
  authorityRef: 'authority:knowledge-compiler-lifecycle',
  authorized: false,
};
assert.equal(validateLifecycleTransition(legalTransition).ok, true);

const blockedRetry = {
  ...legalTransition,
  from: 'blocked',
  to: 'staged',
};
assert.equal(validateLifecycleTransition(blockedRetry).ok, true);

const illegalTransition = {
  ...legalTransition,
  from: 'staged',
  to: 'active',
  authorized: true,
};
expectInvalid(validateLifecycleTransition(illegalTransition), 'illegal transition');

const unauthorizedPromotion = {
  ...legalTransition,
  from: 'verified',
  to: 'promoted',
  authorized: false,
};
expectInvalid(
  validateLifecycleTransition(unauthorizedPromotion),
  'requires explicit authority',
);

const temp = await fs.mkdtemp(
  path.join(os.tmpdir(), 'knowledge-compiler-p2-'),
);
try {
  const before = await fs.readdir(temp);
  planKnowledgeCompilation(makeIntake());
  const after = await fs.readdir(temp);
  assert.deepEqual(after, before, 'read-only planning must create no files');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

const tamperedPlan = structuredClone(generalized);
tamperedPlan.warnings.push('tampered');
expectInvalid(
  validatePlannerOutput(tamperedPlan),
  'canonical plan digest',
);

const unsafeDestinationPlan = refreshPlanId(structuredClone(generalized));
unsafeDestinationPlan.allowedDestinations = ['output:https://example.com/upload'];
refreshPlanId(unsafeDestinationPlan);
expectInvalid(validatePlannerOutput(unsafeDestinationPlan), 'is forbidden');

const inconsistentOwnerPlan = structuredClone(generalized);
inconsistentOwnerPlan.stateOwner = {
  kind: 'none',
  selected: true,
  writable: false,
};
refreshPlanId(inconsistentOwnerPlan);
expectInvalid(validatePlannerOutput(inconsistentOwnerPlan), 'must be false when kind is none');

assert.match(digestObject({ a: 1 }), /^sha256:[a-f0-9]{64}$/);

// Intake accepts opaque portable references without the prose field limit.
for (const length of [1980, 2000, 2100]) {
  const output = `private-candidates:${'a'.repeat(length)}`;
  const allowed = planKnowledgeCompilation(makeIntake({ destinations: { output } }));
  assert(allowed.allowedDestinations.includes(`output:${output}`));
  assert.equal(validatePlannerOutput(allowed).ok, true);
  const destinations = { staging: `core-skills/${'a'.repeat(length)}`, output: `.codex/skills/${'b'.repeat(length)}` };
  const denied = planKnowledgeCompilation(makeIntake({ destinations }));
  assert.equal(denied.status, 'rejected');
  for (const [field, target] of Object.entries(destinations)) {
    assert(denied.deniedDestinations.includes(`${field}:${target}`));
  }
  assert.equal(denied.blockers.filter(row => row.code === 'forbidden-destination').length, 1);
  assert(denied.blockers.every(row => row.reason.length <= 2000));
  assert.equal(denied.planId, planKnowledgeCompilation(makeIntake({
    destinations: Object.fromEntries(Object.entries(destinations).reverse()),
  })).planId);
}

for (const mode of ['not-ready', 'unknown-rights']) {
  const intake = makeIntake();
  intake.sources = Array.from({ length: 40 }, (_, index) => ({
    ...intake.sources[0], sourceId: `source:${index}:${'x'.repeat(110)}`,
    processingStatus: mode === 'not-ready' ? 'unknown' : 'ready',
    rightsClass: mode === 'unknown-rights' ? 'unknown' : 'user-authored',
  }));
  assert.equal(validateIntake(intake).ok, true);
  const plan = planKnowledgeCompilation(intake);
  assert.equal(plan.selectedOutcome, 'DEFER');
  assert(plan.gates.every(row => row.reason.length <= 2000));
  assert(plan.gates.some(row => row.reason.includes('40 records')));
  assert.equal(validatePlannerOutput(plan).ok, true);
}

for (const requestedOutcome of ['AUTO', 'ANALYZE_ONLY', 'REFERENCE_PACKAGE', 'UPDATE_EXISTING',
  'PRIVATE_SOURCE_BOUND_CANDIDATE', 'GENERALIZED_OPERATIONAL_CANDIDATE', 'HYBRID_CANDIDATE', 'DEFER', 'REJECT']) {
  const intake = makeIntake({ requestedOutcome });
  intake.sources[0].rightsClass = 'unknown';
  const plan = planKnowledgeCompilation(intake);
  assert.equal(plan.selectedOutcome, requestedOutcome === 'REJECT' ? 'REJECT' : 'DEFER');
  assert(plan.blockers.some(row => row.code === 'source-rights-unknown'));
  for (const key of ['providerExecutionAuthorized', 'candidateRenderingAuthorized',
    'promotionAuthorized', 'projectionAuthorized', 'publicationAuthorized']) assert.equal(plan[key], false);
  intake.destinations.output = 'core-skills/denied';
  assert.equal(planKnowledgeCompilation(intake).selectedOutcome, 'REJECT');
}
const unresolvedAnalysis = planKnowledgeCompilation(makeIntake({
  requestedOutcome: 'ANALYZE_ONLY', overlap: { relationship: 'unknown' },
}));
assert.equal(unresolvedAnalysis.selectedOutcome, 'DEFER');
assert(unresolvedAnalysis.blockers.some(row => row.code === 'overlap-unknown'));

for (const [field, malformed] of [['allowedDestinations', [null]], ['gates', {}]]) {
  const plan = structuredClone(generalized);
  plan[field] = malformed;
  refreshPlanId(plan);
  expectInvalid(validatePlannerOutput(plan), `$.${field}`);
}
for (const destinations of [['output:private-candidates:a', 'output:private-candidates:a'], ['output:core-skills/denied']]) {
  const plan = structuredClone(generalized);
  plan.allowedDestinations = destinations;
  refreshPlanId(plan);
  assert.equal(validatePlannerOutput(plan).ok, false);
}

console.log('knowledge compiler P2 selftest: PASS');
