#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import {
  captureProjectMigrationIntent,
  canonicalRepoPath,
  inspectProjectRegistration,
  listProjectPendingDecisions,
  loadProjectPortfolioSync,
  projectPortfolioPromptContext,
  validateProjectPortfolioRecords,
} from '../hooks/project-portfolio-core.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';

const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

import {
  run,
  writeJson,
  initializeRepository,
} from './project-portfolio-test-support.mjs';
import {
  verifyPendingDecisionConcurrency,
  verifyPortfolioPendingDecisions,
} from './project-portfolio-decision-tests.mjs';
import {
  verifyPortfolioServices,
} from './project-portfolio-service-tests.mjs';

async function main() {
  const promptRoute = routeFractalContext(TEMPLATE_ROOT, {
    prompt: '请维护全局项目表并把这个项目迁移到另一台设备',
    maxRoutes: 10,
  });
  assert.ok(promptRoute.routes.some((route) => route.id === 'multi-device-project-portfolio'),
    'device/project maintenance language must activate the portfolio workflow');
  const pathRoute = routeFractalContext(TEMPLATE_ROOT, {
    relPaths: ['registry/project-records/example.json'],
    maxRoutes: 10,
  });
  assert.ok(pathRoute.routes.some((route) => route.id === 'multi-device-project-portfolio'),
    'portfolio record edits must activate the portfolio workflow');
  const replicaRoute = routeFractalContext(TEMPLATE_ROOT, {
    prompt: '这个项目是另一台设备的 replica，先同步 GitHub 再继续开发并提交推送',
    maxRoutes: 10,
  });
  assert.ok(replicaRoute.routes.some((route) => route.id === 'git-multi-device-sync'),
    'replica development language must activate the Git multi-device workflow');

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-portfolio-selftest-'));
  const previousRuntimeId = process.env.DEVRULES_DEVICE_ID;
  try {
    verifyPendingDecisionConcurrency(root);
    const sourceRoot = path.join(root, 'source');
    const alphaRepo = path.join(root, 'workspace', 'Alpha');
    const destinationRepo = path.join(root, 'destination', 'Alpha');
    const gammaRepo = path.join(root, 'workspace', 'checkout-local');
    const gammaReplicaRepo = path.join(root, 'workspace', 'service-copy');
    const unknownRepo = path.join(root, 'workspace', 'NotRegistered');
    const intentDirectory = path.join(root, 'intents');
    const decisionDirectory = path.join(root, 'pending-decisions');
    await Promise.all([
      unknownRepo,
      path.join(sourceRoot, 'registry', 'device-profile-records'),
      path.join(sourceRoot, 'registry', 'project-records'),
      path.join(sourceRoot, 'registry', 'project-event-records'),
    ].map((directory) => fs.mkdir(directory, { recursive: true })));
    await initializeRepository(alphaRepo, 'https://token@example.com/example/alpha-repository.git', {
      'README.md': '# Alpha\n',
      'devrules/memory/project-truth.md': '# Project truth\n',
    });
    await initializeRepository(destinationRepo, 'git@github.com:example/alpha-repository.git', {
      'README.md': '# Alpha replica\n',
    });
    await initializeRepository(gammaRepo, 'git@github.com:example/gamma-api.git', { 'PRD.md': '# Gamma\n' });
    await initializeRepository(gammaReplicaRepo, 'https://github.com/example/gamma-api.git');
    const importPath = path.join(root, 'portfolio-import.json');
    await writeJson(importPath, {
      schemaVersion: 1,
      recordType: 'project-portfolio-import',
      observedAt: '2026-08-24T06:41:00.000Z',
      source: 'project portfolio selftest',
      devices: [
        { deviceId: 'device-a', displayName: 'Device A', aliases: ['desk-a'], runtimeDeviceIds: ['runtime-a'] },
        { deviceId: 'device-b', displayName: 'Device B', aliases: ['desk-b'], runtimeDeviceIds: ['runtime-b'] },
      ],
      columns: [
        {
          deviceId: 'device-a',
          projects: [
            { displayName: 'Alpha', locations: [{ deviceId: 'device-a', path: alphaRepo, status: 'active' }] },
            'Gamma',
            'Gamma',
          ],
        },
        {
          deviceId: 'device-b',
          projects: [
            { displayName: 'Beta', locations: [{ deviceId: 'device-b', path: 'E:\\GitHubDev\\Beta', status: 'active' }] },
          ],
        },
      ],
    });

    const dryRun = await run(sourceRoot, ['import', '--file', importPath]);
    assert.equal(dryRun.result.applied, false);
    assert.equal((await fs.readdir(path.join(sourceRoot, 'registry', 'project-records'))).length, 0,
      'imports must remain dry-run without --apply');

    const collisionImportPath = path.join(root, 'collision-import.json');
    await writeJson(collisionImportPath, {
      schemaVersion: 1,
      recordType: 'project-portfolio-import',
      observedAt: '2026-08-24T06:41:00.000Z',
      devices: [{ deviceId: 'device-a', displayName: 'Device A', aliases: [], runtimeDeviceIds: [] }],
      columns: [{ deviceId: 'device-a', projects: ['DOD分裂', 'DOD裁决'] }],
    });
    await assert.rejects(run(sourceRoot, ['import', '--file', collisionImportPath]), /duplicate recordId dod/,
      'different project names that normalize to one ID must fail even during dry-run');

    const imported = await run(sourceRoot, ['import', '--file', importPath, '--apply']);
    assert.equal(imported.result.imported.deviceCount, 2);
    assert.equal(imported.result.imported.projectCount, 3, 'duplicate names in one device column must be deduplicated');
    let portfolio = loadProjectPortfolioSync(sourceRoot);
    assert.equal(portfolio.status, 'pass', JSON.stringify(portfolio.issues));
    assert.equal(portfolio.projects.length, 3);
    assert.equal(portfolio.projects.find((record) => record.recordId === 'beta').project.locations[0].path,
      'E:\\GitHubDev\\Beta', 'Windows absolute paths must validate on non-Windows hosts');

    const registered = inspectProjectRegistration(alphaRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a' });
    assert.equal(registered.status, 'registered');
    assert.equal(registered.deviceRecord.deviceProfile.displayName, 'Device A');
    assert.equal(registered.projectRecord.project.displayName, 'Alpha');
    assert.equal(inspectProjectRegistration(alphaRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-b' }).status,
      'device-mismatch');

    assert.equal(captureProjectMigrationIntent(alphaRepo, '把项目迁移到 Device B', {
      registryRoot: sourceRoot,
      env: { DEVRULES_DEVICE_ID: 'runtime-b', DEVRULES_PROJECT_MIGRATION_INTENT_DIR: intentDirectory },
    }).captured, false, 'a mismatched device must not create a second migration source');
    assert.equal(inspectProjectRegistration(unknownRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a' }).status,
      'project-unregistered');
    assert.equal(inspectProjectRegistration(alphaRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-unknown' }).status,
      'device-unregistered');
    assert.equal(inspectProjectRegistration(alphaRepo, { env: {}, homeDir: path.join(root, 'empty-home') }).status,
      'portfolio-unavailable', 'an unconfigured hook must not infer the current directory as authority');
    assert.equal(projectPortfolioPromptContext(alphaRepo, '', {
      env: {}, homeDir: path.join(root, 'empty-home'), decisionDataRoot: decisionDirectory,
    }), '', 'SessionStart portfolio observations must not inject maintenance guidance into an ordinary task');

    await verifyPortfolioPendingDecisions({ root, sourceRoot, unknownRepo, decisionDirectory });

    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    const linkedAlphaWorktree = path.join(root, 'workspace', 'alpha-task-worktree');
    await runGit(alphaRepo, ['add', '.']);
    await runGit(alphaRepo, [
      '-c', 'user.name=devrules-selftest',
      '-c', 'user.email=devrules-selftest@example.invalid',
      'commit', '-m', 'create fixture commit for linked worktree guard',
    ]);
    await runGit(alphaRepo, ['worktree', 'add', '--detach', linkedAlphaWorktree, 'HEAD']);
    try {
      await assert.rejects(
        run(sourceRoot, ['claim', '--repo', linkedAlphaWorktree, '--apply']),
        /linked Git worktree requires --project <logical-project>/,
        'an unclaimed linked worktree must not become a duplicate project without an explicit logical project',
      );
      portfolio = loadProjectPortfolioSync(sourceRoot);
      assert.equal(portfolio.projects.find((record) => record.recordId === 'alpha').project.locations.length, 1,
        'a rejected child-worktree claim must not mutate the project portfolio');
    } finally {
      await runGit(alphaRepo, ['worktree', 'remove', '--force', linkedAlphaWorktree], { allowFailure: true });
    }

    const claimed = await run(sourceRoot, ['claim', '--repo', alphaRepo, '--apply', '--now', '2026-08-24T06:50:00.000Z']);
    assert.equal(claimed.result.matchBasis, 'exact-path');
    assert.equal(claimed.result.claimedLocation.status, 'active');
    assert.equal(claimed.result.project.repositoryNames[0], 'alpha-repository');
    assert.ok(claimed.result.project.overviewDocuments.some((document) => document.relativePath === 'README.md'));
    assert.doesNotMatch(claimed.result.claimedLocation.remoteUrl, /token@/, 'stored remotes must remove credentials');
    const cleanDoctor = await run(sourceRoot, ['doctor']);
    assert.equal(cleanDoctor.result.status, 'pass');
    assert.equal(cleanDoctor.result.activation.status, 'pass');
    assert.equal(cleanDoctor.result.activation.repositoryCount, 1);
    await fs.mkdir(path.join(alphaRepo, '.github', 'workflows'), { recursive: true });
    await fs.writeFile(path.join(alphaRepo, '.github', 'workflows', 'ci.yml'), 'name: forbidden\n');
    const policyDoctor = await run(sourceRoot, ['doctor']);
    assert.equal(policyDoctor.exitCode, 1);
    assert.equal(policyDoctor.result.status, 'fail');
    assert.deepEqual(policyDoctor.result.activation.violations, [{
      repo: await fs.realpath(alphaRepo),
      path: '.github/workflows/ci.yml',
    }]);
    await fs.rm(path.join(alphaRepo, '.github'), { recursive: true, force: true });
    portfolio = loadProjectPortfolioSync(sourceRoot);
    const unsafeAlpha = structuredClone(portfolio.projects.find((record) => record.recordId === 'alpha'));
    unsafeAlpha.project.locations[0].remoteUrl = 'https://secret@example.com/example/alpha.git';
    const unsafeCandidate = validateProjectPortfolioRecords({
      deviceProfiles: portfolio.deviceProfiles, projects: portfolio.projects.map((record) => (
        record.recordId === unsafeAlpha.recordId ? unsafeAlpha : record
      )), events: portfolio.events,
    });
    assert.ok(unsafeCandidate.issues.some((issue) => issue.includes('remoteUrl must not contain credentials')));

    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    const replicaClaim = await run(sourceRoot, ['claim', '--repo', destinationRepo, '--project', 'Alpha', '--apply',
      '--now', '2026-08-24T06:55:00.000Z']);
    assert.equal(replicaClaim.result.claimedLocation.status, 'replica');
    portfolio = loadProjectPortfolioSync(sourceRoot);
    let alphaBeforeMove = portfolio.projects.find((record) => record.recordId === 'alpha').project;
    assert.equal(alphaBeforeMove.activeDeviceId, 'device-a');
    assert.equal(alphaBeforeMove.locations.length, 2, 'all device copies must remain registered');
    assert.equal(alphaBeforeMove.locations.find((location) => location.path === canonicalRepoPath(destinationRepo)).status, 'replica');
    const deviceBProjects = await run(sourceRoot, ['list', '--device', 'Device B']);
    assert.ok(deviceBProjects.result.projects.some((project) => project.projectId === 'alpha'),
      'device-filtered views must include replica copies as well as active assignments');

    const replicaInspection = inspectProjectRegistration(destinationRepo, {
      registryRoot: sourceRoot, runtimeDeviceId: 'runtime-b',
    });
    assert.equal(replicaInspection.status, 'device-mismatch');
    assert.equal(replicaInspection.activeDeviceId, 'device-a');
    assert.equal(replicaInspection.locationStatus, 'replica');
    assert.equal(replicaInspection.checkoutRole, 'replica');
    assert.equal(replicaInspection.developmentEligible, true);
    assert.equal(replicaInspection.currentDeviceId, 'device-b');
    const multiDeviceContextOptions = {
      registryRoot: sourceRoot,
      runtimeDeviceId: 'runtime-b',
      decisionDataRoot: decisionDirectory,
      now: new Date('2026-08-24T06:55:00.000Z'),
    };
    const multiDeviceSessionContext = projectPortfolioPromptContext(destinationRepo, '', multiDeviceContextOptions);
    assert.match(multiDeviceSessionContext, /多设备开发通道/);
    assert.match(multiDeviceSessionContext, /当前运行设备.*device-b/);
    assert.match(multiDeviceSessionContext, /主要同步设备.*device-a/);
    assert.match(multiDeviceSessionContext, /projects inspect/);
    assert.match(multiDeviceSessionContext, /git pull --ff-only/);
    assert.match(multiDeviceSessionContext, /默认在主工作目录的默认分支上开发/);
    assert.match(multiDeviceSessionContext, /主工作目录不要切换到其他分支/);
    assert.match(multiDeviceSessionContext, /独立 worktree/);
    assert.doesNotMatch(multiDeviceSessionContext, /codex\/<task>/, 'the hint no longer tells every device to branch');
    assert.doesNotMatch(multiDeviceSessionContext, /replica/);
    assert.doesNotMatch(multiDeviceSessionContext, /是否把本设备/);
    const multiDevicePromptContext = projectPortfolioPromptContext(destinationRepo, '继续开发 Alpha', {
      ...multiDeviceContextOptions,
      now: new Date('2026-08-28T06:55:00.000Z'),
    });
    assert.match(multiDevicePromptContext, /当前运行设备.*device-b/);
    assert.doesNotMatch(multiDevicePromptContext, /projects move/);
    assert.equal(listProjectPendingDecisions({ repoPath: destinationRepo, dataRoot: decisionDirectory }).length, 0,
      'a known current device must not create a project-location pending decision');

    const registryRecordPath = path.join(sourceRoot, 'registry', 'workspace-records', 'bounded-observations.json');
    await writeJson(registryRecordPath, {
      schemaVersion: 1,
      status: 'active',
      recordType: 'workspace',
      recordId: 'bounded-observations',
      lastSeen: '2026-08-24T06:56:00.000Z',
      projects: {
        projects: [
          { name: 'Alpha', path: alphaRepo, deviceId: 'runtime-a', lastSeen: '2026-08-24T06:56:00.000Z' },
          { name: 'Alpha', path: destinationRepo, deviceId: 'runtime-b', lastSeen: '2026-08-24T06:56:00.000Z' },
          { name: 'Unknown', path: path.join(root, 'elsewhere', 'Unknown'), deviceId: 'runtime-a', lastSeen: '2026-08-24T06:56:00.000Z' },
          { name: 'Beta', path: 'Z:\\Beta', deviceId: 'unbound-runtime', lastSeen: '2026-08-24T06:56:00.000Z' },
        ],
      },
    });
    const reconcileDryRun = await run(sourceRoot, ['reconcile-registry']);
    assert.equal(reconcileDryRun.result.applied, false);
    assert.equal(reconcileDryRun.result.acceptedCount, 2);
    assert.equal(reconcileDryRun.result.skippedCount, 2);
    const reconciled = await run(sourceRoot, ['reconcile-registry', '--apply', '--now', '2026-08-24T06:57:00.000Z']);
    assert.equal(reconciled.result.updatedProjectCount, 1);
    const repeatedReconcile = await run(sourceRoot, ['reconcile-registry', '--apply', '--now', '2026-08-24T09:57:00.000Z']);
    assert.equal(repeatedReconcile.result.updatedProjectCount, 0, 'unchanged observations must reconcile idempotently');
    assert.ok(repeatedReconcile.result.actions.every((action) => action.action === 'unchanged'));

    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    assert.equal(inspectProjectRegistration(gammaRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a' }).status,
      'project-unregistered', 'a first directory/repository-name mismatch must not be guessed');
    const explicitGamma = await run(sourceRoot, ['claim', '--repo', gammaRepo, '--project', 'Gamma', '--apply',
      '--now', '2026-08-24T06:58:00.000Z']);
    assert.equal(explicitGamma.result.matchBasis, 'explicit-project');
    assert.equal(explicitGamma.result.project.repositoryNames[0], 'gamma-api');
    const recognizedGammaReplica = await run(sourceRoot, ['claim', '--repo', gammaReplicaRepo, '--apply',
      '--now', '2026-08-24T06:59:00.000Z']);
    assert.equal(recognizedGammaReplica.result.matchBasis, 'repository-identity',
      'a stored Git repository identity must recognize later differently named copies');
    assert.equal(recognizedGammaReplica.result.project.locations.length, 2);
    assert.equal(recognizedGammaReplica.result.project.locations.filter((location) => location.status === 'active').length, 1);
    await run(sourceRoot, ['import', '--file', importPath, '--replace', '--apply']);
    portfolio = loadProjectPortfolioSync(sourceRoot);
    assert.equal(portfolio.projects.find((record) => record.recordId === 'alpha').project.locations.length, 2,
      'manual table re-import must preserve claimed device copies');
    assert.equal(portfolio.projects.find((record) => record.recordId === 'gamma').project.repositoryNames[0], 'gamma-api',
      'manual table re-import must preserve learned repository identity');

    await assert.rejects(
      run(sourceRoot, ['device-bind', '--device', 'Device B', '--runtime-device-id', 'runtime-a', '--apply']),
      /already bound to Device A/,
      'one runtime device cannot bind to two logical device profiles',
    );
    const projectFilesBeforeInvalidAdd = (await fs.readdir(path.join(sourceRoot, 'registry', 'project-records'))).length;
    await assert.rejects(
      run(sourceRoot, ['add', '--name', 'InvalidStatus', '--device', 'Device A', '--status', 'broken', '--apply']),
      /maintenanceStatus is invalid/,
    );
    assert.equal((await fs.readdir(path.join(sourceRoot, 'registry', 'project-records'))).length,
      projectFilesBeforeInvalidAdd, 'a rejected candidate must leave no partial record');
    await assert.rejects(
      run(sourceRoot, ['add', '--name', 'Alpha', '--device', 'Device B', '--apply']),
      /assignment changes require devrules projects move/,
      'add cannot bypass migration history when a project already exists');

    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    const prompt = '请提交并推送。\n完成后我要去 Device B 这台设备继续开发。';
    const captured = captureProjectMigrationIntent(alphaRepo, prompt, {
      registryRoot: sourceRoot,
      env: { DEVRULES_DEVICE_ID: 'runtime-a', DEVRULES_PROJECT_MIGRATION_INTENT_DIR: intentDirectory },
      now: new Date('2026-08-24T07:00:00.000Z'),
      sessionId: 'selftest-session',
      surface: 'selftest',
    });
    assert.equal(captured.captured, true);
    assert.equal(captured.receipt.toDeviceId, 'device-b');
    const receiptText = await fs.readFile(captured.filePath, 'utf8');
    assert.doesNotMatch(receiptText, /请提交并推送/, 'migration receipts must store only a prompt hash, never raw prompt text');
    assert.match(receiptText, /sha256:[a-f0-9]{64}/);

    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    await assert.rejects(run(sourceRoot, ['intent-apply', '--intent', captured.filePath, '--apply']),
      /intent reconciliation must run on device-a/);
    assert.equal(JSON.parse(await fs.readFile(captured.filePath, 'utf8')).status, 'pending');
    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    const appliedIntent = await run(sourceRoot, ['intent-apply', '--intent', captured.filePath, '--apply']);
    assert.equal(appliedIntent.result.events.length, 2);
    assert.deepEqual(appliedIntent.result.events.map((event) => event.eventType),
      ['migration-intent-detected', 'migration-requested']);
    const migrationId = appliedIntent.result.migrationId;
    assert.equal(JSON.parse(await fs.readFile(captured.filePath, 'utf8')).status, 'recorded');
    const repeatedCapture = captureProjectMigrationIntent(alphaRepo, prompt, {
      registryRoot: sourceRoot,
      env: { DEVRULES_DEVICE_ID: 'runtime-a', DEVRULES_PROJECT_MIGRATION_INTENT_DIR: intentDirectory },
      now: new Date('2026-08-24T07:05:00.000Z'),
      sessionId: 'selftest-session',
      surface: 'selftest',
    });
    assert.equal(repeatedCapture.captured, false);
    assert.equal(inspectProjectRegistration(alphaRepo, { registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a' }).status,
      'migration-pending');

    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    await assert.rejects(run(sourceRoot, ['ready', '--migration', migrationId, '--now', '2026-08-24T07:10:00.000Z', '--apply']),
      /source readiness must run on device-a/);
    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    const ready = await run(sourceRoot, ['ready', '--migration', migrationId, '--now', '2026-08-24T07:10:00.000Z', '--apply']);
    assert.equal(ready.result.events[0].eventType, 'source-ready');
    await assert.rejects(
      run(sourceRoot, ['confirm', '--migration', migrationId, '--repo', destinationRepo, '--now', '2026-08-24T07:20:00.000Z', '--apply']),
      /destination confirmation must run on device-b/,
      'the source device cannot confirm destination availability',
    );
    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    const confirmed = await run(sourceRoot, ['confirm', '--migration', migrationId, '--repo', destinationRepo,
      '--now', '2026-08-24T07:20:00.000Z', '--apply']);
    assert.deepEqual(confirmed.result.events.map((event) => event.eventType),
      ['destination-confirmed', 'migration-completed']);
    portfolio = loadProjectPortfolioSync(sourceRoot);
    assert.equal(portfolio.status, 'pass', JSON.stringify(portfolio.issues));
    assert.equal(portfolio.events.length, 5);
    const alpha = portfolio.projects.find((record) => record.recordId === 'alpha').project;
    assert.equal(alpha.activeDeviceId, 'device-b');
    assert.equal(alpha.assignedDeviceId, 'device-b');
    assert.equal(alpha.locations.find((location) => canonicalRepoPath(location.path) === canonicalRepoPath(alphaRepo)).status, 'replica');
    assert.equal(alpha.locations.find((location) => canonicalRepoPath(location.path) === canonicalRepoPath(destinationRepo)).status, 'active');
    assert.equal(alpha.locations.length, 2, 'migration must preserve both source and destination copies');

    const ownerAuthorizedSourceRepo = path.join(root, 'workspace', 'OwnerAuthorized');
    const ownerAuthorizedTargetRepo = path.join(root, 'destination', 'OwnerAuthorized');
    await initializeRepository(ownerAuthorizedSourceRepo, 'https://github.com/example/owner-authorized.git', {
      'README.md': '# Owner-authorized source\n',
    });
    await initializeRepository(ownerAuthorizedTargetRepo, 'git@github.com:example/owner-authorized.git', {
      'README.md': '# Owner-authorized target\n',
    });
    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    await run(sourceRoot, ['add', '--name', 'OwnerAuthorized', '--repo', ownerAuthorizedSourceRepo,
      '--device', 'Device A', '--apply', '--now', '2026-08-24T07:21:00.000Z']);
    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    const ownerReplica = await run(sourceRoot, ['claim', '--repo', ownerAuthorizedTargetRepo,
      '--project', 'OwnerAuthorized', '--apply', '--now', '2026-08-24T07:22:00.000Z']);
    assert.equal(ownerReplica.result.claimedLocation.status, 'replica');
    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    const ownerRequest = await run(sourceRoot, ['move', '--project', 'OwnerAuthorized', '--to-device', 'Device B',
      '--apply', '--now', '2026-08-24T07:23:00.000Z']);
    assert.equal(ownerRequest.result.migration.eventType, 'migration-requested');
    await assert.rejects(
      run(sourceRoot, ['move', '--project', 'OwnerAuthorized', '--to-device', 'Device B',
        '--repo', ownerAuthorizedTargetRepo, '--user-authorized', '--apply', '--now', '2026-08-24T07:23:30.000Z']),
      /user-authorized direct promotion must run on device-b/,
      'owner-authorized promotion must still execute on the target runtime',
    );
    process.env.DEVRULES_DEVICE_ID = 'runtime-b';
    const ownerPreview = await run(sourceRoot, ['move', '--project', 'OwnerAuthorized', '--to-device', 'Device B',
      '--repo', ownerAuthorizedTargetRepo, '--user-authorized', '--now', '2026-08-24T07:24:00.000Z']);
    assert.equal(ownerPreview.result.applied, false);
    assert.equal(ownerPreview.result.directPromotion, true);
    assert.deepEqual(ownerPreview.result.events.map((event) => event.eventType),
      ['source-ready', 'destination-confirmed', 'migration-completed']);
    assert.equal((await run(sourceRoot, ['history', '--project', 'OwnerAuthorized'])).result.migrations[0].events.length, 1,
      'a direct-promotion dry-run must not write migration events');
    const ownerPromotion = await run(sourceRoot, ['move', '--project', 'OwnerAuthorized', '--to-device', 'Device B',
      '--repo', ownerAuthorizedTargetRepo, '--user-authorized', '--apply', '--now', '2026-08-24T07:25:00.000Z']);
    assert.equal(ownerPromotion.result.directPromotion, true);
    assert.deepEqual(ownerPromotion.result.events.map((event) => event.eventType),
      ['source-ready', 'destination-confirmed', 'migration-completed']);
    const ownerPortfolio = loadProjectPortfolioSync(sourceRoot);
    const ownerProject = ownerPortfolio.projects.find((record) => record.recordId === 'ownerauthorized').project;
    assert.equal(ownerProject.activeDeviceId, 'device-b');
    assert.equal(ownerProject.locations.find((location) => canonicalRepoPath(location.path) === canonicalRepoPath(ownerAuthorizedSourceRepo)).status,
      'replica');
    assert.equal(ownerProject.locations.find((location) => canonicalRepoPath(location.path) === canonicalRepoPath(ownerAuthorizedTargetRepo)).status,
      'active');
    assert.equal(ownerPortfolio.events.filter((record) => record.event.migrationId === ownerPromotion.result.migrationId).length, 4,
      'direct promotion must reuse the existing request and append the remaining audit chain');

    const history = await run(sourceRoot, ['history', '--project', 'Alpha']);
    assert.equal(history.result.migrations.length, 1);
    assert.equal(history.result.migrations[0].status, 'migration-completed');
    assert.equal(history.result.migrations[0].events.length, 5);
    const doctor = await run(sourceRoot, ['doctor']);
    assert.equal(doctor.exitCode, 0);
    assert.equal(doctor.result.summary.openMigrationCount, 0);
    assert.equal(doctor.result.summary.locationCount, 7);
    assert.equal(doctor.result.summary.replicaLocationCount, 3);
    assert.ok(doctor.result.summary.overviewDocumentCount >= 2);

    process.env.DEVRULES_DEVICE_ID = 'runtime-a';
    assert.equal(inspectProjectRegistration(path.join(root, 'workspace', 'Gamma'), {
      registryRoot: sourceRoot, runtimeDeviceId: 'runtime-a',
    }).status, 'location-unclaimed');
    const unknownTarget = captureProjectMigrationIntent(path.join(root, 'workspace', 'Gamma'),
      '请提交推送，我要去另一台设备继续开发。', {
        registryRoot: sourceRoot,
        env: { DEVRULES_DEVICE_ID: 'runtime-a', DEVRULES_PROJECT_MIGRATION_INTENT_DIR: intentDirectory },
        now: new Date('2026-08-24T08:00:00.000Z'),
        sessionId: 'unknown-target-session',
        surface: 'selftest',
      });
    assert.equal(unknownTarget.captured, true);
    assert.equal(unknownTarget.receipt.toDeviceId, '', 'ambiguous target language must not guess a device');
    const unresolved = await run(sourceRoot, ['intent-apply', '--intent', unknownTarget.filePath, '--apply']);
    assert.equal(unresolved.result.events.length, 1);
    assert.equal(unresolved.result.events[0].eventType, 'migration-intent-detected');
    const resolved = await run(sourceRoot, [
      'move', '--project', 'Gamma', '--to-device', 'Device B', '--migration', unresolved.result.migrationId, '--apply',
      '--now', '2026-08-24T08:10:00.000Z',
    ]);
    assert.equal(resolved.result.migration.eventType, 'migration-requested');
    assert.equal(resolved.result.migration.toDeviceId, 'device-b');
    const unresolvedHistory = await run(sourceRoot, ['history', '--project', 'Gamma']);
    assert.equal(unresolvedHistory.result.migrations[0].toDeviceId, 'device-b',
      'a later user-selected target must become the migration identity');
    await run(sourceRoot, ['cancel', '--migration', unresolved.result.migrationId,
      '--now', '2026-08-24T08:20:00.000Z', '--apply']);
    const finalDoctor = await run(sourceRoot, ['doctor']);
    assert.equal(finalDoctor.exitCode, 0);
    assert.equal(finalDoctor.result.summary.eventCount, 12);
    assert.equal(finalDoctor.result.summary.openMigrationCount, 0);

    portfolio = await verifyPortfolioServices({ root, sourceRoot, gammaRepo, decisionDirectory });

    const firstEventFile = (await fs.readdir(path.join(sourceRoot, 'registry', 'project-event-records')))
      .find((name) => name.endsWith('.json'));
    const firstEventPath = path.join(sourceRoot, 'registry', 'project-event-records', firstEventFile);
    const tampered = JSON.parse(await fs.readFile(firstEventPath, 'utf8'));
    tampered.event.note = 'tampered after append';
    await writeJson(firstEventPath, tampered);
    const failedDoctor = await run(sourceRoot, ['doctor']);
    assert.equal(failedDoctor.exitCode, 1);
    assert.equal(failedDoctor.result.status, 'fail');
    assert.ok(failedDoctor.result.issues.some((issue) => issue.includes('eventHash does not match')),
      'append-only migration history must detect payload tampering');

    process.stdout.write('project portfolio selftest: PASS\n');
  } finally {
    if (previousRuntimeId === undefined) delete process.env.DEVRULES_DEVICE_ID;
    else process.env.DEVRULES_DEVICE_ID = previousRuntimeId;
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`project portfolio selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
