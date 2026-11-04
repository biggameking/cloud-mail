import path from 'node:path';

import {
  defaultChangeEffectivenessLedger,
  evaluateChangeEffectivenessLedger,
  readChangeEffectivenessLedger,
} from './change-effectiveness-ledger.mjs';
import { retrospectiveReflectionProgress } from './retrospective-ledger.mjs';
import { retrospectiveSemanticPendingCount } from './retrospective-semantic-counts.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';

function option(options, camel, dashed = camel) {
  return options[camel] ?? options[dashed];
}

export function retrospectiveSchedulerOptions(options, paths) {
  return {
    homeDir: paths.homeDir,
    dataRoot: paths.dataRoot,
    configRoot: paths.configRoot,
    launcherPath: option(options, 'launcherPath', 'launcher-path'),
    nodePath: option(options, 'nodePath', 'node-path'),
    policyPath: option(options, 'policyPath', 'policy-file'),
    platform: options.platform,
    env: options.env,
    schedule: options.schedule,
    dailySchedule: option(options, 'dailySchedule', 'daily-schedule'),
    weeklySchedule: option(options, 'weeklySchedule', 'weekly-schedule'),
    weekday: options.weekday,
    runCapture: options.runCapture,
    apply: options.apply === true,
  };
}

export function retrospectiveWeeklyAnchor(now, weekday = 1, schedule = '09:00') {
  const [hour, minute] = String(schedule).split(':').map(Number);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error(`invalid weekly retrospective schedule: ${schedule}`);
  }
  const currentDay = now.getDay() || 7;
  const daysBack = (currentDay - Number(weekday) + 7) % 7;
  const anchor = new Date(now);
  anchor.setDate(anchor.getDate() - daysBack);
  anchor.setHours(hour, minute, 0, 0);
  if (anchor > now) anchor.setDate(anchor.getDate() - 7);
  return anchor;
}

function metadataReceipt(sourceResult, observedAt) {
  return {
    schemaVersion: 1,
    recordType: 'devrules-retrospective-metadata-scan',
    observedAt,
    analysisMode: 'metadata-only-no-model',
    sources: sourceResult.sources.map((source) => ({
      id: source.id,
      adapter: source.adapter,
      status: source.status,
      existingRootCount: source.existingRootCount,
      inaccessibleRootCount: source.inaccessibleRootCount,
      discoveredUnitCount: source.discoveredUnitCount,
      backingFileCount: source.backingFileCount,
    })),
  };
}

function semanticReviewRequest(weekly, state, observedAt) {
  const fallbackCounts = retrospectiveReflectionProgress(state).counts;
  const semantic = weekly?.semanticReflection || {
    executionOwner: 'model-capable-agent',
    deterministicRunCanComplete: false,
    counts: fallbackCounts,
    completeCount: Number(fallbackCounts.complete || 0),
    pendingCount: retrospectiveSemanticPendingCount(fallbackCounts),
    unavailableCount: Number(fallbackCounts['source-absent'] || 0),
  };
  const status = semantic.pendingCount === 0
    ? semantic.unavailableCount > 0 ? 'source-unavailable' : 'current'
    : 'review-required';
  return {
    schemaVersion: 1,
    recordType: 'devrules-semantic-review-request',
    generatedAt: observedAt,
    status,
    executionOwner: 'model-capable-agent',
    deterministicSchedulerCanComplete: false,
    plan: {
      command: 'devrules retrospective conversation-review --plan --limit 20 --json',
      workflow: 'workflows/devrules-retrospective-absorption.md',
    },
    progress: {
      counts: semantic.counts,
      completeCount: semantic.completeCount,
      pendingCount: semantic.pendingCount,
      unavailableCount: semantic.unavailableCount,
    },
    privacy: 'opaque-counts-and-command-only; transcript acquisition remains agent-owned and device-local',
  };
}

async function evaluatePublishedChanges({ paths, templateRoot, weekly, state, observedAt }) {
  try {
    const ledger = await readChangeEffectivenessLedger(defaultChangeEffectivenessLedger(templateRoot));
    const metrics = weekly.outcomeMetrics || state.runs?.at(-1)?.outcomeMetrics || {};
    const evaluation = evaluateChangeEffectivenessLedger(ledger, metrics, { observedAt });
    const evaluationPath = path.join(paths.dataRoot, 'change-effectiveness', 'latest.json');
    await writePrivateJson(evaluationPath, evaluation);
    return { status: 'pass', path: evaluationPath, summary: evaluation.summary };
  } catch (error) {
    return { status: 'unavailable', reason: error.message || String(error) };
  }
}

export async function executeRetrospectiveScheduledTick(options, dependencies) {
  const { paths, state, sourceResult, runWeekly, templateRoot } = dependencies;
  const now = options.now instanceof Date ? options.now : new Date(option(options, 'now') || Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error('scheduled retrospective tick timestamp is invalid');
  const weekday = Number(option(options, 'weekday') || 1);
  const weeklySchedule = String(option(options, 'weeklySchedule', 'weekly-schedule') || option(options, 'schedule') || '09:00');
  const anchor = retrospectiveWeeklyAnchor(now, weekday, weeklySchedule);
  const lastCompleted = Date.parse(String(state.lastCompletedRunAt || ''));
  const weeklyDue = !Number.isFinite(lastCompleted) || lastCompleted < anchor.getTime();
  const receipt = metadataReceipt(sourceResult, now.toISOString());
  const metadataPath = path.join(paths.dataRoot, 'metadata-scans', 'latest.json');
  const semanticRequestPath = path.join(paths.semanticRequestsDir, 'latest.json');
  const actions = [{ action: 'write-metadata-only', path: metadataPath }];
  if (weeklyDue) actions.push({ action: 'run-weekly-deterministic-retrospective', anchor: anchor.toISOString() });
  actions.push({ action: 'refresh-semantic-review-request-for-model-agent', path: semanticRequestPath });
  if (options.apply !== true) {
    return {
      command: 'scheduled-tick', status: 'dry-run', applied: false, weeklyDue,
      weeklyAnchor: anchor.toISOString(), metadata: receipt, actions,
    };
  }

  await writePrivateJson(metadataPath, receipt);
  let weekly = null;
  let semanticReview = null;
  let changeEffectiveness = null;
  if (weeklyDue) {
    weekly = await runWeekly({ ...options, apply: true, scheduled: true, now: now.toISOString() });
    if (['pass', 'current'].includes(weekly.status)) {
      changeEffectiveness = await evaluatePublishedChanges({
        paths, templateRoot, weekly, state, observedAt: now.toISOString(),
      });
    }
  }
  // The daily tick must keep the model handoff live even when the weekly scan
  // is already current. A missed/old weekly handoff must not strand the backlog.
  semanticReview = semanticReviewRequest(weekly, state, now.toISOString());
  await writePrivateJson(semanticRequestPath, semanticReview);
  return {
    command: 'scheduled-tick',
    status: weekly && !['pass', 'current'].includes(weekly.status) ? weekly.status : 'pass',
    applied: true,
    weeklyDue,
    weeklyAnchor: anchor.toISOString(),
    metadataPath,
    metadata: receipt,
    weekly,
    semanticReviewPath: semanticRequestPath,
    semanticReview,
    changeEffectiveness,
    actions,
  };
}
