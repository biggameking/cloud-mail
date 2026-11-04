import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectArtifactTree } from './idle-artifact-safety.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

async function agedFinding(target, idleDays) {
  const inspected = await inspectArtifactTree(target);
  if (!inspected.available) return null;
  const age = (Date.now() - inspected.latestMtimeMs) / DAY_MS;
  if (!Number.isFinite(age) || age < idleDays) return null;
  return {
    path: target,
    idleDays: Number(age.toFixed(1)),
    bytes: inspected.bytes,
    observedIdentity: inspected.identity,
  };
}

async function collectChildren(root, idleDays, { directoriesOnly = false, skip = [] } = {}) {
  const findings = [];
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return findings;
  }
  for (const entry of entries) {
    if (directoriesOnly && !entry.isDirectory()) continue;
    if (skip.includes(entry.name)) continue;
    const finding = await agedFinding(path.join(root, entry.name), idleDays);
    if (finding) findings.push(finding);
  }
  return findings;
}

export function collectDerivedData(root, idleDays) {
  return collectChildren(root, idleDays, { directoriesOnly: true, skip: ['ModuleCache.noindex'] });
}

export function collectCoreSimulatorCaches(root, idleDays) {
  return collectChildren(root, idleDays);
}

// XCTestDevices entries are ephemeral test-runner Simulator clones. Their mtimes
// advance on every test interaction, so the shared idle-days gate is the same
// freshness contract that protects in-use DerivedData trees.
export function collectXCTestDevices(root, idleDays) {
  return collectChildren(root, idleDays, { directoriesOnly: true });
}
