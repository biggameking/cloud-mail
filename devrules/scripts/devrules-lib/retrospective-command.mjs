import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureRetrospectiveAgent, retrospectiveAgentStatus, uninstallRetrospectiveAgent } from './retrospective-agent.mjs';
import { stableRef } from './retrospective-privacy.mjs';
import { assertRetrospectivePromotionAuthority, recordRetrospectiveDecision, retrospectiveDecisionGroup, validateRetrospectiveDecisionRequest, validateRetrospectivePromotionEvidence } from './retrospective-candidate-governance.mjs';
import { renderRetrospectiveSemanticReviewSection, replaceManagedRetrospectiveSemanticSection, validateRetrospectiveSemanticReview } from './retrospective-semantic-review.mjs';
import { pruneRetrospectiveDerived, readRetrospectiveState, retrospectiveStoredArtifactPath, writePrivateJson, writeRetrospectiveRun } from './retrospective-storage.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { readRetrospectiveRuntime } from './retrospective-runtime.mjs';
import { renderRetrospectiveSuggestion } from './retrospective-promotion.mjs';
import { retrospectiveReflectionProgress } from './retrospective-ledger.mjs';
import { runRetrospectiveConversationReview } from './retrospective-conversation-review-command.mjs';
import { readRetrospectiveFleetHealth } from './retrospective-device-health.mjs';
import { readRetrospectiveFleetDeliveries } from './retrospective-delivery.mjs';
import { createRetrospectiveRegistryContext, retrospectiveRegistryPublicSummary } from './retrospective-registry.mjs';
import { retrospectiveRunMetadata } from './retrospective-run-state.mjs';
import { executeRetrospectiveScheduledTick, retrospectiveSchedulerOptions } from './retrospective-scheduled-tick.mjs';
import { option, commandPaths, registryOptions, TEMPLATE_ROOT, validatedRunOptions } from './retrospective-command-options.mjs';
import { buildRun, runSummary } from './retrospective-run-builder.mjs';
import { retrospectiveStatus, retrospectiveReviewQueue, retrospectiveSources, retrospectiveProjectContext, readRetrospectiveReport, readRetrospectiveReviewPacket } from './retrospective-query.mjs';
export { retrospectiveStatus, retrospectiveReviewQueue, retrospectiveSources, retrospectiveProjectContext, readRetrospectiveReport, readRetrospectiveReviewPacket } from './retrospective-query.mjs';

function scheduledRunIsCurrent(state, now) {
  if (!state.lastCompletedRunAt) return false;
  const last = Date.parse(state.lastCompletedRunAt);
  const current = Date.parse(now);
  return Number.isFinite(last)
    && Number.isFinite(current)
    && current - last < 6 * 24 * 60 * 60 * 1000;
}

async function scheduledDeliveryIsCurrent(paths, options, now) {
  const registryContext = createRetrospectiveRegistryContext(registryOptions(options, paths));
  const currentDeviceId = retrospectiveRegistryPublicSummary(registryContext).deviceId;
  const fleetReports = await readRetrospectiveFleetDeliveries({
    registryContext: { knownDeviceIds: [currentDeviceId] },
    sharedDirectory: '',
    localDirectory: paths.deliveriesDir,
    now,
  });
  return fleetReports.counts.current === 1 && fleetReports.counts.unknown === 0;
}

export async function runRetrospective(options = {}) {
  options = validatedRunOptions(options);
  const paths = commandPaths(options);
  const apply = options.apply === true;
  const now = options.now || new Date().toISOString();
  const state = await readRetrospectiveState(paths);
  if (
    options.scheduled === true
    && scheduledRunIsCurrent(state, now)
    && await scheduledDeliveryIsCurrent(paths, options, now)
  ) {
    return {
      command: 'run',
      status: 'current',
      applied: false,
      reportId: state.latestReportId,
      lastCompletedRunAt: state.lastCompletedRunAt,
      reason: 'weekly retrospective already completed inside the catch-up window',
      actions: [],
    };
  }

  const execute = async () => {
    const built = await buildRun({ ...options, now });
    const planned = [
      { action: 'write', path: built.paths.statePath },
      { action: 'write', path: path.join(built.paths.reportsDir, `${built.report.reportId}.md`) },
      { action: 'write', path: path.join(built.paths.packetsDir, `${built.report.reportId}.json`) },
      { action: 'write', path: path.join(built.paths.ledgersDir, `${built.report.reportId}.json`) },
      { action: 'write', path: path.join(built.paths.deviceHealthDir, `${built.deviceHealthReceipt.deviceId}.json`) },
    ];
    if (built.sharedHealthDirectory) {
      planned.push({
        action: 'write-content-free-health',
        path: path.join(built.sharedHealthDirectory, `${built.deviceHealthReceipt.deviceId}.json`),
      });
    }
    planned.push({
      action: 'write-redacted-delivery-summary',
      path: path.join(built.paths.deliveriesDir, `${built.deliveryReceipt.deviceId}.json`),
    });
    if (built.sharedDeliveryDirectory) {
      planned.push({
        action: 'push-redacted-delivery-summary',
        path: path.join(built.sharedDeliveryDirectory, `${built.deliveryReceipt.deviceId}.json`),
      });
    }
    const metadata = retrospectiveRunMetadata({
      registrySummary: built.registrySummary,
      reviewEnabled: built.reviewEnabled,
      reviewResult: built.reviewResult,
      reflectionProgress: retrospectiveReflectionProgress(built.state),
      outcomeMetrics: built.report.analysis.outcomeMetrics,
      deviceHealthReceipt: built.deviceHealthReceipt,
    });
    if (!apply) return runSummary(built.report, planned, metadata);
    const written = await writeRetrospectiveRun(
      built.paths,
      built.state,
      built.report,
      built.reportText,
      built.packet,
      built.coverage,
      {
        receipt: built.deviceHealthReceipt,
        sharedDirectory: built.sharedHealthDirectory,
        deliveryReceipt: built.deliveryReceipt,
        sharedDeliveryDirectory: built.sharedDeliveryDirectory,
      },
    );
    const removed = await pruneRetrospectiveDerived(built.paths, { retentionDays: options.retentionDays });
    const fleetHealth = await readRetrospectiveFleetHealth({
      registryContext: built.registryContext,
      sharedHealthDir: built.sharedHealthDirectory,
      localHealthDir: built.paths.deviceHealthDir,
      now,
    });
    const fleetReports = await readRetrospectiveFleetDeliveries({
      registryContext: built.registryContext,
      sharedDirectory: built.sharedDeliveryDirectory,
      localDirectory: built.paths.deliveriesDir,
      now,
    });
    return {
      ...runSummary(built.report, planned, metadata),
      applied: true,
      statePath: built.paths.statePath,
      reportPath: written.reportPath,
      packetPath: written.packetPath,
      coveragePath: written.coveragePath,
      deviceHealthPath: written.deviceHealthPath,
      sharedDeviceHealthPath: written.sharedDeviceHealthPath,
      deliveryPath: written.deliveryPath,
      sharedDeliveryPath: written.sharedDeliveryPath,
      fleetHealth,
      fleetReports,
      prunedDerivedCount: removed.length,
    };
  };

  return apply ? withFileLock(paths.lockPath, execute) : execute();
}

export async function runScheduledRetrospectiveTick(options = {}) {
  const paths = commandPaths(options);
  const now = options.now instanceof Date ? options.now : new Date(option(options, 'now') || Date.now());
  if (!Number.isFinite(now.getTime())) throw new Error('scheduled retrospective tick timestamp is invalid');
  const state = await readRetrospectiveState(paths);
  const sourceResult = await retrospectiveSources({ ...options, now: now.toISOString() });
  return executeRetrospectiveScheduledTick({ ...options, now }, {
    paths,
    state,
    sourceResult,
    runWeekly: runRetrospective,
    templateRoot: TEMPLATE_ROOT,
  });
}

export async function importRetrospectiveSemanticReview(options = {}) {
  if (!options.file) throw new Error('retrospective import-review requires --file <json>');
  const paths = commandPaths(options);
  const execute = async () => {
    const state = await readRetrospectiveState(paths);
    if (!state.latestReportId || !state.latestReportPath) throw new Error('no retrospective report exists');
    const raw = JSON.parse(await fs.readFile(path.resolve(String(options.file)), 'utf8'));
    const review = validateRetrospectiveSemanticReview(raw, state, paths);
    const reviewPath = path.join(paths.semanticReviewsDir, `${review.reportId}.json`);
    const reportPath = retrospectiveStoredArtifactPath(paths.reportsDir, state.latestReportPath, 'report');
    const report = await fs.readFile(reportPath, 'utf8');
    const nextReport = replaceManagedRetrospectiveSemanticSection(
      report,
      renderRetrospectiveSemanticReviewSection(review),
    );
    const findings = new Map(review.findings.map((finding) => [finding.candidateId, finding]));
    const nextCandidates = (state.candidates || []).map((candidate) => (
      findings.has(candidate.candidateId)
        ? { ...candidate, semanticReview: findings.get(candidate.candidateId) }
        : candidate
    ));
    const nextState = {
      ...state,
      updatedAt: review.generatedAt,
      latestSemanticReviewPath: path.basename(reviewPath),
      candidates: nextCandidates,
    };
    const actions = [
      { action: 'write', path: reviewPath },
      { action: 'write', path: reportPath },
      { action: 'write', path: paths.statePath },
    ];
    if (options.apply !== true) {
      return { command: 'import-review', status: 'dry-run', applied: false, review, actions };
    }
    await writePrivateJson(reviewPath, review);
    await fs.chmod(reportPath, 0o600).catch(() => {});
    await atomicWriteFile(reportPath, nextReport, { mode: 0o600 });
    await writePrivateJson(paths.statePath, nextState);
    return { command: 'import-review', status: 'pass', applied: true, review, actions };
  };
  return options.apply === true ? withFileLock(paths.lockPath, execute) : execute();
}

export async function decideRetrospectiveCandidate(options = {}) {
  const { candidateId, group, decision, reason, actor } = validateRetrospectiveDecisionRequest(options);
  const paths = commandPaths(options);
  const execute = async () => {
    const state = await readRetrospectiveState(paths);
    const indexes = group
      ? retrospectiveDecisionGroup(state.candidates, group)
      : [(state.candidates || []).findIndex((candidate) => candidate.candidateId === candidateId)];
    if (!group && indexes[0] === -1) throw new Error(`unknown retrospective candidate: ${candidateId}`);
    if (group && !indexes.length) throw new Error(`no undecided retrospective candidates in group ${group}`);
    const now = options.now || new Date().toISOString();
    const runtime = await readRetrospectiveRuntime(TEMPLATE_ROOT, options.devrulesRuntime);
    const groupDecisionId = group ? stableRef('group-decision', `${group}:${decision}:${now}`) : '';
    // Every member passes the authority check before anything is written.
    const updates = indexes.map((index) => ({
      index,
      candidate: {
        ...recordRetrospectiveDecision(state.candidates[index], { decision, reason, actor, now, runtime }),
        ...(groupDecisionId ? { groupDecisionId } : {}),
      },
    }));
    const next = { ...state, updatedAt: now, candidates: [...state.candidates] };
    for (const { index, candidate } of updates) next.candidates[index] = candidate;
    const actions = updates.map(({ candidate }) => ({ action: 'write', path: paths.statePath, candidateId: candidate.candidateId, decision }));
    const result = group
      ? { group, groupDecisionId, candidates: updates.map(({ candidate }) => candidate) }
      : { candidate: updates[0].candidate };
    if (options.apply !== true) return { command: 'decide', status: 'dry-run', applied: false, ...result, actions };
    await writePrivateJson(paths.statePath, next);
    return { command: 'decide', status: 'pass', applied: true, ...result, actions };
  };
  return options.apply === true ? withFileLock(paths.lockPath, execute) : execute();
}

export async function promoteRetrospectiveCandidate(options = {}) {
  const candidateId = String(options.candidate || '');
  if (!candidateId) throw new Error('retrospective promote requires --candidate <id>');
  if (!options.repo) throw new Error('retrospective promote requires --repo <repo>');
  const repo = path.resolve(String(options.repo));
  const target = path.join(repo, 'devrules', 'memory', 'evolution-suggestions.md');
  const paths = commandPaths(options);
  const execute = async () => {
    const state = await readRetrospectiveState(paths);
    const index = (state.candidates || []).findIndex((candidate) => candidate.candidateId === candidateId);
    if (index === -1) throw new Error(`unknown retrospective candidate: ${candidateId}`);
    const candidate = state.candidates[index];
    if (!['reviewed', 'proven'].includes(candidate.lifecycle)) {
      throw new Error(`candidate ${candidateId} must be reviewed before promotion`);
    }
    assertRetrospectivePromotionAuthority(candidate);
    const promotionEvidence = validateRetrospectivePromotionEvidence(options);
    const existing = await fs.readFile(target, 'utf8').catch((error) => {
      if (error?.code === 'ENOENT') return '# Evolution Suggestions\n';
      throw error;
    });
    const marker = `<!-- DEVRULES:RETROSPECTIVE-CANDIDATE:${candidateId} -->`;
    const now = options.now || new Date().toISOString();
    const promotion = candidate.promotion || {
      promotionId: stableRef('promotion', `${candidateId}:${repo}:${now}`),
      status: 'active',
      enforcement: 'advisory',
      outcomeEvidence: promotionEvidence.outcomeEvidence,
      rollbackIdentity: promotionEvidence.rollbackIdentity,
      promotedAt: now,
    };
    const alreadyPresent = existing.includes(marker);
    const nextContent = alreadyPresent
      ? existing
      : `${existing.trimEnd()}\n\n${renderRetrospectiveSuggestion({ ...candidate, promotion }, now)}\n`;
    const actions = alreadyPresent ? [] : [{ action: 'write', path: target, candidateId }];
    if (options.apply !== true) {
      return {
        command: 'promote',
        status: alreadyPresent ? 'current' : 'dry-run',
        applied: false,
        target,
        candidateId,
        promotion,
        actions,
      };
    }
    if (!alreadyPresent) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      const mode = await fs.stat(target).then((stat) => stat.mode & 0o777).catch(() => 0o644);
      await atomicWriteFile(target, nextContent, { mode });
    }
    const runtime = await readRetrospectiveRuntime(TEMPLATE_ROOT, options.devrulesRuntime);
    const updated = {
      ...candidate,
      promotedAt: candidate.promotedAt || now,
      promotedRepoRef: stableRef('repo', repo),
      promotedRuntime: candidate.promotedRuntime || runtime,
      effectivenessRuntime: candidate.effectivenessRuntime
        || candidate.promotedRuntime
        || runtime,
      promotion,
    };
    const nextState = { ...state, updatedAt: now, candidates: [...state.candidates] };
    nextState.candidates[index] = updated;
    await writePrivateJson(paths.statePath, nextState);
    return {
      command: 'promote',
      status: 'pass',
      applied: true,
      target,
      candidateId,
      actions,
    };
  };
  return options.apply === true ? withFileLock(paths.lockPath, execute) : execute();
}

export async function runRetrospectiveCommand(subcommand, options = {}) {
  if (subcommand === 'sources') return retrospectiveSources(options);
  if (subcommand === 'status') return retrospectiveStatus(options);
  if (subcommand === 'review-queue') return retrospectiveReviewQueue(options);
  if (subcommand === 'project-context') return retrospectiveProjectContext(options);
  if (subcommand === 'run') return runRetrospective(options);
  if (subcommand === 'scheduled-tick') return runScheduledRetrospectiveTick(options);
  if (subcommand === 'backfill') return runRetrospective({ ...options, backfill: true });
  if (subcommand === 'report') return { command: 'report', status: 'pass', content: await readRetrospectiveReport(options) };
  if (subcommand === 'review-packet') return { command: 'review-packet', status: 'pass', content: JSON.parse(await readRetrospectiveReviewPacket(options)) };
  if (subcommand === 'conversation-review') return runRetrospectiveConversationReview(options, commandPaths(options));
  if (subcommand === 'import-review') return importRetrospectiveSemanticReview(options);
  if (subcommand === 'decide') return decideRetrospectiveCandidate(options);
  if (subcommand === 'promote') return promoteRetrospectiveCandidate(options);
  const paths = commandPaths(options);
  if (subcommand === 'agent-status') return retrospectiveAgentStatus(retrospectiveSchedulerOptions(options, paths));
  if (subcommand === 'ensure-agent') return ensureRetrospectiveAgent(retrospectiveSchedulerOptions(options, paths));
  if (subcommand === 'uninstall-agent') return uninstallRetrospectiveAgent(retrospectiveSchedulerOptions(options, paths));
  throw new Error(`Unknown retrospective command: ${subcommand}`);
}
