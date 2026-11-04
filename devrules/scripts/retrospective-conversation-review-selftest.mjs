#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildConversationReviewRecord } from './devrules-lib/retrospective-conversation-review-contract.mjs';
import { runRetrospectiveCommand } from './devrules-lib/retrospective-command.mjs';
import { retrospectiveReflectionProgress } from './devrules-lib/retrospective-ledger.mjs';
import {
  pruneRetrospectiveDerived,
  retrospectivePaths,
  emptyRetrospectiveState,
  writePrivateJson,
} from './devrules-lib/retrospective-storage.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-conversation-review-'));
const dataRoot = path.join(temporary, 'private-data');
const configRoot = path.join(temporary, 'private-config');
const inputPath = path.join(temporary, 'input.json');
const templatePath = path.join(root, 'templates', 'devrules', 'conversation-review-input.template.json');
const fixture = JSON.parse(await fs.readFile(templatePath, 'utf8'));
assert.ok(buildConversationReviewRecord(fixture).processing, 'the default template must bind semantic progress');
// Preserve explicit coverage of pre-ledger report compatibility.
delete fixture.processing;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function mode(stat) {
  return stat.mode & 0o777;
}

async function writeInput(value) {
  await fs.writeFile(inputPath, `${JSON.stringify(value, null, 2)}\n`);
}

try {
  const normalized = buildConversationReviewRecord(fixture);
  assert.equal(normalized.recordType, 'devrules-conversation-review-report');
  assert.equal(normalized.coverage.status, 'complete');
  assert.equal(normalized.findings.length, 3);
  assert.match(normalized.reviewId, /^conversation-review-[a-f0-9]{20}$/);
  await writeInput(fixture);

  const dryRun = await runRetrospectiveCommand('conversation-review', {
    input: inputPath,
    dataRoot,
    configRoot,
  });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.applied, false);
  assert.equal(dryRun.actions.every((entry) => entry.action === 'write'), true);
  await assert.rejects(fs.access(dataRoot), /ENOENT/);

  const applied = await runRetrospectiveCommand('conversation-review', {
    input: inputPath,
    dataRoot,
    configRoot,
    apply: true,
  });
  assert.equal(applied.status, 'pass');
  assert.equal(applied.applied, true);
  if (process.platform !== 'win32') {
    assert.equal(mode(await fs.stat(dataRoot)), 0o700);
    assert.equal(mode(await fs.stat(path.dirname(applied.reportPath))), 0o700);
    assert.equal(mode(await fs.stat(applied.reportPath)), 0o600);
    assert.equal(mode(await fs.stat(applied.jsonPath)), 0o600);
  }
  const report = await fs.readFile(applied.reportPath, 'utf8');
  assert.match(report, /定向长对话复盘/);
  assert.match(report, /以下计数仅用于诊断/);
  assert.match(report, /发现与现有责任主体核对/);
  assert.doesNotMatch(report, /\/Users\//);

  const repeated = await runRetrospectiveCommand('conversation-review', {
    input: inputPath,
    dataRoot,
    configRoot,
    apply: true,
  });
  assert.equal(repeated.status, 'current');
  assert.equal(repeated.applied, false);
  assert.equal(repeated.reviewId, applied.reviewId);
  assert.equal(repeated.actions.every((entry) => entry.action === 'current'), true);

  const generatedAtOnly = clone(fixture);
  generatedAtOnly.generatedAt = '2026-08-02T01:00:00.000Z';
  await writeInput(generatedAtOnly);
  const semanticallyRepeated = await runRetrospectiveCommand('conversation-review', {
    input: inputPath,
    dataRoot,
    configRoot,
    apply: true,
  });
  assert.equal(semanticallyRepeated.status, 'current');
  assert.equal(semanticallyRepeated.applied, false);
  assert.equal(semanticallyRepeated.reviewId, applied.reviewId);

  const paths = retrospectivePaths({ dataRoot, configRoot });
  const expiredPath = path.join(paths.conversationReviewsDir, 'expired-review.json');
  await fs.writeFile(expiredPath, '{}\n', { mode: 0o600 });
  const expiredAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  await fs.utimes(expiredPath, expiredAt, expiredAt);
  const removed = await pruneRetrospectiveDerived(paths, { retentionDays: 1 });
  assert.deepEqual(removed, [expiredPath]);
  await assert.rejects(fs.access(expiredPath), /ENOENT/);
  await fs.access(applied.reportPath);
  await fs.access(applied.jsonPath);

  const incomplete = clone(fixture);
  incomplete.coverage.reviewedTurns -= 1;
  assert.throws(() => buildConversationReviewRecord(incomplete), /complete coverage requires/);

  const inconsistentMetrics = clone(fixture);
  inconsistentMetrics.metrics.taskTurns += 1;
  assert.throws(() => buildConversationReviewRecord(inconsistentMetrics), /must match coverage counts/);

  const tooManyImprovements = clone(fixture);
  while (tooManyImprovements.improvements.length < 6) {
    const duplicate = clone(tooManyImprovements.improvements[0]);
    duplicate.improvementId = `improvement-extra-${tooManyImprovements.improvements.length}`;
    tooManyImprovements.improvements.push(duplicate);
  }
  assert.throws(() => buildConversationReviewRecord(tooManyImprovements), /at most 5 integrated actions/);

  const unmapped = clone(fixture);
  unmapped.steeringTimeline[0].mappedFindingIds = [];
  assert.throws(() => buildConversationReviewRecord(unmapped), /user-intervention counts must match/);

  const probableRootCause = clone(fixture);
  probableRootCause.findings[0].causalStatus = 'probable';
  assert.throws(() => buildConversationReviewRecord(probableRootCause), /rootCause requires causalStatus=confirmed/);

  const unknownEvidence = clone(fixture);
  unknownEvidence.findings[0].evidenceRefs = ['event-missing'];
  assert.throws(() => buildConversationReviewRecord(unknownEvidence), /unknown evidence/);

  const duplicateOwner = clone(fixture);
  duplicateOwner.findings[0].existingOwnerAudit.canonicalOwner = 'workflows/error-continue.md';
  assert.throws(() => buildConversationReviewRecord(duplicateOwner), /must be one of inspectedOwners/);

  const unprovenNewOwner = clone(fixture);
  unprovenNewOwner.findings[0].existingOwnerAudit.disposition = 'new-owner';
  assert.throws(() => buildConversationReviewRecord(unprovenNewOwner), /independentContract must be an object/);

  const privatePath = clone(fixture);
  privatePath.findings[0].summary = 'Observed in /Users/example/private-project during review.';
  await writeInput(privatePath);
  await assert.rejects(
    runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot }),
    /private artifact boundary: absolute-posix-path/,
  );

  // Behavior contract: scan passes cannot certify semantic reflection; a bound
  // review persists exact ranges, survives append, and replays after interruption.
  const bound = clone(fixture);
  const fingerprint = `sha256:${'a'.repeat(64)}`;
  bound.processing = {
    unitRef: 'unit-fixture', sourceFingerprint: fingerprint, sourceRecordCount: 10,
    eventCount: 5, coordinateSystem: 'adapter-event-v1', evidenceScope: 'all adapter text events',
    status: 'complete', readRanges: [{ start: 1, end: 5 }], reflectedRanges: [{ start: 1, end: 5 }],
    reason: 'First semantic review; earlier passes are deterministic signal analysis only.',
    experienceLinks: bound.findings.map((f) => ({ findingId: f.findingId, candidateId: 'candidate-existing',
      implementationStatus: 'proposal-only', effectiveness: 'not-established' })),
  };
  const state = emptyRetrospectiveState();
  state.candidates = [{ candidateId: 'candidate-existing' }];
  state.units['unit-fixture'] = { fingerprint };
  state.sessions['unit-fixture'] = { recordCount: 10, eventCount: 5 };
  state.conversationLedger['unit-fixture'] = {
    schemaVersion: 3,
    unitRef: 'unit-fixture', conversationRef: bound.source.conversationRef,
    sourceId: 'codex', sourcePresent: true, lastContentFingerprint: fingerprint,
    completion: { state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed' },
    lifetimeReviewPassCount: 3, state: 'saturated', epochs: [{ historical: 'preserved' }],
  };
  assert.equal(retrospectiveReflectionProgress(state).counts.unreflected, 1);
  const statePath = retrospectivePaths({ dataRoot, configRoot }).statePath;
  const noCandidate = clone(bound);
  noCandidate.processing.experienceLinks = [];
  noCandidate.processing.unlinkedFindings = noCandidate.findings.map((finding) => ({
    findingId: finding.findingId,
    reason: 'The complete source has no matching existing candidate and requires no shared change.',
  }));
  for (const finding of noCandidate.findings) Object.assign(finding.existingOwnerAudit, { coverage: 'complete', disposition: 'no-change' });
  for (const improvement of noCandidate.improvements) improvement.action = 'no-change';
  assert.equal(buildConversationReviewRecord(noCandidate).processing.unlinkedFindings.length, 3);
  // no-change is only valid when the existing owner's coverage is complete.
  const partialNoChange = clone(noCandidate);
  partialNoChange.findings[0].existingOwnerAudit.coverage = 'partial';
  assert.throws(() => buildConversationReviewRecord(partialNoChange), /no-change requires complete owner coverage/);
  const missingDisposition = clone(noCandidate);
  missingDisposition.processing.unlinkedFindings.pop();
  assert.throws(() => buildConversationReviewRecord(missingDisposition), /each finding must have/);
  const disguisedProposal = clone(noCandidate);
  disguisedProposal.improvements[0].action = 'strengthen';
  assert.throws(() => buildConversationReviewRecord(disguisedProposal), /requires no-change owner and improvement/);
  const duplicateDisposition = clone(noCandidate);
  duplicateDisposition.processing.unlinkedFindings.push(clone(duplicateDisposition.processing.unlinkedFindings[0]));
  assert.throws(() => buildConversationReviewRecord(duplicateDisposition), /must not contain duplicates/);
  const noCandidateState = clone(state);
  noCandidateState.candidates = [];
  await writePrivateJson(statePath, noCandidateState);
  await writeInput(noCandidate);
  const noCandidateDryRun = await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot });
  assert.equal(noCandidateDryRun.status, 'dry-run');
  assert.equal(noCandidateDryRun.progressLinked, true);
  assert.equal(retrospectiveReflectionProgress(JSON.parse(await fs.readFile(statePath))).counts.unreflected, 1);
  const noCandidateApplied = await runRetrospectiveCommand('conversation-review', {
    input: inputPath, dataRoot, configRoot, apply: true,
  });
  assert.equal(noCandidateApplied.status, 'pass');
  assert.equal(retrospectiveReflectionProgress(JSON.parse(await fs.readFile(statePath))).counts.complete, 1);
  // A fully inspected archived task may contain only host context and an
  // interruption. It must close as no-change without inventing a finding.
  const emptyReview = clone(bound);
  emptyReview.findings = [];
  emptyReview.improvements = [];
  emptyReview.steeringTimeline = [
    { sequence: 1, eventRef: 'event-001', kind: 'boundary-transition',
      summary: 'Host context arrived without a human task request.',
      effect: 'No development outcome can be inferred.', mappedFindingIds: [] },
    { sequence: 2, eventRef: 'event-005', kind: 'boundary-transition',
      summary: 'The task ended with an interruption notice.',
      effect: 'There is no result or correction to absorb.', mappedFindingIds: [] },
  ];
  emptyReview.goalRevisions = [{ revisionId: 'goal-no-request', sequence: 1,
    status: 'abandoned', summary: 'No human objective was retained.',
    reason: 'Only host context and interruption were observed.',
    evidenceRefs: ['event-001', 'event-005'] }];
  emptyReview.coverage.userInterventionCount = 0;
  emptyReview.coverage.mappedUserInterventionCount = 0;
  emptyReview.metrics.userInterventions = 0;
  emptyReview.processing.experienceLinks = [];
  emptyReview.processing.reason = 'Full ordered source contains no user task or agent result.';
  assert.equal(buildConversationReviewRecord(emptyReview).findings.length, 0);
  const falseNoChange = clone(emptyReview);
  falseNoChange.steeringTimeline[0].kind = 'user-direction';
  falseNoChange.coverage.userInterventionCount = 1;
  falseNoChange.metrics.userInterventions = 1;
  assert.throws(() => buildConversationReviewRecord(falseNoChange), /complete coverage requires/);
  await writePrivateJson(statePath, state);
  await writeInput(emptyReview);
  const emptyDryRun = await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot });
  assert.equal(emptyDryRun.status, 'dry-run');
  assert.equal(emptyDryRun.findingCount, 0);
  const emptyApplied = await runRetrospectiveCommand('conversation-review', {
    input: inputPath, dataRoot, configRoot, apply: true,
  });
  assert.equal(emptyApplied.status, 'pass');
  assert.equal(emptyApplied.processing, 'complete');
  assert.equal(retrospectiveReflectionProgress(JSON.parse(await fs.readFile(statePath))).counts.complete, 1);
  await writePrivateJson(statePath, state);
  const provisionalOnlyState = clone(state);
  provisionalOnlyState.conversationLedger['unit-fixture'].completion = {
    state: 'terminal', reason: 'explicit-terminal-marker', finality: 'provisional',
  };
  await writePrivateJson(statePath, provisionalOnlyState);
  await writeInput(bound);
  await assert.rejects(
    runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true }),
    /cannot close formal reflection before conversation finality/,
  );
  await writePrivateJson(statePath, state);
  await writeInput(bound);
  const before = await fs.readFile(statePath, 'utf8');
  await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot });
  assert.equal(await fs.readFile(statePath, 'utf8'), before, 'dry run must not update ranges');
  const linked = await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true });
  let linkedState = JSON.parse(await fs.readFile(statePath));
  assert.equal(retrospectiveReflectionProgress(linkedState).counts.complete, 1);
  assert.equal(linkedState.conversationLedger['unit-fixture'].lifetimeReviewPassCount, 3);
  assert.deepEqual(linkedState.conversationLedger['unit-fixture'].epochs, [{ historical: 'preserved' }]);
  const linkedBytes = await fs.readFile(statePath, 'utf8');
  assert.equal((await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true })).status, 'current');
  assert.equal(await fs.readFile(statePath, 'utf8'), linkedBytes);
  // Simulate interruption between evidence write and ledger update.
  await writePrivateJson(statePath, state);
  await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true });
  linkedState = JSON.parse(await fs.readFile(statePath));
  assert.equal(linkedState.conversationLedger['unit-fixture'].reflectionHistory.length, 1);
  const fullStatus = await runRetrospectiveCommand('review-queue', { dataRoot, configRoot });
  const summaryStatus = await runRetrospectiveCommand('review-queue', { dataRoot, configRoot, summary: true });
  assert.deepEqual(summaryStatus.reflection.counts, fullStatus.reflection.counts);
  assert.equal(summaryStatus.reflection.items.length, 0);
  assert.equal(summaryStatus.reflection.pagination.total, 1);
  const page = await runRetrospectiveCommand('review-queue', { dataRoot, configRoot, 'reflection-limit': '1' });
  assert.deepEqual(page.reflection.items, fullStatus.reflection.items);
  assert.equal(page.reflection.pagination.nextOffset, null);
  const end = await runRetrospectiveCommand('review-queue', { dataRoot, configRoot, 'reflection-limit': '1', 'reflection-offset': '1' });
  assert.deepEqual(end.reflection.items, []);
  for (const invalid of ['-1', '1.5', '1001', true]) {
    await assert.rejects(runRetrospectiveCommand('review-queue', { dataRoot, configRoot, 'reflection-limit': invalid }), /reflection-limit must be an integer/);
  }
  linkedState.units['unit-fixture'].fingerprint = `sha256:${'b'.repeat(64)}`;
  linkedState.conversationLedger['unit-fixture'].lastContentFingerprint = `sha256:${'b'.repeat(64)}`;
  await writePrivateJson(statePath, linkedState);
  assert.equal(retrospectiveReflectionProgress(linkedState).counts.changed, 1);
  assert.equal(linkedState.conversationLedger['unit-fixture'].reflectionHistory[0].reviewId, linked.reviewId);
  const stale = clone(bound); stale.processing.reason = 'A fresh explicit review reason for the old version.';
  await writeInput(stale);
  await assert.rejects(runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true }), /source version changed/);
  const invalidRange = clone(bound); invalidRange.processing.readRanges = [{ start: 1, end: 4 }];
  const summaryCounts = clone(bound);
  summaryCounts.coverage.status = 'partial'; summaryCounts.coverage.scope = 'bounded-selection';
  summaryCounts.coverage.totalTurns = 2; summaryCounts.coverage.reviewedTurns = 2;
  summaryCounts.metrics.taskTurns = 2; summaryCounts.processing.status = 'partial';
  assert.throws(() => buildConversationReviewRecord(summaryCounts), /totalTurns to equal processing.eventCount/);
  assert.throws(() => buildConversationReviewRecord(invalidRange), /contained in a read range/);
  const falseCompletion = clone(bound); falseCompletion.processing.reflectedRanges = [{ start: 1, end: 4 }];
  assert.throws(() => buildConversationReviewRecord(falseCompletion), /complete processing requires/);
  const unknownExperience = clone(bound);
  unknownExperience.processing.sourceFingerprint = `sha256:${'b'.repeat(64)}`;
  unknownExperience.processing.experienceLinks[0].candidateId = 'candidate-not-registered';
  await writeInput(unknownExperience);
  await assert.rejects(runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true }), /reuse existing experience/);
  const piState = clone(state);
  piState.units['unit-fixture'].pipelineSchemaVersion = 15;
  piState.conversationLedger['unit-fixture'].sourceId = 'pi-agent';
  piState.conversationLedger['unit-fixture'].lastPipelineSchemaVersion = 15;
  piState.conversationLedger['unit-fixture'].reflectionHistory = [{ reviewId: linked.reviewId, reviewedAt: bound.generatedAt, ...bound.processing }];
  assert.equal(retrospectiveReflectionProgress(piState).items[0].reason, 'source-representation-changed');
  assert.deepEqual(retrospectiveReflectionProgress(piState).items[0].reflectedRanges, []);
  await writePrivateJson(statePath, piState);
  const piReview = clone(bound); piReview.processing.reason = 'Reconcile recovered Pi tool actions against the new representation.';
  piReview.generatedAt = '2026-08-03T00:00:00Z';
  await writeInput(piReview);
  await assert.rejects(runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true }), /source representation changed/);
  piReview.processing.pipelineSchemaVersion = 15;
  await writeInput(piReview);
  await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true });
  const rereviewed = JSON.parse(await fs.readFile(statePath));
  assert.equal(rereviewed.conversationLedger['unit-fixture'].reflectionHistory.length, 2);
  assert.equal(retrospectiveReflectionProgress(rereviewed).items[0].status, 'complete');
  const normalizedState = clone(state);
  normalizedState.units['unit-fixture'].pipelineSchemaVersion = 16;
  normalizedState.conversationLedger['unit-fixture'].lastPipelineSchemaVersion = 16;
  normalizedState.conversationLedger['unit-fixture'].reflectionHistory = [{ reviewId: linked.reviewId, reviewedAt: bound.generatedAt, ...bound.processing }];
  assert.equal(retrospectiveReflectionProgress(normalizedState).items[0].reason, 'source-representation-changed');
  await writePrivateJson(statePath, normalizedState);
  const stateBefore = await fs.readFile(statePath, 'utf8');
  const normalizedReview = clone(bound);
  normalizedReview.processing.reason = 'Review timestamp normalization against the corrected representation.';
  normalizedReview.generatedAt = '2026-08-04T00:00:00Z';
  for (const version of [undefined, 15]) {
    if (version === undefined) delete normalizedReview.processing.pipelineSchemaVersion;
    else normalizedReview.processing.pipelineSchemaVersion = version;
    await writeInput(normalizedReview);
    await assert.rejects(runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true }), /source representation changed/);
    assert.equal(await fs.readFile(statePath, 'utf8'), stateBefore);
  }
  normalizedReview.processing.pipelineSchemaVersion = 16;
  await writeInput(normalizedReview);
  await runRetrospectiveCommand('conversation-review', { input: inputPath, dataRoot, configRoot, apply: true });
  const normalizedFinal = JSON.parse(await fs.readFile(statePath));
  assert.equal(retrospectiveReflectionProgress(normalizedFinal).items[0].status, 'complete');

  console.log('retrospective conversation review selftest passed');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
