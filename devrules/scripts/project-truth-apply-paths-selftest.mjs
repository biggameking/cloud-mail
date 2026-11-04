#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { syncTemplateRepo } from './devrules-lib/batch-workspace.mjs';
import { auditProjectTruth } from './devrules-lib/project-truth.mjs';
import { syncTemplateProjectForAutoUpdate } from './devrules-lib/template-auto-update-projects.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-apply-paths-'));
const syncInputs = [];
const fakeSync = async (input) => {
  syncInputs.push(input);
  return {
    applied: true,
    blocked: false,
    globalBlocked: false,
    blockedModules: [],
    actions: [],
  };
};
const blockedSync = async () => ({
  applied: false,
  blocked: true,
  globalBlocked: true,
  blockedModules: ['core-orchestration'],
  actions: [],
});
const noOp = async () => {};
const notRunContext = async () => ({
  status: 'not-run',
  lastCompletedRunAt: '',
  summary: {},
  evidence: [],
});

async function makeRepo(name) {
  const repo = path.join(tempRoot, name);
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  return repo;
}

try {
  const repoSync = await makeRepo('repo-sync');
  const context = {
    templateRoot: tempRoot,
    verifiedTemplateAuthority: { remoteAuthoritative: true, commit: 'verified-transaction' },
    historyBootstrap: false,
    syncTemplateRepository: fakeSync,
    ensureProjectLocalIgnorePolicy: noOp,
    refreshConfiguredEntryFiles: noOp,
    projectContextProvider: notRunContext,
  };
  const dryRun = await syncTemplateRepo(repoSync, false, {}, context);
  assert.equal(syncInputs.at(-1).verifiedTemplateAuthority, context.verifiedTemplateAuthority,
    'repository initialization forwards the device-verified template authority to template sync');
  assert.equal(dryRun.projectTruth.status, 'planned');
  assert(dryRun.actions.some((action) => (
    action.action === 'write'
    && action.path.endsWith(path.join('devrules', 'memory', 'project-truth.md'))
    && action.mode === 'dry-run'
  )));
  await assert.rejects(
    fs.access(path.join(repoSync, 'devrules', 'memory', 'project-truth.md')),
    /ENOENT/,
  );

  const applied = await syncTemplateRepo(repoSync, true, {}, context);
  assert.equal(applied.projectTruth.status, 'initialized');
  assert.equal((await auditProjectTruth(repoSync)).issues.length, 0);
  const repeated = await syncTemplateRepo(repoSync, true, {}, context);
  assert.equal(repeated.projectTruth.status, 'current');
  assert.equal(repeated.projectTruth.changed, false);

  let repoHistoryReady = false;
  let repoHistoryRuns = 0;
  const historyContext = {
    ...context,
    historyBootstrap: true,
    homeDir: path.join(tempRoot, 'repo-history-home'),
    retrospectiveDataRoot: path.join(tempRoot, 'repo-history-data'),
    retrospectiveConfigRoot: path.join(tempRoot, 'repo-history-config'),
    projectContextProvider: async () => (
      repoHistoryReady
        ? {
            status: 'pass',
            lastCompletedRunAt: '2026-07-31T00:00:00.000Z',
            summary: { matchedSessionCount: 1, totalEvidenceCount: 1 },
            evidence: [{
              evidenceRef: 'repo-history-evidence',
              category: 'user-preference',
              evidenceType: 'direct',
              timestamp: '2026-07-31T00:00:00.000Z',
              text: 'Repository apply path historical candidate.',
            }],
          }
        : {
            status: 'not-run',
            lastCompletedRunAt: '',
            summary: {},
            evidence: [],
          }
    ),
    retrospectiveRunner: async () => {
      repoHistoryRuns += 1;
      repoHistoryReady = true;
      return { status: 'pass', applied: true };
    },
  };
  const enriched = await syncTemplateRepo(repoSync, true, {}, historyContext);
  assert.equal(enriched.projectTruth.status, 'enriched');
  assert.equal(enriched.projectTruth.backfillStatus, 'pass');
  assert.equal(repoHistoryRuns, 1);
  const repeatedEnriched = await syncTemplateRepo(repoSync, true, {}, historyContext);
  assert.equal(repeatedEnriched.projectTruth.status, 'current');
  assert.equal(repoHistoryRuns, 1);

  const blockedRepo = await makeRepo('blocked-sync');
  const blocked = await syncTemplateRepo(blockedRepo, true, {}, {
    ...context,
    syncTemplateRepository: blockedSync,
  });
  assert.equal(blocked.projectTruth.status, 'blocked');
  await assert.rejects(
    fs.access(path.join(blockedRepo, 'devrules', 'memory', 'project-truth.md')),
    /ENOENT/,
    'a blocked core-orchestration sync must not perform an independent repository write',
  );

  const autoRepo = await makeRepo('auto-update');
  const automatic = await syncTemplateProjectForAutoUpdate(autoRepo, {
    templateRoot: tempRoot,
    historyBootstrap: false,
    syncTemplateRepository: fakeSync,
    refreshConfiguredEntryFiles: noOp,
    projectContextProvider: notRunContext,
  });
  assert.equal(automatic.projectTruth.status, 'initialized');
  assert.equal((await auditProjectTruth(autoRepo)).issues.length, 0);
  assert(automatic.actions.some((action) => (
    action.action === 'write'
    && action.path.endsWith(path.join('devrules', 'memory', 'project-truth.md'))
    && action.mode === 'applied'
  )));

  let autoHistoryReady = false;
  let autoHistoryRuns = 0;
  const automaticEnriched = await syncTemplateProjectForAutoUpdate(autoRepo, {
    templateRoot: tempRoot,
    historyBootstrap: true,
    homeDir: path.join(tempRoot, 'auto-history-home'),
    retrospectiveDataRoot: path.join(tempRoot, 'auto-history-data'),
    retrospectiveConfigRoot: path.join(tempRoot, 'auto-history-config'),
    syncTemplateRepository: fakeSync,
    refreshConfiguredEntryFiles: noOp,
    projectContextProvider: async () => (
      autoHistoryReady
        ? {
            status: 'pass',
            lastCompletedRunAt: '2026-07-31T00:00:00.000Z',
            summary: { matchedSessionCount: 1, totalEvidenceCount: 1 },
            evidence: [{
              evidenceRef: 'auto-history-evidence',
              category: 'user-preference',
              evidenceType: 'direct',
              timestamp: '2026-07-31T00:00:00.000Z',
              text: 'Automatic apply path historical candidate.',
            }],
          }
        : {
            status: 'not-run',
            lastCompletedRunAt: '',
            summary: {},
            evidence: [],
          }
    ),
    retrospectiveRunner: async () => {
      autoHistoryRuns += 1;
      autoHistoryReady = true;
      return { status: 'pass', applied: true };
    },
  });
  assert.equal(automaticEnriched.projectTruth.status, 'enriched');
  assert.equal(automaticEnriched.projectTruth.backfillStatus, 'pass');
  assert.equal(autoHistoryRuns, 1);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

console.log('project truth apply paths selftest: PASS');
