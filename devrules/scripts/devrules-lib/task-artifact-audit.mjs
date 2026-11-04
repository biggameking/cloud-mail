import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectArtifactTree } from './idle-artifact-safety.mjs';

export const TASK_ARTIFACT_AUDIT_TRIGGERS = Object.freeze([
  'explicit',
  'disk-pressure',
  'preflight-failed',
  'growth-anomaly',
  'unregistered-accumulation',
]);

const SKIP_NAMES = new Set(['.git', '.svn', '.hg']);
const EXACT_CANDIDATE_NAMES = new Set([
  '.build',
  '.gradle',
  '.next',
  '.pytest_cache',
  '.tmp',
  '.turbo',
  '.venv',
  '__pycache__',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'target',
  'temp',
  'tmp',
  'venv',
]);

function candidateName(name) {
  const lower = name.toLowerCase();
  return EXACT_CANDIDATE_NAMES.has(lower)
    || lower.startsWith('deriveddata')
    || lower.startsWith('.migration-')
    || lower.startsWith('migration-');
}

function pathWithin(parent, target) {
  const relative = path.relative(path.resolve(parent), path.resolve(target));
  return relative === '' || (
    relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative)
  );
}

async function diskObservation(root, freePercentWarn, reserveBytes, statfs) {
  try {
    const stats = await statfs(root);
    const blockSize = Number(stats.bsize);
    const availableBytes = Number(stats.bavail) * blockSize;
    const totalBytes = Number(stats.blocks) * blockSize;
    const freePercent = totalBytes > 0 ? availableBytes / totalBytes * 100 : NaN;
    const pressure = (Number.isFinite(freePercent) && freePercent < freePercentWarn)
      || (reserveBytes > 0 && availableBytes < reserveBytes);
    return { root, available: true, availableBytes, totalBytes, freePercent, pressure, error: '' };
  } catch (error) {
    return { root, available: false, availableBytes: 0, totalBytes: 0, freePercent: NaN, pressure: false, error: error.message || String(error) };
  }
}

function registeredOwner(candidate, records) {
  return records.find((record) => pathWithin(record.path, candidate));
}

async function discoverCandidates(root, maxDepth) {
  const candidates = [];
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length > 0) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fs.readdir(current.directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || SKIP_NAMES.has(entry.name)) continue;
      const full = path.join(current.directory, entry.name);
      if (candidateName(entry.name)) {
        candidates.push(full);
        continue;
      }
      if (current.depth < maxDepth) queue.push({ directory: full, depth: current.depth + 1 });
    }
  }
  return candidates;
}

export async function auditTaskArtifacts({
  roots = [],
  trigger = '',
  registry = { artifacts: [] },
  freePercentWarn = 15,
  reserveBytes = 0,
  maxDepth = 4,
  limit = 20,
  statfs = fs.statfs,
} = {}) {
  if (!TASK_ARTIFACT_AUDIT_TRIGGERS.includes(trigger)) {
    return {
      command: 'artifact-audit',
      status: 'not-triggered',
      applied: false,
      scanned: false,
      trigger: '',
      reason: 'deep artifact inventory requires an explicit supported trigger',
      roots: [],
      disk: [],
      candidates: [],
    };
  }
  const exactRoots = [...new Set(roots.map((root) => path.resolve(root)))];
  if (exactRoots.length === 0) throw new Error('artifact audit requires at least one explicit --root');
  if (!Number.isFinite(freePercentWarn) || freePercentWarn <= 0 || freePercentWarn > 100) {
    throw new Error('artifact audit free-percent warning must be between 0 and 100');
  }
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 8) throw new Error('artifact audit max depth must be an integer between 0 and 8');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('artifact audit limit must be an integer between 1 and 100');
  const disk = await Promise.all(exactRoots.map((root) => diskObservation(root, freePercentWarn, Number(reserveBytes || 0), statfs)));
  if (trigger === 'disk-pressure' && !disk.some((item) => item.pressure)) {
    return {
      command: 'artifact-audit',
      status: 'not-triggered',
      applied: false,
      scanned: false,
      trigger,
      reason: 'disk pressure trigger was requested, but every readable root remains above the configured recovery threshold',
      roots: exactRoots,
      disk,
      candidates: [],
    };
  }
  const discovered = new Set();
  for (const root of exactRoots) {
    for (const candidate of await discoverCandidates(root, maxDepth)) discovered.add(candidate);
  }
  const candidates = [];
  for (const candidate of discovered) {
    const inspected = await inspectArtifactTree(candidate);
    if (!inspected.available) {
      candidates.push({ path: candidate, available: false, error: inspected.reason, registered: false });
      continue;
    }
    const owner = registeredOwner(candidate, registry.artifacts || []);
    candidates.push({
      path: candidate,
      available: true,
      apparentBytes: inspected.bytes,
      allocatedBytes: inspected.allocatedBytes,
      allocationAmplification: inspected.bytes > 0 ? inspected.allocatedBytes / inspected.bytes : 0,
      entries: inspected.entries,
      latestMtimeMs: inspected.latestMtimeMs,
      registered: Boolean(owner),
      registration: owner ? `${owner.projectId}/${owner.taskId}/${owner.artifactId}` : '',
    });
  }
  candidates.sort((left, right) => (right.allocatedBytes || 0) - (left.allocatedBytes || 0));
  return {
    command: 'artifact-audit',
    status: 'report',
    applied: false,
    scanned: true,
    trigger,
    reason: 'trigger authorized a read-only bounded artifact inventory; no cleanup authority was granted',
    roots: exactRoots,
    disk,
    totalCandidates: candidates.length,
    candidates: candidates.slice(0, limit),
  };
}
