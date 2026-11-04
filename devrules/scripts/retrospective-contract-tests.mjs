// Repository governance and pure extraction/ledger contracts; no tests run on import.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRetrospectiveEventAccumulator } from './devrules-lib/retrospective-analysis.mjs';
import { assertNoKnownSecrets, redactRetrospectiveText } from './devrules-lib/retrospective-privacy.mjs';
import { observeRetrospectiveConversation, recordRetrospectiveReviewPass } from './devrules-lib/retrospective-ledger.mjs';
import { reconcileRetrospectiveSystemCoverage } from './devrules-lib/retrospective-system-coverage.mjs';

export async function assertRepositoryContract() {
  const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [
    config,
    routing,
    workflow,
    governance,
    reportTemplate,
    semanticHeartbeatTemplate,
    cliHelp,
  ] = await Promise.all([
    fs.readFile(path.join(templateRoot, 'config.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(templateRoot, 'routing', 'domains', 'devrules-system.json'), 'utf8').then(JSON.parse),
    fs.readFile(path.join(templateRoot, 'workflows', 'devrules-retrospective.md'), 'utf8'),
    fs.readFile(path.join(templateRoot, 'rules', 'retrospective-evidence-governance.md'), 'utf8'),
    fs.readFile(path.join(templateRoot, 'templates', 'devrules', 'retrospective-report.template.md'), 'utf8'),
    fs.readFile(path.join(templateRoot, 'templates', 'devrules', 'retrospective-semantic-heartbeat.prompt.md'), 'utf8'),
    fs.readFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'cli-help.mjs'), 'utf8'),
  ]);
  assert.equal(config.retrospective.enabledByDefault, true);
  assert.equal(config.retrospective.externalSemanticAnalysisDefault, false);
  const route = routing.nodes.find((node) => node.id === 'devrules-retrospective');
  assert(route, 'retrospective route must be declared');
  assert.equal(route.activation, 'explicit');
  assert.equal(route.side_effects, 'local');
  assert(route.read.some((entry) => entry.target === 'devrules/rules/retrospective-evidence-governance.md'));
  assert.equal(new Set(routing.nodes.map((node) => node.order)).size, routing.nodes.length);
  assert.match(workflow, /## Stage Acceptance/);
  assert.match(workflow, /weekly Codex\s+heartbeat/i);
  assert.match(workflow, /model-capable semantic execution surface/i);
  assert.match(workflow, /must consume[\s\S]*semantic-review-request/i);
  assert.doesNotMatch(workflow, /heartbeat may summarize only this `fleetReports` surface/i);
  assert.match(semanticHeartbeatTemplate, /conversation-review --plan --limit 20/i);
  assert.match(semanticHeartbeatTemplate, /never semantic review/i);
  assert.match(semanticHeartbeatTemplate, /If no reflection record advanced/i);
  const decisionReconciliation = workflow.split('### Reconcile Before Requesting A Decision')[1]?.split('\n## ')[0];
  assert(decisionReconciliation, 'weekly candidates need reconciliation before another user decision request');
  for (const contract of [
    /prior user decisions, current canonical behavior, and existing commits and PRs/i,
    /same title, category, theme, or similar wording is not proof/i,
    /accepted but unfinished.*continue within the existing authorization/i,
    /already implemented.*report the actual delivery/i,
    /new or materially expanded scope.*specific remaining delta/i,
    /unresolved mapping.*not a new approval request/i,
    /decisionItems.*not an approval-ready count/i,
    /must not open private artifacts or raw conversations/i,
    /PR submission, merge, activation, and observed effectiveness are distinct/i,
  ]) assert.match(decisionReconciliation.replace(/\s+/g, ' '), contract);
  const acceptedDelivery = workflow.split('### Accepted Proposal To PR')[1]?.split('\n## ')[0];
  assert(acceptedDelivery, 'accepted retrospective proposals need an explicit PR delivery continuation');
  for (const contract of [
    /real user acceptance/i,
    /not infer acceptance from a report, candidate state, or scheduled prompt/i,
    /without repeated step-by-step confirmation/i,
    /existing commits and PRs/i,
    /root cause/i,
    /task-owned feature branch/i,
    /self-iteration-delivery\.md/,
    /git-multi-device-sync\.md/,
    /private decision record/i,
    /remote head/i,
    /does not authorize merge, release, or deployment/i,
    /empty PR/i,
  ]) assert.match(acceptedDelivery.replace(/\s+/g, ' '), contract);
  assert.match(governance, /transcripts are private evidence sources, not devrules memory/i);
  assert.match(governance, /unsupported-schema/);
  assert.match(governance, /redacted weekly delivery\s+shard/i);
  assert.match(reportTemplate, /# devrules 周复盘与决策/);
  assert.match(reportTemplate, /## Agent 自主整理/);
  assert.match(reportTemplate, /## 需要你决策/);
  assert.match(reportTemplate, /## 历史决策效果/);
  assert.match(reportTemplate, /- 我发现：/);
  assert.match(reportTemplate, /- 方案：/);
  assert.match(reportTemplate, /- 理由：/);
  assert.doesNotMatch(
    reportTemplate,
    /运行信息|覆盖范围|开发活动概览|候选编号|证据范围|建议落点|验收方式/,
  );
  assert.match(cliHelp, /retrospective import-review/);
  assert.match(cliHelp, /retrospective ensure-agent/);
  const reconciled = reconcileRetrospectiveSystemCoverage([
    {
      category: 'scope-feedback',
      theme: 'scope',
      recommendation: 'add another scope rule',
      rationale: 'fixture',
    },
    {
      category: 'repeated-manual-work',
      theme: 'automation',
      recommendation: 'add another automation rule',
      rationale: 'fixture',
    },
  ], templateRoot);
  assert(reconciled.every((candidate) => candidate.systemCoverage.status === 'existing-owner'));
  assert.equal(reconciled[0].systemCoverage.coverageKind, 'owner-presence');
  assert.equal(reconciled[0].systemCoverage.behaviorVerification.status, 'regression-required');
  assert.equal(reconciled[0].systemCoverage.behaviorVerification.profile, 'scope-discipline');
  assert.equal(reconciled[1].systemCoverage.behaviorVerification.status, 'not-required');
  assert.doesNotMatch(reconciled[0].recommendation, /加一道|新增.*规则/);
  assert.match(reconciled[0].recommendation, /不能仅凭文件存在认定行为有效/);
  assert.match(reconciled[1].recommendation, /现有.*自动化工作流/);
}

export function verifyRetrospectiveAnalysisContract() {
  const extraction = createRetrospectiveEventAccumulator();
  extraction.consume({
    evidenceRef: 'injected',
    role: 'user',
    timestamp: '2026-07-27T00:00:00.000Z',
    text: '<system-reminder>IMPORTANT: current date.</system-reminder>',
  });
  extraction.consume({
    evidenceRef: 'negated',
    role: 'assistant',
    timestamp: '2026-07-27T00:01:00.000Z',
    text: '当前没有错误输出，扫描仍在正常运行。',
  });
  extraction.consume({
    evidenceRef: 'delegation',
    role: 'user',
    timestamp: '2026-07-27T00:01:30.000Z',
    text: 'Treat the parent assignment as a context-rich handoff. Do not repeat analysis.',
  });
  extraction.consume({
    evidenceRef: 'failure',
    role: 'tool-output',
    timestamp: '2026-07-27T00:02:00.000Z',
    text: 'Command failed with permission denied while opening the database.',
  });
  const extracted = extraction.finish({ sessionId: 'extractor', lastAt: '2026-07-27T00:02:00.000Z' });
  assert.equal(extracted.eventCount, 2);
  assert.equal(extracted.categoryCounts.failure, 1);

  const tokenLikeFragment = `sk-${'a'.repeat(24)}`;
  const protectedPrefix = `x${tokenLikeFragment}`;
  const boundaryText = `${protectedPrefix}${'.'.repeat(181 - protectedPrefix.length - 1)} failed`;
  const sanitizedBoundary = redactRetrospectiveText(boundaryText, { maxChars: 400 });
  assert.equal(sanitizedBoundary.text, boundaryText);
  assert.deepEqual(assertNoKnownSecrets(sanitizedBoundary.text), []);
  const boundaryExtraction = createRetrospectiveEventAccumulator();
  boundaryExtraction.consume({
    evidenceRef: 'derived-window-boundary',
    role: 'tool-output',
    timestamp: '2026-07-27T00:03:00.000Z',
    text: sanitizedBoundary.text,
    redactionCount: sanitizedBoundary.redactionCount,
    truncated: sanitizedBoundary.truncated,
  });
  const boundarySignals = boundaryExtraction.finish({
    sessionId: 'derived-window-boundary',
    lastAt: '2026-07-27T00:03:00.000Z',
  }).signals;
  assert.equal(boundarySignals.length, 1);
  assert.deepEqual(
    assertNoKnownSecrets(JSON.stringify(boundarySignals)),
    [],
    'derived evidence windows must be re-redacted after slicing changes token boundaries',
  );

  const terminalSession = {
    sourceId: 'codex',
    sessionId: 'ledger-fixture',
    projectRef: 'project-fixture',
    completion: {
      state: 'terminal',
      reason: 'archived-store',
      finality: 'archive-confirmed',
      observedAt: '2026-07-27T00:04:00.000Z',
    },
  };
  const firstLedgerScan = observeRetrospectiveConversation(null, {
    unitRef: 'unit-fixture',
    session: terminalSession,
    contentFingerprint: 'sha256:first',
    observedAt: '2026-07-27T00:05:00.000Z',
  });
  assert.equal(firstLedgerScan.scanCount, 1);
  assert.equal(firstLedgerScan.activeReviewPassCount, 0);
  assert.equal(firstLedgerScan.epochs.length, 1);
  const secondLedgerScan = observeRetrospectiveConversation(firstLedgerScan, {
    unitRef: 'unit-fixture',
    session: terminalSession,
    contentFingerprint: 'sha256:first',
    observedAt: '2026-07-28T00:05:00.000Z',
  });
  assert.equal(secondLedgerScan.scanCount, 2);
  assert.equal(secondLedgerScan.activeReviewPassCount, 0, 'scanning must never count as a review pass');
  assert.equal(secondLedgerScan.epochs.length, 1, 'an unchanged terminal snapshot must retain one epoch');
  const reviewedLedger = recordRetrospectiveReviewPass(secondLedgerScan, {
    perspectiveId: 'failure-automation-v1',
    reviewedAt: '2026-07-28T00:06:00.000Z',
    pipelineSchemaVersion: 8,
    runtime: { templateId: 'jojonax/devrules', version: '5.43.0', revision: 254 },
    findingRefs: ['finding-one'],
    dispositions: ['shared-candidate'],
  });
  assert.equal(reviewedLedger.scanCount, 2);
  assert.equal(reviewedLedger.activeReviewPassCount, 1);
  const thirdLedgerScan = observeRetrospectiveConversation(reviewedLedger, {
    unitRef: 'unit-fixture',
    session: terminalSession,
    contentFingerprint: 'sha256:first',
    observedAt: '2026-07-29T00:05:00.000Z',
  });
  assert.equal(thirdLedgerScan.scanCount, 3);
  assert.equal(thirdLedgerScan.activeReviewPassCount, 1, 'later scans must preserve, not increment, review history');
  assert.equal(thirdLedgerScan.state, 'reviewed');
  const reopenedLedger = observeRetrospectiveConversation(thirdLedgerScan, {
    unitRef: 'unit-fixture',
    session: {
      ...terminalSession,
      completion: { state: 'ongoing', reason: 'active-store-no-terminal-marker', observedAt: '2026-07-30T00:05:00.000Z' },
    },
    contentFingerprint: 'sha256:resumed',
    observedAt: '2026-07-30T00:05:00.000Z',
  });
  assert.equal(reopenedLedger.state, 'observing');
  assert.equal(reopenedLedger.activeEpochId, '');
  assert.equal(reopenedLedger.epochs[0].state, 'reopened');
  const secondEpoch = observeRetrospectiveConversation(reopenedLedger, {
    unitRef: 'unit-fixture',
    session: {
      ...terminalSession,
      completion: {
        state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed',
        observedAt: '2026-07-31T00:05:00.000Z',
      },
    },
    contentFingerprint: 'sha256:resumed',
    observedAt: '2026-07-31T00:05:00.000Z',
  });
  assert.equal(secondEpoch.epochs.length, 2);
  assert.equal(secondEpoch.activeReviewPassCount, 0, 'a reopened terminal epoch starts with fresh review history');
  assert.equal(secondEpoch.lifetimeReviewPassCount, 1, 'prior epoch history remains auditable');

}
