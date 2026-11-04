#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runRetrospective } from './devrules-lib/retrospective-command.mjs';
import {
  retrospectiveLedgerSummary,
  retrospectiveReviewQueues,
} from './devrules-lib/retrospective-ledger.mjs';
import {
  readRetrospectiveState,
  retrospectivePaths,
} from './devrules-lib/retrospective-storage.mjs';
import { assertNoKnownSecrets } from './devrules-lib/retrospective-privacy.mjs';
import { queryWorkReceipts } from './devrules-lib/work-receipts.mjs';

async function write(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, value);
}

function piLines({ sessionId, cwd, goalStatus = '' }) {
  const values = [
    {
      type: 'session',
      id: sessionId,
      cwd,
      timestamp: '2026-08-01T00:00:00.000Z',
    },
    {
      type: 'message',
      id: `${sessionId}-user-message`,
      timestamp: '2026-08-01T00:01:00.000Z',
      message: { role: 'user', content: [{ type: 'text', text: '请把重复检查自动化并验证结果。' }] },
    },
    {
      type: 'message',
      id: `${sessionId}-assistant-message`,
      timestamp: '2026-08-01T00:02:00.000Z',
      message: { role: 'assistant', content: [{ type: 'text', text: '已完成实现并运行验证。' }] },
    },
  ];
  if (goalStatus) {
    values.push({
      type: 'custom',
      customType: 'devrules-goal',
      timestamp: '2026-08-01T00:03:00.000Z',
      data: { goal: { status: goalStatus } },
    });
  }
  return `${values.map(JSON.stringify).join('\n')}\n`;
}

function sourceDescriptor(root) {
  return [{
    id: 'pi-agent',
    adapter: 'pi-jsonl',
    roots: [root],
    extensions: ['.jsonl'],
    quiescentAfterDays: 7,
  }];
}

async function createReceiptCorpus(dataRoot) {
  const directory = path.join(dataRoot, 'opaque-project');
  await fs.mkdir(directory, { recursive: true });
  for (let index = 0; index < 205; index += 1) {
    await fs.writeFile(path.join(directory, `receipt-${String(index).padStart(3, '0')}.json`), `${JSON.stringify({
      schemaVersion: 1,
      recordType: 'devrules-work-receipt',
      receiptId: `receipt-${String(index).padStart(12, '0')}`,
      repoRef: 'project-unmatched-fixture',
      completedAt: new Date(Date.UTC(2026, 7, 1, 0, 0, index)).toISOString(),
      verification: [{ status: 'pass' }],
    })}\n`);
  }
  await fs.writeFile(path.join(directory, 'malformed.json'), '{not-json\n');
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-incremental-'));
  try {
    const homeDir = path.join(tempRoot, 'home');
    const sourceRoot = path.join(homeDir, '.pi', 'agent', 'sessions');
    const projectRoot = path.join(tempRoot, 'project');
    const terminalFile = path.join(sourceRoot, 'terminal.jsonl');
    const activeGoalFile = path.join(sourceRoot, 'active-goal.jsonl');
    const dataRoot = path.join(tempRoot, 'retrospective-data');
    const configRoot = path.join(tempRoot, 'retrospective-config');
    const workReceiptDataRoot = path.join(tempRoot, 'work-receipts');
    await fs.mkdir(projectRoot, { recursive: true });
    await write(terminalFile, piLines({ sessionId: 'pi-stable-session', cwd: projectRoot }));
    await write(activeGoalFile, piLines({ sessionId: 'pi-active-goal', cwd: projectRoot, goalStatus: 'active' }));
    const oldTime = new Date('2026-08-01T00:04:00.000Z');
    await fs.utimes(terminalFile, oldTime, oldTime);
    await fs.utimes(activeGoalFile, oldTime, oldTime);
    await createReceiptCorpus(workReceiptDataRoot);

    const bounded = await queryWorkReceipts({ dataRoot: workReceiptDataRoot, limit: 200 });
    assert.equal(bounded.count, 200);
    assert.equal(bounded.totalCount, 205);
    assert.equal(bounded.truncated, true);
    assert.equal(bounded.malformedCount, 1);
    const completeReceipts = await queryWorkReceipts({ dataRoot: workReceiptDataRoot, all: true });
    assert.equal(completeReceipts.count, 205);
    assert.equal(completeReceipts.truncated, false);
    assert.equal(completeReceipts.malformedCount, 1);

    const common = {
      homeDir,
      dataRoot,
      configRoot,
      workReceiptDataRoot,
      sourceDescriptors: sourceDescriptor(sourceRoot),
      backfill: true,
      apply: true,
      reviewEligible: true,
      sharedHealthDir: false,
      devrulesRuntime: { templateId: 'jojonax/devrules', version: '5.44.0', revision: 255 },
    };
    const baseline = await runRetrospective({ ...common, now: '2026-08-29T03:00:00.000Z' });
    const baselineCounts = baseline.coverage.sources[0].counts;
    assert.equal(baselineCounts.analyzed, 2);
    assert(baselineCounts.parsedBytes > 0);
    assert.equal(baseline.outcomeMetrics.availableReceipts, 205);
    assert.equal(baseline.outcomeMetrics.malformedReceipts, 1);
    assert(baseline.coverage.quality.reasons.includes('work-receipts:malformed=1'));
    assert.equal(baseline.review.completedPassCount, 0);

    const paths = retrospectivePaths({ homeDir, dataRoot, configRoot });
    const baselineState = await readRetrospectiveState(paths);
    assert.equal(baselineState.schemaVersion, 3);
    assert.equal(path.basename(baselineState.latestReportPath), baselineState.latestReportPath);
    assert.deepEqual(assertNoKnownSecrets(JSON.stringify(baselineState)), []);
    assert.equal(baselineState.candidates.some((candidate) => (
      ['episodes', 'signals', 'familyRefs', 'projectLabels'].some((key) => Object.hasOwn(candidate, key))
    )), false);
    const terminalSession = Object.values(baselineState.sessions)
      .find((session) => session.sessionId === 'pi-stable-session');
    const activeGoalSession = Object.values(baselineState.sessions)
      .find((session) => session.sessionId === 'pi-active-goal');
    assert.equal(terminalSession.completion.reason, 'quiescent-after-7-days');
    assert.equal(terminalSession.completion.finality, 'provisional');
    assert.equal(activeGoalSession.completion.reason, 'active-goal');
    assert.equal(activeGoalSession.completion.state, 'ongoing');
    const originalProjectRef = terminalSession.projectRef;

    await fs.appendFile(terminalFile, `${JSON.stringify({
      type: 'message',
      id: 'new-message-must-not-replace-session-id',
      timestamp: '2026-08-29T03:30:00.000Z',
      message: { role: 'user', content: [{ type: 'text', text: '继续处理一个新增步骤。' }] },
    })}\n`);
    const incremental = await runRetrospective({ ...common, now: '2026-08-29T04:00:00.000Z' });
    const incrementalCounts = incremental.coverage.sources[0].counts;
    assert.equal(incrementalCounts.incremental, 1);
    assert.equal(incrementalCounts.unchanged, 1);
    assert(incrementalCounts.parsedBytes > 0);
    assert(incrementalCounts.parsedBytes < baselineCounts.parsedBytes);
    assert.equal(incremental.review.completedPassCount, 0);
    const incrementalState = await readRetrospectiveState(paths);
    const resumed = Object.values(incrementalState.sessions)
      .find((session) => session.sessionId === 'pi-stable-session');
    assert(resumed, 'incremental JSONL parsing must preserve the source session identity');
    assert.equal(resumed.projectRef, originalProjectRef);
    assert.equal(resumed.completion.state, 'ongoing');
    const resumedLedger = Object.values(incrementalState.conversationLedger)
      .find((entry) => entry.sessionId === 'pi-stable-session');
    assert.equal(resumedLedger.queueState, 'observing');
    assert.equal(resumedLedger.epochs.length, 0,
      'a provisional quiescence observation must not create or reopen a formal epoch');

    await fs.rm(terminalFile);
    await runRetrospective({ ...common, now: '2026-08-29T05:00:00.000Z' });
    const missingState = await readRetrospectiveState(paths);
    assert.equal(Object.keys(missingState.sessions).length, 1);
    assert.equal(Object.keys(missingState.units).length, 1);
    const missingLedger = Object.values(missingState.conversationLedger)
      .find((entry) => entry.sessionId === 'pi-stable-session');
    assert.equal(missingLedger.sourcePresent, false);
    assert.equal(missingLedger.lastSourceAbsentAt, '2026-08-29T05:00:00.000Z');
    const queue = retrospectiveReviewQueues(missingState.conversationLedger, {
      now: '2026-09-20T00:00:00.000Z',
    });
    assert.equal(queue.work.length, 0, 'absent and active conversations must not consume review passes');
    assert.equal(retrospectiveLedgerSummary(missingState.conversationLedger, {
      now: '2026-09-20T00:00:00.000Z',
    }).absentCount, 1);

    console.log('retrospective incremental lifecycle selftest: PASS');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
