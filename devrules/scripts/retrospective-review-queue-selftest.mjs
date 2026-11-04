#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  normalizeRetrospectiveReviewPolicy,
  observeRetrospectiveConversation,
  recordRetrospectiveReviewPass,
  retrospectiveLedgerSummary,
  retrospectiveReviewQueues,
} from './devrules-lib/retrospective-ledger.mjs';
import { retrospectiveReviewQueue } from './devrules-lib/retrospective-command.mjs';
import { renderRetrospectiveCommandResult } from './devrules-lib/retrospective-command-result.mjs';
import {
  emptyRetrospectiveState,
  retrospectivePaths,
  writePrivateJson,
} from './devrules-lib/retrospective-storage.mjs';

const OPAQUE = Object.freeze({
  unitRef: `unit-${'1'.repeat(16)}`,
  projectRef: `portfolio-project-${'2'.repeat(16)}`,
  portfolioProjectId: 'project-fixture',
  conversationDeviceId: 'device-fixture',
});
const RAW_SESSION_ID = 'raw-private-session-id';

function session(completionState, observedAt) {
  return {
    sourceId: 'codex',
    sessionId: RAW_SESSION_ID,
    projectRef: OPAQUE.projectRef,
    portfolioProjectId: OPAQUE.portfolioProjectId,
    conversationDeviceId: OPAQUE.conversationDeviceId,
    completion: {
      state: completionState,
      reason: completionState === 'terminal'
        ? 'archived-store'
        : 'active-store-no-terminal-marker',
      finality: completionState === 'terminal' ? 'archive-confirmed' : 'observing',
      observedAt,
    },
  };
}

function observe(previous, completionState, observedAt, fingerprint = 'sha256:fixture') {
  return observeRetrospectiveConversation(previous, {
    unitRef: OPAQUE.unitRef,
    session: session(completionState, observedAt),
    contentFingerprint: fingerprint,
    observedAt,
    pipelineSchemaVersion: 10,
  });
}

function review(entry, perspectiveId, reviewedAt, novelty, findingRefs = []) {
  return recordRetrospectiveReviewPass(entry, {
    perspectiveId,
    reviewedAt,
    novelty,
    findingRefs,
    pipelineSchemaVersion: 10,
  });
}

function activeEpoch(entry) {
  return entry.epochs.find((epoch) => epoch.epochId === entry.activeEpochId);
}

async function main() {
  const observing = observe(null, 'ongoing', '2026-08-01T09:00:00.000Z');
  assert.equal(observing.queueState, 'observing');
  assert.equal(retrospectiveReviewQueues({ fixture: observing }, {
    now: '2026-08-01T09:00:00.000Z',
  }).summary.observingCount, 1);

  const provisionalSession = session('terminal', '2026-08-01T10:00:00.000Z');
  provisionalSession.completion = { state: 'terminal', reason: 'explicit-terminal-marker', finality: 'provisional', observedAt: '2026-08-01T10:00:00.000Z' };
  const provisional = observeRetrospectiveConversation(null, {
    unitRef: 'unit-provisional', session: provisionalSession,
    contentFingerprint: 'sha256:provisional', observedAt: '2026-08-01T10:00:00.000Z', pipelineSchemaVersion: 10,
  });
  assert.equal(provisional.queueState, 'provisional');
  assert.throws(() => review(provisional, 'not-formal', '2026-08-01T11:00:00.000Z', 'no-new-gap'), /terminal conversation epoch/);
  const legacyCodexProvisional = observeRetrospectiveConversation(null, {
    unitRef: 'unit-legacy-codex',
    session: {
      ...session('terminal', '2026-08-01T10:00:00.000Z'),
      completion: { state: 'terminal', reason: 'explicit-terminal-marker', observedAt: '2026-08-01T10:00:00.000Z' },
    },
    contentFingerprint: 'sha256:legacy-codex', observedAt: '2026-08-01T10:00:00.000Z', pipelineSchemaVersion: 10,
  });
  assert.equal(legacyCodexProvisional.completion.finality, 'provisional');
  assert.equal(legacyCodexProvisional.queueState, 'provisional');
  const forgedCodexFinality = observeRetrospectiveConversation(null, {
    unitRef: 'unit-forged-codex',
    session: {
      ...session('terminal', '2026-08-01T10:00:00.000Z'),
      completion: { state: 'terminal', reason: 'explicit-terminal-marker', finality: 'archive-confirmed', observedAt: '2026-08-01T10:00:00.000Z' },
    },
    contentFingerprint: 'sha256:forged-codex', observedAt: '2026-08-01T10:00:00.000Z', pipelineSchemaVersion: 10,
  });
  assert.equal(forgedCodexFinality.completion.finality, 'provisional',
    'Codex formal finality must derive from archive provenance, not a caller-provided label');
  const legacyExternalFinal = observeRetrospectiveConversation(null, {
    unitRef: 'unit-legacy-external',
    session: {
      ...session('terminal', '2026-08-01T10:00:00.000Z'), sourceId: 'opencode', sessionId: 'external-session',
      completion: { state: 'terminal', reason: 'explicit-terminal-marker', observedAt: '2026-08-01T10:00:00.000Z' },
    },
    contentFingerprint: 'sha256:legacy-external', observedAt: '2026-08-01T10:00:00.000Z', pipelineSchemaVersion: 10,
  });
  assert.equal(legacyExternalFinal.completion.finality, 'explicit-terminal');
  assert.equal(legacyExternalFinal.queueState, 'initial');

  const initial = observe(observing, 'terminal', '2026-08-02T09:00:00.000Z');
  assert.equal(initial.queueState, 'initial');
  assert.equal(retrospectiveReviewQueues({ fixture: initial }, {
    now: '2026-08-02T09:00:00.000Z',
  }).summary.initialCount, 1);
  const duplicateInitial = observeRetrospectiveConversation(null, {
    unitRef: `unit-${'9'.repeat(16)}`,
    session: session('terminal', '2026-08-02T09:00:00.000Z'),
    contentFingerprint: 'sha256:fixture',
    observedAt: '2026-08-02T09:00:00.000Z',
    pipelineSchemaVersion: 10,
  });
  const deduplicatedQueue = retrospectiveReviewQueues({ initial, duplicateInitial }, {
    now: '2026-08-02T09:00:00.000Z',
  });
  assert.equal(deduplicatedQueue.summary.initialCount, 1);
  assert.equal(deduplicatedQueue.work[0].replicaCount, 2);

  const firstNoGap = review(
    initial,
    'automation-coverage-pass-1',
    '2026-08-02T10:00:00.000Z',
    'no-new-gap',
  );
  assert.equal(firstNoGap.queueState, 'cooldown');
  assert.equal(firstNoGap.nextReviewAt, '2026-08-12T10:00:00.000Z');
  assert.throws(
    () => review(firstNoGap, 'automation-coverage-pass-2', '2026-08-11T10:00:00.000Z', 'no-new-gap'),
    /not due until 2026-08-12T10:00:00.000Z/,
  );
  const revisitQueue = retrospectiveReviewQueues({ fixture: firstNoGap }, {
    now: '2026-08-12T10:00:00.000Z',
  });
  assert.equal(revisitQueue.summary.revisitCount, 1);
  assert.equal(revisitQueue.work.length, 1);
  assert.throws(
    () => review(firstNoGap, 'automation-coverage-pass-1', '2026-08-12T10:00:00.000Z', 'no-new-gap'),
    /fresh perspectiveId/,
  );
  const saturatedAtTwo = review(
    firstNoGap,
    'fresh-angle-pass-2',
    '2026-08-12T10:00:00.000Z',
    'no-new-gap',
  );
  assert.equal(saturatedAtTwo.queueState, 'saturated');
  assert.equal(saturatedAtTwo.activeReviewPassCount, 2);
  assert.equal(activeEpoch(saturatedAtTwo).saturationReason, 'consecutive-no-new-gap');
  assert.throws(
    () => review(saturatedAtTwo, 'unused-pass-3', '2026-08-22T10:00:00.000Z', 'no-new-gap'),
    /already saturated/,
  );

  const threePassInitial = observe(null, 'terminal', '2026-08-03T09:00:00.000Z', 'sha256:three-pass');
  const threePassFirst = review(
    threePassInitial,
    'workflow-gap-pass-1',
    '2026-08-03T10:00:00.000Z',
    'new-gap',
    ['finding-one'],
  );
  const threePassSecond = review(
    threePassFirst,
    'workflow-effect-pass-2',
    '2026-08-13T10:00:00.000Z',
    'reinforcement',
  );
  assert.equal(threePassSecond.queueState, 'cooldown');
  assert.equal(threePassSecond.activeReviewPassCount, 2);
  const saturatedAtThree = review(
    threePassSecond,
    'regression-angle-pass-3',
    '2026-08-23T10:00:00.000Z',
    'no-new-gap',
  );
  assert.equal(saturatedAtThree.queueState, 'saturated');
  assert.equal(saturatedAtThree.activeReviewPassCount, 3);
  assert.equal(activeEpoch(saturatedAtThree).saturationReason, 'maximum-review-passes');

  const reopened = observe(
    saturatedAtThree,
    'ongoing',
    '2026-08-24T09:00:00.000Z',
    'sha256:three-pass',
  );
  assert.equal(reopened.queueState, 'observing');
  assert.equal(reopened.activeEpochId, '');
  assert.equal(reopened.epochs[0].state, 'reopened');
  const reterminal = observe(
    reopened,
    'terminal',
    '2026-08-25T09:00:00.000Z',
    'sha256:three-pass',
  );
  assert.equal(reterminal.queueState, 'initial');
  assert.equal(reterminal.epochs.length, 2);
  assert.equal(reterminal.activeReviewPassCount, 0);
  assert.equal(reterminal.lifetimeReviewPassCount, 3);

  const legacy = structuredClone(threePassFirst);
  legacy.schemaVersion = 1;
  delete legacy.queueState;
  delete legacy.nextReviewAt;
  delete legacy.epochs[0].nextReviewAt;
  delete legacy.epochs[0].saturatedAt;
  delete legacy.epochs[0].saturationReason;
  delete legacy.epochs[0].reviewPasses[0].novelty;
  const migrated = recordRetrospectiveReviewPass(legacy, {
    perspectiveId: 'migration-pass-2',
    reviewedAt: '2026-08-13T10:00:00.000Z',
    novelty: 'no-new-gap',
    pipelineSchemaVersion: 10,
  });
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(migrated.activeReviewPassCount, 2);
  assert.equal(migrated.lifetimeReviewPassCount, 2);
  assert.equal(activeEpoch(migrated).reviewPasses[0].novelty, 'new-gap');

  const schemaTwo = structuredClone(threePassFirst);
  schemaTwo.schemaVersion = 2;
  delete schemaTwo.completion.finality;
  const observedSchemaTwo = observeRetrospectiveConversation(schemaTwo, {
    unitRef: OPAQUE.unitRef,
    session: session('terminal', '2026-08-04T10:00:00.000Z'),
    contentFingerprint: 'sha256:three-pass',
    observedAt: '2026-08-04T10:00:00.000Z',
    pipelineSchemaVersion: 10,
  });
  assert.equal(observedSchemaTwo.schemaVersion, 3);
  assert.equal(observedSchemaTwo.lifetimeReviewPassCount, 1,
    'schema-two observations must preserve prior formal review history');

  assert.throws(
    () => normalizeRetrospectiveReviewPolicy({ revisitAfterDays: 6 }),
    /7-14 day window/,
  );
  assert.throws(
    () => normalizeRetrospectiveReviewPolicy({ revisitAfterDays: 15 }),
    /7-14 day window/,
  );
  assert.throws(
    () => normalizeRetrospectiveReviewPolicy({ maxReviewPasses: 4 }),
    /cannot exceed 3/,
  );

  const summary = retrospectiveLedgerSummary({ saturatedAtTwo }, {
    now: '2026-08-12T10:00:00.000Z',
  });
  assert.equal(summary.saturatedCount, 1);
  assert.equal(summary.conversationUnitCount, 1);
  assert.equal(summary.ledgerUnitCount, 1);

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-review-queue-'));
  try {
    const paths = retrospectivePaths({
      homeDir: path.join(tempRoot, 'home'),
      dataRoot: path.join(tempRoot, 'data'),
      configRoot: path.join(tempRoot, 'config'),
    });
    await writePrivateJson(paths.statePath, {
      ...emptyRetrospectiveState(),
      conversationLedger: { fixture: firstNoGap },
    });
    const commandResult = await retrospectiveReviewQueue({
      homeDir: paths.homeDir,
      dataRoot: paths.dataRoot,
      configRoot: paths.configRoot,
      now: '2026-08-12T10:00:00.000Z',
    });
    assert.equal(commandResult.command, 'review-queue');
    assert.equal(commandResult.status, 'pass');
    assert.equal(commandResult.work.length, 1);
    const serialized = JSON.stringify(commandResult);
    assert.doesNotMatch(serialized, new RegExp(RAW_SESSION_ID));
    assert.doesNotMatch(serialized, /\/Users\/|[A-Za-z]:\\Users\\/);
    assert.doesNotMatch(serialized, /transcript|excerpt|messageText|evidenceText/);
    assert.match(renderRetrospectiveCommandResult(commandResult), /Work: 1; initial: 0; revisit: 1/);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }

  process.stdout.write('retrospective review queue selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`retrospective review queue selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
