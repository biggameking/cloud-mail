#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeRetrospectiveSessions } from './devrules-lib/retrospective-analysis.mjs';
import { runRetrospective } from './devrules-lib/retrospective-command.mjs';
import { buildRetrospectiveExecutionChains } from './devrules-lib/retrospective-execution-chain.mjs';
import { observeRetrospectiveConversation } from './devrules-lib/retrospective-ledger.mjs';
import { applyRetrospectiveReviewPasses } from './devrules-lib/retrospective-review-engine.mjs';
import {
  readRetrospectiveState,
  retrospectivePaths,
} from './devrules-lib/retrospective-storage.mjs';
import { reconcileRetrospectiveSystemCoverage } from './devrules-lib/retrospective-system-coverage.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runtime = { templateId: 'example/devrules', version: '2.0.0', revision: 20 };

function signal(id, category, role, timestamp, options = {}) {
  return {
    signalRef: `signal-${id}`,
    evidenceRef: `evidence-${id}`,
    category,
    owner: options.owner || (category === 'repeated-manual-work'
      ? 'script-workflow-or-template'
      : 'verification'),
    strength: role === 'user' ? 'direct' : 'moderate',
    theme: options.theme || (category === 'repeated-manual-work' ? 'automation' : 'verification'),
    signature: options.signature || (category === 'repeated-manual-work'
      ? 'automation-request'
      : 'completion-evidence'),
    role,
    timestamp,
    text: options.text || `${category} fixture evidence`,
    devrulesRuntime: runtime,
  };
}

function family(overrides = {}) {
  return {
    familyRef: overrides.familyRef || 'family-fixture',
    unitRefs: overrides.unitRefs || ['unit-fixture'],
    projectRefs: ['portfolio-project-fixture'],
    receiptProjectRefs: ['project-receipt-fixture'],
    firstAt: '2026-08-01T09:00:00.000Z',
    lastAt: '2026-08-01T10:00:00.000Z',
    assistantEventCount: 2,
    toolEventCount: 2,
    implementationIntent: true,
    signals: overrides.signals || [
      signal('directive', 'repeated-manual-work', 'user', '2026-08-01T09:00:00.000Z'),
      signal('verification', 'verification-evidence', 'tool-output', '2026-08-01T10:00:00.000Z'),
    ],
    ...overrides,
  };
}

function receipt(id, verification) {
  return {
    receiptId: `receipt-${id}`,
    repoRef: 'project-receipt-fixture',
    completedAt: '2026-08-01T11:00:00.000Z',
    headSha: 'a'.repeat(40),
    verification,
  };
}

function terminalEntry(unitRef, sessionId, observedAt, fingerprint) {
  return observeRetrospectiveConversation(null, {
    unitRef,
    session: {
      sourceId: 'codex',
      sessionId,
      completion: {
        state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed', observedAt,
      },
    },
    contentFingerprint: fingerprint,
    observedAt,
    pipelineSchemaVersion: 11,
  });
}

const firstPassReceipt = receipt('1'.repeat(20), [
  { command: 'node test.mjs', status: 'pass', summary: 'passed' },
]);
const firstPassChain = buildRetrospectiveExecutionChains([family()], [firstPassReceipt])[0];
assert.equal(firstPassChain.coverage, 'complete');
assert.equal(firstPassChain.outcome, 'verified-first-pass');
assert.equal(firstPassChain.stages.checkpoint.status, 'receipt-observed');
assert.deepEqual(firstPassChain.stages.outcome.receiptRefs, [firstPassReceipt.receiptId]);

const reworkReceipt = receipt('2'.repeat(20), [
  { command: 'node test.mjs', status: 'fail', summary: 'failed first' },
  { command: 'node test.mjs', status: 'pass', summary: 'passed after repair' },
]);
const reworkChain = buildRetrospectiveExecutionChains([family()], [reworkReceipt])[0];
assert.equal(reworkChain.outcome, 'reworked');

const missingDirective = buildRetrospectiveExecutionChains([family({
  signals: [signal('verification-only', 'verification-evidence', 'tool-output', '2026-08-01T10:00:00.000Z')],
})], [firstPassReceipt])[0];
assert.equal(missingDirective.coverage, 'partial');
assert.equal(missingDirective.stages.directive.status, 'missing');

const analyzedSession = {
  sourceId: 'codex',
  sessionId: 'execution-session',
  unitRef: 'unit-execution',
  parentSessionId: '',
  projectRef: 'portfolio-project-fixture',
  pathProjectRef: 'project-receipt-fixture',
  firstAt: '2026-08-01T09:00:00.000Z',
  lastAt: '2026-08-01T10:00:00.000Z',
  userEventCount: 1,
  assistantEventCount: 2,
  toolEventCount: 2,
  implementationIntent: true,
  signals: family().signals,
  devrulesRuntime: runtime,
};
const analysis = analyzeRetrospectiveSessions([analyzedSession], {
  periodStart: '2026-08-01T00:00:00.000Z',
  observedAt: '2026-08-02T00:00:00.000Z',
  observedRuntime: runtime,
  workReceipts: [firstPassReceipt],
});
assert.equal(analysis.summary.executionChainCount, 1);
assert.equal(analysis.summary.completeExecutionChainCount, 1);
const automationCandidate = analysis.candidates.find((candidate) => (
  candidate.category === 'repeated-manual-work'
));
assert(automationCandidate);
assert.equal(automationCandidate.executionCoverage.firstPassCount, 1);
assert.equal(automationCandidate.familyRefs.length, 1);

const covered = reconcileRetrospectiveSystemCoverage([automationCandidate], templateRoot)[0];
assert.equal(covered.systemCoverage.status, 'existing-owner');
assert.equal(covered.absorption.action, 'verify');
assert.equal(covered.absorption.reasonCode, 'existing-owner-needs-behavior-proof');
const reworkCandidate = reconcileRetrospectiveSystemCoverage([{
  ...automationCandidate,
  executionCoverage: { ...automationCandidate.executionCoverage, reworkCount: 1 },
}], templateRoot)[0];
assert.equal(reworkCandidate.absorption.action, 'optimize');
assert.equal(reworkCandidate.absorption.reasonCode, 'existing-owner-execution-friction');
const effectiveCandidate = reconcileRetrospectiveSystemCoverage([{
  ...automationCandidate,
  effectiveness: { assessment: 'no-recurrence-observed' },
}], templateRoot)[0];
assert.equal(effectiveCandidate.absorption.action, 'skip');
assert.equal(effectiveCandidate.absorption.reasonCode, 'existing-owner-effective-no-recurrence');

const reviewFamily = family({ familyRef: 'family-review', unitRefs: ['unit-review'] });
const reviewCandidate = {
  candidateId: 'candidate-review-gap',
  category: 'repeated-manual-work',
  currentPeriodCount: 1,
  familyRefs: ['family-review'],
  absorption: { action: 'optimize', reasonCode: 'existing-owner-execution-friction' },
};
const initialLedger = {
  'unit-review': terminalEntry(
    'unit-review',
    'private-session-review',
    '2026-08-01T00:00:00.000Z',
    'sha256:review',
  ),
  'unit-review-replica': terminalEntry(
    'unit-review-replica',
    'private-session-review',
    '2026-08-01T00:00:00.000Z',
    'sha256:review',
  ),
};
reviewFamily.conversationRefs = [initialLedger['unit-review'].conversationRef];
const passOne = applyRetrospectiveReviewPasses(initialLedger, {
  now: '2026-08-01T01:00:00.000Z',
  families: [reviewFamily],
  candidates: [reviewCandidate],
  pipelineSchemaVersion: 11,
  runtime,
});
assert.equal(passOne.passes.length, 1);
assert.equal(passOne.passes[0].novelty, 'new-gap');
assert.equal(passOne.ledger['unit-review'].queueState, 'cooldown');
assert.equal(passOne.ledger['unit-review-replica'].activeReviewPassCount, 1);
const tooEarly = applyRetrospectiveReviewPasses(passOne.ledger, {
  now: '2026-08-10T01:00:00.000Z',
  families: [reviewFamily],
  candidates: [reviewCandidate],
  pipelineSchemaVersion: 11,
  runtime,
});
assert.equal(tooEarly.passes.length, 0);
const passTwo = applyRetrospectiveReviewPasses(passOne.ledger, {
  now: '2026-08-11T01:00:00.000Z',
  families: [reviewFamily],
  candidates: [reviewCandidate],
  pipelineSchemaVersion: 11,
  runtime,
});
assert.equal(passTwo.passes[0].novelty, 'no-new-gap');
assert.equal(passTwo.ledger['unit-review'].activeReviewPassCount, 2);
assert.equal(passTwo.ledger['unit-review'].queueState, 'cooldown');
const passThree = applyRetrospectiveReviewPasses(passTwo.ledger, {
  now: '2026-08-21T01:00:00.000Z',
  families: [reviewFamily],
  candidates: [reviewCandidate],
  pipelineSchemaVersion: 11,
  runtime,
});
assert.equal(passThree.ledger['unit-review'].queueState, 'saturated');
assert.equal(passThree.ledger['unit-review'].activeReviewPassCount, 3);

const noGapFamily = family({ familyRef: 'family-no-gap', unitRefs: ['unit-no-gap'] });
const noGapInitial = {
  'unit-no-gap': terminalEntry(
    'unit-no-gap',
    'private-session-no-gap',
    '2026-08-01T00:00:00.000Z',
    'sha256:no-gap',
  ),
};
noGapFamily.conversationRefs = [noGapInitial['unit-no-gap'].conversationRef];
const noGapPassOne = applyRetrospectiveReviewPasses(noGapInitial, {
  now: '2026-08-01T01:00:00.000Z',
  families: [noGapFamily],
  candidates: [],
  pipelineSchemaVersion: 11,
  runtime,
});
const noGapPassTwo = applyRetrospectiveReviewPasses(noGapPassOne.ledger, {
  now: '2026-08-11T01:00:00.000Z',
  families: [noGapFamily],
  candidates: [],
  pipelineSchemaVersion: 11,
  runtime,
});
assert.equal(noGapPassTwo.ledger['unit-no-gap'].queueState, 'saturated');
assert.equal(noGapPassTwo.ledger['unit-no-gap'].activeReviewPassCount, 2);

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-execution-chain-'));
try {
  const homeDir = path.join(tempRoot, 'home');
  const sourceRoot = path.join(homeDir, '.codex', 'archived_sessions');
  const sourcePath = path.join(sourceRoot, 'terminal.jsonl');
  const projectPath = path.join(homeDir, 'Projects', 'fixture');
  await fs.mkdir(sourceRoot, { recursive: true });
  await fs.mkdir(projectPath, { recursive: true });
  const records = [
    {
      timestamp: '2026-08-01T09:00:00.000Z',
      type: 'session_meta',
      payload: { id: 'scheduled-review-fixture', cwd: projectPath, type: 'session_meta' },
    },
    {
      timestamp: '2026-08-01T09:01:00.000Z',
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: '请把每次重复的检查自动化并测试。' }],
      },
    },
    {
      timestamp: '2026-08-01T09:02:00.000Z',
      type: 'response_item',
      payload: { type: 'agent_message', message: 'Implemented the requested automation.' },
    },
    {
      timestamp: '2026-08-01T09:03:00.000Z',
      type: 'response_item',
      payload: { type: 'function_call_output', output: 'tests passed; exit code 0' },
    },
    {
      timestamp: '2026-08-01T09:04:00.000Z',
      type: 'event_msg',
      payload: { type: 'task_complete' },
    },
  ];
  await fs.writeFile(sourcePath, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
  const dataRoot = path.join(tempRoot, 'data');
  const configRoot = path.join(tempRoot, 'config');
  const result = await runRetrospective({
    homeDir,
    dataRoot,
    configRoot,
    sourceDescriptors: [{
      id: 'codex',
      adapter: 'codex-jsonl',
      roots: [sourceRoot],
      extensions: ['.jsonl'],
    }],
    reviewEligible: true,
    backfill: true,
    apply: true,
    now: '2026-08-02T00:00:00.000Z',
    devrulesRuntime: runtime,
  });
  assert.equal(result.status, 'pass');
  assert.equal(result.review.enabled, true);
  assert.equal(result.review.completedPassCount, 1);
  const stored = await readRetrospectiveState(retrospectivePaths({ homeDir, dataRoot, configRoot }));
  assert.equal(Object.values(stored.conversationLedger)[0].activeReviewPassCount, 1);
  assert.equal(stored.executionChains.length, 1);
  assert.equal(stored.executionChains[0].coverage, 'complete');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

process.stdout.write('retrospective execution chain selftest: PASS\n');
