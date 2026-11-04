import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { backupRollbackFiles } from './template-rollback-report.mjs';
import { syncMaintainedSkillsBundle } from './maintained-skills-sync.mjs';
import { WORKBUDDY_HOOK_FILES } from './global-workbuddy-hooks.mjs';

const execFileAsync = promisify(execFile);

const DEVICE_REFRESH_TIMEOUT_MS = 5 * 60_000;

export function env(options) { return options.env || process.env; }

async function runJson(script, args, options) {
  try {
    const result = await execFileAsync(process.execPath, [script, ...args, '--json'], {
      encoding: 'utf8', env: options.env, timeout: options.timeout || DEVICE_REFRESH_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
    });
    return JSON.parse(result.stdout);
  } catch (error) {
    const detail = String(error?.stderr || error?.stdout || error?.message || error).trim() || `refresh failed: ${path.basename(script)}`;
    const wrapped = new Error(detail);
    wrapped.observationTimeout = error?.killed === true || error?.code === 'ETIMEDOUT';
    throw wrapped;
  }
}

async function refreshGlobal(templateRoot, runtime, options) {
  if (options.refreshGlobalAssets) return options.refreshGlobalAssets({ templateRoot, runtime });
  const environment = { ...env(options), DEVRULES_RUNTIME_CONFIG: runtime.configPath, DEVRULES_TEMPLATE_ROOT: templateRoot };
  if (options.rollbackBackupDirectory) {
    const plan = await runJson(path.join(templateRoot, 'scripts', 'global-devrules.mjs'), ['install'], {
      env: environment, timeout: options.deviceRefreshTimeout,
    });
    if (!['dry-run', 'pass'].includes(plan.status)) throw new Error('global rollback backup planning failed');
    await backupRollbackFiles((plan.actions || []).map((action) => action.path),
      path.join(options.rollbackBackupDirectory, 'global-backup'));
  }
  const result = await runJson(path.join(templateRoot, 'scripts', 'global-devrules.mjs'), ['install', '--apply'], {
    env: environment,
    timeout: options.deviceRefreshTimeout,
  });
  if (result.status !== 'pass') throw new Error(`global devrules refresh returned ${result.status || 'unknown'}`);
  // WorkBuddy requires explicit initial installation. Refresh that existing
  // opt-in with the same device update; an unrelated app/home is not an opt-in.
  const workbuddyHome = path.resolve(environment.WORKBUDDY_CONFIG_DIR
    || path.join(options.homeDir || os.homedir(), '.workbuddy'));
  const marker = path.join(workbuddyHome, 'hooks', WORKBUDDY_HOOK_FILES.routing);
  const installed = await fs.lstat(marker).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!installed) return { ...result, workbuddy: { status: 'skipped', reason: 'WorkBuddy devrules is not installed' } };
  if (!installed.isFile() || installed.isSymbolicLink()) throw new Error('WorkBuddy devrules installation marker is not a regular file');
  if (options.rollbackBackupDirectory) {
    const plan = await runJson(path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
      ['install', '--surface', 'workbuddy', '--workbuddy-home', workbuddyHome], { env: environment });
    if (!['dry-run', 'pass'].includes(plan.status)) throw new Error('WorkBuddy rollback backup planning failed');
    await backupRollbackFiles((plan.actions || []).map((action) => action.path),
      path.join(options.rollbackBackupDirectory, 'workbuddy-backup'));
  }
  const workbuddy = await runJson(path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    ['install', '--surface', 'workbuddy', '--workbuddy-home', workbuddyHome, '--apply'], {
      env: environment,
      timeout: options.deviceRefreshTimeout,
    });
  if (workbuddy.status !== 'pass') throw new Error(`WorkBuddy devrules refresh returned ${workbuddy.status || 'unknown'}`);
  return { ...result, actions: [...(result.actions || []), ...(workbuddy.actions || [])],
    checks: [...(result.checks || []), ...(workbuddy.checks || [])], workbuddy: { status: 'pass', home: workbuddyHome } };
}

export async function refreshInstalledMaintenanceAgent(templateRoot, runtime, options = {}) {
  if (options.refreshMaintenanceAgent) return options.refreshMaintenanceAgent({ templateRoot, runtime });
  const status = options.queryMaintenanceAgentStatus
    ? await options.queryMaintenanceAgentStatus({ templateRoot, runtime })
    : await runJson(path.join(templateRoot, 'scripts', 'idle-resource-maintenance.mjs'), ['agent-status'], {
      env: { ...env(options), DEVRULES_RUNTIME_CONFIG: runtime.configPath, DEVRULES_TEMPLATE_ROOT: templateRoot },
      timeout: options.deviceRefreshTimeout,
    });
  if (status.installed !== true) {
    return { status: 'skipped', scheduler: status.scheduler, healthy: false, actions: [], reason: 'idle maintenance agent is not installed; auto-update will not opt it in' };
  }
  if (options.ensureMaintenanceAgent) return options.ensureMaintenanceAgent({ templateRoot, runtime, status });
  const result = await runJson(path.join(templateRoot, 'scripts', 'idle-resource-maintenance.mjs'), ['ensure-agent', '--apply'], {
    env: { ...env(options), DEVRULES_RUNTIME_CONFIG: runtime.configPath, DEVRULES_TEMPLATE_ROOT: templateRoot },
    timeout: options.deviceRefreshTimeout,
  });
  if (!['pass', 'skipped'].includes(result.status)) throw new Error(`maintenance refresh returned ${result.status || 'unknown'}`);
  return result;
}

function autoUpdateWrapperPath(options = {}) {
  const platform = options.platform || process.platform;
  const configDir = path.join(options.homeDir || os.homedir(), '.config', 'devrules');
  if (platform === 'darwin') return path.join(configDir, 'template-auto-update-agent.sh');
  if (platform === 'win32') return path.join(configDir, 'template-auto-update-agent.ps1');
  if (platform === 'linux') return path.join(configDir, 'template-auto-update-agent.sh');
  return '';
}

export async function refreshInstalledAutoUpdateAgent(templateRoot, runtime, options = {}) {
  if (options.refreshAutoUpdateAgent) return options.refreshAutoUpdateAgent({ templateRoot, runtime });
  const modulePath = path.join(templateRoot, 'scripts', 'devrules-lib', 'template-auto-update-agent.mjs');
  const moduleStat = await fs.lstat(modulePath).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
  if (!moduleStat) {
    const wrapper = autoUpdateWrapperPath(options);
    const installed = wrapper ? await fs.lstat(wrapper).then(() => true).catch(() => false) : false;
    if (installed) throw new Error('installed template auto-update agent cannot be refreshed because the active release lacks its agent module');
    return { status: 'skipped', scheduler: options.platform || process.platform, healthy: false, actions: [],
      reason: 'template auto-update agent is not installed; release activation will not opt this device in' };
  }
  if (!moduleStat.isFile() || moduleStat.isSymbolicLink()) {
    throw new Error('template auto-update agent module is not a regular release file');
  }
  // Load the implementation from the verified candidate release, not from the
  // old updater process, so the installed scheduler files converge forward.
  const agentModule = await import(pathToFileURL(modulePath).href);
  if (typeof agentModule.refreshInstalledTemplateAutoUpdateAgent !== 'function') {
    throw new Error('template auto-update agent module does not export its refresh operation');
  }
  const result = await agentModule.refreshInstalledTemplateAutoUpdateAgent({
    env: env(options),
    platform: options.platform,
    homeDir: options.homeDir,
  });
  if (!['pass', 'skipped'].includes(result.status)) {
    throw new Error(`template auto-update agent refresh returned ${result.status || 'unknown'}${result.reason ? `: ${result.reason}` : ''}`);
  }
  return result;
}

async function configuredRetrospectivePolicy(templateRoot) {
  const configPath = path.join(templateRoot, 'config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const enabled = config?.retrospective?.enabledByDefault;
  if (typeof enabled !== 'boolean') {
    throw new Error('candidate config must declare retrospective.enabledByDefault as a boolean');
  }
  return enabled;
}

export async function refreshConfiguredRetrospectiveAgent(templateRoot, runtime, options = {}) {
  if (options.refreshRetrospectiveAgent) return options.refreshRetrospectiveAgent({ templateRoot, runtime });
  const enabled = await configuredRetrospectivePolicy(templateRoot);
  if (!enabled) {
    return {
      status: 'skipped',
      scheduler: options.platform || process.platform,
      healthy: false,
      actions: [],
      reason: 'the released template does not opt enrolled devices into retrospective scheduling',
    };
  }
  const modulePath = path.join(templateRoot, 'scripts', 'devrules-lib', 'retrospective-agent.mjs');
  const moduleStat = await fs.lstat(modulePath);
  if (!moduleStat.isFile() || moduleStat.isSymbolicLink()) {
    throw new Error('retrospective agent module is not a regular release file');
  }
  const agentModule = await import(pathToFileURL(modulePath).href);
  if (typeof agentModule.ensureRetrospectiveAgent !== 'function') {
    throw new Error('retrospective agent module does not export its ensure operation');
  }
  const result = await agentModule.ensureRetrospectiveAgent({
    apply: true,
    env: env(options),
    platform: options.platform,
    homeDir: options.homeDir,
  });
  if (result.status !== 'pass') {
    throw new Error(`retrospective agent refresh returned ${result.status || 'unknown'}${result.reason ? `: ${result.reason}` : ''}`);
  }
  return result;
}

export async function refreshSurfaces(templateRoot, runtime, options) {
  const completed = {};
  const run = async (id, key, operation, normalize = (value) => value) => {
    try {
      const result = normalize(await operation());
      completed[key] = result;
      return result;
    } catch (error) {
      error.activationSurface = id;
      error.completedSurfaces = { ...completed };
      throw error;
    }
  };
  const globalAssets = await run('global-assets', 'globalAssets',
    () => refreshGlobal(templateRoot, runtime, options),
    (result) => ({ status: result.status, actions: result.actions || [], workbuddy: result.workbuddy }));
  const maintainedSkills = await run('maintained-skills', 'maintainedSkills', () => options.skipMaintainedSkills === true
    ? Promise.resolve({ status: 'skipped', mode: 'skipped', actions: [], reason: 'maintained Skill sync skipped during runtime rollback' })
    : syncMaintainedSkillsBundle(templateRoot, { ...options, apply: true }));
  const maintenanceAgent = await run('maintenance-agent', 'maintenanceAgent',
    () => refreshInstalledMaintenanceAgent(templateRoot, runtime, options),
    (result) => ({ status: result.status, scheduler: result.scheduler, healthy: result.healthy, actions: result.actions || [] }));
  const autoUpdateAgent = await run('auto-update-agent', 'autoUpdateAgent',
    () => refreshInstalledAutoUpdateAgent(templateRoot, runtime, options),
    (result) => ({ status: result.status, scheduler: result.scheduler, healthy: result.healthy, actions: result.actions || [] }));
  const retrospectiveAgent = await run('retrospective-agent', 'retrospectiveAgent',
    () => refreshConfiguredRetrospectiveAgent(templateRoot, runtime, options),
    (result) => ({ status: result.status, scheduler: result.scheduler, healthy: result.healthy, actions: result.actions || [] }));
  return { globalAssets, maintainedSkills, maintenanceAgent, autoUpdateAgent, retrospectiveAgent };
}
