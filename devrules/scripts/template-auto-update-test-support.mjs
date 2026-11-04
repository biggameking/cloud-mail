// Temporary release/project fixtures and explicit adapter fakes; no tests run on import.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { registeredTemplateProjects, syncRegisteredTemplateProjects } from './devrules-lib/template-auto-update-projects.mjs';
import { runProjectPortfolioCli } from './devrules-lib/project-portfolio-command.mjs';

const execFileAsync = promisify(execFile);
export async function run(command, args) {
  const result = await execFileAsync(command, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 60_000, windowsHide: true });
  return result.stdout.trim();
}
export async function git(repo, ...args) { return run('git', ['-C', repo, ...args]); }
// Deterministic fixture mode: fs.writeFile applies the runner's umask (for
// example 0002 on Linux), which made an attestation expect mode 0644 while the
// fixture landed 0664. Test fixtures must not depend on the host umask.
export async function write(filePath, content, mode = 0o644) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  await fs.chmod(filePath, mode);
}
export async function writeJson(filePath, value) { await write(filePath, `${JSON.stringify(value, null, 2)}\n`); }
export async function exists(filePath) { return fs.stat(filePath).then(() => true).catch(() => false); }
export async function configure(repo) {
  await git(repo, 'config', 'user.name', 'template auto update selftest');
  await git(repo, 'config', 'user.email', 'template-auto-update@example.invalid');
}
export function completeProjectManifest(version = '3.3.0') {
  const installedModules = ['core-orchestration', 'configuration', 'core-rules', 'workflow-management',
    'work-system-assets', 'profiles', 'design-system', 'context-fractal', 'hooks', 'memory', 'scripts'];
  const enabledModules = ['core-orchestration', 'core-rules', 'workflow-management', 'context-fractal', 'hooks', 'memory'];
  return {
    schemaVersion: 1,
    system: 'devrules',
    devrulesVersion: version,
    adoptionProfile: 'full',
    selectedProfileLevel: 3,
    observedAdoptionLevel: 3,
    maturityLevel: 3,
    installedModules,
    enabledModules,
    dormantModules: installedModules.filter((moduleId) => !enabledModules.includes(moduleId)),
  };
}

export async function publish(source, fixture, version, revision) {
  await writeJson(path.join(source, 'template.json'), { schemaVersion: 1, templateId: fixture.templateId, version, revision,
    sourceRepository: fixture.remote, gitHosting: { defaultBranch: 'main' } });
  await write(path.join(source, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-19\n`);
  await write(path.join(source, 'always-readme.md'), `# ${version}\n`);
  await write(path.join(source, 'rules/rule.md'), `# ${version}\n`);
  await write(path.join(source, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await git(source, 'add', '-A');
  await git(source, 'commit', '-m', `release ${version}`);
  await git(source, 'tag', '-a', `v${version}`, '-m', `v${version}`);
  await git(source, 'push', '-u', 'origin', 'main');
  await git(source, 'push', 'origin', `v${version}`);
}

export async function fixture(root) {
  const value = { root, templateId: 'selftest/template-auto-update', deviceId: 'auto-update-device',
    remotePath: path.join(root, 'template.git'), source: path.join(root, 'source'), workspace: path.join(root, 'workspace'),
    releases: path.join(root, 'runtime/releases'), downloads: path.join(root, 'downloads') };
  value.remote = pathToFileURL(value.remotePath).href;
  value.currentRoot = path.join(value.releases, 'v3.3.0');
  await Promise.all([value.workspace, value.releases, value.downloads].map((directory) => fs.mkdir(directory, { recursive: true })));
  await run('git', ['init', '--bare', '--initial-branch=main', value.remotePath]);
  await git(value.remotePath, 'config', 'uploadpack.allowFilter', 'true');
  await run('git', ['init', '--initial-branch=main', value.source]);
  await configure(value.source); await git(value.source, 'remote', 'add', 'origin', value.remote);
  await publish(value.source, value, '3.3.0', 35);
  await run('git', ['clone', value.remote, value.currentRoot]);
  await publish(value.source, value, '3.4.0', 36);
  await git(value.source, 'tag', 'v9.0.0'); await git(value.source, 'push', 'origin', 'v9.0.0');
  await git(value.currentRoot, 'fetch', '--prune', '--tags', 'origin');
  value.projects = ['clean-init', 'clean-sync', 'dirty', 'behind', 'ahead', 'fetch-failed', 'audit-bad'].map((name) => path.join(value.workspace, name));
  for (const repo of value.projects) {
    await fs.mkdir(repo, { recursive: true });
    await run('git', ['init', '--initial-branch=main', repo]);
  }
  for (const name of ['clean-sync', 'audit-bad']) {
    await write(path.join(value.workspace, name, 'devrules/always-readme.md'), '# adopted\n');
    await writeJson(path.join(value.workspace, name, 'devrules/manifest.json'), name === 'clean-sync'
      ? completeProjectManifest()
      : { schemaVersion: 1 });
  }
  value.runtimeConfig = path.join(root, 'device/runtime.json');
  value.registryRoot = path.join(root, 'registry-authority');
  value.statusPath = path.join(root, 'device/status.json'); value.lockPath = path.join(root, 'device/update.lock');
  value.projectStatePath = path.join(root, 'device/project-state.json');
  value.initializeCalls = []; value.syncCalls = []; value.inspectCalls = []; value.settleCalls = [];
  await writeJson(value.runtimeConfig, { schemaVersion: 1, sourceRoot: value.source,
    templateRoot: value.currentRoot, workspaceRoots: [value.workspace] });
  const portfolioImport = path.join(root, 'portfolio-import.json');
  await writeJson(portfolioImport, {
    schemaVersion: 1,
    recordType: 'project-portfolio-import',
    observedAt: '2026-08-24T00:00:00.000Z',
    source: 'template auto update selftest',
    devices: [{
      deviceId: 'auto-update-logical-device',
      displayName: 'Auto Update Device',
      aliases: [],
      runtimeDeviceIds: [value.deviceId],
    }],
    columns: [{
      deviceId: 'auto-update-logical-device',
      projects: value.projects.map((repo) => ({
        displayName: path.basename(repo),
        locations: [{ deviceId: 'auto-update-logical-device', path: repo, status: 'active' }],
      })),
    }],
  });
  await runProjectPortfolioCli([
    'import', '--file', portfolioImport, '--source-root', value.registryRoot, '--apply', '--json',
  ], { stdout: () => {} });
  return value;
}

export function readyPreflight(repo) {
  const name = path.basename(repo);
  const common = { repo, fetch: { attempted: true, ok: true, error: '' }, branch: 'main', upstream: 'origin/main',
    upstreamRemote: 'origin', remote: `https://github.com/devrules-selftest/${name}.git`, remoteTopologyValid: true, unborn: false,
    head: '1111111111111111111111111111111111111111', upstreamSha: '1111111111111111111111111111111111111111',
    detached: false, dirty: false, ahead: 0, behind: 0, state: 'ready', ready: true, reasons: [] };
  if (name === 'dirty') return { ...common, dirty: true, state: 'blocked', ready: false, reasons: ['worktree dirty'] };
  if (name === 'behind') return { ...common, behind: 1, state: 'blocked', ready: false, reasons: ['branch behind'] };
  if (name === 'ahead') return { ...common, ahead: 1, state: 'handoff-required', ready: false, reasons: ['branch ahead'] };
  if (name === 'fetch-failed') return { ...common,
    fetch: { attempted: true, ok: false, error: 'https://secret-token@example.invalid/private.git failed' },
    state: 'blocked', ready: false, reasons: ['fetch failed'] };
  return common;
}

export function options(value, events = []) {
  const environment = { ...process.env, DEVRULES_DEVICE_ID: value.deviceId };
  delete environment.DEVRULES_TEMPLATE_ROOT; delete environment.DEVRULES_WORKSPACE_ROOTS; delete environment.DEVRULES_RUNTIME_CONFIG;
  return {
    env: environment,
    homeDir: path.join(value.root, 'home'),
    deviceId: value.deviceId,
    runtimeConfigPath: value.runtimeConfig,
    statusPath: value.statusPath,
    lockPath: value.lockPath,
    projectStatePath: value.projectStatePath,
    deviceCommitLedgerPath: path.join(value.root, 'device', 'commit-ledger.json'),
    registryRoot: value.registryRoot,
    releasesDirectory: value.releases,
    temporaryDirectory: value.downloads,
    reconcileOwnership: true, convergeInstalledProjects: async ({ templateRoot, registrationOptions, convergenceOptions }) => (events.push(`projects:${path.basename(templateRoot)}`), syncRegisteredTemplateProjects(await registeredTemplateProjects(registrationOptions), convergenceOptions)),
    isExactWorktree: async () => true,
    inspectRepository: async (repo, inspectOptions) => {
      value.inspectCalls.push({ repo, fetch: inspectOptions?.fetch === true });
      return readyPreflight(repo);
    },
    captureRepositoryState: async (repo) => readyPreflight(repo),
    readProjectStatus: async () => [],
    auditRepository: async (repo) => ({ issues: path.basename(repo) === 'audit-bad'
      ? [{ severity: 'error', message: 'fixture audit failure' }] : [] }),
    initializeRepository: async (repo, execution) => {
      value.initializeCalls.push({ repo, reconcileOwnership: execution.reconcileOwnership,
        verifiedTemplateAuthority: execution.verifiedTemplateAuthority });
      await write(path.join(repo, '.initialized'), 'yes\n');
      return { actions: [{ action: 'copy' }] };
    },
    syncRepository: async (repo, execution) => {
      value.syncCalls.push({ repo, reconcileOwnership: execution.reconcileOwnership,
        verifiedTemplateAuthority: execution.verifiedTemplateAuthority });
      await write(path.join(repo, '.synced'), 'yes\n');
      if (value.syncCalls.length === 2) return { blocked: true, partial: true, applied: true,
        actionSummary: { copy: 2 }, blockedModules: ['core-rules'] };
      return { blocked: false, actionSummary: { write: 1 } };
    },
    settleTemplateRepository: async (repo) => {
      value.settleCalls.push(repo);
      return { status: 'settled', commit: 'f'.repeat(40), pushed: true, remoteWriteAttempted: true, reasons: [] };
    },
    refreshGlobalAssets: async ({ templateRoot }) => { events.push(`global:${path.basename(templateRoot)}`); return { status: 'pass', actions: [] }; },
    refreshMaintenanceAgent: async ({ templateRoot }) => { events.push(`maintenance:${path.basename(templateRoot)}`); return { status: 'pass', scheduler: 'selftest', healthy: true, actions: [] }; },
    refreshAutoUpdateAgent: async ({ templateRoot }) => { events.push(`auto:${path.basename(templateRoot)}`); return { status: 'pass', scheduler: 'selftest', healthy: true, actions: [] }; },
    refreshRetrospectiveAgent: async ({ templateRoot }) => { events.push(`retrospective:${path.basename(templateRoot)}`); return { status: 'pass', scheduler: 'selftest', healthy: true, actions: [] }; },
  };
}

export async function createProjectRepository(root, name) {
  const remote = path.join(root, `${name}.git`);
  const repo = path.join(root, name);
  await run('git', ['init', '--bare', '--initial-branch=main', remote]);
  await run('git', ['init', '--initial-branch=main', repo]);
  await configure(repo);
  await git(repo, 'config', `url.${pathToFileURL(`${root}${path.sep}`).href}.insteadOf`, 'https://github.com/devrules-selftest/');
  await write(path.join(repo, 'README.md'), `# ${name}\n`);
  await git(repo, 'add', 'README.md');
  await git(repo, 'commit', '-m', 'initial project');
  await git(repo, 'remote', 'add', 'origin', `https://github.com/devrules-selftest/${name}.git`);
  await git(repo, 'push', '-u', 'origin', 'main');
  return { repo, remote };
}

export function registeredProjectResolver(value, repositories) {
  return async (registrationOptions) => {
    const projects = await Promise.all(repositories.map(async (repo) => {
      const canonical = await fs.realpath(repo);
      const complete = await exists(path.join(canonical, 'devrules', 'always-readme.md'))
        && await exists(path.join(canonical, 'devrules', 'manifest.json'));
      return {
        name: path.basename(canonical),
        projectId: `selftest/${path.basename(canonical)}`,
        path: canonical,
        workspaceId: path.dirname(canonical),
        enrolled: true,
        automatic: true,
        automaticInitialization: !complete,
        devrulesInstanceStatus: complete ? 'complete' : 'missing',
        activity: { status: 'disabled' },
      };
    }));
    return {
      deviceId: registrationOptions.deviceId || value.deviceId,
      templateId: registrationOptions.templateId || value.templateId,
      templateRealpath: registrationOptions.templateRealpath,
      workspaceCount: 1,
      projectCount: projects.length,
      automaticProjectCount: projects.length,
      automaticInitializationCount: projects.filter((project) => project.automaticInitialization).length,
      manualOnlyProjectCount: 0,
      projectSelection: {
        scope: 'manual-global-portfolio',
        sourceStatus: 'selftest-registered-projects',
        refreshMode: 'manual-authority',
        exactPathMatching: true,
      },
      discoveryExcludedCount: 0,
      workspaces: [{
        workspaceId: path.dirname(projects[0].path),
        path: path.dirname(projects[0].path),
        enrolled: true,
        available: true,
        reason: '',
        discoveryExcludedCount: 0,
        discoveryExclusions: [],
        projects,
      }],
    };
  };
}

