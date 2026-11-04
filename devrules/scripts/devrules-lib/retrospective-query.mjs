import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRetrospectiveProjectContext } from './retrospective-project-context.mjs';
import { discoverRetrospectiveSources } from './retrospective-sources.mjs';
import { readLatestRetrospectiveArtifact, readRetrospectiveState } from './retrospective-storage.mjs';
import { retrospectiveLedgerSummary, retrospectiveReflectionProgress, retrospectiveReviewQueues } from './retrospective-ledger.mjs';
import { retrospectiveSourceInventory } from './retrospective-health.mjs';
import { readRetrospectiveFleetHealth, retrospectiveSharedHealthDirectory } from './retrospective-device-health.mjs';
import { readRetrospectiveFleetDeliveries, retrospectiveSharedDeliveryDirectory } from './retrospective-delivery.mjs';
import { createRetrospectiveRegistryContext, retrospectiveRegistryPublicSummary } from './retrospective-registry.mjs';
import { option, commandPaths, sourceOptions, registryOptions } from './retrospective-command-options.mjs';

async function sourcePublicView(source) {
  return {
    id: source.id,
    adapter: source.adapter,
    status: source.status,
    roots: source.roots,
    existingRootCount: source.existingRootCount,
    inaccessibleRootCount: source.inaccessibleRootCount,
    discoveredUnitCount: source.discoveredUnitCount,
    backingFileCount: source.backingFileCount,
    reason: source.reason || '',
    inventory: await retrospectiveSourceInventory(source),
  };
}

function selectedSources(sources, options) {
  const selected = String(option(options, 'source') || '').trim();
  return selected ? sources.filter((source) => source.id === selected) : sources;
}

function reflectionView(state, options) {
  const progress = retrospectiveReflectionProgress(state);
  const summary = options.summary === true;
  const rawLimit = option(options, 'reflectionLimit', 'reflection-limit');
  const rawOffset = option(options, 'reflectionOffset', 'reflection-offset');
  if (!summary && rawLimit === undefined && rawOffset === undefined) return progress;
  const integer = (value, fallback, label, max) => {
    if (value === undefined) return fallback;
    if (!/^(0|[1-9][0-9]*)$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > max) {
      throw new Error(`${label} must be an integer between 0 and ${max}`);
    }
    return Number(value);
  };
  const limit = integer(rawLimit, summary ? 0 : 50, 'reflection-limit', 1000);
  const offset = integer(rawOffset, 0, 'reflection-offset', Number.MAX_SAFE_INTEGER);
  const total = progress.items.length;
  const items = progress.items.slice(offset, offset + limit);
  return { ...progress, items, pagination: {
    total, offset, limit, returned: items.length,
    nextOffset: limit > 0 && offset + items.length < total ? offset + items.length : null,
    omitted: total - items.length,
  } };
}

export async function retrospectiveStatus(options = {}) {
  const paths = commandPaths(options);
  const now = option(options, 'now') || new Date().toISOString();
  const registryContext = createRetrospectiveRegistryContext(registryOptions(options, paths));
  const sharedHealthDir = retrospectiveSharedHealthDirectory(registryContext, {
    sharedHealthDir: option(options, 'sharedHealthDir', 'shared-health-dir'),
  });
  const sharedDeliveryDir = retrospectiveSharedDeliveryDirectory(registryContext, {
    sharedDeliveryDir: option(options, 'sharedDeliveryDir', 'shared-delivery-dir'),
  });
  const [state, sources, fleetHealth, fleetReports] = await Promise.all([
    readRetrospectiveState(paths),
    discoverRetrospectiveSources(sourceOptions(options, paths)),
    readRetrospectiveFleetHealth({
      registryContext,
      sharedHealthDir,
      localHealthDir: paths.deviceHealthDir,
      now,
    }),
    readRetrospectiveFleetDeliveries({
      registryContext,
      sharedDirectory: sharedDeliveryDir,
      localDirectory: paths.deliveriesDir,
      now,
    }),
  ]);
  const ledgerSummary = retrospectiveLedgerSummary(state.conversationLedger, { now });
  return {
    command: 'status',
    status: state.lastCompletedRunAt ? 'pass' : 'not-run',
    lastCompletedRunAt: state.lastCompletedRunAt,
    latestReportId: state.latestReportId,
    stateSchemaVersion: state.schemaVersion,
    unitCount: Object.keys(state.units || {}).length,
    sessionUnitCount: Object.keys(state.sessions || {}).length,
    conversationLedger: ledgerSummary,
    reflection: reflectionView(state, options),
    registry: retrospectiveRegistryPublicSummary(registryContext),
    fleetHealth,
    fleetReports,
    candidateCount: (state.candidates || []).length,
    latestCoverageComplete: state.runs?.at(-1)?.coverageComplete ?? null,
    latestQualityStatus: state.runs?.at(-1)?.qualityStatus || 'unknown',
    latestQualityReasons: state.runs?.at(-1)?.qualityReasons || [],
    sources: await Promise.all(selectedSources(sources, options).map(sourcePublicView)),
  };
}

export async function retrospectiveReviewQueue(options = {}) {
  const paths = commandPaths(options);
  const state = await readRetrospectiveState(paths);
  const queue = retrospectiveReviewQueues(state.conversationLedger, {
    now: option(options, 'now') || new Date().toISOString(),
    policy: options.reviewPolicy,
  });
  return {
    command: 'review-queue',
    status: 'pass',
    ...queue,
    reflection: reflectionView(state, options),
  };
}

export async function retrospectiveSources(options = {}) {
  const paths = commandPaths(options);
  const sources = await discoverRetrospectiveSources(sourceOptions(options, paths));
  const selected = selectedSources(sources, options);
  return {
    command: 'sources',
    status: selected.some((source) => source.status === 'ready') ? 'pass' : 'no-readable-sources',
    sources: await Promise.all(selected.map(sourcePublicView)),
  };
}

export async function retrospectiveProjectContext(options = {}) {
  const paths = commandPaths(options);
  const state = await readRetrospectiveState(paths);
  const registryContext = createRetrospectiveRegistryContext(registryOptions(options, paths));
  return buildRetrospectiveProjectContext(state, {
    repo: options.repo,
    limit: option(options, 'limit'),
    includeProjectLabels: option(options, 'projectLabels', 'project-labels') !== false,
    registryContext,
  });
}

export async function readRetrospectiveReport(options = {}) {
  const paths = commandPaths(options);
  if (options.report && options.report !== true) {
    const reportId = String(options.report);
    if (!/^[A-Za-z0-9._-]+$/.test(reportId)) throw new Error(`unsafe retrospective report id: ${reportId}`);
    return fs.readFile(path.join(paths.reportsDir, `${reportId}.md`), 'utf8');
  }
  return readLatestRetrospectiveArtifact(paths, 'report');
}

export async function readRetrospectiveReviewPacket(options = {}) {
  return readLatestRetrospectiveArtifact(commandPaths(options), 'packet');
}
