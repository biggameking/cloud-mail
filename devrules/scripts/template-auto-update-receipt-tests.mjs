// Updater-owned initialization receipts, human-edit preservation and metadata provenance.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { runTemplateAutoUpdate } from './devrules-lib/template-auto-update-core.mjs';
import {
  cleanupTemplateAutoUpdateActionMetadata,
  readTemplateAutoUpdateProjectState,
} from './devrules-lib/template-auto-update-project-state.mjs';
import { inspectGitRepository } from './devrules-lib/git-repository.mjs';
import { expectedFileAfter } from './devrules-lib/fs-actions.mjs';
import { resolveRuntimeLocation } from './devrules-lib/runtime-location.mjs';
import {
  git, write, writeJson, exists, completeProjectManifest, createProjectRepository,
  registeredProjectResolver,
} from './template-auto-update-test-support.mjs';

export async function testOwnedDirtyReceipts(value, common) {
  const root = path.join(value.root, 'receipt-projects');
  await fs.mkdir(root, { recursive: true });
  const owned = await createProjectRepository(root, 'owned');
  const unknown = await createProjectRepository(root, 'unknown');
  const projectStatePath = path.join(value.root, 'device', 'owned-project-state.json');
  const statusPath = path.join(value.root, 'device', 'owned-status.json');
  const lockPath = path.join(value.root, 'device', 'owned-update.lock');
  const secret = 'super-secret-token-value';
  let syncCalls = 0;
  let syncMode = 'partial';
  const ownedOptions = {
    ...common,
    statusPath,
    lockPath,
    projectStatePath,
    resolveRegisteredProjects: registeredProjectResolver(value, [owned.repo]),
    isExactWorktree: undefined,
    inspectRepository: undefined,
    captureRepositoryState: undefined,
    readProjectStatus: undefined,
    auditRepository: undefined,
    initializeRepository: async (repo) => {
      const paths = [
        path.join(repo, 'devrules', 'always-readme.md'),
        path.join(repo, 'devrules', 'manifest.json'),
        path.join(repo, 'devrules', 'receipt-secret-fixture.txt'),
      ];
      const contents = ['# updater initialized\n', `${JSON.stringify(completeProjectManifest(), null, 2)}\n`, `${secret}\n`];
      await write(paths[0], contents[0]);
      await write(paths[1], contents[1]);
      await write(paths[2], contents[2]);
      return { blocked: false, actions: paths.map((target, index) => ({
        action: 'copy', path: target, expectedAfter: expectedFileAfter(contents[index], 0o644),
      })) };
    },
    syncRepository: async (repo) => {
      syncCalls += 1;
      if (syncMode === 'current') return { blocked: false, actionSummary: {} };
      const current = await fs.readFile(path.join(repo, 'devrules', 'always-readme.md'), 'utf8');
      if (current.endsWith('x')) {
        return { blocked: true, partial: false, applied: false,
          actionSummary: {}, blockedModules: ['core-orchestration'] };
      }
      if (syncMode === 'partial') {
        const content = '# updater partial\n';
        await write(path.join(repo, 'devrules', 'always-readme.md'), content);
        return { blocked: true, partial: true, applied: true,
          actions: [{ action: 'write', path: path.join(repo, 'devrules', 'always-readme.md'), expectedAfter: expectedFileAfter(content, 0o644) }],
          actionSummary: { write: 1 }, blockedModules: ['core-rules'] };
      }
      return { blocked: false, actionSummary: {} };
    },
  };

  const ledgerBlocked = await createProjectRepository(root, 'ledger-blocked');
  const invalidLedgerPath = path.join(value.root, 'device', 'invalid-project-state.json');
  let ledgerBlockedInitializations = 0;
  await write(invalidLedgerPath, '{not-json\n');
  const invalidLedger = await runTemplateAutoUpdate({
    ...ownedOptions,
    apply: true,
    statusPath: path.join(value.root, 'device', 'invalid-ledger-status.json'),
    lockPath: path.join(value.root, 'device', 'invalid-ledger.lock'),
    projectStatePath: invalidLedgerPath,
    resolveRegisteredProjects: registeredProjectResolver(value, [ledgerBlocked.repo]),
    initializeRepository: async () => { ledgerBlockedInitializations += 1; return { actions: [] }; },
  });
  assert.equal(invalidLedger.status, 'failed');
  assert.match(invalidLedger.reason, /receipt ledger is invalid/);
  assert.equal(ledgerBlockedInitializations, 0, 'an invalid receipt ledger blocks every project write before mutation');

  await fs.rm(invalidLedgerPath);
  const externalLedgerCanary = path.join(value.root, 'external-ledger-canary');
  const externalLedgerCanaryFile = process.platform === 'win32'
    ? path.join(externalLedgerCanary, 'sentinel.txt')
    : externalLedgerCanary;
  if (process.platform === 'win32') await fs.mkdir(externalLedgerCanary, { recursive: true });
  await write(externalLedgerCanaryFile, 'external ledger canary\n');
  await fs.symlink(externalLedgerCanary, invalidLedgerPath, process.platform === 'win32' ? 'junction' : 'file');
  const symlinkLedger = await runTemplateAutoUpdate({
    ...ownedOptions,
    apply: true,
    statusPath: path.join(value.root, 'device', 'symlink-ledger-status.json'),
    lockPath: path.join(value.root, 'device', 'symlink-ledger.lock'),
    projectStatePath: invalidLedgerPath,
    resolveRegisteredProjects: registeredProjectResolver(value, [ledgerBlocked.repo]),
    initializeRepository: async () => { ledgerBlockedInitializations += 1; return { actions: [] }; },
  });
  assert.equal(symlinkLedger.status, 'failed');
  assert.match(symlinkLedger.reason, /not a regular file/);
  assert.equal((await fs.lstat(invalidLedgerPath)).isSymbolicLink(), true);
  assert.equal(await fs.readFile(externalLedgerCanaryFile, 'utf8'), 'external ledger canary\n');
  assert.equal(ledgerBlockedInitializations, 0);
  await fs.rm(invalidLedgerPath);

  const initialized = await runTemplateAutoUpdate({ ...ownedOptions, apply: true });
  assert.equal(initialized.updateApplied, false, 'receipt fixture runs against the already-current release');
  assert.equal(initialized.projects.appliedCount, 1);
  assert.equal(initialized.projects.deferredCount, 0);
  let ledgerText = await fs.readFile(projectStatePath, 'utf8');
  const initialLedgerText = ledgerText;
  let ledger = JSON.parse(ledgerText);
  assert.equal(ledger.schemaVersion, 1);
  assert.equal(ledger.kind, 'devrules-template-auto-update-project-state');
  assert.equal(ledger.repositories.length, 1);
  assert.equal(ledger.repositories[0].repoPath, await fs.realpath(owned.repo));
  assert.equal(ledger.repositories[0].baseline.head, await git(owned.repo, 'rev-parse', 'HEAD'));
  assert.equal(ledger.repositories[0].baseline.upstream, 'origin/main');
  assert.equal(ledger.repositories[0].statusEntries.length > 0, true);
  assert.equal(ledger.repositories[0].fingerprints.every((entry) => entry.hash.startsWith('sha256:')), true);
  assert.doesNotMatch(ledgerText, new RegExp(secret));
  if (process.platform !== 'win32') assert.equal((await fs.stat(projectStatePath)).mode & 0o777, 0o600);

  await writeJson(statusPath, { schemaVersion: 1, kind: 'fixture-status-overwrite' });
  assert.equal(await fs.readFile(projectStatePath, 'utf8'), initialLedgerText,
    'ordinary updater status persistence cannot overwrite the separate project receipt ledger');

  const continued = await runTemplateAutoUpdate({ ...ownedOptions, apply: true });
  assert.equal(continued.updateApplied, false);
  assert.equal(continued.projects.deferredCount, 1, 'an explicit partial result remains accounted as deferred');
  assert.equal(continued.projects.partialAppliedCount, 1);
  assert.equal(continued.projects.workspaces[0].projects[0].updaterOwnedDirty, false);
  assert.equal(continued.projects.workspaces[0].projects[0].convergenceMode, 'adopted-transaction',
    'a complete instance switches from initialization receipts to per-file transactional convergence');
  assert.equal(syncCalls, 1);
  ledgerText = await fs.readFile(projectStatePath, 'utf8');
  ledger = JSON.parse(ledgerText);
  assert.equal(ledger.repositories.length, 0,
    'a complete adopted instance clears the initialization receipt and relies on template-sync provenance');
  assert.doesNotMatch(ledgerText, new RegExp(secret));

  await fs.appendFile(path.join(owned.repo, 'devrules', 'always-readme.md'), 'x');
  const humanEdited = await runTemplateAutoUpdate({ ...ownedOptions, apply: true });
  assert.equal(humanEdited.projects.deferredCount, 1);
  assert.match(humanEdited.projects.workspaces[0].projects[0].reason, /baseline planner blocked/);
  assert.equal(syncCalls, 2,
    'a one-byte managed edit reaches the per-file planner and is reported as a conflict without a repository-wide Git gate');

  await write(path.join(unknown.repo, 'human-note.txt'), 'unreceipted edit\n');
  let unknownInitializations = 0;
  const unknownDirty = await runTemplateAutoUpdate({ ...ownedOptions, apply: true,
    resolveRegisteredProjects: registeredProjectResolver(value, [unknown.repo]),
    initializeRepository: async () => { unknownInitializations += 1; return { actions: [{ action: 'copy' }] }; },
  });
  assert.equal(unknownDirty.projects.deferredCount, 1);
  assert.match(unknownDirty.projects.workspaces[0].projects[0].reason, /no updater-owned receipt/);
  assert.equal(unknownInitializations, 0, 'unknown dirty worktrees fail closed');

  const failedInit = await createProjectRepository(root, 'failed-init');
  let initRepair = false;
  const failedInitOptions = {
    ...ownedOptions,
    resolveRegisteredProjects: registeredProjectResolver(value, [failedInit.repo]),
    initializeRepository: async (repo) => {
      const always = path.join(repo, 'devrules', 'always-readme.md');
      if (!initRepair) {
        const content = '# interrupted initialization\n';
        await write(always, content);
        const error = new Error('fixture initialization interruption');
        error.actions = [{ action: 'copy', path: always, expectedAfter: expectedFileAfter(content, 0o644) }];
        throw error;
      }
      const manifest = path.join(repo, 'devrules', 'manifest.json');
      const content = `${JSON.stringify(completeProjectManifest(), null, 2)}\n`;
      await write(manifest, content);
      return { actions: [{ action: 'copy', path: manifest, expectedAfter: expectedFileAfter(content, 0o644) }] };
    },
  };
  const interruptedInit = await runTemplateAutoUpdate({ ...failedInitOptions, apply: true });
  assert.equal(interruptedInit.projects.deferredCount, 1);
  assert.equal(interruptedInit.projects.partialAppliedCount, 1);
  assert.equal(interruptedInit.projects.workspaces[0].projects[0].receiptRecorded, true,
    'an interrupted mutation is receipted only from its explicit error actions');
  initRepair = true;
  const repairedInit = await runTemplateAutoUpdate({ ...failedInitOptions, apply: true });
  assert.equal(repairedInit.projects.appliedCount, 1);
  assert.equal(repairedInit.projects.workspaces[0].projects[0].updaterOwnedDirty, true,
    'an exactly receipted incomplete devrules instance can resume idempotent initialization');

  const failedSync = await createProjectRepository(root, 'failed-sync');
  await write(path.join(failedSync.repo, 'devrules', 'always-readme.md'), '# adopted\n');
  await writeJson(path.join(failedSync.repo, 'devrules', 'manifest.json'), completeProjectManifest());
  await git(failedSync.repo, 'add', '-A'); await git(failedSync.repo, 'commit', '-m', 'adopt devrules');
  await git(failedSync.repo, 'push', 'origin', 'main');
  let syncRepair = false;
  const failedSyncOptions = {
    ...ownedOptions,
    resolveRegisteredProjects: registeredProjectResolver(value, [failedSync.repo]),
    syncRepository: async (repo) => {
      if (!syncRepair) {
        const always = path.join(repo, 'devrules', 'always-readme.md');
        const content = '# interrupted synchronization\n';
        await write(always, content);
        const error = new Error('fixture synchronization interruption');
        error.actions = [{ action: 'write', path: always, mode: 'applied', expectedAfter: expectedFileAfter(content, 0o644) }];
        throw error;
      }
      return { blocked: false, actions: [], actionSummary: {} };
    },
  };
  const interruptedSync = await runTemplateAutoUpdate({ ...failedSyncOptions, apply: true });
  assert.equal(interruptedSync.projects.partialAppliedCount, 1);
  assert.equal(interruptedSync.projects.workspaces[0].projects[0].convergenceMode, 'adopted-transaction');
  syncRepair = true;
  const repairedSync = await runTemplateAutoUpdate({ ...failedSyncOptions, apply: true });
  assert.equal(repairedSync.projects.currentCount, 1);
  assert.equal(repairedSync.projects.workspaces[0].projects[0].updaterOwnedDirty, false);

  const raced = await createProjectRepository(root, 'raced');
  await write(path.join(raced.repo, 'devrules', 'always-readme.md'), '# adopted\n');
  await writeJson(path.join(raced.repo, 'devrules', 'manifest.json'), completeProjectManifest());
  await git(raced.repo, 'add', '-A'); await git(raced.repo, 'commit', '-m', 'adopt devrules');
  await git(raced.repo, 'push', 'origin', 'main');
  let racedSyncCalls = 0;
  const racedOptions = {
    ...ownedOptions,
    resolveRegisteredProjects: registeredProjectResolver(value, [raced.repo]),
    syncRepository: async (repo) => {
      racedSyncCalls += 1;
      const managed = path.join(repo, 'devrules', 'always-readme.md');
      const content = '# updater change\n';
      await write(managed, content);
      await write(path.join(repo, 'unrelated-human-file.txt'), 'concurrent human content\n');
      return { blocked: false,
        actions: [{ action: 'write', path: managed, expectedAfter: expectedFileAfter(content, 0o644) }],
        actionSummary: { write: 1 } };
    },
  };
  const racedRun = await runTemplateAutoUpdate({ ...racedOptions, apply: true });
  assert.equal(racedRun.projects.appliedCount, 1);
  assert.equal(racedRun.projects.workspaces[0].projects[0].convergenceMode, 'adopted-transaction');
  assert.equal(await fs.readFile(path.join(raced.repo, 'unrelated-human-file.txt'), 'utf8'), 'concurrent human content\n');
  const racedRetry = await runTemplateAutoUpdate({ ...racedOptions, apply: true });
  assert.equal(racedRetry.projects.appliedCount, 1);
  assert.equal(racedSyncCalls, 2,
    'unrelated dirty product paths do not block repeated adopted-instance convergence');

  const samePathRace = await createProjectRepository(root, 'same-path-race');
  await write(path.join(samePathRace.repo, 'devrules', 'always-readme.md'), '# adopted\n');
  await writeJson(path.join(samePathRace.repo, 'devrules', 'manifest.json'), completeProjectManifest());
  await git(samePathRace.repo, 'add', '-A'); await git(samePathRace.repo, 'commit', '-m', 'adopt devrules');
  await git(samePathRace.repo, 'push', 'origin', 'main');
  let injectSamePathEdit = true;
  const samePathOptions = {
    ...ownedOptions,
    resolveRegisteredProjects: registeredProjectResolver(value, [samePathRace.repo]),
    syncRepository: async (repo) => {
      const managed = path.join(repo, 'devrules', 'always-readme.md');
      const content = '# updater attested content\n';
      await write(managed, content);
      return { blocked: false,
        actions: [{ action: 'write', path: managed, expectedAfter: expectedFileAfter(content, 0o644) }],
        actionSummary: { write: 1 } };
    },
    captureRepositoryState: async (repo, captureOptions) => {
      if (injectSamePathEdit) {
        injectSamePathEdit = false;
        await fs.appendFile(path.join(repo, 'devrules', 'always-readme.md'), 'x');
      }
      return inspectGitRepository(repo, captureOptions);
    },
  };
  const samePathConverged = await runTemplateAutoUpdate({ ...samePathOptions, apply: true });
  assert.equal(samePathConverged.projects.appliedCount, 1);
  assert.equal(injectSamePathEdit, true,
    'adopted convergence does not use a repository-wide post-mutation capture; same-path races are owned by template-sync fingerprint revalidation');

  const metadataNormalized = await createProjectRepository(root, 'metadata-normalized');
  const metadataStatePath = path.join(value.root, 'device', 'metadata-project-state.json');
  const metadataSidecar = path.join(metadataNormalized.repo, 'devrules', '._always-readme.md');
  const worktreeMetadataSidecar = path.join(metadataNormalized.repo, '._.git');
  const gitMetadataSidecar = path.join(metadataNormalized.repo, '.git', 'objects', 'pack', '._updater-fixture.idx');
  const syncMetadataSidecar = path.join(metadataNormalized.repo, '.git', 'devrules-sync', 'fixture', '._journal.json');
  await write(worktreeMetadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  await write(gitMetadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  await write(syncMetadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  const metadataRun = await runTemplateAutoUpdate({
    ...ownedOptions,
    apply: true,
    platform: 'darwin',
    runtimeLocation: await resolveRuntimeLocation({
      configPath: value.runtimeConfig,
      platform: process.platform,
      homeDir: common.homeDir,
      env: common.env,
    }),
    probeFilesystemMode: async () => process.platform === 'win32' ? 0o666 : 0o600,
    statusPath: path.join(value.root, 'device', 'metadata-status.json'),
    lockPath: path.join(value.root, 'device', 'metadata.lock'),
    projectStatePath: metadataStatePath,
    resolveRegisteredProjects: registeredProjectResolver(value, [metadataNormalized.repo]),
    initializeRepository: async (repo) => {
      const always = path.join(repo, 'devrules', 'always-readme.md');
      const manifest = path.join(repo, 'devrules', 'manifest.json');
      const alwaysContent = '# metadata-normalized updater\n';
      const manifestContent = `${JSON.stringify(completeProjectManifest(), null, 2)}\n`;
      await write(always, alwaysContent);
      await fs.chmod(always, 0o600);
      await write(manifest, manifestContent);
      await fs.writeFile(metadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
      await fs.writeFile(worktreeMetadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
      await write(syncMetadataSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
      return { blocked: false, actions: [
        { action: 'copy', path: always, expectedAfter: expectedFileAfter(alwaysContent, 0o644) },
        { action: 'copy', path: manifest, expectedAfter: expectedFileAfter(manifestContent, 0o644) },
      ] };
    },
  });
  assert.ok(metadataRun.projects, `metadata updater result missing projects: ${JSON.stringify(metadataRun)}`);
  assert.equal(metadataRun.projects.appliedCount, 1,
    `filesystem-normalized modes do not reject otherwise exact updater content: ${JSON.stringify(metadataRun.projects.workspaces[0]?.projects[0])}`);
  assert.equal(await exists(metadataSidecar), false,
    'an untracked AppleDouble sidecar derived from an updater action is removed before receipt signing');
  assert.equal(await exists(worktreeMetadataSidecar), false,
    'an untracked AppleDouble sidecar for the verified worktree Git entry is removed before receipt signing');
  assert.equal(await exists(gitMetadataSidecar), false,
    'AppleDouble metadata inside the Git object database is removed before repository inspection');
  assert.equal(await exists(syncMetadataSidecar), false,
    'AppleDouble metadata inside verified devrules transaction storage is removed before repository inspection');
  const metadataLedger = await readTemplateAutoUpdateProjectState({ projectStatePath: metadataStatePath });
  assert.equal(metadataLedger.repositories.length, 1);
  assert.equal(metadataLedger.repositories[0].statusEntries.some((entry) => entry.path.includes('._')), false);

  const modeRace = await createProjectRepository(root, 'mode-race');
  await git(modeRace.repo, 'config', 'core.fileMode', 'false');
  const modeRaceRun = await runTemplateAutoUpdate({
    ...ownedOptions,
    apply: true,
    probeFilesystemMode: async () => null,
    statusPath: path.join(value.root, 'device', 'mode-race-status.json'),
    lockPath: path.join(value.root, 'device', 'mode-race.lock'),
    projectStatePath: path.join(value.root, 'device', 'mode-race-state.json'),
    resolveRegisteredProjects: registeredProjectResolver(value, [modeRace.repo]),
    initializeRepository: async (repo) => {
      const always = path.join(repo, 'devrules', 'always-readme.md');
      const manifest = path.join(repo, 'devrules', 'manifest.json');
      const alwaysContent = '# mode race\n';
      const manifestContent = `${JSON.stringify(completeProjectManifest(), null, 2)}\n`;
      await write(always, alwaysContent);
      await fs.chmod(always, 0o600);
      await write(manifest, manifestContent);
      return { blocked: false, actions: [
        { action: 'copy', path: always, expectedAfter: expectedFileAfter(alwaysContent, 0o644) },
        { action: 'copy', path: manifest, expectedAfter: expectedFileAfter(manifestContent, 0o644) },
      ] };
    },
  });
  assert.equal(modeRaceRun.projects.deferredCount, 1);
  assert.match(modeRaceRun.projects.workspaces[0].projects[0].reason, /does not match updater attestation/,
    'core.fileMode=false alone never authorizes a mode-only concurrent edit');

  const untrustedGitPointer = path.join(root, 'untrusted-git-pointer');
  const externalGitDirectory = path.join(root, 'external-git-directory');
  const externalAppleDouble = path.join(externalGitDirectory, 'objects', 'pack', '._outside.idx');
  await write(path.join(externalGitDirectory, 'HEAD'), 'ref: refs/heads/main\n');
  await write(externalAppleDouble, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  await write(path.join(untrustedGitPointer, '.git'), `gitdir: ${externalGitDirectory}\n`);
  const untrustedInspection = await inspectGitRepository(untrustedGitPointer, {
    cleanupAppleDouble: true,
    platform: 'darwin',
  });
  assert.equal(untrustedInspection.ready, false);
  assert.equal(await exists(externalAppleDouble), true,
    'an unverified .git file cannot redirect AppleDouble cleanup outside the requested repository');
  const untrustedWorktreeSidecar = path.join(untrustedGitPointer, '._.git');
  await write(untrustedWorktreeSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  await assert.rejects(
    cleanupTemplateAutoUpdateActionMetadata(untrustedGitPointer, [
      { action: 'write', path: path.join(untrustedGitPointer, 'devrules', 'always-readme.md') },
    ], { platform: 'darwin' }),
    /exact verified Git worktree root/,
  );
  assert.equal(await exists(untrustedWorktreeSidecar), true,
    'action cleanup cannot remove a worktree entry sidecar before Git verifies the exact repository root');

  const trackedSidecarProject = await createProjectRepository(root, 'tracked-worktree-sidecar');
  const trackedWorktreeSidecar = path.join(trackedSidecarProject.repo, '._.git');
  await write(trackedWorktreeSidecar, Buffer.from([0x00, 0x05, 0x16, 0x07, 0x00, 0x02, 0x00, 0x00]));
  await git(trackedSidecarProject.repo, 'add', '._.git');
  await git(trackedSidecarProject.repo, 'commit', '-m', 'track worktree entry sidecar fixture');
  await git(trackedSidecarProject.repo, 'push', 'origin', 'main');
  const trackedSidecarInspection = await inspectGitRepository(trackedSidecarProject.repo, {
    cleanupAppleDouble: true,
    platform: 'darwin',
  });
  assert.equal(trackedSidecarInspection.dirty, false);
  assert.equal(await exists(trackedWorktreeSidecar), true,
    'a tracked worktree entry sidecar remains project-owned even when its bytes match AppleDouble magic');

  await git(owned.repo, 'add', '-A');
  await git(owned.repo, 'commit', '-m', 'accept updater changes');
  await git(owned.repo, 'push', 'origin', 'main');
  syncMode = 'current';
  const committed = await runTemplateAutoUpdate({ ...ownedOptions, apply: true });
  assert.equal(committed.projects.currentCount, 1);
  assert.equal(committed.projects.deferredCount, 0);
  const cleared = await readTemplateAutoUpdateProjectState({ projectStatePath });
  assert.equal(cleared.status, 'valid');
  const ownedRealpath = await fs.realpath(owned.repo);
  assert.equal(cleared.repositories.some((receipt) => receipt.repoPath === ownedRealpath), false,
    'a clean fetched repository clears its stale updater receipt');
}

