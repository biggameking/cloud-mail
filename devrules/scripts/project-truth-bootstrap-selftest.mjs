#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditProjectTruth,
  ensureProjectTruth,
  PROJECT_TRUTH_CANDIDATES_END,
  PROJECT_TRUTH_CANDIDATES_START,
} from './devrules-lib/project-truth.mjs';
import { assertNoKnownSecrets } from './devrules-lib/retrospective-privacy.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-bootstrap-'));
const repo = path.join(tempRoot, 'project');
const homeDir = path.join(tempRoot, 'home');
const dataRoot = path.join(tempRoot, 'private-data');
const configRoot = path.join(tempRoot, 'private-config');
await fs.mkdir(path.join(repo, '.git'), { recursive: true });

let backfilled = false;
let backfillCalls = 0;
let contextCalls = 0;
let includeSecondCandidate = false;

function contextResult() {
  if (!backfilled) {
    return {
      status: 'not-run',
      lastCompletedRunAt: '',
      summary: {
        matchedSessionCount: 0,
        totalEvidenceCount: 0,
      },
      evidence: [],
    };
  }
  const evidence = [{
    evidenceRef: 'evidence-preference-001',
    category: 'user-preference',
    evidenceType: 'direct',
    timestamp: '2026-07-30T01:02:03.000Z',
    text: '我更偏好先审计现有实现，再修改代码。',
    sourceId: 'must-not-be-rendered',
    sessionRef: 'must-not-be-rendered',
  }, {
    evidenceRef: 'evidence-secret-002',
    category: 'external-fact',
    evidenceType: 'direct',
    timestamp: '2026-07-30T01:03:03.000Z',
    text: 'token sk-abcdefghijklmnopqrstuvwxyz123456',
  }];
  if (includeSecondCandidate) {
    evidence.push({
      evidenceRef: 'evidence-automation-003',
      category: 'repeated-manual-work',
      evidenceType: 'direct',
      timestamp: '2026-07-30T02:02:03.000Z',
      text: '重复的发布检查应该固化成脚本和验收回执。',
    });
  }
  return {
    status: 'pass',
    lastCompletedRunAt: '2026-07-30T03:00:00.000Z',
    summary: {
      matchedSessionCount: 2,
      totalEvidenceCount: evidence.length,
    },
    evidence,
  };
}

const projectContextProvider = async () => {
  contextCalls += 1;
  return contextResult();
};
const retrospectiveRunner = async (options) => {
  backfillCalls += 1;
  assert.equal(options.apply, true);
  assert.equal(options.backfill, true);
  backfilled = true;
  return { status: 'pass', applied: true };
};

try {
  const dryRunActions = [];
  const dryRun = await ensureProjectTruth(repo, false, dryRunActions, {
    historyBootstrap: true,
    homeDir,
    dataRoot,
    configRoot,
    projectContextProvider,
    retrospectiveRunner,
  });
  assert.equal(dryRun.status, 'planned');
  assert.equal(backfillCalls, 0, 'dry-run must not mutate the private index');
  await assert.rejects(
    fs.access(path.join(repo, 'devrules', 'memory', 'project-truth.md')),
    /ENOENT/,
  );

  const placeholder = await ensureProjectTruth(repo, true, [], {
    historyBootstrap: false,
    homeDir,
    dataRoot,
    configRoot,
    projectContextProvider,
    retrospectiveRunner,
  });
  assert.equal(placeholder.status, 'initialized');
  assert.equal(placeholder.historyStatus, 'not-run');
  assert.equal(placeholder.backfillStatus, 'not-needed');
  assert.equal(backfillCalls, 0, 'history-disabled bootstrap must not backfill');

  const truthPath = path.join(repo, 'devrules', 'memory', 'project-truth.md');
  const placeholderContent = await fs.readFile(truthPath, 'utf8');
  assert.match(placeholderContent, /^- Status: not-run$/m);

  const applyActions = [];
  const applied = await ensureProjectTruth(repo, true, applyActions, {
    historyBootstrap: true,
    homeDir,
    dataRoot,
    configRoot,
    projectContextProvider,
    retrospectiveRunner,
  });
  assert.equal(applied.status, 'enriched');
  assert.equal(applied.backfillStatus, 'pass');
  assert.equal(applied.candidateCount, 1);
  assert.equal(applied.privacyFilteredCount, 1);
  assert.equal(backfillCalls, 1);

  const content = await fs.readFile(truthPath, 'utf8');
  assert.match(content, new RegExp(PROJECT_TRUTH_CANDIDATES_START));
  assert.match(content, new RegExp(PROJECT_TRUTH_CANDIDATES_END));
  assert.match(content, /我更偏好先审计现有实现，再修改代码。/);
  assert.doesNotMatch(content, /must-not-be-rendered/);
  assert.doesNotMatch(content, /sk-abcdefghijklmnopqrstuvwxyz123456/);
  assert.deepEqual(assertNoKnownSecrets(content), []);
  assert.equal((await auditProjectTruth(repo)).issues.length, 0);

  const beforeCalls = contextCalls;
  const second = await ensureProjectTruth(repo, true, [], {
    historyBootstrap: true,
    homeDir,
    dataRoot,
    configRoot,
    projectContextProvider,
    retrospectiveRunner,
  });
  assert.equal(second.status, 'current');
  assert.equal(contextCalls, beforeCalls, 'current inbox checks must stay lightweight');
  assert.equal(backfillCalls, 1, 'idempotent apply must not rerun history backfill');

  includeSecondCandidate = true;
  const refreshed = await ensureProjectTruth(repo, true, [], {
    historyBootstrap: true,
    refreshCandidates: true,
    homeDir,
    dataRoot,
    configRoot,
    projectContextProvider,
    retrospectiveRunner,
  });
  assert.equal(refreshed.status, 'enriched');
  assert.equal(refreshed.candidateCount, 2);
  assert.match(await fs.readFile(truthPath, 'utf8'), /重复的发布检查应该固化成脚本和验收回执。/);

  const unavailableRepo = path.join(tempRoot, 'unavailable-project');
  await fs.mkdir(path.join(unavailableRepo, '.git'), { recursive: true });
  let unavailableContextCalls = 0;
  const unavailableProvider = async () => {
    unavailableContextCalls += 1;
    throw new Error('private history index unavailable');
  };
  const unavailable = await ensureProjectTruth(unavailableRepo, true, [], {
    historyBootstrap: true,
    homeDir: path.join(tempRoot, 'unavailable-home'),
    projectContextProvider: unavailableProvider,
  });
  assert.equal(unavailable.status, 'initialized');
  assert.equal(unavailable.historyStatus, 'unavailable');
  assert.equal(unavailable.backfillStatus, 'not-attempted');
  const beforeUnavailableRepeat = unavailableContextCalls;
  const repeatedUnavailable = await ensureProjectTruth(unavailableRepo, true, [], {
    historyBootstrap: true,
    homeDir: path.join(tempRoot, 'unavailable-home'),
    projectContextProvider: unavailableProvider,
  });
  assert.equal(repeatedUnavailable.status, 'current');
  assert.equal(
    unavailableContextCalls,
    beforeUnavailableRepeat,
    'an unavailable inbox must remain idempotent without repeated private-index queries',
  );
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('project truth bootstrap selftest: PASS');
