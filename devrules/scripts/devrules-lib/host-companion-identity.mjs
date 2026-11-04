import crypto from 'node:crypto';
import path from 'node:path';
import { nativeProcessStartMs } from './native-process-time.mjs';
export { nativeProcessStartMs } from './native-process-time.mjs';

export const HOST_COMPANION_TERMINATE_KIND = 'hostCompanion.terminateOrphan';
const MARKERS = [/watchdog/i, /keep[- ]?alive/i, /unresponsive/i, /wedged/i,
  /parent (?:closed|exited|died|went away|is gone)/i, /no orphan/i, /supervis(?:e|es|or|ing)/i];

export function commandText(entry) {
  return String(entry?.args || entry?.name || '').trim().replace(/\s+/g, ' ');
}

export function isParentBoundCompanion(entry) {
  const text = commandText(entry);
  return Boolean(text) && MARKERS.some(pattern => pattern.test(text))
    && (/(?:^|\s)--parent(?:-pid)?(?:\s+|=)\d+/i.test(text) || /\bparent\b/i.test(text));
}

export function companionPolicyError(policy) {
  return Number.isFinite(policy?.hostCompanionOrphanGraceMinutes) && policy.hostCompanionOrphanGraceMinutes >= 60
    && Number.isFinite(policy?.hostCompanionDuplicateWarnAgeMinutes) && policy.hostCompanionDuplicateWarnAgeMinutes >= 60
    && Number.isSafeInteger(policy?.hostCompanionDuplicateInstanceLimit) && policy.hostCompanionDuplicateInstanceLimit >= 2
    ? '' : 'host companion audit requires validated policy thresholds';
}

export function admitCompanionInventory(inventory) {
  if (inventory?.available !== true || !Array.isArray(inventory.processes) || !inventory.processes.length) {
    return { safe: false, detail: inventory?.error || 'complete process inventory unavailable' };
  }
  const byPid = new Map();
  for (const entry of inventory.processes) {
    if (!Number.isSafeInteger(entry?.pid) || entry.pid < 0 || byPid.has(entry.pid)
      || !Number.isSafeInteger(entry.ppid) || entry.ppid < 0 || (entry.pid > 0 && entry.pid === entry.ppid)
      || typeof entry.name !== 'string' || !entry.name.trim() || typeof entry.args !== 'string') {
      return { safe: false, detail: 'process inventory has invalid or duplicate identity rows' };
    }
    byPid.set(entry.pid, entry);
  }
  return { safe: true, byPid };
}

export function companionIdentity(entry) {
  const startTimeMs = nativeProcessStartMs(entry?.startTime);
  if (!Number.isSafeInteger(entry?.pid) || entry.pid <= 1 || !Number.isSafeInteger(entry.ppid) || entry.ppid < 0
    || !Number.isFinite(startTimeMs) || typeof entry.args !== 'string' || !entry.args.trim()) return null;
  const name = path.win32.basename(String(entry.name || '')).toLowerCase();
  if (!name) return null;
  return { pid: entry.pid, ppid: entry.ppid, name, startTimeMs,
    commandDigest: crypto.createHash('sha256').update(entry.args).digest('hex') };
}

export function sameCompanionIdentity(planned, current) {
  return Boolean(planned && current) && ['pid', 'ppid', 'name', 'startTimeMs', 'commandDigest']
    .every(key => planned[key] === current[key]);
}

export function validCompanionAction(action) {
  const identity = action?.identity;
  return action?.kind === HOST_COMPANION_TERMINATE_KIND && Number.isSafeInteger(action.pid) && action.pid > 1
    && identity?.pid === action.pid && Number.isSafeInteger(identity.ppid) && identity.ppid >= 0
    && typeof identity.name === 'string' && identity.name.length > 0
    && Number.isSafeInteger(identity.startTimeMs) && identity.startTimeMs > 0
    && /^[a-f0-9]{64}$/.test(identity.commandDigest || '');
}

function absentParent(entry, byPid) {
  const text = commandText(entry);
  const flags = [...text.matchAll(/(?:^|\s)--parent(?:-pid)?(?==|\s|$)/gi)];
  const bindings = [...text.matchAll(/(?:^|\s)--parent(?:-pid)?(?:=|\s+)(\d+)(?=\s|$)/gi)];
  if (flags.length) {
    if (flags.length !== 1 || bindings.length !== 1) return false;
    const declared = Number(bindings[0][1]);
    if (!Number.isSafeInteger(declared) || declared <= 1 || declared === entry.pid || byPid.has(declared)) return false;
    return entry.ppid <= 1 || !byPid.has(entry.ppid);
  }
  // Reparenting to the launcher loses the original parent unless argv binds it explicitly.
  return entry.ppid > 1 && !byPid.has(entry.ppid);
}

export function checkOrphanCompanion(entry, byPid, policy) {
  if (!entry) return { safe: false, detail: 'process already exited' };
  if (!companionIdentity(entry)) return { safe: false, detail: 'exact native process identity unavailable' };
  if (!isParentBoundCompanion(entry)) return { safe: false, detail: 'command lacks parent-bound supervision evidence' };
  if (!absentParent(entry, byPid)) return { safe: false, detail: 'parent is live or its binding is unproven' };
  if (!Number.isFinite(entry.ageSeconds) || entry.ageSeconds / 60 < policy.hostCompanionOrphanGraceMinutes) {
    return { safe: false, detail: 'process age is unknown or younger than grace' };
  }
  return { safe: true, detail: '' };
}
