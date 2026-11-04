#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { runProjectPortfolioCli } from './devrules-lib/project-portfolio-command.mjs';
import { registeredTemplateProjects, syncRegisteredTemplateProjects } from './devrules-lib/template-auto-update-projects.mjs';

const execFileAsync = promisify(execFile);

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function completeProjectManifest() {
  const installedModules = ['core-orchestration', 'configuration', 'core-rules', 'workflow-management',
    'work-system-assets', 'profiles', 'design-system', 'context-fractal', 'hooks', 'memory', 'scripts'];
  const enabledModules = ['core-orchestration', 'core-rules', 'workflow-management', 'context-fractal', 'hooks', 'memory'];
  return {
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: '5.50.0',
    adoptionProfile: 'full',
    selectedProfileLevel: 3,
    observedAdoptionLevel: 3,
    maturityLevel: 3,
    installedModules,
    enabledModules,
    dormantModules: installedModules.filter((moduleId) => !enabledModules.includes(moduleId)),
  };
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-scope-selftest-'));
  try {
    const workspace = path.join(root, 'workspace');
    const templateRoot = path.join(workspace, 'template-control');
    const registeredProjects = ['active', 'manual-one', 'manual-two'].map((name) => path.join(workspace, name));
    const unregisteredProject = path.join(workspace, 'unregistered');
    const repositories = [...registeredProjects, unregisteredProject];
    await Promise.all([templateRoot, ...repositories].map((directory) => fs.mkdir(directory, { recursive: true })));
    await Promise.all(repositories.map((repo) => execFileAsync('git', ['init', '-b', 'main', repo])));
    await writeJson(path.join(registeredProjects[0], 'devrules', 'manifest.json'), completeProjectManifest());
    await fs.writeFile(path.join(registeredProjects[0], 'devrules', 'always-readme.md'), '# active\n');

    const authorityRoot = path.join(root, 'authority');
    const portfolioImport = path.join(root, 'portfolio-import.json');
    await writeJson(portfolioImport, {
      schemaVersion: 1,
      recordType: 'project-portfolio-import',
      observedAt: '2026-08-08T00:00:00.000Z',
      source: 'template project scope selftest',
      devices: [{
        deviceId: 'scope-logical-device',
        displayName: 'Scope Device',
        aliases: [],
        runtimeDeviceIds: ['scope-device'],
      }],
      columns: [{
        deviceId: 'scope-logical-device',
        projects: [
          { displayName: 'active', locations: [{ deviceId: 'scope-logical-device', path: registeredProjects[0], status: 'active' }] },
          { displayName: 'manual-one', locations: [{ deviceId: 'scope-logical-device', path: registeredProjects[1], status: 'active' }] },
          { displayName: 'manual-two', maintenanceStatus: 'paused', locations: [{ deviceId: 'scope-logical-device', path: registeredProjects[2], status: 'active' }] },
          { displayName: 'template-control', locations: [{ deviceId: 'scope-logical-device', path: templateRoot, status: 'active' }] },
        ],
      }],
    });
    await runProjectPortfolioCli([
      'import', '--file', portfolioImport, '--source-root', authorityRoot, '--apply', '--json',
    ], { stdout: () => {} });

    const manualRegistration = await registeredTemplateProjects({
      templateRoot,
      templateRealpath: await fs.realpath(templateRoot),
      templateId: 'selftest/project-scope',
      deviceId: 'scope-device',
      registryRoot: authorityRoot,
      runtimeWorkspaceRoots: [workspace],
      allProjects: true,
      activityProjects: true,
      discoverRepositories: async () => { throw new Error('registered-project selection must not scan a workspace'); },
      readProjectActivity: async () => { throw new Error('registered-project selection must not read activity state'); },
      readProjectActivityHookHealth: async () => { throw new Error('registered-project selection must not inspect activity hooks'); },
    });
    assert.equal(manualRegistration.projectSelection.scope, 'manual-global-portfolio');
    assert.equal(manualRegistration.projectSelection.sourceStatus, 'manual-project-records');
    assert.equal(manualRegistration.projectSelection.refreshMode, 'manual-authority');
    assert.equal(manualRegistration.projectSelection.hookHealth.status, 'disabled');
    assert.equal(manualRegistration.projectSelection.registeredProjectCount, 4);
    assert.equal(manualRegistration.projectSelection.missingRegisteredProjectCount, 0);
    assert.deepEqual(manualRegistration.projectSelection.missingRegisteredProjects, []);
    assert.equal(manualRegistration.projectSelection.excludedRegisteredProjectCount, 1);
    assert.deepEqual(manualRegistration.projectSelection.excludedRegisteredProjects.map((project) => project.name), ['template-control']);
    assert.equal(manualRegistration.projectCount, 3);
    assert.equal(manualRegistration.automaticProjectCount, 2,
      'maintained records are the only default automatic selection');
    assert.equal(manualRegistration.automaticInitializationCount, 1,
      'only an uninitialized maintained record may initialize automatically');
    assert.equal(manualRegistration.manualOnlyProjectCount, 1,
      'paused records remain visible but cannot converge automatically');
    assert.deepEqual(manualRegistration.workspaces[0].projects.map((project) => [project.name, project.automatic]), [
      ['active', true], ['manual-one', true], ['manual-two', false],
    ]);
    assert.equal(manualRegistration.workspaces[0].projects.some((project) => project.path === unregisteredProject), false,
      'an unregistered Git repository in the same workspace must never enter automatic apply');
    assert.equal(manualRegistration.projectSelection.activityMetrics.observedProjectCount, 0,
      'legacy activity and all-project flags are accepted only as inert compatibility inputs');

    const syncCalls = [];
    const initializeCalls = [];
    const readyState = (repo) => ({
      repo,
      branch: 'main',
      unborn: false,
      detached: false,
      head: '1111111111111111111111111111111111111111',
      upstream: 'origin/main',
      upstreamRemote: 'origin',
      upstreamSha: '1111111111111111111111111111111111111111',
      remote: `https://github.com/devrules-selftest/${path.basename(repo)}.git`,
      remoteTopologyValid: true,
      dirty: false,
      ahead: 0,
      behind: 0,
      state: 'ready',
      ready: true,
      fetch: { attempted: true, ok: true, error: '' },
    });
    const converged = await syncRegisteredTemplateProjects(manualRegistration, {
      templateRoot,
      projectStatePath: path.join(root, 'project-state.json'),
      isExactWorktree: async () => true,
      inspectRepository: async (repo) => readyState(repo),
      captureRepositoryState: async (repo) => readyState(repo),
      initializeRepository: async (repo) => { initializeCalls.push(repo); return { actions: [] }; },
      syncRepository: async (repo) => { syncCalls.push(repo); return { blocked: false, actionSummary: {} }; },
    });
    assert.deepEqual(syncCalls, [await fs.realpath(registeredProjects[0])]);
    assert.deepEqual(initializeCalls, [await fs.realpath(registeredProjects[1])]);
    assert.equal(converged.currentCount, 1);
    assert.equal(converged.appliedCount, 1, JSON.stringify(converged.workspaces[0].projects));
    assert.equal(converged.manualOnlyProjectCount, 1);
    assert.equal(converged.deferredCount, 0);
    assert.equal(converged.discoveredCount,
      converged.appliedCount + converged.currentCount + converged.deferredCount + converged.manualOnlyProjectCount);

    process.stdout.write('template auto-update project scope selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`template auto-update project scope selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
