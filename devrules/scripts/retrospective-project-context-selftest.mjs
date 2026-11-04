#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeRetrospectiveSessions,
  createRetrospectiveEventAccumulator,
} from './devrules-lib/retrospective-analysis.mjs';
import { retrospectiveProjectContext } from './devrules-lib/retrospective-command.mjs';
import { renderRetrospectiveCommandResult } from './devrules-lib/retrospective-command-result.mjs';
import {
  retrospectiveProjectIdentity,
} from './devrules-lib/retrospective-project-context.mjs';
import { assertNoKnownSecrets } from './devrules-lib/retrospective-privacy.mjs';
import {
  emptyRetrospectiveState,
  retrospectivePaths,
  writePrivateJson,
} from './devrules-lib/retrospective-storage.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [workflow, governance, cliHelp] = await Promise.all([
  fs.readFile(path.join(root, 'workflows', 'devrules-retrospective.md'), 'utf8'),
  fs.readFile(path.join(root, 'rules', 'retrospective-evidence-governance.md'), 'utf8'),
  fs.readFile(path.join(root, 'scripts', 'devrules-lib', 'cli-help.mjs'), 'utf8'),
]);

assert.match(cliHelp, /retrospective project-context --repo <dir>/);
assert.match(workflow, /Project Context Retrieval/);
assert.match(workflow, /candidate evidence, not authority/i);
assert.match(governance, /canonical Git root/i);
assert.match(governance, /must not become a shared retrospective candidate/i);

function signal({
  evidenceRef,
  category,
  timestamp,
  text,
  candidate,
}) {
  return {
    signalRef: `signal-${evidenceRef}-${category}`,
    evidenceRef,
    category,
    owner: ['product-intent', 'external-fact', 'causal-constraint', 'user-preference'].includes(category)
      ? 'project-truth-ledger'
      : 'agent-rule-or-workflow',
    strength: 'direct',
    theme: 'general',
    signature: 'general',
    role: 'user',
    timestamp,
    text,
    ...(candidate === false ? { candidate: false } : {}),
  };
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-context-'));
const homeDir = path.join(tempRoot, 'home');
const dataRoot = path.join(tempRoot, 'private-data');
const configRoot = path.join(tempRoot, 'private-config');
const project = path.join(homeDir, 'Projects', 'private-app');
const subdirectory = path.join(project, 'src', 'feature');

try {
  await fs.mkdir(path.join(project, '.git'), { recursive: true });
  await fs.mkdir(subdirectory, { recursive: true });

  const rootIdentity = await retrospectiveProjectIdentity(project);
  const subdirectoryIdentity = await retrospectiveProjectIdentity(subdirectory);
  assert.deepEqual(subdirectoryIdentity, rootIdentity);
  assert.equal(rootIdentity.projectLabel, 'private-app');
  assert.equal(rootIdentity.projectIdentityKind, 'git-root');
  assert.equal(
    (await retrospectiveProjectIdentity(path.join(tempRoot, 'missing-project'))).projectIdentityKind,
    'unknown',
  );

  const notRun = await retrospectiveProjectContext({
    homeDir,
    dataRoot,
    configRoot,
    repo: subdirectory,
    limit: 2,
  });
  assert.equal(notRun.status, 'not-run');
  assert.equal(notRun.repositoryWrite, false);
  assert.equal(notRun.summary.returnedEvidenceCount, 0);
  assert.match(notRun.limitations.join('\n'), /backfill --apply/);
  await assert.rejects(fs.access(dataRoot), /ENOENT/);

  const productIntent = signal({
    evidenceRef: 'intent',
    category: 'product-intent',
    timestamp: '2026-07-30T01:00:00.000Z',
    text: '我希望产品始终保留真实需求，并从最近未满足结果继续。',
    candidate: false,
  });
  const correction = signal({
    evidenceRef: 'correction',
    category: 'user-correction',
    timestamp: '2026-07-30T02:00:00.000Z',
    text: '不对，不要强制每个阶段创建新任务。',
  });
  const repeatedCorrection = {
    ...correction,
    signalRef: 'signal-duplicate-correction',
    evidenceRef: 'duplicate-correction',
  };
  const childPrompt = signal({
    evidenceRef: 'child',
    category: 'product-intent',
    timestamp: '2026-07-30T03:00:00.000Z',
    text: '子 Agent 提示不得被当成用户产品意图。',
    candidate: false,
  });
  const repeatedManualOne = signal({
    evidenceRef: 'manual-one',
    category: 'repeated-manual-work',
    timestamp: '2026-07-30T01:30:00.000Z',
    text: '每次发布前都要重复整理同一份清单。',
  });
  const repeatedManualTwo = signal({
    evidenceRef: 'manual-two',
    category: 'repeated-manual-work',
    timestamp: '2026-07-30T01:31:00.000Z',
    text: '每次发布后还要重复核对同一份清单。',
  });
  const state = {
    ...emptyRetrospectiveState(),
    updatedAt: '2026-07-30T04:00:00.000Z',
    lastCompletedRunAt: '2026-07-30T04:00:00.000Z',
    sessions: {
      codex: {
        sourceId: 'codex',
        sessionId: 'root',
        parentSessionId: '',
        ...rootIdentity,
        lastAt: correction.timestamp,
        signals: [productIntent, correction, repeatedManualOne, repeatedManualTwo],
      },
      claude: {
        sourceId: 'claude-code',
        sessionId: 'other',
        parentSessionId: '',
        ...subdirectoryIdentity,
        lastAt: repeatedCorrection.timestamp,
        signals: [repeatedCorrection],
      },
      child: {
        sourceId: 'codex',
        sessionId: 'child',
        parentSessionId: 'root',
        ...rootIdentity,
        lastAt: childPrompt.timestamp,
        signals: [childPrompt],
      },
      workspaceOnly: {
        sourceId: 'cursor',
        sessionId: 'workspace',
        parentSessionId: '',
        projectRef: 'project-workspace-only',
        projectLabel: 'private-workspace',
        projectIdentityKind: 'workspace-id',
        lastAt: '2026-07-30T03:30:00.000Z',
        signals: [],
      },
    },
    episodes: [{
      episodeId: 'episode-vpn',
      problemFingerprint: 'problem-vpn',
      category: 'failure',
      theme: 'git-release',
      signature: 'network-vpn',
      symptom: 'Observed network-vpn failure in the git-release boundary.',
      environment: ['network', 'vpn'],
      causalStatus: 'confirmed',
      rootCause: 'vpn',
      hypotheses: [],
      recovery: 'Repeat the same operation after disabling the VPN.',
      betterFirstCheck: 'Check whether a VPN is active before changing code.',
      counterexamples: ['DNS failures remain a separate fingerprint.'],
      projectRefs: [rootIdentity.projectRef],
      observedAt: '2026-07-30T02:30:00.000Z',
      devrulesRuntime: { templateId: 'example/devrules', version: '1.0.0', revision: 1 },
    }],
    candidates: [{
      candidateId: 'candidate-correction',
      category: 'repeated-manual-work',
      lifecycle: 'corroborated',
      observationCount: 2,
      currentPeriodCount: 2,
      familyCount: 2,
      absorption: { action: 'verify' },
      evidence: [{ evidenceRef: 'manual-one' }, { evidenceRef: 'manual-two' }],
    }],
  };
  const paths = retrospectivePaths({ homeDir, dataRoot, configRoot });
  await writePrivateJson(paths.statePath, state);

  const context = await retrospectiveProjectContext({
    homeDir,
    dataRoot,
    configRoot,
    repo: subdirectory,
    limit: 4,
  });
  assert.equal(context.status, 'pass');
  assert.equal(context.projectRef, rootIdentity.projectRef);
  assert.equal(context.projectIdentityKind, 'git-root');
  assert.equal(context.repositoryWrite, false);
  assert.equal(context.automationAuthority, 'candidate-evidence-only');
  assert.equal(context.summary.matchedSessionCount, 3);
  assert.equal(context.summary.totalEvidenceCount, 4);
  assert.equal(context.summary.returnedEvidenceCount, 4);
  assert.equal(context.summary.returnedExperienceEpisodeCount, 1);
  assert.equal(context.summary.actionableAutomationCandidateCount, 1);
  assert.deepEqual(context.automationCandidates, [{
    candidateId: 'candidate-correction',
    category: 'repeated-manual-work',
    lifecycle: 'corroborated',
    observationCount: 2,
    currentPeriodCount: 2,
    familyCount: 2,
    evidenceRefs: ['manual-one', 'manual-two'],
  }]);
  assert.equal(context.summary.categoryCounts['product-intent'], 1);
  assert.equal(context.summary.categoryCounts['user-correction'], 1);
  assert(context.evidence.every((entry) => entry.evidenceType === 'direct'));
  assert.equal(context.experienceEpisodes[0].causalStatus, 'confirmed');
  assert.match(context.suggestedFirstChecks[0], /VPN/i);
  assert(!context.evidence.some((entry) => entry.text.includes('子 Agent')));
  assert.match(context.limitations.join('\n'), /lack a path-resolvable project identity/);
  assert.deepEqual(assertNoKnownSecrets(JSON.stringify(context)), []);
  assert.doesNotMatch(JSON.stringify(context), new RegExp(homeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const rendered = renderRetrospectiveCommandResult(context);
  assert.match(rendered, /Retrospective project-context: PASS/);
  assert.match(rendered, /Evidence: 4\/4/);
  assert.doesNotMatch(rendered, /子 Agent/);
  if (process.platform !== 'win32') assert.equal((await fs.stat(paths.statePath)).mode & 0o777, 0o600);

  await assert.rejects(
    () => retrospectiveProjectContext({
      homeDir,
      dataRoot,
      configRoot,
      repo: project,
      limit: 0,
    }),
    /--limit must be an integer from 1 to 100/,
  );

  const accumulator = createRetrospectiveEventAccumulator();
  accumulator.consume({
    evidenceRef: 'direct-intent',
    role: 'user',
    timestamp: '2026-07-30T05:00:00.000Z',
    text: '我希望产品核心需求可以跨对话持续恢复。',
  });
  accumulator.consume({
    evidenceRef: 'external-fact',
    role: 'user',
    timestamp: '2026-07-30T05:01:00.000Z',
    text: '实际情况是旧数据库账号已经无法使用，本地还有额外数据。',
  });
  accumulator.consume({
    evidenceRef: 'causal-constraint',
    role: 'user',
    timestamp: '2026-07-30T05:02:00.000Z',
    text: '之所以迁移，是因为旧账号不可用了。',
  });
  accumulator.consume({
    evidenceRef: 'user-preference',
    role: 'user',
    timestamp: '2026-07-30T05:03:00.000Z',
    text: '我更偏好先审计再修改。',
  });
  const extracted = accumulator.finish({ sessionId: 'intent-session', lastAt: '2026-07-30T05:00:00.000Z' });
  assert(extracted.signals.some((entry) => (
    entry.category === 'product-intent'
    && entry.candidate === false
  )));
  for (const category of ['external-fact', 'causal-constraint', 'user-preference']) {
    assert(extracted.signals.some((entry) => (
      entry.category === category
      && entry.candidate === false
    )), `expected candidate-only ${category} signal`);
  }
  const analyzed = analyzeRetrospectiveSessions([{
    sourceId: 'codex',
    sessionId: 'intent-session',
    parentSessionId: '',
    ...rootIdentity,
    firstAt: '2026-07-30T05:00:00.000Z',
    lastAt: '2026-07-30T05:00:00.000Z',
    ...extracted,
  }], {
    periodStart: '2026-07-30T00:00:00.000Z',
  });
  assert(!analyzed.candidates.some((candidate) => candidate.category === 'product-intent'));
  assert(!analyzed.candidates.some((candidate) => (
    ['external-fact', 'causal-constraint', 'user-preference'].includes(candidate.category)
  )));

  console.log('retrospective project context selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
