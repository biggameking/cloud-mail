// Release & quarantine retention policy.
//
// The devrules install root accumulates one full tree copy per release
// (no hardlinks, no GC) and a quarantine directory with no rotation. On the
// reference device this reached 171 releases / 7.0 GB plus 48 MB quarantine,
// with the disk 91% full. This module computes a retention PLAN (dry-run by
// default) and can apply it under strict fail-closed path-containment guards.
//
// Policy:
//   releases/   keep = active release (from runtime.json templateRoot)
//                      + newest `keepNewest` by semver
//               delete = every other strict vX.Y.Z directory
//               skip   = anything not matching strict semver (unknown layout)
//   quarantine/ keep = entries modified within `quarantineDays`
//               delete = older entries (files and directories)
//
// Safety invariants (apply mode):
//   - every candidate path must resolve strictly inside the expected root
//   - release candidates must match /^v\d+\.\d+\.\d+$/ exactly
//   - the active release is never deleted, even if it is old
//   - unknown (non-semver) entries are never deleted
//   - deletions start only after the full plan validates; an I/O failure
//     during deletion can leave a partial result, which is reported

import fs from 'node:fs';
import path from 'node:path';

export const RELEASE_DIR_PATTERN = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const DEFAULT_KEEP_NEWEST = 5;
export const DEFAULT_QUARANTINE_DAYS = 30;

export function retentionInstallRoot(runtimeConfigPath, fallbackRoot) {
  try {
    const runtime = JSON.parse(fs.readFileSync(runtimeConfigPath, 'utf8'));
    if (typeof runtime.templateRoot === 'string' && path.isAbsolute(runtime.templateRoot)
      && RELEASE_DIR_PATTERN.test(path.basename(runtime.templateRoot))
      && path.basename(path.dirname(runtime.templateRoot)) === 'releases') {
      return path.dirname(path.dirname(runtime.templateRoot));
    }
  } catch { /* computeRetentionPlan reports missing active authority */ }
  return fallbackRoot;
}

export function parseSemverDir(name) {
  const m = RELEASE_DIR_PATTERN.exec(name);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareSemver(a, b) {
  for (const k of ['major', 'minor', 'patch']) {
    if (a[k] !== b[k]) return a[k] - b[k];
  }
  return 0;
}

export function dirSizeBytes(targetPath) {
  let total = 0;
  const stack = [targetPath];
  while (stack.length > 0) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue; // unreadable entries contribute zero; plan stays honest
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) stack.push(full);
      else {
        try {
          total += fs.statSync(full).size;
        } catch {
          // race with external mutation; skip
        }
      }
    }
  }
  return total;
}

function listEntries(rootDir) {
  try {
    return fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return null;
  }
}

function isPathInside(child, parent) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Compute the retention plan. Pure + read-only.
 *
 * @param {object} options
 * @param {string} options.installsDir  e.g. ~/.local/share/devrules
 * @param {string} [options.runtimeConfigPath]  runtime.json with templateRoot
 * @param {number} [options.keepNewest]
 * @param {number} [options.quarantineDays]
 * @param {Date} [options.now]
 * @returns {{ok: boolean, reason?: string, releases?: object, quarantine?: object}}
 */
export function computeRetentionPlan(options) {
  const installsDir = path.resolve(options.installsDir);
  const keepNewest = options.keepNewest ?? DEFAULT_KEEP_NEWEST;
  const quarantineDays = options.quarantineDays ?? DEFAULT_QUARANTINE_DAYS;
  const pruneQuarantine = options.pruneQuarantine !== false;
  const now = options.now ?? new Date();

  const result = {
    ok: true,
    installsDir,
    policy: { keepNewest, quarantineDays, pruneQuarantine },
    releases: { keep: [], delete: [], skipped: [], activeRelease: null, totalDeleteBytes: 0 },
    quarantine: { keep: [], delete: [], totalDeleteBytes: 0, present: true },
  };

  // --- active release from runtime.json (dry-run remains available if absent) ---
  const runtimeConfigPath =
    options.runtimeConfigPath ??
    // installsDir = ~/.local/share/devrules → home is three levels up
    path.join(installsDir, '..', '..', '..', '.config', 'devrules', 'runtime.json');
  result.runtimeConfigPath = path.resolve(runtimeConfigPath);
  try {
    const runtime = JSON.parse(fs.readFileSync(runtimeConfigPath, 'utf8'));
    if (typeof runtime.templateRoot === 'string') {
      const expectedRoot = path.join(installsDir, 'releases');
      const activePath = path.resolve(runtime.templateRoot);
      const base = path.basename(activePath);
      if (RELEASE_DIR_PATTERN.test(base) && path.dirname(activePath) === expectedRoot &&
          fs.realpathSync(activePath) === path.join(fs.realpathSync(expectedRoot), base) &&
          fs.statSync(activePath).isDirectory()) {
        result.releases.activeRelease = base;
      }
    }
  } catch {
    // Invalid or missing authority remains visible as unknown in the plan.
  }

  // --- releases ---
  const releasesDir = path.join(installsDir, 'releases');
  const entries = listEntries(releasesDir);
  if (entries === null) {
    return { ok: false, reason: `releases directory unreadable: ${releasesDir}` };
  }

  const semverDirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      result.releases.skipped.push({ name: entry.name, reason: 'not-a-directory' });
      continue;
    }
    const parsed = parseSemverDir(entry.name);
    if (!parsed) {
      result.releases.skipped.push({ name: entry.name, reason: 'non-semver-name' });
      continue;
    }
    semverDirs.push({ name: entry.name, semver: parsed });
  }

  semverDirs.sort((a, b) => compareSemver(b.semver, a.semver)); // newest first
  const newestKept = new Set(semverDirs.slice(0, keepNewest).map((d) => d.name));
  if (result.releases.activeRelease) newestKept.add(result.releases.activeRelease);

  for (const dir of semverDirs) {
    const full = path.join(releasesDir, dir.name);
    if (newestKept.has(dir.name)) {
      result.releases.keep.push({
        name: dir.name,
        reason: dir.name === result.releases.activeRelease ? 'active-release' : 'within-newest-window',
      });
      continue;
    }
    const sizeBytes = dirSizeBytes(full);
    result.releases.delete.push({ name: dir.name, path: full, sizeBytes, reason: 'outside-retention-window' });
    result.releases.totalDeleteBytes += sizeBytes;
  }

  // --- quarantine (mtime-based rotation) ---
  const quarantineDir = path.join(installsDir, 'quarantine');
  const qEntries = pruneQuarantine ? listEntries(quarantineDir) : null;
  if (qEntries === null) {
    result.quarantine.present = false;
  } else {
    const cutoffMs = now.getTime() - quarantineDays * 24 * 60 * 60 * 1000;
    for (const entry of qEntries) {
      const full = path.join(quarantineDir, entry.name);
      let stat;
      try {
        stat = fs.statSync(full);
      } catch {
        result.quarantine.keep.push({ name: entry.name, reason: 'stat-failed-fail-closed' });
        continue;
      }
      if (stat.mtimeMs >= cutoffMs) {
        result.quarantine.keep.push({ name: entry.name, reason: 'within-rotation-window' });
      } else {
        const sizeBytes = stat.isDirectory() ? dirSizeBytes(full) : stat.size;
        result.quarantine.delete.push({
          name: entry.name,
          path: full,
          sizeBytes,
          mtime: stat.mtime.toISOString(),
          reason: 'older-than-rotation-window',
        });
        result.quarantine.totalDeleteBytes += sizeBytes;
      }
    }
  }

  return result;
}

/**
 * Validate every deletion candidate against the containment guards.
 * Returns { ok, violations }. Pure.
 */
export function validatePlanGuards(plan) {
  const violations = [];
  const releasesDir = path.join(plan.installsDir, 'releases');
  const quarantineDir = path.join(plan.installsDir, 'quarantine');
  if (!plan.releases.activeRelease || !RELEASE_DIR_PATTERN.test(plan.releases.activeRelease)) {
    violations.push({ path: plan.runtimeConfigPath, reason: 'active-release-unverified' });
  }

  for (const item of plan.releases.delete) {
    if (!RELEASE_DIR_PATTERN.test(item.name)) {
      violations.push({ path: item.path, reason: 'release-name-not-strict-semver' });
    }
    if (item.name === plan.releases.activeRelease) {
      violations.push({ path: item.path, reason: 'active-release-in-delete-set' });
    }
    if (item.path !== path.join(releasesDir, item.name) || !isPathInside(item.path, releasesDir)) {
      violations.push({ path: item.path, reason: 'escapes-releases-root' });
    }
  }
  for (const item of plan.quarantine.delete) {
    if (item.name === '.' || item.name === '..' || path.basename(item.name) !== item.name ||
        item.path !== path.join(quarantineDir, item.name) || !isPathInside(item.path, quarantineDir)) {
      violations.push({ path: item.path, reason: 'escapes-quarantine-root' });
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * Apply the plan. Preflight guard violations abort before deletion.
 * I/O failures after deletion starts are reported with the deleted set.
 *
 * @returns {{ok: boolean, reason?: string, violations?: object[],
 *            deletedReleases: string[], deletedQuarantine: string[], freedBytes: number}}
 */
export function applyRetentionPlan(plan) {
  const fresh = computeRetentionPlan({
    installsDir: plan.installsDir,
    runtimeConfigPath: plan.runtimeConfigPath,
    keepNewest: plan.policy.keepNewest,
    quarantineDays: plan.policy.quarantineDays,
    pruneQuarantine: plan.policy.pruneQuarantine,
    now: new Date(),
  });
  const guards = validatePlanGuards(plan);
  if (!fresh.ok || fresh.releases.activeRelease !== plan.releases.activeRelease ||
      JSON.stringify(fresh.releases.delete.map(({ name }) => name)) !== JSON.stringify(plan.releases.delete.map(({ name }) => name)) ||
      JSON.stringify(fresh.quarantine.delete.map(({ name, mtime }) => [name, mtime])) !== JSON.stringify(plan.quarantine.delete.map(({ name, mtime }) => [name, mtime]))) {
    guards.violations.push({ path: plan.installsDir, reason: 'retention-plan-stale-or-unverifiable' });
    guards.ok = false;
  }
  for (const root of [path.join(plan.installsDir, 'releases'), path.join(plan.installsDir, 'quarantine')]) {
    try {
      if (fs.lstatSync(root).isSymbolicLink()) {
        guards.violations.push({ path: root, reason: 'root-symlink' });
      }
    } catch {
      if (root.endsWith('/releases')) guards.violations.push({ path: root, reason: 'releases-root-unreadable' });
    }
  }
  for (const item of [...plan.releases.delete, ...plan.quarantine.delete]) {
    try {
      if (fs.lstatSync(item.path).isSymbolicLink()) {
        guards.violations.push({ path: item.path, reason: 'candidate-symlink' });
      }
    } catch {
      guards.violations.push({ path: item.path, reason: 'candidate-unreadable' });
    }
  }
  guards.ok = guards.violations.length === 0;
  if (!guards.ok) {
    return {
      ok: false,
      reason: 'guard-violations-abort',
      violations: guards.violations,
      deletedReleases: [],
      deletedQuarantine: [],
      freedBytes: 0,
    };
  }

  const outcome = { ok: true, deletedReleases: [], deletedQuarantine: [], freedBytes: 0 };
  const deleteOne = (item, sink) => {
    fs.rmSync(item.path, { recursive: true, force: false });
    sink.push(item.name);
    outcome.freedBytes += item.sizeBytes;
  };

  try {
    for (const item of plan.releases.delete) deleteOne(item, outcome.deletedReleases);
    for (const item of plan.quarantine.delete) deleteOne(item, outcome.deletedQuarantine);
  } catch (error) {
    outcome.ok = false;
    outcome.reason = `deletion-failed-after-partial-apply: ${error.message}`;
  }
  return outcome;
}
