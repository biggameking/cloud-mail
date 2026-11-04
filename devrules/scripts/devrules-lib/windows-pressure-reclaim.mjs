import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { classifyBuildProcesses, inspectBuildProcessInventory } from './active-build-processes.mjs';
import { readProjectPriorityRegistry } from './project-priority-registry.mjs';
import { advanceReclaimGrace } from './windows-reclaim-state.mjs';
import { selectWindowsReclaims, validateReclaimCount, validWindowsReclaimAction, sameWindowsReclaimTarget } from './windows-reclaim-policy.mjs';
export { defaultReclaimStateFile } from './windows-reclaim-state.mjs';

const execFileAsync = promisify(execFile);

async function inspectSelection({ platform, runCapture, priorityFile,
  inspectInventory = inspectBuildProcessInventory, classify = classifyBuildProcesses,
  readPriorities = readProjectPriorityRegistry, emulatorLimit = 3, buildLimit = 2 }) {
  validateReclaimCount(emulatorLimit, 'emulatorLimit');
  validateReclaimCount(buildLimit, 'buildLimit');
  const [inventory, priorities] = await Promise.all([
    inspectInventory({ platform, runCapture, candidateFamiliesOnly: false }), readPriorities({ filePath: priorityFile }),
  ]);
  if (!inventory?.available || !priorities?.available) return { available: false, actions: [],
    reason: inventory?.error || priorities?.error || 'process inventory or project priorities unavailable' };
  const activity = classify(inventory.processes);
  return { available: true, activity, ...selectWindowsReclaims(activity, inventory.processes,
    { emulatorLimit, buildLimit, priorityEntries: priorities.registry.entries }) };
}

export async function inspectWindowsPressureReclaim({
  platform = process.platform, graceSamples = 3, pressureConfirmed = false, readStateFile, nowMs, ...options
} = {}) {
  if (platform !== 'win32') return { available: false, reason: 'windows-pressure-reclaim-unsupported-platform', actions: [], warningOnly: false };
  validateReclaimCount(graceSamples, 'graceSamples');
  const selection = await inspectSelection({ ...options, platform });
  if (!selection.available) return { ...selection, warningOnly: false };
  const grace = await advanceReclaimGrace({ readStateFile, nowMs, graceSamples, pressureConfirmed,
    hasCandidates: selection.actions.length > 0 });
  return { ...selection, ...grace, actions: grace.admitted ? selection.actions : [],
    reason: grace.admitted ? 'Windows owned process trees exceed limits after pressure grace'
      : grace.warningOnly ? `pressure detected ${grace.consecutive}/${graceSamples} consecutive observations; warning only`
        : 'no confirmed memory pressure or no eligible excess owned process trees' };
}

async function terminateProcessTree(pid) {
  try {
    const { stdout, stderr } = await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true, timeout: 15_000,
    });
    return { ok: true, detail: String(stdout || stderr || '').trim() };
  } catch (error) {
    return { ok: false, detail: String(error?.stderr || error?.message || error || '').trim(), code: error?.code };
  }
}

export async function applyWindowsPressureReclaim(action, {
  platform = process.platform, terminate = terminateProcessTree, revalidatePressure, ...options
} = {}) {
  const defer = detail => ({ ...action, applied: false, deferred: true, detail });
  if (platform !== 'win32') return defer('unsupported platform');
  if (!validWindowsReclaimAction(action)) return defer('invalid or unproven reclaim target');
  if (typeof revalidatePressure !== 'function') return defer('fresh memory pressure evidence required');
  const pressure = await revalidatePressure();
  if (pressure?.pressure !== true || pressure?.reliable !== true) return defer('fresh reliable memory pressure is not confirmed');
  // Refresh identity after pressure sampling, which may take minutes. Recheck excess and priorities too.
  const selection = await inspectSelection({ ...options, ...action.policy, platform });
  if (!selection.available) return defer(selection.reason);
  const fresh = selection.actions.find(candidate => sameWindowsReclaimTarget(action, candidate));
  if (!fresh) return defer('target identity, owned tree, priority selection or excess count changed');
  const result = await terminate(fresh.pid);
  return { ...action, applied: result?.ok === true, deferred: false,
    detail: result?.ok === true ? `terminated pid ${fresh.pid} tree: ${result.detail}` : `terminate failed: ${result?.detail || 'no receipt'}` };
}
