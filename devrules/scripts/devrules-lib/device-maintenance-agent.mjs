import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { executionFreshness } from './device-maintenance-health.mjs';
import { buildDeviceAgentSpec, windowsTaskConfigurationCurrent } from './device-maintenance-agent-spec.mjs';
export { buildDeviceAgentSpec, windowsTaskConfigurationCurrent } from './device-maintenance-agent-spec.mjs';

const execFileAsync = promisify(execFile);
const STATUS_CONFIRMATION_DELAY_MS = 5_000;

async function runCapture(command, args) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return { ok: true, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || ''),
      stderr: String(error.stderr || error.message || error),
      code: error.code,
    };
  }
}

async function fileMatches(filePath, expected) {
  if (!filePath) return false;
  try {
    return await fs.readFile(filePath, 'utf8') === expected;
  } catch {
    return false;
  }
}

async function taskXmlMatches(filePath, expected) {
  if (!filePath) return false;
  try {
    const content = await fs.readFile(filePath);
    let actual;
    if (content.length >= 2 && content[0] === 0xff && content[1] === 0xfe) {
      actual = content.subarray(2).toString('utf16le');
    } else {
      actual = content.toString('utf8').replace(/^\uFEFF/, '');
    }
    return actual === expected;
  } catch {
    return false;
  }
}

async function pauseBeforeStatusConfirmation(options) {
  const delayMs = Number(options.statusConfirmationDelayMs ?? STATUS_CONFIRMATION_DELAY_MS);
  if (!Number.isFinite(delayMs) || delayMs <= 0) return;
  const wait = options.wait || ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
  await wait(delayMs);
}

async function confirmUnhealthyStatus(options, first) {
  if (first.healthy) return { status: first, confirmedUnhealthy: false, observations: 1 };
  await pauseBeforeStatusConfirmation(options);
  const second = await deviceAgentStatus(options);
  return { status: second, confirmedUnhealthy: !second.healthy, observations: 2 };
}

async function snapshotFile(filePath) {
  if (!filePath) return { exists: false, content: null, mode: 0 };
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`managed scheduler path is not a regular file: ${filePath}`);
    return { exists: true, content: await fs.readFile(filePath), mode: stat.mode & 0o777 };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, content: null, mode: 0 };
    throw error;
  }
}

async function restoreFile(filePath, snapshot) {
  if (!filePath) return;
  if (!snapshot.exists) {
    await fs.rm(filePath, { force: true });
    return;
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, snapshot.content, { mode: snapshot.mode });
  await fs.chmod(filePath, snapshot.mode);
}

async function schedulerRegistration(spec, run = runCapture) {
  if (spec.scheduler === 'launchd') {
    const uid = typeof process.getuid === 'function' ? process.getuid() : 0;
    return run('launchctl', ['print', `gui/${uid}/${spec.label}`]);
  }
  if (spec.scheduler === 'task-scheduler') {
    return run('schtasks.exe', ['/Query', '/TN', spec.taskName, '/XML']);
  }
  return { ok: false, stdout: '', stderr: 'no supported device scheduler' };
}

export async function deviceAgentStatus(options) {
  const spec = buildDeviceAgentSpec(options);
  if (spec.scheduler === 'project-fallback') {
    return {
      installed: false,
      loaded: false,
      registered: false,
      configurationCurrent: false,
      healthy: false,
      scheduler: spec.scheduler,
      wrapper: '',
      plist: '',
      reason: 'No device scheduler is supported on this platform; project Agents must invoke maintenance.',
    };
  }
  const wrapperCurrent = await fileMatches(spec.wrapper, spec.wrapperContent);
  const vbsCurrent = spec.scheduler === 'task-scheduler'
    ? await fileMatches(spec.vbsPath, spec.vbsContent)
    : true;
  const taskXmlCurrent = spec.scheduler === 'task-scheduler'
    ? await taskXmlMatches(spec.taskXmlPath, spec.taskXmlContent)
    : true;
  const plistCurrent = spec.scheduler === 'launchd'
    ? await fileMatches(spec.plist, spec.plistContent)
    : true;
  const registration = await schedulerRegistration(spec, options.runCapture || runCapture);
  const installed = wrapperCurrent || await fs.stat(spec.wrapper).then(() => true).catch(() => false);
  const registered = registration.ok;
  const schedulerCurrent = registered && (spec.scheduler !== 'task-scheduler'
    || windowsTaskConfigurationCurrent(spec, registration.stdout));
  const configurationCurrent = wrapperCurrent && vbsCurrent && taskXmlCurrent && plistCurrent && schedulerCurrent;
  const enabled = registered && (spec.scheduler !== 'task-scheduler'
    || !/<Enabled>\s*false\s*<\/Enabled>/i.test(registration.stdout.replaceAll('\0', '')));
  const configurationHealthy = installed && registered && enabled && configurationCurrent;
  const freshness = await executionFreshness(spec, options);
  return {
    installed,
    loaded: registered,
    registered,
    enabled,
    taskXmlCurrent,
    schedulerConfigurationCurrent: schedulerCurrent,
    configurationCurrent,
    configurationHealthy,
    ...freshness,
    healthy: configurationHealthy && freshness.executionFresh,
    scheduler: spec.scheduler,
    label: spec.label || '',
    taskName: spec.taskName || '',
    wrapper: spec.wrapper,
    plist: spec.plist,
    successPath: spec.successPath,
    registrationDetail: registration.ok ? (enabled ? 'registered and enabled' : 'registered but disabled') : registration.stderr.trim(),
  };
}

function plannedActions(spec) {
  const actions = [
    { kind: 'write', path: spec.wrapper },
    ...(spec.vbsPath ? [{ kind: 'write', path: spec.vbsPath }] : []),
    ...(spec.taskXmlPath ? [{ kind: 'write', path: spec.taskXmlPath }] : []),
    { kind: 'remove-stale-success-marker', path: spec.successPath },
  ];
  if (spec.plist) actions.push({ kind: 'write', path: spec.plist });
  actions.push({
    kind: spec.scheduler === 'launchd' ? 'launchctl' : 'task-scheduler',
    label: spec.label || spec.taskName,
  });
  return actions;
}

export async function installDeviceAgent(options) {
  const spec = buildDeviceAgentSpec(options);
  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'project-fallback') {
    return {
      command: 'install-agent',
      status: 'skipped',
      scheduler: spec.scheduler,
      reason: 'Device scheduling is unsupported; keep the project fallback active.',
    };
  }
  const actions = plannedActions(spec);
  if (options.apply !== true) {
    return {
      command: 'install-agent',
      status: 'dry-run',
      scheduler: spec.scheduler,
      actions,
      wrapper: spec.wrapper,
      plist: spec.plist,
      taskName: spec.taskName || '',
    };
  }
  const registrationBefore = await schedulerRegistration(spec, run);
  const snapshots = {
    wrapper: await snapshotFile(spec.wrapper),
    vbs: await snapshotFile(spec.vbsPath),
    taskXml: await snapshotFile(spec.taskXmlPath),
    plist: await snapshotFile(spec.plist),
    success: await snapshotFile(spec.successPath),
  };
  const restoreManagedFiles = async () => {
    await restoreFile(spec.wrapper, snapshots.wrapper);
    await restoreFile(spec.vbsPath, snapshots.vbs);
    await restoreFile(spec.taskXmlPath, snapshots.taskXml);
    await restoreFile(spec.plist, snapshots.plist);
    await restoreFile(spec.successPath, snapshots.success);
  };
  try {
    await fs.mkdir(path.dirname(spec.wrapper), { recursive: true });
    await fs.mkdir(spec.logDir, { recursive: true });
    await fs.writeFile(spec.wrapper, spec.wrapperContent, { encoding: 'utf8', mode: 0o755 });
    if (spec.scheduler === 'task-scheduler') {
      await fs.mkdir(path.dirname(spec.vbsPath), { recursive: true });
      await fs.writeFile(spec.vbsPath, spec.vbsContent, { encoding: 'utf8', mode: 0o600 });
    }
    if (spec.taskXmlPath) {
      // schtasks.exe requires the XML declaration and payload to use UTF-16.
      // Keep the in-memory contract as a normal JS string, but write the exact
      // UTF-16LE+BOM bytes accepted by Task Scheduler.
      await fs.writeFile(spec.taskXmlPath, `\uFEFF${spec.taskXmlContent}`, { encoding: 'utf16le', mode: 0o600 });
    }
    await fs.rm(spec.successPath, { force: true });
    if (spec.scheduler === 'launchd') {
      await fs.chmod(spec.wrapper, 0o755);
      await fs.mkdir(path.dirname(spec.plist), { recursive: true });
      await fs.writeFile(spec.plist, spec.plistContent, 'utf8');
    }
  } catch (error) {
    try {
      await restoreManagedFiles();
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], 'scheduler file preparation failed and prior files could not be fully restored');
    }
    throw error;
  }
  if (spec.scheduler === 'launchd') {
    const domain = `gui/${process.getuid()}`;
    const bootout = await run('launchctl', ['bootout', `${domain}/${spec.label}`]);
    if (registrationBefore.ok && !bootout.ok) {
      await restoreManagedFiles();
      return { command: 'install-agent', status: 'fail', applied: false, scheduler: spec.scheduler,
        reason: 'existing scheduler registration could not be stopped; managed files were restored' };
    }
    const bootstrap = await run('launchctl', ['bootstrap', domain, spec.plist]);
    if (!bootstrap.ok) {
      await restoreManagedFiles();
      const restoredRegistration = registrationBefore.ok && snapshots.plist.exists
        ? await run('launchctl', ['bootstrap', domain, spec.plist])
        : { ok: true };
      return { command: 'install-agent', status: 'fail', applied: false, scheduler: spec.scheduler,
        reason: restoredRegistration.ok
          ? 'scheduler bootstrap failed; prior managed files and registration were restored'
          : 'scheduler bootstrap failed and prior registration could not be restored' };
    }
  } else {
    const created = await run('schtasks.exe', [
      '/Create',
      '/TN', spec.taskName,
      '/XML', spec.taskXmlPath,
      '/F',
    ]);
    if (!created.ok) {
      await restoreManagedFiles();
      return { command: 'install-agent', status: 'fail', applied: false, scheduler: spec.scheduler,
        reason: 'scheduled task creation failed; managed files were restored' };
    }
  }
  const confirmation = await confirmUnhealthyStatus(options, await deviceAgentStatus(options));
  const status = confirmation.status;
  return {
    command: 'install-agent',
    status: status.healthy ? 'pass' : 'fail',
    applied: true,
    statusObservations: confirmation.observations,
    ...status,
  };
}

export async function ensureDeviceAgent(options) {
  const current = await deviceAgentStatus(options);
  if (current.healthy) {
    return {
      command: 'ensure-agent',
      status: 'pass',
      applied: false,
      changed: false,
      repairAttempted: false,
      requiresApply: false,
      ...current,
    };
  }
  if (current.configurationHealthy) {
    return {
      command: 'ensure-agent',
      status: 'stale',
      applied: false,
      changed: false,
      repairAttempted: false,
      requiresApply: false,
      reason: 'scheduler configuration is current, but no successful maintenance run is fresh enough; use project fallback until the next confirmed run',
      ...current,
    };
  }
  if (options.apply !== true) {
    const planned = await installDeviceAgent({ ...options, apply: false });
    return {
      ...planned,
      ...current,
      command: 'ensure-agent',
      status: planned.status,
      applied: false,
      changed: false,
      repairAttempted: false,
      requiresApply: true,
    };
  }
  const confirmation = await confirmUnhealthyStatus(options, current);
  if (!confirmation.confirmedUnhealthy) {
    return {
      command: 'ensure-agent',
      status: 'pass',
      applied: false,
      changed: false,
      repairAttempted: false,
      requiresApply: false,
      transientStatusRecovered: true,
      statusObservations: confirmation.observations,
      ...confirmation.status,
    };
  }
  const installed = await installDeviceAgent(options);
  return {
    ...installed,
    command: 'ensure-agent',
    changed: installed.applied === true && installed.healthy === true,
    repairAttempted: true,
    requiresApply: false,
  };
}

export async function uninstallDeviceAgent(options) {
  const spec = buildDeviceAgentSpec(options);
  const run = options.runCapture || runCapture;
  if (spec.scheduler === 'project-fallback') {
    return { command: 'uninstall-agent', status: 'skipped', scheduler: spec.scheduler };
  }
  const actions = [
    { kind: spec.scheduler === 'launchd' ? 'launchctl.remove' : 'task-scheduler.remove', label: spec.label || spec.taskName },
    { kind: 'remove', path: spec.wrapper },
    ...(spec.vbsPath ? [{ kind: 'remove', path: spec.vbsPath }] : []),
    ...(spec.taskXmlPath ? [{ kind: 'remove', path: spec.taskXmlPath }] : []),
    { kind: 'remove', path: spec.successPath },
    ...(spec.plist ? [{ kind: 'remove', path: spec.plist }] : []),
  ];
  if (options.apply !== true) return { command: 'uninstall-agent', status: 'dry-run', scheduler: spec.scheduler, actions };
  const removed = spec.scheduler === 'launchd'
    ? await run('launchctl', ['bootout', `gui/${process.getuid()}/${spec.label}`])
    : await run('schtasks.exe', ['/Delete', '/TN', spec.taskName, '/F']);
  if (!removed.ok) {
    return { command: 'uninstall-agent', status: 'fail', scheduler: spec.scheduler, applied: false,
      reason: 'scheduler registration removal was not confirmed; managed files were preserved', actions };
  }
  const registrationAfter = await schedulerRegistration(spec, run);
  if (registrationAfter.ok) {
    return { command: 'uninstall-agent', status: 'fail', scheduler: spec.scheduler, applied: false,
      reason: 'scheduler registration is still present after removal; managed files were preserved', actions };
  }
  await fs.rm(spec.wrapper, { force: true });
  if (spec.vbsPath) await fs.rm(spec.vbsPath, { force: true });
  if (spec.taskXmlPath) await fs.rm(spec.taskXmlPath, { force: true });
  await fs.rm(spec.successPath, { force: true });
  if (spec.plist) await fs.rm(spec.plist, { force: true });
  return { command: 'uninstall-agent', status: 'pass', scheduler: spec.scheduler, applied: true, actions };
}
