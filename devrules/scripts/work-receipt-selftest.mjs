#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  queryWorkReceipts,
  recordWorkReceipt,
  showWorkReceipt,
} from './devrules-lib/work-receipts.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-work-receipt-'));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private-data');
try {
  await fs.mkdir(repo);
  execFileSync('git', ['init', '-q', repo]);
  execFileSync('git', ['-C', repo, 'config', 'user.name', 'Test']);
  execFileSync('git', ['-C', repo, 'config', 'user.email', 'test@example.invalid']);
  await fs.writeFile(path.join(repo, 'README.md'), 'fixture\n');
  execFileSync('git', ['-C', repo, 'add', 'README.md']);
  execFileSync('git', ['-C', repo, 'commit', '-qm', 'fixture']);
  const raw = {
    completedAt: '2026-07-27T10:00:00.000Z',
    objective: '实现参考图复刻闭环',
    summary: `完成工作；本地路径 ${root} 不应进入回执。`,
    changedPaths: ['workflows/reference-ui-reproduction.md'],
    verification: [{
      command: `node ${root}/check.mjs`,
      status: 'pass',
      summary: '专项测试通过',
    }],
    artifacts: ['artifacts/comparison.png'],
    limitations: [],
  };
  const dryRun = await recordWorkReceipt(raw, { repo, dataRoot, homeDir: root });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(await fs.stat(dataRoot).then(() => true).catch(() => false), false);
  assert.doesNotMatch(JSON.stringify(dryRun.receipt), new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const recorded = await recordWorkReceipt(raw, { repo, dataRoot, homeDir: root, apply: true });
  assert.equal(recorded.status, 'recorded');
  const target = recorded.action.path;
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(target)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.dirname(target))).mode & 0o777, 0o700);
  }

  const repeated = await recordWorkReceipt(raw, { repo, dataRoot, homeDir: root, apply: true });
  assert.equal(repeated.status, 'current');
  const repeatedAtAnotherTime = await recordWorkReceipt(
    { ...raw, completedAt: undefined },
    { repo, dataRoot, homeDir: root, apply: true, now: '2026-07-28T10:00:00.000Z' },
  );
  assert.equal(repeatedAtAnotherTime.status, 'current');
  const listed = await queryWorkReceipts({ repo, dataRoot, homeDir: root });
  assert.equal(listed.count, 1);
  const searched = await queryWorkReceipts({ query: '参考图', dataRoot, homeDir: root });
  assert.equal(searched.count, 1);
  const shown = await showWorkReceipt(recorded.receipt.receiptId, { dataRoot, homeDir: root });
  assert.equal(shown.receipt.summary.includes('<HOME>'), true);

  const review = await recordWorkReceipt({
    ...raw,
    objective: '审查当前变更并识别模型容易遗漏的风险',
    summary: '已完成有界代码审查；未保存代码或评论正文。',
    review: {
      targetKind: 'local-changes',
      attention: ['behavior-contract', 'state-concurrency-lifecycle'],
      findings: {
        verifiedBlocking: 1,
        verifiedImprovement: 0,
        preference: 0,
        unsupported: 1,
        needsContext: 0,
      },
      coverage: 'limited',
      prompt: 'must not persist',
      comments: ['must not persist'],
    },
    limitations: ['未运行项目集成测试。'],
  }, { repo, dataRoot, homeDir: root });
  assert.deepEqual(review.receipt.review.attention, [
    'behavior-contract',
    'state-concurrency-lifecycle',
  ]);
  assert.equal(review.receipt.review.findings.unsupported, 1);
  assert.equal(review.receipt.review.coverage, 'limited');
  assert.deepEqual(Object.keys(review.receipt.review), ['targetKind', 'attention', 'findings', 'coverage']);
  assert.doesNotMatch(JSON.stringify(review.receipt.review), new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const specificationReview = await recordWorkReceipt({
    ...raw,
    objective: '分别审查工程完整性与规格一致性',
    summary: '三个明确规格声明均已评估；一个可执行偏差被确认。',
    review: {
      targetKind: 'pull-request',
      attention: ['behavior-contract', 'complexity-containment', 'spec-fidelity', 'test-evidence'],
      findings: {
        verifiedBlocking: 1,
        verifiedImprovement: 0,
        preference: 0,
        unsupported: 0,
        needsContext: 0,
      },
      coverage: 'sufficient',
      dimensions: {
        engineeringIntegrity: { result: 'no-confirmed-findings', coverage: 'sufficient' },
        specificationFidelity: { result: 'changes-requested', coverage: 'sufficient' },
      },
      specClaims: { declared: 3, assessed: 3, driftFindings: 1 },
      requirementText: 'must not persist',
    },
    changeProof: {
      consequence: 'consequential',
      preChangeWitness: 'captured',
      criticalPath: 'pass',
      boundaries: ['entry', 'state', 'caller-visible-result', 'recovery'],
      notes: 'must not persist',
    },
  }, { repo, dataRoot, homeDir: root });
  assert.deepEqual(specificationReview.receipt.review.specClaims, {
    declared: 3,
    assessed: 3,
    driftFindings: 1,
  });
  assert.deepEqual(specificationReview.receipt.changeProof.boundaries, [
    'caller-visible-result', 'entry', 'recovery', 'state',
  ]);
  assert.doesNotMatch(JSON.stringify(specificationReview.receipt), /must not persist/);

  await assert.rejects(
    () => recordWorkReceipt({
      ...raw,
      review: {
        targetKind: 'pull-request',
        attention: ['spec-fidelity'],
        findings: {},
        coverage: 'sufficient',
        specClaims: { declared: 1, assessed: 1, driftFindings: 0 },
      },
    }, { repo, dataRoot, homeDir: root }),
    /dimensions are required/,
  );

  await assert.rejects(
    () => recordWorkReceipt({
      ...raw,
      changeProof: {
        consequence: 'consequential',
        preChangeWitness: 'captured',
        criticalPath: 'not-applicable',
        boundaries: [],
      },
    }, { repo, dataRoot, homeDir: root }),
    /requires an applicable criticalPath/,
  );

  await assert.rejects(
    () => recordWorkReceipt({
      ...raw,
      review: {
        targetKind: 'local-changes',
        attention: ['raw project secret or free-form prompt'],
        findings: {},
        coverage: 'sufficient',
      },
    }, { repo, dataRoot, homeDir: root }),
    /known lens ids/,
  );

  await assert.rejects(
    () => recordWorkReceipt({ ...raw, changedPaths: ['/private/secret'] }, { repo, dataRoot, homeDir: root }),
    /repository-relative/,
  );
  const secretRedacted = await recordWorkReceipt({
    ...raw,
    objective: 'token sk-abcdefghijklmnopqrstuvwxyz',
  }, { repo, dataRoot, homeDir: root });
  assert.match(secretRedacted.receipt.objective, /<REDACTED:TOKEN>/);
  assert.doesNotMatch(JSON.stringify(secretRedacted.receipt), /sk-abcdefghijklmnopqrstuvwxyz/);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('work receipt selftest: PASS');
