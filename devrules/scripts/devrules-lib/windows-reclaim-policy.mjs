import crypto from 'node:crypto';
import path from 'node:path';

const PROTECTED_NAMES = new Set([
  'codex', 'chatgpt', 'node', 'explorer', 'pwsh', 'powershell', 'cmd', 'conhost',
  'msedgewebview2', 'obsidian', 'claude', 'bash', 'sh', 'timeout', 'wsl', 'wslhost',
]);
const BUILD_LANES = ['gradle', 'rust', 'web', 'swift', 'xcode', 'tests'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const nameOf = value => path.win32.basename(String(value || '')).toLowerCase();
const rootOf = value => String(value || '').replaceAll('\\', '/').replace(/\/$/, '').toLowerCase();

export function validateReclaimCount(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${label} must be a positive safe integer`);
  return value;
}

export function validReclaimIdentity(identity) {
  const name = nameOf(identity?.name);
  return Number.isSafeInteger(identity?.pid) && identity.pid > 1
    && name && name === identity.name && !PROTECTED_NAMES.has(name.replace(/\.exe$/, ''))
    && typeof identity.startTime === 'string'
    && (Number.isFinite(Date.parse(identity.startTime)) || /^\/Date\(\d+(?:[+-]\d{4})?\)\/$/.test(identity.startTime))
    && /^[a-f0-9]{64}$/.test(identity.commandDigest || '');
}

function identityOf(raw) {
  const command = raw?.commandLine || raw?.args;
  const identity = { pid: raw?.pid, name: nameOf(raw?.name), startTime: raw?.startTime || raw?.creationDate || '',
    commandDigest: typeof command === 'string' && command.trim() ? hash(command) : '' };
  return validReclaimIdentity(identity) ? identity : null;
}

// A root-name or AVD-name resemblance is not ownership. Ambiguous roots stay unowned.
function projectForProcess(raw, entries) {
  const command = rootOf(raw?.commandLine || raw?.args);
  if (/(?:^|\/)\.\.(?:\/|[\s"']|$)/.test(command)) return null;
  const matches = entries.filter(record => {
    const root = rootOf(record?.projectRoot);
    if (!record?.projectId || !path.win32.isAbsolute(root) || root.length <= 3) return false;
    const escaped = root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[\\s"'=])${escaped}(?=$|[/\\s"'])`).test(command);
  });
  return matches.length === 1 ? matches[0] : null;
}

function descendants(pid, processes) {
  const found = new Set([pid]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of processes) {
      if (!found.has(entry.pid) && found.has(entry.ppid)) { found.add(entry.pid); changed = true; }
    }
  }
  return [...found].sort((a, b) => a - b);
}

export function selectWindowsReclaims(activity, processes, {
  emulatorLimit = 3, buildLimit = 2, priorityEntries = [],
} = {}) {
  validateReclaimCount(emulatorLimit, 'emulatorLimit');
  validateReclaimCount(buildLimit, 'buildLimit');
  if (!Array.isArray(processes) || !Array.isArray(priorityEntries)) throw new Error('reclaim inventory and priorities must be arrays');
  const rawByPid = new Map();
  for (const raw of processes) {
    if (!Number.isSafeInteger(raw?.pid) || raw.pid < 0 || rawByPid.has(raw.pid)) throw new Error('reclaim inventory contains invalid or duplicate PIDs');
    rawByPid.set(raw.pid, raw);
  }
  const qualified = new Map();
  for (const lane of ['emulator', ...BUILD_LANES]) {
    for (const summary of activity[lane]?.processes || []) {
      const raw = rawByPid.get(summary.pid);
      const identity = identityOf(raw);
      const project = projectForProcess(raw, priorityEntries);
      if (!identity || !project) continue;
      const kind = summary.lanes?.includes('emulator') ? 'windowsEmulator.terminate' : 'windowsBuild.terminate';
      qualified.set(summary.pid, { identity, project, kind, summary, raw });
    }
  }
  const groups = [];
  for (const entry of qualified.values()) {
    // Only a qualified ancestor in the same project/lane can merge a process tree.
    // A shared Explorer/shell root must not merge independent builds.
    let parent = rawByPid.get(entry.raw.ppid);
    const visited = new Set([entry.identity.pid]);
    let merged = false;
    while (parent && parent.pid > 0) {
      if (visited.has(parent.pid)) { merged = true; break; }
      visited.add(parent.pid);
      const owner = qualified.get(parent.pid);
      if (owner?.kind === entry.kind && owner.project === entry.project) { merged = true; break; }
      parent = rawByPid.get(parent.ppid);
    }
    if (merged) continue;
    const tree = descendants(entry.identity.pid, processes);
    // taskkill /T affects every descendant; unknown/protected descendants block the tree.
    if (tree.some(pid => {
      const child = qualified.get(pid);
      return !child || child.kind !== entry.kind || child.project !== entry.project;
    })) continue;
    const identities = tree.map(pid => qualified.get(pid).identity);
    const manual = entry.project.manualScore ?? entry.project.score;
    const priority = Number.isInteger(manual) && manual >= 1 && manual <= 10 ? manual
      : entry.kind === 'windowsEmulator.terminate' ? 5 : 4;
    groups.push({ kind: entry.kind, pid: entry.identity.pid, rootPid: entry.identity.pid,
      name: entry.identity.name, identity: entry.identity, treeDigest: hash(JSON.stringify(identities)),
      lanes: [...new Set(entry.summary.lanes)].sort(), priority, projectId: entry.project.projectId,
      projectRoot: entry.project.projectRoot, policy: { emulatorLimit, buildLimit } });
  }
  const builds = groups.filter(entry => entry.kind === 'windowsBuild.terminate');
  const emulators = groups.filter(entry => entry.kind === 'windowsEmulator.terminate');
  const select = (entries, limit) => entries.sort((a, b) => a.priority - b.priority || a.pid - b.pid)
    .slice(0, Math.max(0, entries.length - limit)).map(entry => ({ ...entry,
      reason: `${entries.length} owned process trees exceed safety limit ${limit} (priority ${entry.priority})` }));
  return { actions: [...select(builds, buildLimit), ...select(emulators, emulatorLimit)],
    emulatorCount: emulators.length, buildCount: builds.length };
}

export function validWindowsReclaimAction(action) {
  return ['windowsBuild.terminate', 'windowsEmulator.terminate'].includes(action?.kind)
    && validReclaimIdentity(action.identity) && action.pid === action.identity.pid
    && action.name === action.identity.name && /^[a-f0-9]{64}$/.test(action.treeDigest || '')
    && typeof action.projectId === 'string' && action.projectId.length > 0
    && typeof action.projectRoot === 'string' && path.win32.isAbsolute(action.projectRoot)
    && Number.isSafeInteger(action.policy?.buildLimit) && action.policy.buildLimit > 0
    && Number.isSafeInteger(action.policy?.emulatorLimit) && action.policy.emulatorLimit > 0;
}

export function sameWindowsReclaimTarget(planned, fresh) {
  return planned.kind === fresh.kind && planned.pid === fresh.pid
    && JSON.stringify(planned.identity) === JSON.stringify(fresh.identity)
    && planned.treeDigest === fresh.treeDigest && planned.projectId === fresh.projectId
    && rootOf(planned.projectRoot) === rootOf(fresh.projectRoot);
}
