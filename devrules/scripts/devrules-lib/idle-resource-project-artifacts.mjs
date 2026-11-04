import fs from 'node:fs/promises';
import path from 'node:path';
import { inspectArtifactPathContract, inspectArtifactTree, projectArtifactSpecs, validArtifactObservationPolicy } from './idle-artifact-safety.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

export async function collectProjectArtifactKind(roots, idleDays, kind, { nowMs = Date.now() } = {}) {
  if (!validArtifactObservationPolicy(idleDays, nowMs)) throw new Error('positive finite idle days and valid observation time are required');
  const findings = new Map();
  for (const spec of projectArtifactSpecs(kind)) {
    const skip = new Set(['.git', 'node_modules', '.build', 'Pods', 'DerivedData', '.swiftpm', 'target', spec.directory,
      ...(kind === 'gradleBuild.remove' ? ['src', 'app', 'android'] : [])]);
    const visited = new Map();
    const walk = async (current, depth) => {
      if (depth > 6) return;
      let entries;
      try {
        const stat = await fs.lstat(current);
        if (!stat.isDirectory() || stat.isSymbolicLink()) return;
        const physical = await fs.realpath(current);
        if (visited.has(physical) && visited.get(physical) <= depth) return;
        visited.set(physical, depth);
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch { return; }
      const names = new Set(entries.map(entry => entry.name));
      if (names.has(spec.directory) && spec.markers.some(marker => names.has(marker))) {
        const target = path.join(current, spec.directory);
        const boundary = await inspectArtifactPathContract({ kind, path: target, project: current });
        if (boundary.safe && !findings.has(boundary.realTarget)) {
          const observed = await inspectArtifactTree(target);
          const days = (nowMs - observed.latestMtimeMs) / DAY_MS;
          if (observed.available && observed.rootType === 'directory' && Number.isFinite(days) && days >= idleDays) {
            findings.set(boundary.realTarget, { path: target, project: current, artifactKind: kind,
              gitTracked: false, gitCheckAvailable: true, idleDays: Number(days.toFixed(1)),
              bytes: observed.bytes, observedIdentity: observed.identity });
          }
        }
      }
      for (const entry of entries) {
        if (entry.isDirectory() && !skip.has(entry.name)) await walk(path.join(current, entry.name), depth + 1);
      }
    };
    for (const root of roots) await walk(root, 0);
  }
  return [...findings.values()];
}

export const collectRustTargets = (roots, idleDays) => collectProjectArtifactKind(roots, idleDays, 'rustTarget.remove');
export const collectSwiftBuilds = (roots, idleDays) => collectProjectArtifactKind(roots, idleDays, 'swiftBuild.remove');
export const collectGradleBuilds = (roots, idleDays) => collectProjectArtifactKind(roots, idleDays, 'gradleBuild.remove');
