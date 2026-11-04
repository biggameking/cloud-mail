#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  decideRetrospectiveCandidate,
  importRetrospectiveSemanticReview,
  promoteRetrospectiveCandidate,
  readRetrospectiveReviewPacket,
  retrospectiveSources,
  retrospectiveStatus,
  runRetrospective,
} from './devrules-lib/retrospective-command.mjs';
import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
} from './devrules-lib/retrospective-privacy.mjs';
import {
  readRetrospectiveState,
  retrospectivePaths,
  writePrivateJson,
} from './devrules-lib/retrospective-storage.mjs';

import { write, digest, fixture, receiptFixture } from './retrospective-test-support.mjs';
import { assertRepositoryContract, verifyRetrospectiveAnalysisContract } from './retrospective-contract-tests.mjs';
import { verifyRetrospectiveScheduler } from './retrospective-scheduler-tests.mjs';
import { retrospectiveCoverageQuality } from './devrules-lib/retrospective-health.mjs';
import { runSummary } from './devrules-lib/retrospective-run-builder.mjs';

async function main() {
  await assertRepositoryContract();
  verifyRetrospectiveAnalysisContract();
  const partialSource = {
    id: 'cursor', adapter: 'cursor', status: 'ready', reason: '', counts: {},
    coverage: { status: 'partial', partialUnitCount: 1, reasons: ['incomplete session'] },
  };
  const partialQuality = retrospectiveCoverageQuality([partialSource]);
  assert.deepEqual(partialQuality, { status: 'degraded', reasons: ['cursor:coverage=partial:1'] });
  assert.equal(runSummary({
    period: { backfill: false }, reportId: 'partial-fixture',
    coverage: { complete: false, quality: partialQuality, sources: [partialSource] },
    analysis: { summary: {}, outcomeMetrics: {} }, candidates: [],
  }).status, 'degraded');

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-'));
  const homeDir = path.join(tempRoot, 'home');
  const dataRoot = path.join(tempRoot, 'private-data');
  const configRoot = path.join(tempRoot, 'private-config');
  try {
    const migrationPaths = retrospectivePaths({
      homeDir,
      dataRoot: path.join(tempRoot, 'migration-data'),
      configRoot: path.join(tempRoot, 'migration-config'),
    });
    await write(migrationPaths.statePath, `${JSON.stringify({
      schemaVersion: 1,
      updatedAt: '2026-07-26T00:00:00.000Z',
      units: { legacy: { status: 'analyzed' } },
      sessions: { legacy: { sessionId: 'legacy-session' } },
      episodes: [{ episodeId: 'legacy-episode' }],
      candidates: [{ candidateId: 'legacy-candidate' }],
      runs: [{ reportId: 'legacy-run' }],
    })}\n`);
    const migrated = await readRetrospectiveState(migrationPaths);
    assert.equal(migrated.schemaVersion, 3);
    assert.equal(migrated.units.legacy.status, 'analyzed');
    assert.equal(migrated.sessions.legacy.sessionId, 'legacy-session');
    assert.equal(migrated.candidates[0].candidateId, 'legacy-candidate');
    assert.deepEqual(migrated.conversationLedger, {});
    assert.equal(migrated.stateMigrations.find((item) => item.id === 'retrospective-state-v1-to-v2').reviewHistory, 'unknown-not-invented');

    const sample = await fixture(homeDir);
    await receiptFixture(tempRoot, homeDir);
    const beforeDigest = await digest(sample.active);
    const sourceResult = await retrospectiveSources({ homeDir, dataRoot, configRoot });
    assert.equal(sourceResult.status, 'pass');
    assert.equal(sourceResult.sources.find((source) => source.id === 'codex').discoveredUnitCount, 3);
    assert.equal(sourceResult.sources.find((source) => source.id === 'factory-droid').discoveredUnitCount, 1);
    assert.equal(sourceResult.sources.find((source) => source.id === 'cursor').status, 'ready');
    assert.equal(sourceResult.sources.find((source) => source.id === 'cursor').discoveredUnitCount, 1);
    assert.equal(sourceResult.sources.find((source) => source.id === 'cursor-search-index').status, 'excluded-by-policy');
    assert.equal(sourceResult.sources.find((source) => source.id === 'antigravity').status, 'missing');
    assert.equal(sourceResult.sources.find((source) => source.id === 'antigravity-legacy').status, 'missing');
    assert.equal(sourceResult.sources.find((source) => source.id === 'antigravity-index').status, 'missing');
    const initialStatus = await retrospectiveStatus({ homeDir, dataRoot, configRoot });
    assert.equal(initialStatus.latestCoverageComplete, null, 'no run cannot claim completed coverage');

    const redacted = redactRetrospectiveText(
    `Authorization: Bearer ${sample.token}; email dev@example.com; ${homeDir}/private`,
      { homeDir, maxChars: 400 },
    );
    assert.doesNotMatch(redacted.text, /sk-abcdefghijklmnopqrstuvwxyz/);
    assert.doesNotMatch(redacted.text, /dev@example\.com/);
    for (const email of ['dev\\@example.com', 'dev\\\\@example.com']) {
      for (const raw of [email, JSON.stringify({ preview: email })]) {
        const escaped = redactRetrospectiveText(raw, { maxChars: 400 });
        assert.doesNotMatch(escaped.text, /dev|example\.com/);
        assert.match(escaped.text, /<REDACTED:EMAIL>/);
        assert.equal(escaped.redactionCount, 1);
      }
    }
    assert.doesNotMatch(redacted.text, new RegExp(homeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    const otherPath = redactRetrospectiveText(
      'Screenshot: /var/folders/private/session/image.png and C:\\Temp\\private\\trace.log',
      { homeDir, maxChars: 400 },
    );
    assert.doesNotMatch(otherPath.text, /\/var\/folders|C:\\Temp\\/);
    assert.match(otherPath.text, /<ABSOLUTE_PATH>/);
    assert.doesNotMatch(otherPath.text, /\$1/);
    const taggedPath = '<cwd>/Volumes/example/project</cwd><root>/home/example/project</root>';
    assert.deepEqual(assertNoKnownSecrets(taggedPath), ['absolute-posix-path']);
    assert.equal(
      redactRetrospectiveText(taggedPath, { homeDir, maxChars: 400 }).text,
      '<cwd><ABSOLUTE_PATH></cwd><root><ABSOLUTE_PATH></root>',
    );
    const publicUrl = 'https://example.test/Users/guide and docs/Users/reference.md';
    assert.equal(redactRetrospectiveText(publicUrl, { maxChars: 400 }).text, publicUrl);
    assert.deepEqual(assertNoKnownSecrets(publicUrl), []);
    const quotedPath = '要求（/Volumes/example/design）和「/home/example/project」';
    assert.deepEqual(assertNoKnownSecrets(quotedPath), ['absolute-posix-path']);
    assert.equal(redactRetrospectiveText(quotedPath).text, '要求（<ABSOLUTE_PATH>）和「<ABSOLUTE_PATH>」');
    const homeMarker = '<root><HOME>/Library/Application Support/project</root>';
    assert.deepEqual(assertNoKnownSecrets(homeMarker), []);
    assert.equal(redactRetrospectiveText(homeMarker).text, homeMarker);
    const legacyPaths = retrospectivePaths({ homeDir, dataRoot: path.join(dataRoot, 'legacy-path-fixture') });
    const legacyState = {
      schemaVersion: 3,
      sessions: { 'unit-fixture': { signals: [{ text: taggedPath }, { text: quotedPath }, { text: homeMarker }] } },
      units: { 'unit-fixture': { fingerprint: 'unchanged-source-fixture' } },
      conversationLedger: { 'unit-fixture': { reflectionHistory: [{ reviewId: 'existing-review' }] } },
    };
    await write(legacyPaths.statePath, JSON.stringify(legacyState));
    const legacyBefore = await digest(legacyPaths.statePath);
    const pathMigrated = await readRetrospectiveState(legacyPaths);
    assert.equal(await digest(legacyPaths.statePath), legacyBefore, 'read-only migration must not write state');
    assert.deepEqual(assertNoKnownSecrets(JSON.stringify(pathMigrated)), []);
    assert.deepEqual(pathMigrated.units, legacyState.units);
    assert.deepEqual(pathMigrated.conversationLedger, legacyState.conversationLedger);
    assert.equal(pathMigrated.stateMigrations.at(-1).changedSignals, 2);
    assert.equal(pathMigrated.sessions['unit-fixture'].signals[2].text, homeMarker);
    await writePrivateJson(legacyPaths.statePath, pathMigrated);
    assert.deepEqual(await readRetrospectiveState(legacyPaths), pathMigrated, 'persisted migration must be idempotent');

    const baseline = await runRetrospective({
      homeDir,
      dataRoot,
      configRoot,
      sharedDeliveryDir: false,
      backfill: true,
      apply: true,
      now: '2026-07-27T05:00:00.000Z',
    });
    assert.equal(baseline.status, 'pass');
    assert.equal(baseline.applied, true);
    assert.equal(baseline.coverage.complete, true);
    assert.equal(baseline.coverage.quality.status, 'pass');
    assert.deepEqual(baseline.coverage.quality.reasons, []);
    assert.equal(baseline.analysis.duplicateUnitCount, 1);
    assert(baseline.candidateCount > 0);
    assert.equal(baseline.outcomeMetrics.schemaVersion, 1);
    assert.equal(baseline.outcomeMetrics.receiptsConsidered, 2);
    assert.equal(baseline.outcomeMetrics.firstPassReceipts, 1);
    assert.equal(baseline.outcomeMetrics.reworkReceipts, 1);
    assert.equal(baseline.outcomeMetrics.blockedReceipts, 0);
    assert.equal(baseline.outcomeMetrics.failedReceipts, 0);
    assert.equal(Boolean(baseline.deliveryPath), true);
    assert.equal(baseline.sharedDeliveryPath, '');
    assert.equal(baseline.fleetReports.reports.length, 1);
    assert.equal(baseline.fleetReports.reports[0].coverage.complete, true);
    assert.equal(await digest(sample.active), beforeDigest, 'source transcript must remain byte-for-byte unchanged');

    const paths = retrospectivePaths({ homeDir, dataRoot, configRoot });
    const stateAfterBaseline = await readRetrospectiveState(paths);
    assert.equal(stateAfterBaseline.schemaVersion, 3);
    assert.equal(Object.keys(stateAfterBaseline.sessions).length, 8);
    assert.equal(Object.keys(stateAfterBaseline.conversationLedger).length, 8);
    assert.equal(
      Object.values(stateAfterBaseline.conversationLedger).filter((entry) => entry.completion.state === 'terminal').length,
      3,
    );
    assert.equal(
      Object.values(stateAfterBaseline.conversationLedger).reduce((sum, entry) => sum + entry.scanCount, 0),
      8,
    );
    assert.equal(
      Object.values(stateAfterBaseline.conversationLedger).reduce((sum, entry) => sum + entry.lifetimeReviewPassCount, 0),
      0,
      'analysis scans must not fabricate completed review passes',
    );
    assert(stateAfterBaseline.candidates.some((candidate) => candidate.category === 'user-correction'));
    assert(stateAfterBaseline.candidates.some((candidate) => (
      candidate.category === 'failure' && candidate.signature === 'permission-access'
    )));
    assert(stateAfterBaseline.candidates
      .filter((candidate) => candidate.systemCoverage)
      .every((candidate) => candidate.systemCoverage.status === 'existing-owner'));
    assert(stateAfterBaseline.candidates
      .filter((candidate) => candidate.category === 'scope-feedback')
      .every((candidate) => candidate.systemCoverage.behaviorVerification.status === 'regression-required'));
    const baselineRun = stateAfterBaseline.runs.at(-1);
    assert.equal(baselineRun.outcomeMetrics.firstPassReceipts, 1);
    assert.equal(baselineRun.outcomeMetrics.reworkReceipts, 1);
    const report = await fs.readFile(baseline.reportPath, 'utf8');
    const packet = await readRetrospectiveReviewPacket({ homeDir, dataRoot, configRoot });
    assert.match(packet, /"outcomeMetrics"/);
    assert.match(packet, /"behaviorVerification"/);
    assert.match(packet, /regression-required/);
    assert.doesNotMatch(
      report,
      /outcomeMetrics|receiptsConsidered|firstPassReceipts|reworkReceipts|blockedReceipts|failedReceipts/,
    );
    assert.deepEqual(assertNoKnownSecrets(`${report}\n${packet}`), []);
    assert.doesNotMatch(report, new RegExp(homeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(report, /sk-abcdefghijklmnopqrstuvwxyz/);
    assert.match(report, /# devrules 周复盘与决策/);
    assert.match(report, /## Agent 自主整理/);
    assert.match(report, /## 需要你决策/);
    assert.match(report, /## 历史决策效果/);
    assert.match(report, /- 我发现：/);
    assert.match(report, /- 方案：/);
    assert.match(report, /- 理由：/);
    const visibleSuggestions = report.match(/^- 我发现：/gm) || [];
    assert(visibleSuggestions.length > 0);
    assert(visibleSuggestions.length <= 5);
    assert.equal((report.match(/^- 方案：/gm) || []).length, visibleSuggestions.length);
    assert.equal((report.match(/^- 理由：/gm) || []).length, visibleSuggestions.length);
    assert.doesNotMatch(report, /candidate-[0-9a-f]+/);
    assert.doesNotMatch(
      report,
      /运行信息|覆盖范围|开发活动概览|候选编号|证据范围|建议落点|验收方式|建议决策|置信度/,
    );
    assert.doesNotMatch(report, /## Improvement Candidates/);
    assert.doesNotMatch(report, /source exists but its private database schema/);
    const reportMode = (await fs.stat(baseline.reportPath)).mode & 0o777;
    const delivery = await fs.readFile(baseline.deliveryPath, 'utf8');
    assert.doesNotMatch(delivery, /candidateId|evidence|private-app|sk-abcdefghijklmnopqrstuvwxyz|\/Users\//);
    const stateMode = (await fs.stat(paths.statePath)).mode & 0o777;
    if (process.platform !== 'win32') {
      assert.equal(reportMode, 0o600);
      assert.equal(stateMode, 0o600);
    }

    const weekly = await runRetrospective({
      homeDir,
      dataRoot,
      configRoot,
      sharedDeliveryDir: false,
      apply: true,
      now: '2026-07-28T05:00:00.000Z',
    });
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'codex').counts.unchanged, 2);
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'codex').counts.duplicate, 1);
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'claude-code').counts.unchanged, 1);
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'factory-droid').counts.unchanged, 1);
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'cursor').counts.unchanged, 1);
    assert.equal(weekly.coverage.sources.find((source) => source.id === 'opencode').counts.unchanged, 1);
    assert.equal(weekly.coverage.complete, true);

    await fs.appendFile(sample.active, `${JSON.stringify({
      timestamp: '2026-07-28T06:00:00.000Z',
      type: 'response_item',
      payload: { type: 'agent_message', message: 'Another timeout error occurred.' },
    })}\n`);
    const incremental = await runRetrospective({
      homeDir,
      dataRoot,
      configRoot,
      sharedDeliveryDir: false,
      apply: true,
      now: '2026-07-29T05:00:00.000Z',
    });
    const codexCoverage = incremental.coverage.sources.find((source) => source.id === 'codex').counts;
    assert.equal(codexCoverage.incremental, 1);
    assert.equal(codexCoverage.unchanged, 1);
    assert.equal(codexCoverage.duplicate, 1);
    assert.equal(incremental.coverage.complete, true, 'incremental units must close coverage accounting');
    assert.equal(incremental.fleetReports.reports[0].coverage.complete, true);
    const status = await retrospectiveStatus({ homeDir, dataRoot, configRoot, sharedDeliveryDir: false });
    assert.equal(status.status, 'pass');
    assert.equal(status.latestReportId, incremental.reportId);
    assert.equal(incremental.reportId, 'weekly-2026-07-29T05-00-00-000Z');
    assert.equal(status.latestQualityStatus, 'pass');
    assert.equal(status.latestCoverageComplete, true);
    assert.equal(status.stateSchemaVersion, 3);
    assert.equal(status.fleetReports.reports.length, 1);
    assert.equal(status.fleetReports.collection.invalidReceiptCount, 0);
    assert.deepEqual([status.conversationLedger.conversationUnitCount, status.conversationLedger.ledgerUnitCount], [7, 8]);
    assert.equal(status.conversationLedger.reviewPassCount, 0);
    const postIncrementalState = await readRetrospectiveState(paths);
    assert.equal(postIncrementalState.runs.at(-1).coverageComplete, true);
    const activeParentLedger = Object.values(postIncrementalState.conversationLedger).find((entry) => (
      entry.sourceId === 'codex'
      && entry.sessionId === 'codex-parent'
      && entry.sourcePresent !== false && entry.completion.state === 'ongoing' && entry.completion.reason === 'recent-source-activity'
    ));
    assert(activeParentLedger, 'a resumed active Codex conversation must return to observing');
    assert.equal(activeParentLedger.state, 'observing');
    assert.equal(activeParentLedger.epochs.length, 0,
      'the active-store replica must not inherit a formal epoch before it is archived');
    const archivedParentLedger = Object.values(postIncrementalState.conversationLedger).find((entry) => (
      entry.sourceId === 'codex'
      && entry.sessionId === 'codex-parent'
      && entry.completion.reason === 'archived-store'
    ));
    assert.equal(archivedParentLedger.epochs.length, 1,
      'the archived replica must preserve its formal epoch history');

    const codexSources = await retrospectiveSources({ homeDir, dataRoot, configRoot, source: 'codex' });
    assert.deepEqual(codexSources.sources.map((source) => source.id), ['codex']);
    assert(codexSources.sources[0].inventory.totalBytes > 0);
    assert(codexSources.sources[0].inventory.largestFileBytes > 0);

    const currentState = await readRetrospectiveState(paths);
    const candidate = currentState.candidates.find((item) => (
      item.governance?.decisionAuthority === 'user' && item.currentPeriodCount > 0
    ));
    assert(candidate, 'an important user-decision candidate must exist');
    const semanticInput = path.join(tempRoot, 'semantic-review.json');
    await write(semanticInput, `${JSON.stringify({
      schemaVersion: 1,
      recordType: 'devrules-retrospective-semantic-review',
      reportId: currentState.latestReportId,
      summary: 'English-only review output must be rejected.',
      findings: [],
    })}\n`);
    await assert.rejects(
      () => importRetrospectiveSemanticReview({
        homeDir,
        dataRoot,
        configRoot,
        file: semanticInput,
      }),
      /must contain Chinese user-facing text/,
    );
    await write(semanticInput, `${JSON.stringify({
      schemaVersion: 1,
      recordType: 'devrules-retrospective-semantic-review',
      reportId: currentState.latestReportId,
      generatedAt: '2026-07-29T05:30:00.000Z',
      analysisMode: 'fixture-model-redacted',
      summary: `重复模式应进入最小工作流改进，但不得包含敏感值 ${sample.token}。`,
      findings: [
        {
          candidateId: candidate.candidateId,
          evidenceAssessment: 'supported',
          inference: `位于 ${homeDir}/private 的证据支持可复用边界，但不支持扩大到无关规则。`,
          minimalChange: '在现有责任工作流中增加一个明确且可测试的检查点。',
          rationale: '聚焦检查点能够覆盖重复证据，同时避免扩大无关规则。',
          verification: ['运行专项自测，并确认后续周期不再出现同类候选。'],
        },
      ],
      noChangeReasons: ['原始对话不得进入共享 devrules。'],
      decisionsRequested: ['仅在人工审阅后决定是否接受。'],
    }, null, 2)}\n`);
    const semanticImport = await importRetrospectiveSemanticReview({
      homeDir,
      dataRoot,
      configRoot,
      file: semanticInput,
      apply: true,
    });
    assert.equal(semanticImport.status, 'pass');
    const stateAfterSemanticImport = await readRetrospectiveState(paths);
    const reviewedCandidate = stateAfterSemanticImport.candidates.find(
      (item) => item.candidateId === candidate.candidateId,
    );
    assert.equal(reviewedCandidate.semanticReview.evidenceAssessment, 'supported');
    const semanticReport = await fs.readFile(incremental.reportPath, 'utf8');
    const semanticReview = await fs.readFile(path.join(paths.semanticReviewsDir, stateAfterSemanticImport.latestSemanticReviewPath), 'utf8');
    assert.match(semanticReport, /## 补充建议/);
    assert.match(semanticReport, /- 我发现：/);
    assert.match(semanticReport, /- 方案：/);
    assert.match(semanticReport, /- 理由：/);
    assert.doesNotMatch(semanticReport, /candidate-[0-9a-f]+/);
    assert.doesNotMatch(
      semanticReport,
      /证据评估|分析模式|生成时间|验收方式/,
    );
    assert.deepEqual(assertNoKnownSecrets(`${semanticReport}\n${semanticReview}`), []);
    assert.doesNotMatch(semanticReport, /sk-abcdefghijklmnopqrstuvwxyz/);
    assert.doesNotMatch(semanticReview, new RegExp(homeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    await assert.rejects(
      () => decideRetrospectiveCandidate({
        homeDir,
        dataRoot,
        configRoot,
        candidate: candidate.candidateId,
        decision: 'reviewed',
        actor: 'agent',
        reason: 'fixture Agent attempted to decide an important candidate',
      }),
      /important and requires a user decision/,
    );
    const decision = await decideRetrospectiveCandidate({
      homeDir,
      dataRoot,
      configRoot,
      candidate: candidate.candidateId,
      decision: 'reviewed',
      reason: 'fixture review accepted the generalized pattern',
      apply: true,
      now: '2026-07-29T06:00:00.000Z',
    });
    assert.equal(decision.candidate.lifecycle, 'reviewed');
    assert.equal(decision.candidate.decisionActor, 'user');

    await write(path.join(sample.project, 'devrules', 'memory', 'evolution-suggestions.md'), '# Evolution Suggestions\n');
    await assert.rejects(() => promoteRetrospectiveCandidate({
      homeDir, dataRoot, configRoot, candidate: candidate.candidateId, repo: sample.project,
    }), /outcome-evidence/);
    const promotion = await promoteRetrospectiveCandidate({
      homeDir,
      dataRoot,
      configRoot,
      candidate: candidate.candidateId,
      repo: sample.project,
      outcomeEvidence: 'receipt:fixture-regression-pass',
      rollbackIdentity: 'rollback:remove-candidate-marker',
      apply: true,
      now: '2026-07-29T07:00:00.000Z',
    });
    assert.equal(promotion.status, 'pass');
    const suggestion = await fs.readFile(promotion.target, 'utf8');
    assert.match(suggestion, new RegExp(`RETROSPECTIVE-CANDIDATE:${candidate.candidateId}`));
    assert.match(suggestion, /增加一个明确且可测试的检查点/);
    assert.doesNotMatch(suggestion, /permission denied|timeout error|private-app/);
    const promotionAgain = await promoteRetrospectiveCandidate({
      homeDir,
      dataRoot,
      configRoot,
      candidate: candidate.candidateId,
      repo: sample.project,
      outcomeEvidence: 'receipt:fixture-regression-pass',
      rollbackIdentity: 'rollback:remove-candidate-marker',
      apply: true,
      now: '2026-07-29T08:00:00.000Z',
    });
    assert.equal(promotionAgain.actions.length, 0, 'promotion must be idempotent');
    const monitoringRun = await runRetrospective({
      homeDir,
      dataRoot,
      configRoot,
      sharedDeliveryDir: false,
      apply: true,
      now: '2026-08-05T05:00:00.000Z',
    });
    assert.equal(monitoringRun.status, 'pass');
    const monitoredState = await readRetrospectiveState(paths);
    const monitoredCandidate = monitoredState.candidates.find(
      (item) => item.candidateId === candidate.candidateId,
    );
    assert.equal(monitoredCandidate.lifecycle, 'reviewed');
    assert.equal(monitoredCandidate.promotion.enforcement, 'advisory');
    assert.equal(monitoredCandidate.semanticReview.evidenceAssessment, 'supported');
    assert.equal(monitoredCandidate.effectiveness.assessment, 'awaiting-effective-runtime');

    const unusedHome = path.join(tempRoot, 'dry-run-home');
    const dryRun = await runRetrospective({
      homeDir: unusedHome,
      dataRoot: path.join(tempRoot, 'dry-run-data'),
      configRoot: path.join(tempRoot, 'dry-run-config'),
      sharedDeliveryDir: false,
      apply: false,
      now: '2026-07-30T05:00:00.000Z',
    });
    assert.equal(dryRun.applied, false);
    await assert.rejects(fs.access(path.join(tempRoot, 'dry-run-data')), /ENOENT/);

    await verifyRetrospectiveScheduler({ tempRoot, homeDir, dataRoot, configRoot });

    const priorRun = await runRetrospective({ homeDir, dataRoot, configRoot,
      sharedHealthDir: false, sharedDeliveryDir: false, apply: true, now: '2026-07-29T20:00:00.000Z' });
    const priorReport = await fs.readFile(priorRun.reportPath, 'utf8');
    const laterRun = await runRetrospective({ homeDir, dataRoot, configRoot,
      sharedHealthDir: false, sharedDeliveryDir: false, apply: true, now: '2026-07-29T20:01:00.000Z' });
    assert.notEqual(priorRun.reportId, laterRun.reportId, 'same-day runs must retain separate evidence');
    assert.equal(await fs.readFile(priorRun.reportPath, 'utf8'), priorReport, 'later run must not overwrite prior evidence');
    console.log('retrospective selftest: PASS');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
