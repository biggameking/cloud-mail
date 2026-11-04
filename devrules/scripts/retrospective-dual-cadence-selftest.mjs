#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildRetrospectiveAgentSpec } from './devrules-lib/retrospective-agent.mjs';
import { retrospectiveSemanticPendingCount } from './devrules-lib/retrospective-semantic-counts.mjs';
import { executeRetrospectiveScheduledTick } from './devrules-lib/retrospective-scheduled-tick.mjs';
import { runScheduledRetrospectiveTick } from './devrules-lib/retrospective-command.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-cadence-'));
try {
  assert.equal(retrospectiveSemanticPendingCount({ complete: 3, observing: 9, 'source-absent': 2 }), 0);
  assert.equal(retrospectiveSemanticPendingCount({ unreflected: 4, partial: 1, provisional: 2, observing: 9 }), 7);
  const spec = buildRetrospectiveAgentSpec({
    platform: 'darwin',
    homeDir: root,
    dataRoot: path.join(root, 'data'),
    configRoot: path.join(root, 'config'),
    launcherPath: path.join(root, 'bin', 'devrules'),
    nodePath: process.execPath,
    dailySchedule: '03:30',
    weeklySchedule: '09:00',
    weekday: 1,
  });
  assert.match(spec.plistContent, /<array>/u);
  assert.match(spec.plistContent, /<key>Hour<\/key><integer>3<\/integer>/u);
  assert.match(spec.plistContent, /<key>Hour<\/key><integer>9<\/integer>/u);
  assert.match(spec.wrapperContent, /scheduled-tick/u);
  assert.match(spec.wrapperContent, /--daily-schedule '03:30'/u);
  assert.match(spec.wrapperContent, /--weekly-schedule '09:00'/u);
  assert.equal(spec.policy.executionScope, 'deterministic-scan-and-analysis-only');
  assert.equal(spec.policy.semanticReviewOwner, 'model-capable-agent');
  assert.equal(spec.policy.schemaVersion, 3);

  const tick = await runScheduledRetrospectiveTick({
    homeDir: root,
    dataRoot: path.join(root, 'data'),
    configRoot: path.join(root, 'config'),
    sourceDescriptors: [],
    now: '2026-09-07T03:30:00.000Z',
    weekday: 1,
    weeklySchedule: '09:00',
    apply: false,
  });
  assert.equal(tick.status, 'dry-run');
  assert.equal(tick.metadata.analysisMode, 'metadata-only-no-model');
  assert.equal(tick.metadata.sources.length, 0);
  assert.equal(tick.actions[0].action, 'write-metadata-only');
  assert.equal(tick.actions.at(-1).action, 'refresh-semantic-review-request-for-model-agent');

  const handoffRoot = path.join(root, 'handoff');
  const handoff = await executeRetrospectiveScheduledTick({
    now: new Date('2026-09-07T09:00:00.000Z'), apply: true, weekday: 1, weeklySchedule: '09:00',
  }, {
    paths: { dataRoot: handoffRoot, semanticRequestsDir: path.join(handoffRoot, 'semantic-review-requests') },
    state: {}, sourceResult: { sources: [] }, templateRoot: root,
    runWeekly: async () => ({
      status: 'pass', outcomeMetrics: {}, semanticReflection: {
        executionOwner: 'model-capable-agent', deterministicRunCanComplete: false,
        counts: { unreflected: 12, partial: 2, complete: 3 }, completeCount: 3, pendingCount: 14,
        unavailableCount: 0,
      },
    }),
  });
  assert.equal(handoff.semanticReview.status, 'review-required');
  assert.equal(handoff.semanticReview.executionOwner, 'model-capable-agent');
  assert.equal(handoff.semanticReview.deterministicSchedulerCanComplete, false);
  assert.equal(handoff.semanticReview.progress.pendingCount, 14);
  assert.match(handoff.semanticReview.plan.command, /conversation-review --plan --limit 20/u);
  const storedHandoff = JSON.parse(await fs.readFile(handoff.semanticReviewPath, 'utf8'));
  assert.deepEqual(storedHandoff, handoff.semanticReview);

  const currentHandoff = await executeRetrospectiveScheduledTick({
    now: new Date('2026-09-14T09:00:00.000Z'), apply: true, weekday: 1, weeklySchedule: '09:00',
  }, {
    paths: { dataRoot: handoffRoot, semanticRequestsDir: path.join(handoffRoot, 'semantic-review-requests') },
    state: { conversationLedger: {} }, sourceResult: { sources: [] }, templateRoot: root,
    runWeekly: async () => ({ status: 'current', outcomeMetrics: {} }),
  });
  assert.equal(currentHandoff.semanticReview.status, 'current');
  assert.equal(currentHandoff.semanticReview.progress.pendingCount, 0);

  const dailyRoot = path.join(root, 'daily-handoff');
  const pendingState = {
    lastCompletedRunAt: '2026-09-14T09:00:00.000Z',
    conversationLedger: {
      fixture: {
        unitRef: 'fixture', conversationRef: 'conversation-fixture', sourceId: 'codex',
        sourcePresent: true, lastContentFingerprint: `sha256:${'a'.repeat(64)}`,
        completion: { state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed' },
      },
    },
    sessions: { fixture: { recordCount: 1 } },
  };
  const daily = await executeRetrospectiveScheduledTick({
    now: new Date('2026-09-16T03:30:00.000Z'), apply: true, weekday: 1, weeklySchedule: '09:00',
  }, {
    paths: { dataRoot: dailyRoot, semanticRequestsDir: path.join(dailyRoot, 'semantic-review-requests') },
    state: pendingState, sourceResult: { sources: [] }, templateRoot: root,
    runWeekly: async () => { throw new Error('daily tick must not rerun the weekly scan'); },
  });
  assert.equal(daily.weeklyDue, false);
  assert.equal(daily.weekly, null);
  assert.equal(daily.semanticReview.status, 'review-required');
  assert.equal(daily.semanticReview.progress.counts.unreflected, 1);
  assert.equal(daily.semanticReview.deterministicSchedulerCanComplete, false);
  assert.deepEqual(JSON.parse(await fs.readFile(daily.semanticReviewPath, 'utf8')), daily.semanticReview);

  const observingOnly = await executeRetrospectiveScheduledTick({
    now: new Date('2026-09-17T03:30:00.000Z'), apply: true, weekday: 1, weeklySchedule: '09:00',
  }, {
    paths: { dataRoot: dailyRoot, semanticRequestsDir: path.join(dailyRoot, 'semantic-review-requests') },
    state: {
      ...pendingState,
      conversationLedger: {
        fixture: { ...pendingState.conversationLedger.fixture, completion: { state: 'ongoing' } },
      },
    },
    sourceResult: { sources: [] }, templateRoot: root,
    runWeekly: async () => { throw new Error('daily tick must not rerun the weekly scan'); },
  });
  assert.equal(observingOnly.semanticReview.progress.counts.observing, 1);
  assert.equal(observingOnly.semanticReview.progress.pendingCount, 0);
  assert.equal(observingOnly.semanticReview.status, 'current');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('retrospective dual cadence selftest: PASS\n');
