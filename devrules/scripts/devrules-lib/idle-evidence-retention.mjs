import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectArtifactTree } from './idle-artifact-safety.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const PROFILE_RELATIVE = path.join('devrules', 'memory', 'build-cache-profile.json');
const DEFAULT_EVIDENCE_ROOT = path.join('.build', 'devrules', 'evidence');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'Pods', 'DerivedData', '.swiftpm', 'target', '.build']);

async function directoryEntries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// Collects task evidence directories whose age exceeds the evidence grace
// floor while honoring the project profile's implicit "current" retention:
// the newest evidence directory is always kept, so an active task never has
// its evidence planned away.
export async function collectAgedEvidenceTasks(roots, graceDays) {
  const findings = [];
  const seenRepos = new Set();
  async function walk(current, depth) {
    if (depth > 4) return;
    const entries = await directoryEntries(current);
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has('devrules')) {
      const profilePath = path.join(current, PROFILE_RELATIVE);
      const profileStat = await fs.stat(profilePath).catch(() => null);
      if (profileStat?.isFile()) {
        seenRepos.add(current);
        const evidenceRoot = await resolveEvidenceRoot(current, profilePath);
        await collectRepoEvidence(current, evidenceRoot, graceDays, findings);
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(path.join(current, entry.name), depth + 1);
    }
  }
  for (const root of roots) {
    try {
      await walk(root, 0);
    } catch {
      // unreadable root: report nothing, fail closed
    }
  }
  return findings;
}

async function resolveEvidenceRoot(repo, profilePath) {
  let profile;
  try {
    profile = JSON.parse(await fs.readFile(profilePath, 'utf8'));
  } catch {
    return null;
  }
  const declared = profile?.evidence?.root;
  if (typeof declared !== 'string' || declared.trim() === '' || declared.includes('..')) return null;
  return declared;
}

async function collectRepoEvidence(repo, declaredRoot, graceDays, findings) {
  if (!declaredRoot) return;
  const evidenceDir = path.join(repo, declaredRoot);
  const entries = (await directoryEntries(evidenceDir)).filter((entry) => entry.isDirectory());
  if (entries.length === 0) return;
  const inspected = [];
  for (const entry of entries) {
    const target = path.join(evidenceDir, entry.name);
    const tree = await inspectArtifactTree(target);
    if (!tree.available) continue;
    inspected.push({ target, tree });
  }
  if (inspected.length === 0) return;
  inspected.sort((a, b) => b.tree.latestMtimeMs - a.tree.latestMtimeMs);
  const cutoffMs = Date.now() - graceDays * DAY_MS;
  // inspected[0] is the project's "current" evidence and is never planned.
  for (const item of inspected.slice(1)) {
    const ageDays = (Date.now() - item.tree.latestMtimeMs) / DAY_MS;
    if (!Number.isFinite(ageDays) || ageDays < graceDays) continue;
    if (item.tree.latestMtimeMs > cutoffMs) continue;
    findings.push({
      path: item.target,
      project: repo,
      idleDays: Number(ageDays.toFixed(1)),
      bytes: item.tree.bytes,
      observedIdentity: item.tree.identity,
    });
  }
}

// Discovers Rust target directories regardless of age so stale dependency
// artifacts inside active projects can be pruned without dropping the whole
// reusable target tree.
export async function discoverRustTargetDirs(roots) {
  const targets = [];
  async function walk(current, depth) {
    if (depth > 6) return;
    const entries = await directoryEntries(current);
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has('Cargo.toml') && names.has('target')) {
      const targetDir = path.join(current, 'target');
      const stat = await fs.lstat(targetDir).catch(() => null);
      if (stat?.isDirectory()) targets.push(targetDir);
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(path.join(current, entry.name), depth + 1);
    }
  }
  for (const root of roots) {
    try {
      await walk(root, 0);
    } catch {
      // unreadable root: report nothing, fail closed
    }
  }
  return targets;
}

// One finding per aged bucket (deps/.fingerprint) of one target dir: stale
// dependency artifacts that cargo never garbage-collects. Fresh entries stay.
export async function collectRustStaleDepBuckets(targetDirs, pruneDays) {
  const findings = [];
  const cutoffMs = Date.now() - pruneDays * DAY_MS;
  for (const targetDir of targetDirs) {
    for (const bucket of ['deps', '.fingerprint']) {
      const bucketDir = path.join(targetDir, bucket);
      const entries = await directoryEntries(bucketDir);
      if (entries.length === 0) continue;
      let bytes = 0;
      let entries_ = 0;
      let totalEntries = 0;
      for (const entry of entries) {
        totalEntries += 1;
        const full = path.join(bucketDir, entry.name);
        const stat = await fs.lstat(full).catch(() => null);
        if (!stat) continue;
        if (stat.mtimeMs > cutoffMs) continue;
        entries_ += 1;
        bytes += stat.size;
      }
      if (entries_ === 0) continue;
      findings.push({
        path: bucketDir,
        project: path.dirname(targetDir),
        staleEntries: entries_,
        totalEntries,
        bytes,
        pruneDays,
        planOnly: true,
      });
    }
  }
  return findings;
}

// Walks workspace roots for adopted repositories that declare an evidence root
// in their build-cache profile.
async function discoverEvidenceRepos(roots) {
  const repos = [];
  async function walk(current, depth) {
    if (depth > 4) return;
    const entries = await directoryEntries(current);
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has('devrules')) {
      const profilePath = path.join(current, PROFILE_RELATIVE);
      const profileStat = await fs.stat(profilePath).catch(() => null);
      if (profileStat?.isFile()) {
        const evidenceRoot = await resolveEvidenceRoot(current, profilePath);
        if (evidenceRoot) repos.push({ repo: current, evidenceRoot });
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(path.join(current, entry.name), depth + 1);
    }
  }
  for (const root of roots) {
    try {
      await walk(root, 0);
    } catch {
      // unreadable root: report nothing, fail closed
    }
  }
  return repos;
}

const SUITE_VERSION_SUFFIX = /^(.*?)-v(\d+)$/i;

// Collects superseded multi-version suite snapshots inside one task evidence
// directory: when the same suite was captured as <suite>-v1, <suite>-v2, ...,
// only the highest version stays current; older versions beyond the grace
// floor are reclaimed. Non-versioned entries are never touched here.
export async function collectSupersededEvidenceSnapshots(roots, graceDays) {
  const findings = [];
  const repos = await discoverEvidenceRepos(roots);
  for (const { repo, evidenceRoot } of repos) {
    const evidenceDir = path.join(repo, evidenceRoot);
    const taskEntries = (await directoryEntries(evidenceDir)).filter((entry) => entry.isDirectory());
    for (const task of taskEntries) {
      const taskDir = path.join(evidenceDir, task.name);
      const children = (await directoryEntries(taskDir)).filter((entry) => entry.isDirectory());
      const suites = new Map();
      for (const child of children) {
        const match = SUITE_VERSION_SUFFIX.exec(child.name);
        if (!match || !match[1]) continue;
        const suiteKey = `${task.name}/${match[1].toLowerCase()}`;
        const version = Number(match[2]);
        const target = path.join(taskDir, child.name);
        const tree = await inspectArtifactTree(target);
        if (!tree.available) continue;
        const records = suites.get(suiteKey) || [];
        records.push({ target, version, suiteName: match[1], tree });
        suites.set(suiteKey, records);
      }
      for (const records of suites.values()) {
        if (records.length < 2) continue;
        const kept = records.reduce((a, b) => (b.version > a.version ? b : a));
        for (const item of records) {
          if (item.target === kept.target) continue;
          const ageDays = (Date.now() - item.tree.latestMtimeMs) / DAY_MS;
          if (!Number.isFinite(ageDays) || ageDays < graceDays) continue;
          findings.push({
            path: item.target,
            project: repo,
            task: task.name,
            suite: item.suiteName,
            version: item.version,
            keptVersion: kept.version,
            idleDays: Number(ageDays.toFixed(1)),
            bytes: item.tree.bytes,
            observedIdentity: item.tree.identity,
          });
        }
      }
    }
  }
  return findings;
}
