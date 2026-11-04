#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  readTemplateAutoUpdateHistory,
  readTemplateAutoUpdateStatus,
  refreshConfiguredRetrospectiveAgent,
  refreshInstalledAutoUpdateAgent,
  refreshInstalledMaintenanceAgent,
  runTemplateAutoUpdate,
} from './devrules-lib/template-auto-update-core.mjs';
import { syncRegisteredTemplateProjects } from './devrules-lib/template-auto-update-projects.mjs';
import { devrulesInstance } from './devrules-lib/template-auto-update-project-selection.mjs';
import {
  compareSemanticVersions,
  inspectRuntimeTemplateRelease,
  resolveTemplateAutoUpdateReleasesDirectory,
} from './devrules-lib/template-auto-update-release.mjs';

import {
  run, git, write, writeJson, exists, publish, fixture, readyPreflight, options,
} from './template-auto-update-test-support.mjs';
import { testOwnedDirtyReceipts } from './template-auto-update-receipt-tests.mjs';

function testReleaseDirectoryBoundaries(root) {
  const explicit = path.join(root, 'explicit-releases');
  assert.equal(resolveTemplateAutoUpdateReleasesDirectory(path.join(root, 'arbitrary', 'devrules'), explicit), path.resolve(explicit));
  assert.equal(
    resolveTemplateAutoUpdateReleasesDirectory(path.join(root, 'runtime', 'releases', 'v3.3.0')),
    path.join(root, 'runtime', 'releases'),
  );
  assert.throws(
    () => resolveTemplateAutoUpdateReleasesDirectory(path.join(root, 'arbitrary', 'devrules')),
    /pass --releases-dir explicitly/,
  );
}

async function testCandidateAgentModuleRefresh(value) {
  const templateRoot = path.join(value.root, 'candidate-agent-module');
  const modulePath = path.join(templateRoot, 'scripts', 'devrules-lib', 'template-auto-update-agent.mjs');
  await write(modulePath, `export async function refreshInstalledTemplateAutoUpdateAgent() { return { status: 'pass', scheduler: 'candidate-module', healthy: true, actions: [] }; }\n`);
  const refreshed = await refreshInstalledAutoUpdateAgent(templateRoot, { configPath: value.runtimeConfig }, {
    platform: 'darwin',
    homeDir: path.join(value.root, 'candidate-agent-home'),
  });
  assert.equal(refreshed.status, 'pass');
  assert.equal(refreshed.scheduler, 'candidate-module', 'release activation loads the updater-agent refresher from the candidate release');

  const oldTemplateRoot = path.join(value.root, 'old-release-without-agent');
  await fs.mkdir(oldTemplateRoot, { recursive: true });
  const absent = await refreshInstalledAutoUpdateAgent(oldTemplateRoot, { configPath: value.runtimeConfig }, {
    platform: 'darwin',
    homeDir: path.join(value.root, 'old-agent-home'),
  });
  assert.equal(absent.status, 'skipped', 'an old release may omit the module only when no device scheduler is installed');
}

async function testConfiguredRetrospectiveRefresh(value) {
  const disabledRoot = path.join(value.root, 'retrospective-disabled');
  await writeJson(path.join(disabledRoot, 'config.json'), { retrospective: { enabledByDefault: false } });
  const disabled = await refreshConfiguredRetrospectiveAgent(disabledRoot, { configPath: value.runtimeConfig }, {
    platform: 'darwin',
    homeDir: path.join(value.root, 'retrospective-disabled-home'),
  });
  assert.equal(disabled.status, 'skipped');

  const enabledRoot = path.join(value.root, 'retrospective-enabled');
  await writeJson(path.join(enabledRoot, 'config.json'), { retrospective: { enabledByDefault: true } });
  await write(
    path.join(enabledRoot, 'scripts', 'devrules-lib', 'retrospective-agent.mjs'),
    `export async function ensureRetrospectiveAgent(options) { return { status: options.apply ? 'pass' : 'dry-run', healthy: true, scheduler: options.platform, actions: [] }; }\n`,
  );
  const enabled = await refreshConfiguredRetrospectiveAgent(enabledRoot, { configPath: value.runtimeConfig }, {
    platform: 'darwin',
    homeDir: path.join(value.root, 'retrospective-enabled-home'),
  });
  assert.equal(enabled.status, 'pass');
  assert.equal(enabled.healthy, true);
}

async function testInvalidProjectManifestIsNotComplete(root) {
  const project = path.join(root, 'invalid-complete-project');
  await write(path.join(project, 'devrules', 'always-readme.md'), '# adopted\n');
  await writeJson(path.join(project, 'devrules', 'manifest.json'), {
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: '5.50.0',
    adoptionProfile: 'full',
    enabledModules: ['core-rules', 'workflow-management', 'context-fractal', 'hooks', 'memory', 'scripts'],
    installedModules: ['context-fractal'],
  });
  const instance = await devrulesInstance(project);
  assert.equal(instance.exists, true);
  assert.equal(instance.complete, false, 'an internally inconsistent manifest is not a complete adopted instance');
  assert.equal(instance.incomplete, true);
  assert.match(instance.reason, /enabled modules are not installed|selectedProfileLevel is missing/);
}

async function testProjectConvergenceBoundaries(value) {
  const isolatedRoot = path.join(value.root, 'isolated-preflight-projects');
  const isolatedProjects = ['inspect-fails', 'sha-missing', 'sha-mismatch', 'continues']
    .map((name) => path.join(isolatedRoot, name));
  await Promise.all(isolatedProjects.map((repo) => fs.mkdir(repo, { recursive: true })));
  const initializedAfterFailure = [];
  const projectSkillSyncs = [];
  const isolated = await syncRegisteredTemplateProjects({
    deviceId: value.deviceId,
    templateId: value.templateId,
    projectCount: 4,
    workspaces: [{ workspaceId: 'isolated', path: isolatedRoot, available: true,
      projects: isolatedProjects.map((repo) => ({ name: path.basename(repo), path: repo, enrolled: true })) }],
  }, {
    templateRoot: value.currentRoot,
    projectStatePath: path.join(value.root, 'device', 'isolated-project-state.json'),
    isExactWorktree: async () => true,
    inspectRepository: async (repo) => {
      if (path.basename(repo) === 'inspect-fails') throw new Error('sensitive fixture transport detail');
      if (path.basename(repo) === 'sha-missing') return { ...readyPreflight(repo), upstreamSha: '' };
      if (path.basename(repo) === 'sha-mismatch') return { ...readyPreflight(repo), upstreamSha: '2222222222222222222222222222222222222222' };
      return readyPreflight(repo);
    },
    captureRepositoryState: async (repo) => readyPreflight(repo),
    readProjectStatus: async () => [],
    initializeRepository: async (repo) => { initializedAfterFailure.push(path.basename(repo)); return { actions: [] }; },
    syncMaintainedSkillsBundle: async (syncOptions) => {
      projectSkillSyncs.push(syncOptions);
      return { status: 'pass', mode: 'current', actions: [] };
    },
  });
  assert.equal(isolated.deferredCount, 3);
  assert.equal(isolated.appliedCount, 1);
  assert.equal(isolated.discoveredCount, isolated.appliedCount + isolated.currentCount + isolated.deferredCount);
  assert.deepEqual(initializedAfterFailure, ['continues'],
    'inspect failures and unproven upstream SHA equality never authorize writes or abort later projects');
  assert.equal(projectSkillSyncs.length, 1);
  assert.equal(projectSkillSyncs[0].fetchMaintainedSkills, false,
    'project convergence reuses the device-verified bundle checkout without a redundant remote fetch');
  assert.doesNotMatch(JSON.stringify(isolated), /sensitive fixture transport detail/);

  const budgetRoot = path.join(value.root, 'budget-projects');
  const budgetProjects = [path.join(budgetRoot, 'one'), path.join(budgetRoot, 'two'), path.join(budgetRoot, 'three')];
  await Promise.all(budgetProjects.map((repo) => fs.mkdir(repo, { recursive: true })));
  const attempted = [];
  const budgetRegistration = {
    deviceId: value.deviceId,
    projectCount: 3,
    workspaces: [{ workspaceId: 'budget', path: budgetRoot, available: true,
      projects: budgetProjects.map((repo) => ({ name: path.basename(repo), path: repo, enrolled: true })) }],
  };
  const budgetStatePath = path.join(value.root, 'device', 'budget-project-state.json');
  for (let round = 0; round < 3; round += 1) {
    let elapsed = 0;
    const budgeted = await syncRegisteredTemplateProjects(budgetRegistration, {
      templateRoot: value.currentRoot,
      projectStatePath: budgetStatePath,
      projectRoundBudgetMs: 50,
      clockMs: () => elapsed,
      isExactWorktree: async () => true,
      inspectRepository: async (repo) => readyPreflight(repo),
      captureRepositoryState: async (repo) => readyPreflight(repo),
      readProjectStatus: async () => [],
      initializeRepository: async (repo) => { attempted.push(path.basename(repo)); elapsed = 100; return { actions: [] }; },
    });
    assert.equal(budgeted.workspaces[0].projects.some((project) => /round budget exhausted/.test(project.reason)), true);
  }
  assert.equal(new Set(attempted).size, 3,
    'the persisted round-robin cursor prevents tail projects from starving across consecutive small-budget rounds');
}

async function test(value) {
  const events = [], common = options(value, events);
  const originBefore = await git(value.currentRoot, 'rev-parse', 'origin/main');
  assert.notEqual(await git(value.currentRoot, 'rev-parse', 'HEAD'), originBefore,
    'the active runtime fixture remains at the older release while origin/main advances');
  assert.equal(await git(value.currentRoot, 'symbolic-ref', '-q', 'HEAD'), 'refs/heads/main',
    'an attached old tagged runtime remains a valid published release');
  const dryRun = await runTemplateAutoUpdate({ ...common, apply: false });
  assert.equal(dryRun.status, 'update-available');
  assert.equal(dryRun.releases.candidate.version, '3.4.0');
  assert.deepEqual(dryRun.releases.blockedMajor, []);
  assert.equal(dryRun.releases.rejected.some((item) => item.tag === 'v9.0.0'), true);
  assert.deepEqual([dryRun.policy.reconcileOwnership, dryRun.policy.projectApply, dryRun.policy.repositoryPublication], [true, 'maintaining-device', 'template-owned-settlement']);
  assert.equal(dryRun.deviceCommits.status, 'pass');
  assert.equal(dryRun.deviceCommits.persisted, false);
  assert.equal(await exists(common.deviceCommitLedgerPath), false, 'dry-run must not create the commit ledger');
  assert.equal(dryRun.projects.enrolledWorkspaceCount, 1, 'registered project paths resolve within the runtime workspace root');
  assert.equal(dryRun.projects.discoveredCount, 7);
  assert.equal(dryRun.projects.uncheckedCount, 7);
  assert.equal(dryRun.projects.deferredCount, 0);
  assert.equal(dryRun.projects.workspaces[0].projects.every((project) => project.status === 'unchecked'), true);
  assert.equal(await exists(path.join(value.releases, 'v3.4.0')), false);
  assert.equal(await exists(value.statusPath), false);
  assert.deepEqual(await fs.readdir(value.downloads), []);
  assert.equal(await git(value.currentRoot, 'rev-parse', 'origin/main'), originBefore, 'dry-run does not mutate active release refs');

  await write(value.lockPath, 'held\n');
  assert.equal((await runTemplateAutoUpdate({ ...common, apply: true })).status, 'locked');
  await fs.rm(value.lockPath);

  const liveLock = { schemaVersion: 2, token: crypto.randomUUID(), pid: process.pid, createdAt: new Date().toISOString() };
  await writeJson(value.lockPath, liveLock);
  assert.equal((await runTemplateAutoUpdate({ ...common, apply: true })).status, 'locked');
  assert.equal(await exists(value.lockPath), true, 'a valid live-owner lock is preserved');
  await fs.rm(value.lockPath);

  const historyPath = path.join(common.homeDir, '.config', 'devrules', 'template-auto-update-history.jsonl');
  await write(historyPath, '{invalid-history\n');
  const historyBlocked = await runTemplateAutoUpdate({ ...common, apply: true });
  assert.equal(historyBlocked.status, 'blocked');
  assert.equal(historyBlocked.attemptHistory.status, 'invalid');
  assert.equal(await exists(path.join(value.releases, 'v3.4.0')), false,
    'invalid historical evidence blocks mutation before installing the candidate');
  assert.equal(await fs.readFile(historyPath, 'utf8'), '{invalid-history\n',
    'the updater preserves invalid history for diagnosis instead of replacing it');
  await fs.rm(historyPath);

  await writeJson(value.lockPath, { ...liveLock, token: crypto.randomUUID(), pid: 2_147_483_647 });

  const applied = await runTemplateAutoUpdate({ ...common, apply: true });
  assert.equal(applied.deviceCommits.status, 'pass');
  assert.equal(applied.deviceCommits.persisted, true, 'the actual updater must record authority commit observations');
  assert.equal(applied.deviceCommits.summary.repositoryCount, 1);
  const commitLedger = JSON.parse(await fs.readFile(common.deviceCommitLedgerPath, 'utf8'));
  assert.equal(Object.values(commitLedger.repositories)[0].head, await git(value.source, 'rev-parse', 'HEAD'));
  assert.equal(applied.status, 'deferred');
  assert.equal(applied.attemptHistory.status, 'pass');
  assert.equal(applied.activation.sentinel.status, 'deferred');
  const activationSurfaces = new Map(applied.activation.sentinel.surfaces.map((surface) => [surface.id, surface]));
  assert.deepEqual([...activationSurfaces.keys()], [
    'runtime', 'global-assets', 'maintained-skills', 'maintenance-agent',
    'auto-update-agent', 'retrospective-agent', 'projects',
  ]);
  assert.equal(activationSurfaces.get('runtime').status, 'pass');
  assert.equal(activationSurfaces.get('runtime').observedRelease.commit, applied.releases.candidate.commit);
  assert.equal(activationSurfaces.get('projects').status, 'deferred');
  const firstHistory = await readTemplateAutoUpdateHistory({ homeDir: common.homeDir, limit: 1 });
  assert.equal(firstHistory.status, 'pass');
  assert.equal(firstHistory.total, 1, 'dry-runs and lock contention do not mutate the apply-attempt ledger');
  assert.equal(firstHistory.records[0].entryDigest, applied.attemptHistory.entryDigest);
  assert.equal(applied.projects.discoveredCount, 7);
  assert.equal(applied.projects.appliedCount, 2);
  assert.equal(applied.projects.currentCount, 0);
  assert.equal(applied.projects.deferredCount, 5);
  assert.equal(applied.projects.discoveredCount, applied.projects.appliedCount + applied.projects.currentCount + applied.projects.deferredCount);
  const states = new Map(applied.projects.workspaces[0].projects.map((project) => [project.name, project.status]));
  assert.equal(states.get('clean-init'), 'applied'); assert.equal(states.get('clean-sync'), 'applied');
  for (const name of ['dirty', 'behind', 'ahead', 'fetch-failed', 'audit-bad']) assert.equal(states.get(name), 'deferred');
  const fetchFailure = applied.projects.workspaces[0].projects.find((project) => project.name === 'fetch-failed');
  assert.doesNotMatch(JSON.stringify(fetchFailure), /secret-token/);
  assert.match(fetchFailure.preflight.fetch.error, /details omitted/);
  const runtime = JSON.parse(await fs.readFile(value.runtimeConfig, 'utf8'));
  assert.equal(runtime.templateRoot, path.join(value.releases, 'v3.4.0'));
  assert.equal(runtime.sourceRoot, value.source, 'release activation must preserve the independently configured mutable source clone');
  assert.equal(await exists(value.lockPath), false, 'a valid abandoned-owner lock is recovered before the updater acquires it once');
  assert.deepEqual(events, ['global:v3.4.0', 'maintenance:v3.4.0', 'auto:v3.4.0', 'retrospective:v3.4.0', 'projects:v3.4.0']);
  assert.equal(await git(runtime.templateRoot, 'rev-parse', 'HEAD'), applied.releases.candidate.commit);
  assert.doesNotMatch(
    await git(runtime.templateRoot, 'rev-list', '--objects', '--missing=print', '--all'),
    /^\?/m,
    'installed releases must contain every reachable object so project convergence never depends on lazy network fetches',
  );
  await assert.rejects(git(runtime.templateRoot, 'symbolic-ref', '-q', 'HEAD'));
  assert.equal(await git(runtime.templateRoot, 'remote', 'get-url', 'origin'), value.remote);
  assert.equal((await readTemplateAutoUpdateStatus({ statusPath: value.statusPath })).status, 'deferred');
  assert.equal(value.initializeCalls.length, 1); assert.equal(value.syncCalls.length, 1);
  const initializationInspections = value.inspectCalls.filter((call) => path.basename(call.repo) === 'clean-init');
  assert.equal(initializationInspections.length, 2,
    'unadopted initialization must be fetched initially and immediately before mutation');
  assert.equal(initializationInspections.every((call) => call.fetch), true);
  assert.deepEqual(value.inspectCalls.filter((call) => path.basename(call.repo) === 'clean-sync').map((call) => call.fetch), [false],
    'complete adopted instances validate local GitHub registration without coupling project sync to an ambient remote credential');
  const cleanSyncResult = applied.projects.workspaces[0].projects.find((project) => project.name === 'clean-sync');
  // The maintaining device settles template-owned bytes of every converged
  // project; deferred projects are never settled.
  assert.deepEqual([cleanSyncResult?.convergenceMode, cleanSyncResult?.repositorySettlement, cleanSyncResult?.remoteWriteAttempted], ['adopted-transaction', 'template-settled', true]);
  assert.deepEqual(value.settleCalls.map((repo) => path.basename(repo)).sort(), ['clean-init', 'clean-sync']);
  assert.equal(applied.projects.repositoryPublication.attempted, true);
  assert.equal(applied.projects.repositoryPublication.templateSettledCount, 2);
  assert.equal(value.initializeCalls.every((call) => call.reconcileOwnership === true), true);
  assert.equal(value.syncCalls.every((call) => call.reconcileOwnership === true), true);
  assert.equal(value.initializeCalls.every((call) => call.verifiedTemplateAuthority?.remoteAuthoritative === true), true,
    'new-project initialization reuses the exact release authority verified by the device transaction');
  assert.equal(value.syncCalls.every((call) => call.verifiedTemplateAuthority?.remoteAuthoritative === true), true,
    'every project convergence reuses the exact release authority verified by the device transaction');
  await testOwnedDirtyReceipts(value, common);
  await testProjectConvergenceBoundaries(value);
  await testCandidateAgentModuleRefresh(value);
  await testConfiguredRetrospectiveRefresh(value);

  const retried = await runTemplateAutoUpdate({ ...common, apply: true });
  assert.equal(retried.deviceCommits.persisted, true, 'current-release convergence must also record observations');
  assert.equal(Object.keys(JSON.parse(await fs.readFile(common.deviceCommitLedgerPath, 'utf8')).repositories).length, 1,
    'repeated updater runs must retain one authority ledger entry');
  assert.equal(retried.status, 'failed');
  assert.equal(retried.updateApplied, false, 'project convergence retries even when the runtime release is current');
  assert.equal(retried.releases.candidate, null);
  assert.equal(retried.projects.discoveredCount, 7);
  assert.equal(retried.projects.appliedCount, 1);
  assert.equal(retried.projects.deferredCount, 6);
  const retryProjects = new Map(retried.projects.workspaces[0].projects.map((project) => [project.name, project]));
  assert.equal(retryProjects.get('clean-sync').status, 'deferred');
  assert.equal(retryProjects.get('clean-sync').partialApplied, true);
  assert.deepEqual(retryProjects.get('clean-sync').actionSummary, { copy: 2 });
  assert.deepEqual(retryProjects.get('clean-sync').blockedModules, ['core-rules']);
  assert.equal(value.initializeCalls.length, 2); assert.equal(value.syncCalls.length, 2);
  assert.equal(value.initializeCalls.every((call) => call.reconcileOwnership === true), true);
  assert.equal(value.syncCalls.every((call) => call.reconcileOwnership === true), true);

  await write(path.join(value.source, 'local-fix.md'), 'preserved local authority work\n');
  await git(value.source, 'add', 'local-fix.md');
  await git(value.source, 'commit', '-m', 'fix: unpublished device change');
  const localHead = await git(value.source, 'rev-parse', 'HEAD');
  const upstreamHead = await git(value.source, 'rev-parse', 'origin/main');
  const localRecorded = await runTemplateAutoUpdate({ ...common, apply: true });
  assert.equal(localRecorded.deviceCommits.persisted, true);
  assert.equal(localRecorded.deviceCommits.summary.pendingCommitCount, 1);
  assert.equal(localRecorded.deviceCommits.observations[0].status, 'pending-review');
  const pendingLedger = JSON.parse(await fs.readFile(common.deviceCommitLedgerPath, 'utf8'));
  assert.equal(Object.values(pendingLedger.repositories)[0].commits[0].sha, localHead);
  assert.equal(await git(value.source, 'rev-parse', 'HEAD'), localHead);
  assert.equal(await git(value.source, 'rev-parse', 'origin/main'), upstreamHead,
    'updater observation must not publish or integrate local authority history');

  await publish(value.source, value, '4.0.0', 37);

  const majorBlocked = await runTemplateAutoUpdate({ ...common, apply: false });
  assert.equal(majorBlocked.status, 'blocked-major');
  const majorAllowed = await runTemplateAutoUpdate({ ...common, apply: false, allowMajor: true });
  assert.equal(majorAllowed.status, 'update-available'); assert.equal(majorAllowed.releases.candidate.version, '4.0.0');

  await writeJson(value.runtimeConfig, { schemaVersion: 1, sourceRoot: value.source,
    templateRoot: value.currentRoot, workspaceRoots: [value.workspace] });
  const failed = await runTemplateAutoUpdate({ ...common, apply: true,
    readActivatedRuntime: async () => ({
      templateRoot: value.currentRoot,
    }),
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.activation.rollback.runtime, true); assert.equal(failed.activation.rollback.deviceSurfaces, true);
  assert.equal(failed.activation.sentinel.status, 'fail');
  assert.equal(failed.activation.sentinel.surfaces.find((surface) => surface.id === 'runtime').status, 'fail');
  assert.equal(failed.attemptHistory.status, 'pass');
  assert.equal(JSON.parse(await fs.readFile(value.runtimeConfig, 'utf8')).templateRoot, value.currentRoot);
  const failedHistory = await readTemplateAutoUpdateHistory({ homeDir: common.homeDir, limit: 1 });
  assert.equal(failedHistory.records[0].failure.category, 'activation-rollback');
  assert.equal(failedHistory.records[0].growthCandidate.promotion, 'review-required');

  const maintenance = await refreshInstalledMaintenanceAgent(value.currentRoot,
    { configPath: value.runtimeConfig }, {
      queryMaintenanceAgentStatus: async () => ({ installed: false, scheduler: 'selftest' }),
      ensureMaintenanceAgent: async () => { throw new Error('must not opt in an absent maintenance agent'); },
    });
  assert.equal(maintenance.status, 'skipped');
  assert.match(maintenance.reason, /not installed/);
}

async function testRemoteQueryFailure(value) {
  const offline = path.join(value.root, 'offline-runtime');
  await run('git', ['clone', value.remote, offline]);
  await git(offline, 'checkout', '--detach', 'v3.3.0');
  await git(offline, 'remote', 'set-url', 'origin', 'https://127.0.0.1:1/unavailable.git');
  await assert.rejects(
    inspectRuntimeTemplateRelease(offline, { verifyRemote: true }),
    /remote release-tag query failed/,
  );
}

async function testLegacySourceBridge(value) {
  const legacyRoot = path.join(value.releases, 'v3.3.0-local-source');
  await run('git', ['clone', value.source, legacyRoot]);
  await git(legacyRoot, 'checkout', '--detach', 'v3.3.0');
  await assert.rejects(
    inspectRuntimeTemplateRelease(legacyRoot, { verifyRemote: true }),
    /remote topology does not match template declaration/,
  );
  const bridged = await inspectRuntimeTemplateRelease(legacyRoot, {
    verifyRemote: true,
    legacySourceRoot: value.source,
  });
  assert.equal(bridged.legacySourceBridge.valid, true);
  assert.equal(bridged.legacySourceBridge.sourceRoot, await fs.realpath(value.source));

  await writeJson(value.runtimeConfig, {
    schemaVersion: 1,
    sourceRoot: value.source,
    templateRoot: legacyRoot,
    workspaceRoots: [value.workspace],
  });
  const update = await runTemplateAutoUpdate({
    ...options(value),
    apply: false,
  });
  assert.equal(update.status, 'update-available');
  assert.equal(update.releases.current.version, '3.3.0');
  assert.equal(update.releases.candidate.version, '3.4.0');
  await writeJson(value.runtimeConfig, {
    schemaVersion: 1,
    sourceRoot: value.source,
    templateRoot: value.currentRoot,
    workspaceRoots: [value.workspace],
  });
}

async function main() {
  assert(compareSemanticVersions('3.4.0', '3.3.9') > 0); assert(compareSemanticVersions('4.0.0-beta.1', '4.0.0') < 0);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-template-auto-update-selftest-'));
  try {
    testReleaseDirectoryBoundaries(root);
    const value = await fixture(root);
    await testInvalidProjectManifestIsNotComplete(root);
    await testLegacySourceBridge(value);
    await test(value);
    await testRemoteQueryFailure(value);
    process.stdout.write('template-auto-update selftest: PASS\n');
  }
  finally { await fs.rm(root, { recursive: true, force: true }); }
}
main().catch((error) => { process.stderr.write(`template-auto-update selftest: FAIL\n${error.stack || error.message}\n`); process.exitCode = 1; });
