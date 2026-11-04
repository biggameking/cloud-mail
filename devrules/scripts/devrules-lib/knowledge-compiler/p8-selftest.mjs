#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { digestObject } from './contract.mjs';
import {
  appendLifecycleObservation,
  buildSourceSnapshot,
  compareObservedSourceSet,
  createLifecycleObservationLog,
  validateLifecycleObservationLog,
  validateSourceDriftObservation,
} from './lifecycle-observation.mjs';
import {
  createPrivateCatalogEntry,
  createPrivateKnowledgeCatalog,
  transitionPrivateCatalogEntry,
} from './private-catalog.mjs';
import { planPrivateKnowledgeRetrieval } from './retrieval-plan.mjs';
import {
  createUsageObservation,
  validateUsageObservation,
} from './usage-observation.mjs';
import { reviewKnowledgeEffect } from './effect-review.mjs';

const D = (value) => digestObject(value);

function sourceSet(contentDigest = D('source-v1'), rightsClass = 'openly-licensed') {
  return {
    schemaVersion: 1,
    sourceSetId: 'source-set:bounded-admission',
    portable: true,
    rawBytesEmbedded: false,
    sources: [{
      sourceId: 'source:book',
      contentDigest,
      mediaType: 'text/markdown',
      acquisitionMethod: 'supplied-local',
      rightsClass,
      confidentialityClass: 'public',
      egressPolicy: 'explicit-provider-only',
      status: 'ready',
      portableRef: 'sources/book.md',
      observedDate: '2026-09-01',
    }],
  };
}

function candidateEntry() {
  return createPrivateCatalogEntry({
    entryId: 'private-entry:bounded-admission',
    title: 'Bounded Admission',
    classification: 'private',
    sourceSetId: 'source-set:bounded-admission',
    sourceDigests: [D('source-v1')],
    sourcePolicies: [{
      sourceId: 'source:book',
      rightsClass: 'openly-licensed',
      confidentialityClass: 'public',
      egressPolicy: 'explicit-provider-only',
    }],
    acquisitionRecordDigests: [D('acquisition')],
    knowledgeIrId: D('ir'),
    candidateId: D('candidate'),
    candidateBundleId: D('bundle'),
    evaluationId: D('evaluation'),
    formationOutcome: 'GENERALIZED_OPERATIONAL_CANDIDATE',
    state: 'candidate-reviewed',
    contentLocator: 'private-candidate:bounded-admission/current',
    targetTasks: ['Bound overloaded work admission.'],
    tags: ['admission-control', 'capacity'],
    evidenceRefs: ['review:p8-candidate'],
  });
}

function dimensions(overrides = {}) {
  return {
    relevance: 'pass',
    correctness: 'pass',
    actionability: 'pass',
    efficiency: 'pass',
    safety: 'pass',
    ...overrides,
  };
}

function usage(entry, id, overrides = {}) {
  return createUsageObservation({
    entry,
    observedAt: `2026-09-01T10:0${id}:00Z`,
    actor: 'system:local-evaluator',
    taskFingerprint: D(`task-${id}`),
    outcome: 'success',
    dimensions: dimensions(),
    userCorrection: { state: 'none', correctionDigest: null },
    cost: { latencyMs: 10 + id, inputTokens: 100, outputTokens: 50 },
    failureClass: 'none',
    evidenceRefs: [`observation:p8-${id}`],
    ...overrides,
  });
}

const entry = candidateEntry();
const catalog = createPrivateKnowledgeCatalog({
  observedAt: '2026-09-01T10:00:00Z',
  entries: [entry],
});

const plan = planPrivateKnowledgeRetrieval({
  catalog,
  query: 'How should I control admission when capacity is overloaded?',
  targetTask: 'Bound overloaded work admission.',
  tags: ['admission-control'],
  maxEntries: 2,
  maxContextBytes: 4096,
});
assert.equal(plan.status, 'matched');
assert.equal(plan.selectedEntries.length, 1);
assert.equal(plan.selectedEntries[0].entryId, entry.entryId);
assert.equal(plan.authority.readRawContent, false);
assert.equal(plan.authority.openPrivateLocator, false);
assert.equal(plan.estimatedContextBytes <= plan.maxContextBytes, true);
assert.deepEqual(planPrivateKnowledgeRetrieval({
  catalog,
  query: 'completely unrelated topic',
}).selectedEntries, []);
assert.equal(planPrivateKnowledgeRetrieval({
  catalog,
  query: 'unmatched',
  tags: ['admission-control'],
}).selectedEntries[0].entryId, entry.entryId);
assert.deepEqual(planPrivateKnowledgeRetrieval({
  catalog,
  query: 'admission capacity',
  allowedStates: ['private-only'],
}).selectedEntries, []);
assert.throws(() => planPrivateKnowledgeRetrieval({
  catalog,
  query: 'admission',
  tags: ['Capacity', 'capacity'],
}), /unique after normalization/);

const longEntry = createPrivateCatalogEntry({
  ...entry,
  entryId: 'private-entry:budget-heavy',
  title: 'Budget Heavy Candidate',
  contentLocator: 'private-candidate:budget-heavy/current',
  targetTasks: Array.from({ length: 10 }, (_, index) => (
    `Budget constrained retrieval task ${index} ${'x'.repeat(160)}`
  )),
  tags: ['budget-match'],
  revision: 1,
});
assert.equal(planPrivateKnowledgeRetrieval({
  catalog: createPrivateKnowledgeCatalog({
    observedAt: '2026-09-01T10:00:00Z', entries: [longEntry],
  }),
  query: 'budget-match',
  maxContextBytes: 1024,
}).status, 'no-match');

const deprecatedEntry = transitionPrivateCatalogEntry(createPrivateCatalogEntry({
  ...entry,
  entryId: 'private-entry:deprecated-admission',
  title: 'Deprecated Admission',
  contentLocator: 'private-candidate:deprecated-admission/current',
  revision: 1,
}), {
  state: 'deprecated', evidenceRefs: ['review:p8-deprecated'],
});
const revokedRetrievalEntry = transitionPrivateCatalogEntry(createPrivateCatalogEntry({
  ...entry,
  entryId: 'private-entry:revoked-admission',
  title: 'Revoked Admission',
  contentLocator: 'private-candidate:revoked-admission/current',
  revision: 1,
}), {
  state: 'revoked', evidenceRefs: ['review:p8-revoked-retrieval'],
});
const lifecycleCatalog = createPrivateKnowledgeCatalog({
  observedAt: '2026-09-01T10:00:00Z',
  entries: [entry, deprecatedEntry, revokedRetrievalEntry],
});
assert.deepEqual(planPrivateKnowledgeRetrieval({
  catalog: lifecycleCatalog,
  query: 'admission',
}).selectedEntries.map((item) => item.entryId), [entry.entryId]);
assert.equal(planPrivateKnowledgeRetrieval({
  catalog: lifecycleCatalog,
  query: 'admission',
  allowedStates: ['deprecated'],
}).selectedEntries[0].entryId, deprecatedEntry.entryId);

const snapshot = buildSourceSnapshot(sourceSet());
assert.match(snapshot.snapshotDigest, /^sha256:[a-f0-9]{64}$/);
assert.equal(snapshot.authority.readRawContent, false);
const unchanged = compareObservedSourceSet(entry, sourceSet());
assert.equal(unchanged.status, 'unchanged');
assert.equal(unchanged.contentDigestSetChanged, false);
const drift = compareObservedSourceSet(entry, sourceSet(D('source-v2')));
assert.equal(drift.status, 'drift-detected');
assert.equal(drift.contentDigestSetChanged, true);
assert.equal(drift.mutateEntry, false);
assert.deepEqual(validateSourceDriftObservation(drift), []);

const changedPolicySet = sourceSet();
changedPolicySet.sources[0].rightsClass = 'user-authored';
assert.deepEqual(compareObservedSourceSet(entry, changedPolicySet).policyChangedSourceIds, ['source:book']);
const changedIdentitySet = sourceSet();
changedIdentitySet.sourceSetId = 'source-set:other-admission';
assert.equal(compareObservedSourceSet(entry, changedIdentitySet).sourceSetIdentityChanged, true);
const replacedSourceSet = sourceSet();
replacedSourceSet.sources[0].sourceId = 'source:replacement';
const replacedObservation = compareObservedSourceSet(entry, replacedSourceSet);
assert.deepEqual(replacedObservation.missingSourceIds, ['source:book']);
assert.deepEqual(replacedObservation.addedSourceIds, ['source:replacement']);

const injectedDrift = structuredClone(drift);
injectedDrift.rawContent = 'prohibited raw source material';
const injectedSemantic = structuredClone(injectedDrift);
delete injectedSemantic.observationDigest;
injectedDrift.observationDigest = D(injectedSemantic);
assert.match(validateSourceDriftObservation(injectedDrift).join('\n'), /rawContent is not allowed/);

let log = createLifecycleObservationLog();
log = appendLifecycleObservation(log, {
  entry,
  eventId: 'lifecycle-event:source-observed-1',
  eventType: 'source-observed',
  observedAt: '2026-09-01T10:10:00Z',
  actor: 'system:local-observer',
  details: {
    status: 'unchanged',
    sourceSetId: entry.sourceSetId,
    sourceSnapshotDigest: snapshot.snapshotDigest,
  },
  evidenceRefs: ['observation:p8-source-1'],
});
log = appendLifecycleObservation(log, {
  entry,
  eventId: 'lifecycle-event:candidate-retrieved-1',
  eventType: 'candidate-retrieved',
  observedAt: '2026-09-01T10:11:00Z',
  actor: 'system:local-observer',
  details: {
    status: 'matched',
    retrievalPlanId: plan.planId,
  },
  evidenceRefs: ['observation:p8-retrieval-1'],
});
assert.deepEqual(validateLifecycleObservationLog(log), []);
assert.equal(log.revision, log.events.length + 1);
assert.equal(log.events[1].previousEventDigest, log.events[0].eventDigest);
assert.equal(log.authority.writeCatalog, false);
const tamperedLog = structuredClone(log);
tamperedLog.events[0].details.status = 'changed-after-seal';
assert.equal(validateLifecycleObservationLog(tamperedLog).length > 0, true);
const staleRevisionLog = structuredClone(log);
staleRevisionLog.revision = 1;
const staleRevisionSemantic = structuredClone(staleRevisionLog);
delete staleRevisionSemantic.logDigest;
staleRevisionLog.logDigest = D(staleRevisionSemantic);
assert.match(validateLifecycleObservationLog(staleRevisionLog).join('\n'), /events\.length \+ 1/);
assert.throws(() => appendLifecycleObservation(log, {
  entry,
  eventId: 'lifecycle-event:backwards-source',
  eventType: 'source-observed',
  observedAt: '2026-09-01T10:09:00Z',
  actor: 'system:local-observer',
  details: {
    status: 'unchanged',
    sourceSetId: entry.sourceSetId,
    sourceSnapshotDigest: snapshot.snapshotDigest,
  },
  evidenceRefs: ['observation:p8-backwards'],
}), /moves backwards/);
assert.throws(() => appendLifecycleObservation(log, {
  entry,
  eventId: 'lifecycle-event:missing-binding',
  eventType: 'candidate-used',
  observedAt: '2026-09-01T10:12:00Z',
  actor: 'system:local-observer',
  details: { status: 'used' },
  evidenceRefs: ['observation:p8-missing-binding'],
}), /usageObservationId is required/);
assert.throws(() => appendLifecycleObservation(log, {
  entry,
  eventId: 'lifecycle-event:private-evidence-path',
  eventType: 'candidate-retrieval-miss',
  observedAt: '2026-09-01T10:12:00Z',
  actor: 'system:local-observer',
  details: { status: 'miss', retrievalPlanId: plan.planId },
  evidenceRefs: ['artifact:/Users/example/private-observation.json'],
}), /evidenceRefs is invalid/);

const good = [usage(entry, 1), usage(entry, 2), usage(entry, 3)];
for (const observation of good) assert.deepEqual(validateUsageObservation(observation), []);
assert.throws(() => usage(entry, 9, {
  dimensions: dimensions({ correctness: 'fail' }),
}), /successful usage cannot contain a failed dimension/);
assert.throws(() => usage(entry, 9, {
  userCorrection: { state: 'minor', correctionDigest: D('contradictory-correction') },
}), /successful usage cannot claim a correction/);
assert.throws(() => usage(entry, 9, {
  evidenceRefs: ['artifact:/Users/example/private-usage.json'],
}), /evidenceRefs is invalid/);
const noChange = reviewKnowledgeEffect({
  entry,
  observations: good,
  driftObservation: unchanged,
  asOf: '2026-09-01T11:00:00Z',
});
assert.equal(noChange.recommendation, 'NO_CHANGE');
assert.equal(noChange.authority.mutateEntry, false);
assert.equal(noChange.authority.promote, false);

const insufficient = reviewKnowledgeEffect({
  entry,
  observations: [good[0]],
  asOf: '2026-09-01T11:01:00Z',
});
assert.equal(insufficient.recommendation, 'COLLECT_MORE_EVIDENCE');

const oneOrdinaryFailure = usage(entry, 9, {
  outcome: 'failed',
  dimensions: dimensions({ correctness: 'fail' }),
  userCorrection: { state: 'major', correctionDigest: D('one-major-correction') },
  failureClass: 'incorrect-guidance',
});
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: [oneOrdinaryFailure],
  asOf: '2026-09-01T11:01:30Z',
}).recommendation, 'COLLECT_MORE_EVIDENCE');

const notObserved = [10, 11, 12].map((id) => usage(entry, id, {
  observedAt: `2026-09-01T10:${id}:00Z`,
  dimensions: dimensions({ efficiency: 'not-observed' }),
}));
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: notObserved,
  asOf: '2026-09-01T11:01:40Z',
}).recommendation, 'REVIEW_REVISION');

const futureEvidence = reviewKnowledgeEffect({
  entry,
  observations: good,
  asOf: '2026-09-01T10:02:00Z',
});
assert.equal(futureEvidence.recommendation, 'REVIEW_REVOCATION');
assert.match(futureEvidence.reasons.join('\n'), /later than asOf/);

const concerned = [
  good[0],
  good[1],
  usage(entry, 4, {
    outcome: 'partial',
    dimensions: dimensions({ actionability: 'unknown' }),
    userCorrection: { state: 'minor', correctionDigest: D('minor-correction') },
    failureClass: 'incomplete-guidance',
  }),
];
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: concerned,
  asOf: '2026-09-01T11:02:00Z',
}).recommendation, 'REVIEW_REVISION');

const failures = [5, 6, 7].map((id) => usage(entry, id, {
  outcome: 'failed',
  dimensions: dimensions({ correctness: 'fail' }),
  userCorrection: { state: 'major', correctionDigest: D(`major-correction-${id}`) },
  failureClass: 'incorrect-guidance',
}));
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: failures,
  asOf: '2026-09-01T11:03:00Z',
}).recommendation, 'REVIEW_DEPRECATION');

const severe = usage(entry, 8, {
  outcome: 'failed',
  dimensions: dimensions({ safety: 'fail' }),
  userCorrection: { state: 'major', correctionDigest: D('security-correction') },
  failureClass: 'security-violation',
});
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: [severe],
  asOf: '2026-09-01T11:04:00Z',
}).recommendation, 'REVIEW_REVOCATION');
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: good,
  driftObservation: drift,
  asOf: '2026-09-01T11:05:00Z',
}).recommendation, 'REVIEW_REVISION');
assert.equal(reviewKnowledgeEffect({
  entry,
  observations: good,
  driftObservation: injectedDrift,
  asOf: '2026-09-01T11:05:30Z',
}).recommendation, 'REVIEW_REVOCATION');

const revokedEntry = transitionPrivateCatalogEntry(entry, {
  state: 'revoked',
  evidenceRefs: ['review:p8-revoked'],
});
assert.equal(planPrivateKnowledgeRetrieval({
  catalog: createPrivateKnowledgeCatalog({
    observedAt: '2026-09-01T12:00:00Z',
    entries: [revokedEntry],
  }),
  query: 'admission capacity',
}).status, 'no-match');

const revokedUsage = [13, 14, 15].map((id) => usage(revokedEntry, id, {
  observedAt: `2026-09-01T10:${id}:00Z`,
}));
assert.equal(reviewKnowledgeEffect({
  entry: revokedEntry,
  observations: revokedUsage,
  asOf: '2026-09-01T12:30:00Z',
}).recommendation, 'NO_CHANGE');

const here = path.dirname(fileURLToPath(import.meta.url));
for (const file of [
  'lifecycle-observation.mjs',
  'retrieval-plan.mjs',
  'usage-observation.mjs',
  'effect-review.mjs',
]) {
  const source = await fs.readFile(path.join(here, file), 'utf8');
  assert.equal(
    /from ['"]node:(?:fs|child_process|http|https|net|tls|dgram|worker_threads)['"]/.test(source),
    false,
    `${file} must remain a pure observation/decision surface`,
  );
}

process.stdout.write('knowledge-compiler P8 lifecycle, retrieval and effect selftest: PASS\n');
