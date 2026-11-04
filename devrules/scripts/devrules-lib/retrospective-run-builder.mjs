import { analyzeRetrospectiveSessions } from './retrospective-analysis.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import { buildSemanticReviewPacket, renderRetrospectiveReport } from './retrospective-report.mjs';
import { reconcileRetrospectiveSystemCoverage } from './retrospective-system-coverage.mjs';
import { discoverRetrospectiveSources } from './retrospective-sources.mjs';
import { RETROSPECTIVE_STATE_SCHEMA, readRetrospectiveState } from './retrospective-storage.mjs';
import { queryWorkReceipts } from './work-receipts.mjs';
import { readRetrospectiveRuntime } from './retrospective-runtime.mjs';
import { retrospectiveLedgerSummary } from './retrospective-ledger.mjs';
import { applyRetrospectiveReviewPasses } from './retrospective-review-engine.mjs';
import { compactRetrospectiveCandidates, compactRetrospectiveEpisodes } from './retrospective-state-compact.mjs';
import { retrospectiveCoverageQuality } from './retrospective-health.mjs';
import { buildRetrospectiveDeviceHealthReceipt, retrospectiveSharedHealthDirectory } from './retrospective-device-health.mjs';
import { buildRetrospectiveDeliveryReceipt, retrospectiveSharedDeliveryDirectory } from './retrospective-delivery.mjs';
import { createRetrospectiveRegistryContext, retrospectiveRegistryPublicSummary } from './retrospective-registry.mjs';
import { computeRetrospectiveOutcomeMetrics, duplicateRetrospectiveUnitRefs, processRetrospectiveUnit, reconcileRetrospectiveWorkReceiptEvidence, RETROSPECTIVE_PIPELINE_SCHEMA, retrospectiveSourceCoverage, retrospectiveStateForSources } from './retrospective-run-state.mjs';
import { option, numberOption, commandPaths, sourceOptions, registryOptions, TEMPLATE_ROOT, DEFAULT_LOOKBACK_DAYS, DEFAULT_MAX_EVIDENCE_CHARS, DEFAULT_MAX_EVIDENCE_PER_CANDIDATE } from './retrospective-command-options.mjs';

function periodFor(options, generatedAt, backfill) {
  const end = new Date(generatedAt);
  const lookbackDays = backfill
    ? null
    : numberOption(options, 'sinceDays', 'since-days', DEFAULT_LOOKBACK_DAYS, 0);
  const start = backfill
    ? new Date(0)
    : new Date(end.getTime() - lookbackDays * 24 * 60 * 60 * 1000);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    lookbackDays,
    backfill,
  };
}

function reportId(generatedAt, backfill) {
  return `${backfill ? 'baseline' : 'weekly'}-${generatedAt.replace(/[:.]/g, '-')}`;
}

export function runSummary(report, actions = [], metadata = {}) {
  return {
    command: report.period.backfill ? 'backfill' : 'run',
    status: report.coverage.quality.status === 'degraded' ? 'degraded' : 'pass',
    applied: false,
    reportId: report.reportId,
    period: report.period,
    coverage: {
      complete: report.coverage.complete,
      quality: report.coverage.quality,
      sources: report.coverage.sources.map((source) => ({
        id: source.id,
        adapter: source.adapter,
        status: source.status,
        reason: source.reason,
        counts: source.counts,
        ...(source.coverage ? { coverage: source.coverage } : {}),
      })),
    },
    analysis: report.analysis.summary,
    outcomeMetrics: report.analysis.outcomeMetrics,
    candidateCount: report.candidates.length,
    ...metadata,
    actions,
  };
}

function recordSessionCoverage(source, session) {
  const coverage = session?.coverage;
  if (!coverage || !['complete', 'partial'].includes(coverage.status)) return;
  source.coverage ||= { status: 'complete', partialUnitCount: 0, reasons: [] };
  if (coverage.status !== 'partial') return;
  source.coverage.status = 'partial';
  source.coverage.partialUnitCount += 1;
  const reason = String(coverage.reason || '').trim();
  if (reason && !source.coverage.reasons.includes(reason)) source.coverage.reasons.push(reason);
}

export async function buildRun(options = {}) {
  const paths = commandPaths(options);
  const previousState = await readRetrospectiveState(paths);
  const generatedAt = options.now || new Date().toISOString();
  const backfill = options.backfill === true;
  const period = periodFor(options, generatedAt, backfill);
  const devrulesRuntime = await readRetrospectiveRuntime(TEMPLATE_ROOT, options.devrulesRuntime);
  const registryContext = createRetrospectiveRegistryContext(registryOptions(options, paths));
  const sources = await discoverRetrospectiveSources(sourceOptions(options, paths, generatedAt));
  const coverageSources = sources.map(retrospectiveSourceCoverage);
  const coverageById = new Map(coverageSources.map((source) => [source.id, source]));
  const { nextSessions, nextUnits, nextConversationLedger } = retrospectiveStateForSources(previousState, sources, generatedAt);

  for (const source of sources) {
    if (source.status !== 'ready') continue;
    const sourceLedger = coverageById.get(source.id);
    for (const unit of source.units) {
      try {
        const processed = await processRetrospectiveUnit(unit, previousState, {
          homeDir: paths.homeDir,
          maxEvidenceChars: numberOption(
            options,
            'maxEvidenceChars',
            'max-evidence-chars',
            DEFAULT_MAX_EVIDENCE_CHARS,
            80,
          ),
          includeProjectLabels: option(options, 'projectLabels', 'project-labels') !== false,
          registryContext,
          maxRetainedPerCategory: numberOption(
            options,
            'maxRetainedPerCategory',
            'max-retained-per-category',
            40,
            1,
          ),
          devrulesRuntime,
        }, generatedAt);
        nextUnits[unit.unitRef] = processed.unitState;
        nextSessions[unit.unitRef] = processed.session;
        nextConversationLedger[unit.unitRef] = processed.ledgerEntry;
        recordSessionCoverage(sourceLedger, processed.session);
        sourceLedger.counts[processed.status] += 1;
        sourceLedger.counts.malformedRecords += Number(processed.session.malformedCount || 0);
        if (processed.status !== 'unchanged') {
          sourceLedger.counts.parsedBytes += Number(processed.session.parsedBytes || 0);
        }
        sourceLedger.units.push({
          unitRef: unit.unitRef,
          status: processed.status,
          fingerprint: processed.fingerprint.fingerprint,
          backingFileCount: processed.fingerprint.backingFileCount,
          byteCount: processed.fingerprint.byteCount,
          schemaFingerprint: processed.session.schemaFingerprint,
          ...(processed.session.coverage ? { coverage: {
            status: processed.session.coverage.status,
            reason: processed.session.coverage.reason || '',
          } } : {}),
        });
      } catch (error) {
        sourceLedger.counts.malformed += 1;
        sourceLedger.units.push({
          unitRef: unit.unitRef,
          status: 'malformed',
          reason: error.message,
        });
        nextUnits[unit.unitRef] = {
          sourceId: unit.sourceId,
          adapter: unit.adapter,
          status: 'malformed',
          processedAt: generatedAt,
          reason: error.message,
        };
        delete nextSessions[unit.unitRef];
      }
    }
  }

  const receiptQuery = await queryWorkReceipts({
    homeDir: paths.homeDir,
    dataRoot: option(options, 'workReceiptDataRoot', 'work-receipt-data-root'),
    all: true,
  });
  const rawSessions = reconcileRetrospectiveWorkReceiptEvidence(Object.values(nextSessions), receiptQuery.receipts);
  const duplicateRefs = duplicateRetrospectiveUnitRefs(rawSessions);
  for (const source of coverageSources) {
    for (const unit of source.units) {
      if (!duplicateRefs.has(unit.unitRef) || !['analyzed', 'incremental', 'unchanged'].includes(unit.status)) continue;
      source.counts[unit.status] -= 1;
      source.counts.duplicate += 1;
      unit.status = 'duplicate';
    }
  }
  const analysis = analyzeRetrospectiveSessions(rawSessions, {
    periodStart: period.start,
    maxEvidencePerCandidate: numberOption(
      options,
      'maxEvidencePerCandidate',
      'max-evidence-per-candidate',
      DEFAULT_MAX_EVIDENCE_PER_CANDIDATE,
      1,
    ),
    observedAt: generatedAt,
    observedRuntime: devrulesRuntime,
    previousCandidates: previousState.candidates || [],
    workReceipts: receiptQuery.receipts,
  });
  const candidates = reconcileRetrospectiveSystemCoverage(analysis.candidates, TEMPLATE_ROOT);
  const compactCandidates = compactRetrospectiveCandidates(candidates), compactEpisodes = compactRetrospectiveEpisodes(analysis.episodes);
  const reviewEnabled = options.scheduled === true
    || option(options, 'reviewEligible', 'review-eligible') === true;
  const reviewResult = reviewEnabled
    ? applyRetrospectiveReviewPasses(nextConversationLedger, {
        now: generatedAt,
        families: analysis.families,
        candidates,
        pipelineSchemaVersion: RETROSPECTIVE_PIPELINE_SCHEMA,
        runtime: devrulesRuntime,
      })
    : { ledger: nextConversationLedger, passes: [], deferred: [], queueBefore: {} };
  const conversationLedger = reviewResult.ledger;
  const outcomeMetrics = computeRetrospectiveOutcomeMetrics({
    receipts: receiptQuery.receipts,
    receiptMalformedCount: receiptQuery.malformedCount,
    candidates,
    executionChains: analysis.executionChains,
    periodStart: period.start,
    periodEnd: period.end,
  });
  const quality = retrospectiveCoverageQuality(coverageSources, {
    workReceiptMalformedCount: receiptQuery.malformedCount,
  });
  const report = {
    schemaVersion: 1,
    recordType: 'devrules-retrospective-report',
    reportId: reportId(generatedAt, backfill),
    generatedAt,
    period,
    analysisMode: 'deterministic-local',
    coverage: {
      complete: coverageSources.every((source) => (
        (source.coverage?.status !== 'partial' && source.counts.discovered
        === source.counts.analyzed
          + source.counts.incremental
          + source.counts.unchanged
          + source.counts.duplicate
          + source.counts.excludedByPolicy
          + source.counts.unsupported
          + source.counts.malformed)
        || source.status === 'missing'
        || source.status === 'inaccessible'
      )),
      quality,
      sources: coverageSources,
    },
    analysis: {
      ...analysis,
      candidates: undefined,
      sessions: undefined,
      outcomeMetrics,
    },
    candidates,
  };
  const reportText = renderRetrospectiveReport(report);
  const packet = buildSemanticReviewPacket(report);
  const ledgerSummary = retrospectiveLedgerSummary(conversationLedger, { now: generatedAt });
  const registrySummary = retrospectiveRegistryPublicSummary(registryContext);
  const deviceHealthReceipt = buildRetrospectiveDeviceHealthReceipt({
    registryContext,
    coverageSources,
    sessions: nextSessions,
    ledgerSummary,
    observedAt: generatedAt,
    runtime: devrulesRuntime,
    stateSchemaVersion: RETROSPECTIVE_STATE_SCHEMA,
    pipelineSchemaVersion: RETROSPECTIVE_PIPELINE_SCHEMA,
    qualityStatus: report.coverage.quality.status,
    coverageComplete: report.coverage.complete,
  });
  const sharedHealthDirectory = retrospectiveSharedHealthDirectory(registryContext, {
    sharedHealthDir: option(options, 'sharedHealthDir', 'shared-health-dir'),
  });
  const deliveryReceipt = buildRetrospectiveDeliveryReceipt({
    report,
    deviceId: deviceHealthReceipt.deviceId,
  });
  const sharedDeliveryDirectory = retrospectiveSharedDeliveryDirectory(registryContext, {
    sharedDeliveryDir: option(options, 'sharedDeliveryDir', 'shared-delivery-dir'),
  });
  const privateArtifact = `${reportText}\n${JSON.stringify(packet)}\n${JSON.stringify({
    units: nextUnits,
    sessions: nextSessions,
    conversationLedger,
    episodes: compactEpisodes,
    executionChains: analysis.executionChains,
    candidates: compactCandidates,
  })}`;
  const secretIssues = assertNoKnownSecrets(privateArtifact);
  if (secretIssues.length) {
    throw new Error(`retrospective privacy gate rejected derived artifacts: ${secretIssues.join(', ')}`);
  }
  const runRecord = {
    reportId: report.reportId,
    generatedAt,
    period,
    coverageComplete: report.coverage.complete,
    qualityStatus: report.coverage.quality.status,
    qualityReasons: report.coverage.quality.reasons,
    sourceCount: coverageSources.length,
    analyzedUnitCount: coverageSources.reduce((sum, source) => sum + source.counts.analyzed, 0),
    unchangedUnitCount: coverageSources.reduce((sum, source) => sum + source.counts.unchanged, 0),
    candidateCount: candidates.length,
    outcomeMetrics,
    ledgerSummary,
    reviewPassesCompleted: reviewResult.passes.length,
    reviewPassesDeferred: reviewResult.deferred.length,
    registrySummary,
    deviceHealth: {
      deviceId: deviceHealthReceipt.deviceId,
      deviceBinding: deviceHealthReceipt.deviceBinding,
      projectMapping: deviceHealthReceipt.projectMapping,
    },
  };
  const state = {
    ...previousState,
    updatedAt: generatedAt,
    units: nextUnits,
    sessions: nextSessions,
    conversationLedger,
    executionChains: analysis.executionChains,
    episodes: compactEpisodes,
    candidates: compactCandidates,
    runs: [...(previousState.runs || []), runRecord].slice(-52),
  };
  return {
    paths,
    previousState,
    sources,
    coverage: report.coverage,
    analysis,
    candidates,
    reviewEnabled,
    reviewResult,
    report,
    reportText,
    packet,
    state,
    registryContext,
    registrySummary,
    deviceHealthReceipt,
    sharedHealthDirectory,
    deliveryReceipt,
    sharedDeliveryDirectory,
  };
}
