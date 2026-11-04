import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readProjectActivity } from '../../hooks/project-activity-core.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const SCHEMA_VERSION = 1;
const LIFECYCLES = new Set(['development', 'launched']);

export function defaultProjectPriorityFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.config', 'devrules', 'project-priorities.json');
}

export function emptyProjectPriorityRegistry() {
  return { schemaVersion: SCHEMA_VERSION, updatedAt: '', entries: [] };
}

function oneLine(value) {
  const text = String(value || '').trim();
  return text && !text.includes('\n') && !text.includes('\r') ? text : '';
}

function validEntry(entry) {
  return entry
    && oneLine(entry.projectId)
    && (entry.projectRoot === '' || (typeof entry.projectRoot === 'string' && path.isAbsolute(entry.projectRoot)))
    && (entry.manualScore === null || (Number.isInteger(entry.manualScore) && entry.manualScore >= 4 && entry.manualScore <= 10))
    && LIFECYCLES.has(entry.lifecycle)
    && typeof entry.reason === 'string'
    && oneLine(entry.updatedAt);
}

function validRegistry(registry) {
  return registry?.schemaVersion === SCHEMA_VERSION
    && typeof registry.updatedAt === 'string'
    && Array.isArray(registry.entries)
    && registry.entries.every(validEntry);
}

export async function readProjectPriorityRegistry({ filePath = defaultProjectPriorityFile() } = {}) {
  try {
    const stat = await fsp.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return { available: false, filePath, registry: emptyProjectPriorityRegistry(), error: 'project priority registry must be a regular file' };
    }
    const registry = JSON.parse(await fsp.readFile(filePath, 'utf8'));
    if (!validRegistry(registry)) {
      return { available: false, filePath, registry: emptyProjectPriorityRegistry(), error: 'project priority registry schema is invalid' };
    }
    return { available: true, filePath, registry, error: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { available: true, filePath, registry: emptyProjectPriorityRegistry(), error: '' };
    }
    return { available: false, filePath, registry: emptyProjectPriorityRegistry(), error: error.message || String(error) };
  }
}

function canonicalProjectRoot(candidate) {
  if (!candidate) return '';
  let current;
  try {
    current = fs.realpathSync.native(candidate);
  } catch {
    current = path.resolve(candidate);
  }
  try {
    if (!fs.statSync(current).isDirectory()) current = path.dirname(current);
  } catch {
    return path.resolve(candidate);
  }
  while (true) {
    if (fs.existsSync(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(candidate);
    current = parent;
  }
}

function samePath(left, right) {
  if (!left || !right) return false;
  const normalizedLeft = canonicalProjectRoot(left).replace(/\\/g, '/').replace(/\/$/, '');
  const normalizedRight = canonicalProjectRoot(right).replace(/\\/g, '/').replace(/\/$/, '');
  return ['darwin', 'win32'].includes(process.platform)
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

function matchingEntry(registry, projectId, projectRoot) {
  const normalizedId = String(projectId || '').trim().toLowerCase();
  return registry.entries.find((entry) => entry.projectId.toLowerCase() === normalizedId)
    || registry.entries.find((entry) => projectRoot && entry.projectRoot && samePath(entry.projectRoot, projectRoot));
}

export function automaticProjectPriorityScore(activity) {
  let score = 4;
  if (activity?.active) score += 1;
  if (activity?.recentSubstantiveInteraction) score += 1;
  if (Number.isFinite(activity?.ageDays) && activity.ageDays <= 7) score += 1;
  if (Number.isFinite(activity?.ageDays) && activity.ageDays <= 1 && Number(activity?.interactionCount || 0) >= 3) score += 1;
  return Math.min(8, Math.max(4, score));
}

export function resolveProjectPriority({
  registry = emptyProjectPriorityRegistry(),
  projectId = '',
  projectRoot = '',
  now = new Date(),
} = {}) {
  const configured = matchingEntry(registry, projectId, projectRoot);
  const root = canonicalProjectRoot(configured?.projectRoot || projectRoot || '');
  const activity = root ? readProjectActivity(root, { now }) : { active: false, status: 'missing' };
  const activityScore = automaticProjectPriorityScore(activity);
  const manualScore = configured?.manualScore ?? null;
  const score = manualScore ?? activityScore;
  const lifecycle = configured?.lifecycle || 'development';
  let band = 'standard';
  let bandRank = 10;
  if (score === 10) {
    band = 'critical';
    bandRank = 40;
  } else if (score === 9) {
    band = 'high';
    bandRank = 30;
  } else if (lifecycle === 'launched') {
    band = 'launched';
    bandRank = 20;
  }
  return {
    score,
    baseScore: activityScore,
    manualScore,
    source: manualScore == null ? 'activity' : 'manual',
    lifecycle,
    launched: lifecycle === 'launched',
    band,
    bandRank,
    activityStatus: activity.status || 'missing',
    active: activity.active === true,
    recentSubstantiveInteraction: activity.recentSubstantiveInteraction === true,
    lastInteractionAt: activity.lastInteractionAt || '',
    evaluatedAt: now.toISOString(),
  };
}

export function priorityForExecutionEntry(entry, registry, { projectRoot = '', now = new Date() } = {}) {
  return resolveProjectPriority({
    registry,
    projectId: entry.projectId,
    projectRoot: projectRoot || entry.projectRoot || entry.wakeTarget?.cwd || '',
    now,
  });
}

function normalizedConfiguredEntry({ projectId, projectRoot, manualScore, lifecycle, reason, now }, current = null) {
  const id = oneLine(projectId);
  if (!id) throw new Error('projectId is required and must be one line');
  const root = projectRoot ? canonicalProjectRoot(projectRoot) : (current?.projectRoot || '');
  const score = manualScore === undefined || manualScore === null || manualScore === ''
    ? (current?.manualScore ?? null)
    : Number(manualScore);
  if (score !== null && (!Number.isInteger(score) || score < 4 || score > 10)) {
    throw new Error('score must be an integer between 4 and 10');
  }
  const nextLifecycle = lifecycle || current?.lifecycle || 'development';
  if (!LIFECYCLES.has(nextLifecycle)) throw new Error('lifecycle must be development or launched');
  return {
    projectId: id,
    projectRoot: root,
    manualScore: score,
    lifecycle: nextLifecycle,
    reason: oneLine(reason) || current?.reason || '',
    updatedAt: now.toISOString(),
  };
}

function sameConfiguredValues(left, right) {
  return Boolean(left && right)
    && left.projectId === right.projectId
    && left.projectRoot === right.projectRoot
    && left.manualScore === right.manualScore
    && left.lifecycle === right.lifecycle
    && left.reason === right.reason;
}

function projectPriorityResult(command, filePath, registry, fields = {}) {
  return { command, status: 'pass', applied: false, filePath, entries: registry.entries, ...fields };
}

export async function runProjectPriorityCommand({
  command,
  apply = false,
  filePath = defaultProjectPriorityFile(),
  projectId = '',
  projectRoot = '',
  manualScore,
  lifecycle = '',
  reason = '',
  now = new Date(),
} = {}) {
  const loaded = await readProjectPriorityRegistry({ filePath });
  if (!loaded.available) return projectPriorityResult(command, filePath, loaded.registry, { status: 'fail', error: loaded.error });
  if (command === 'priority-status') {
    const priority = projectId || projectRoot
      ? resolveProjectPriority({ registry: loaded.registry, projectId, projectRoot, now })
      : null;
    return projectPriorityResult(command, filePath, loaded.registry, { status: 'report', priority });
  }
  if (!['priority-set', 'priority-clear'].includes(command)) throw new Error(`unsupported project priority command: ${command}`);
  const current = matchingEntry(loaded.registry, projectId, projectRoot);
  let nextEntries;
  let changed;
  let entry = null;
  if (command === 'priority-clear') {
    if (!oneLine(projectId)) throw new Error('projectId is required and must be one line');
    nextEntries = loaded.registry.entries.filter((candidate) => candidate !== current);
    changed = nextEntries.length !== loaded.registry.entries.length;
  } else {
    const candidate = normalizedConfiguredEntry({ projectId, projectRoot, manualScore, lifecycle, reason, now }, current);
    entry = sameConfiguredValues(candidate, current) ? current : candidate;
    nextEntries = current
      ? loaded.registry.entries.map((candidate) => candidate === current ? entry : candidate)
      : [...loaded.registry.entries, entry];
    changed = JSON.stringify(nextEntries) !== JSON.stringify(loaded.registry.entries);
  }
  const nextRegistry = changed
    ? { ...loaded.registry, updatedAt: now.toISOString(), entries: nextEntries }
    : loaded.registry;
  if (!apply) {
    return projectPriorityResult(command, filePath, loaded.registry, {
      status: 'dry-run', wouldChange: changed, entry,
    });
  }
  if (!changed) return projectPriorityResult(command, filePath, loaded.registry, { status: 'unchanged', entry });
  try {
    await fsp.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
    await fsp.chmod(path.dirname(filePath), 0o700).catch(() => {});
    return await withFileLock(`${filePath}.lock`, async () => {
      const fresh = await readProjectPriorityRegistry({ filePath });
      if (!fresh.available) throw new Error(fresh.error);
      const freshCurrent = matchingEntry(fresh.registry, projectId, projectRoot);
      let freshEntries;
      let freshEntry = null;
      if (command === 'priority-clear') {
        freshEntries = fresh.registry.entries.filter((candidate) => candidate !== freshCurrent);
      } else {
        const candidate = normalizedConfiguredEntry({ projectId, projectRoot, manualScore, lifecycle, reason, now }, freshCurrent);
        freshEntry = sameConfiguredValues(candidate, freshCurrent) ? freshCurrent : candidate;
        freshEntries = freshCurrent
          ? fresh.registry.entries.map((candidate) => candidate === freshCurrent ? freshEntry : candidate)
          : [...fresh.registry.entries, freshEntry];
      }
      if (JSON.stringify(freshEntries) === JSON.stringify(fresh.registry.entries)) {
        return projectPriorityResult(command, filePath, fresh.registry, { status: 'unchanged', entry: freshEntry });
      }
      const freshRegistry = { ...fresh.registry, updatedAt: now.toISOString(), entries: freshEntries };
      await atomicWriteFile(filePath, `${JSON.stringify(freshRegistry, null, 2)}\n`, { mode: 0o600 });
      await fsp.chmod(path.dirname(filePath), 0o700).catch(() => {});
      return projectPriorityResult(command, filePath, freshRegistry, { applied: true, entry: freshEntry });
    });
  } catch (error) {
    return projectPriorityResult(command, filePath, loaded.registry, { status: 'fail', error: error.message || String(error) });
  }
}

export function renderProjectPriorityResult(result) {
  const lines = [
    `Project priority ${result.command}: ${(result.status || 'report').toUpperCase()}`,
    `Registry: ${result.filePath || 'unknown'}`,
  ];
  const priority = result.priority;
  if (priority) {
    lines.push(`Resolved: ${priority.score}/10 band=${priority.band} source=${priority.source} lifecycle=${priority.lifecycle}`);
  }
  for (const entry of result.entries || []) {
    lines.push(`- ${entry.projectId}: score=${entry.manualScore ?? 'auto'} lifecycle=${entry.lifecycle}${entry.projectRoot ? ` root=${entry.projectRoot}` : ''}`);
  }
  if (result.error) lines.push(`Error: ${result.error}`);
  if (result.status === 'dry-run') lines.push('Dry-run only; pass --apply to mutate the device-local priority registry.');
  return lines.join('\n');
}
