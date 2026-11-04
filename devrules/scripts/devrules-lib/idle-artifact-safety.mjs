import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { captureGitProcess } from './git-process.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
export const PROJECT_ARTIFACTS = Object.freeze({
  'rustTarget.remove': [{ directory: 'target', markers: ['Cargo.toml'], requiresGitCheck: true }],
  'swiftBuild.remove': [{ directory: '.build', markers: ['Package.swift', 'Package.resolved'], requiresGitCheck: true }],
  'gradleBuild.remove': [{ directory: 'build', markers: ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'], requiresGitCheck: true }],
  'webBuild.remove': [
    { directory: '.next', markers: ['package.json', 'next.config.js', 'next.config.mjs', 'next.config.ts'], requiresGitCheck: true },
    { directory: 'dist', markers: ['package.json', 'vite.config.js', 'vite.config.ts', 'webpack.config.js', 'webpack.config.ts', 'rollup.config.js', 'astro.config.mjs', 'svelte.config.js', 'angular.json'], requiresGitCheck: true },
    { directory: 'out', markers: ['package.json', 'next.config.js', 'next.config.mjs', 'next.config.ts', 'electron-builder.yml'], requiresGitCheck: true },
    { directory: 'build', markers: ['package.json', 'vite.config.js', 'vite.config.ts', 'webpack.config.js', 'webpack.config.ts', 'rollup.config.js', 'astro.config.mjs', 'svelte.config.js', 'angular.json', 'tauri.conf.json'], requiresGitCheck: true },
  ],
  'frontendCache.remove': [
    { directory: '.turbo', markers: ['package.json', 'turbo.json'], requiresGitCheck: true },
    { directory: 'coverage', markers: ['package.json', 'pyproject.toml', 'pytest.ini', 'go.mod', 'Cargo.toml'], requiresGitCheck: true },
  ],
});

export function projectArtifactSpecs(kind) {
  return PROJECT_ARTIFACTS[kind] || [];
}

function identity(stat, metrics) {
  return {
    dev: stat.dev,
    ino: stat.ino,
    rootMtimeMs: stat.mtimeMs,
    latestMtimeMs: metrics.latestMtimeMs,
    bytes: metrics.bytes,
    allocatedBytes: metrics.allocatedBytes,
    entries: metrics.entries,
  };
}

function allocatedBytes(stat) {
  const blocks = Number(stat.blocks);
  return Number.isFinite(blocks) && blocks >= 0 ? blocks * 512 : Number(stat.size || 0);
}

export async function inspectArtifactTree(target) {
  let root;
  try {
    root = await fs.lstat(target);
  } catch (error) {
    return { available: false, reason: error?.code === 'ENOENT' ? 'artifact is absent' : 'artifact metadata is unavailable' };
  }
  if (root.isSymbolicLink()) return { available: false, reason: 'artifact root is a symbolic link' };
  const metrics = {
    bytes: root.isFile() ? root.size : 0,
    allocatedBytes: allocatedBytes(root),
    entries: 1,
    latestMtimeMs: root.mtimeMs,
  };
  const walk = async (current) => {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      throw new Error('artifact tree is not completely readable');
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      let stat;
      try {
        stat = await fs.lstat(full);
      } catch {
        throw new Error('artifact tree changed or became unreadable during inspection');
      }
      metrics.entries += 1;
      metrics.latestMtimeMs = Math.max(metrics.latestMtimeMs, stat.mtimeMs);
      metrics.allocatedBytes += allocatedBytes(stat);
      if (stat.isFile()) metrics.bytes += stat.size;
      else if (stat.isDirectory()) await walk(full);
    }
  };
  try {
    if (root.isDirectory()) await walk(target);
  } catch (error) {
    return { available: false, reason: error.message };
  }
  return { available: true, rootType: root.isDirectory() ? 'directory' : 'file', ...metrics, identity: identity(root, metrics) };
}

function sameIdentity(left, right) {
  return left && right
    && left.dev === right.dev
    && left.ino === right.ino
    && left.rootMtimeMs === right.rootMtimeMs
    && left.latestMtimeMs === right.latestMtimeMs
    && left.bytes === right.bytes
    && left.allocatedBytes === right.allocatedBytes
    && left.entries === right.entries;
}

async function markerExists(project, markers) {
  for (const marker of markers) {
    const stat = await fs.lstat(path.join(project, marker)).catch(() => null);
    if (stat?.isFile() && !stat.isSymbolicLink()) return true;
  }
  return false;
}

export async function gitTrackingStatus(project, artifactDir, { runCapture = captureGitProcess } = {}) {
  if (typeof project !== 'string' || !path.isAbsolute(project)
    || typeof artifactDir !== 'string' || !artifactDir || /[\\/]/.test(artifactDir)
    || ['.', '..'].includes(artifactDir)) return { available: false, tracked: false };
  // Local index evidence must not be redirected by ambient GIT_DIR/WORK_TREE/INDEX_FILE.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull });
  const options = { env, timeout: 15_000, maxBuffer: 64 * 1024 };
  const args = ['--no-optional-locks', '--literal-pathspecs', '-c', 'core.fsmonitor=false'];
  const top = await runCapture(project, [...args, 'rev-parse', '--show-toplevel'], options);
  if (top.error || top.code !== 0) return { available: false, tracked: false };
  let root, physicalProject;
  try {
    [root, physicalProject] = await Promise.all([
      fs.realpath(top.stdout.toString('utf8').replace(/\r?\n$/, '')), fs.realpath(project),
    ]);
  } catch { return { available: false, tracked: false }; }
  const relative = path.relative(root, physicalProject);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return { available: false, tracked: false };
  const result = await runCapture(project, [...args, 'ls-files', '--cached', '-z', '--', artifactDir], options);
  if (result.error || result.code !== 0) return { available: false, tracked: false };
  return { available: true, tracked: result.stdout.length > 0 };
}

export function validArtifactObservationPolicy(idleDays, nowMs) {
  return Number.isFinite(idleDays) && idleDays > 0 && Number.isFinite(nowMs)
    && Number.isFinite(new Date(nowMs).getTime());
}

async function physicalChildBoundary(target, parent) {
  try {
    const parentStat = await fs.lstat(parent);
    if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) return { safe: false, reason: 'artifact parent must be a real directory' };
    const [realParent, realTarget] = await Promise.all([fs.realpath(parent), fs.realpath(target)]);
    if (path.dirname(realTarget) !== realParent) return { safe: false, reason: 'artifact real path escapes its exact parent' };
    return { safe: true, realTarget };
  } catch { return { safe: false, reason: 'artifact parent or physical path is unavailable' }; }
}

function directChild(target, parent) {
  return path.dirname(target) === parent && path.basename(target) !== '';
}

export async function inspectArtifactPathContract(action, homeDir = os.homedir()) {
  if (!action || typeof action.path !== 'string' || !path.isAbsolute(action.path)) return { safe: false, reason: 'artifact path must be absolute' };
  const target = path.resolve(action.path);
  const projectSpecs = projectArtifactSpecs(action.kind);
  if (projectSpecs.length > 0) {
    if (typeof action.project !== 'string' || !path.isAbsolute(action.project)) return { safe: false, reason: 'project path must be absolute' };
    const project = path.resolve(action.project);
    const projectSpec = projectSpecs.find((spec) => target === path.join(project, spec.directory));
    if (!projectSpec) return { safe: false, reason: 'artifact path no longer matches its exact project target' };
    const boundary = await physicalChildBoundary(target, project);
    if (!boundary.safe) return boundary;
    if (!(await markerExists(project, projectSpec.markers))) return { safe: false, reason: 'project marker is absent or unsafe' };
    if (projectSpec.requiresGitCheck) {
      const tracking = await gitTrackingStatus(project, projectSpec.directory);
      if (!tracking.available) return { safe: false, reason: 'Git tracking status is unavailable for this generated artifact' };
      if (tracking.tracked || action.gitTracked === true) return { safe: false, reason: 'artifact path is tracked by Git and must not be deleted' };
    }
    return { safe: true, target, realTarget: boundary.realTarget, requireDirectory: true };
  }
  if (action.kind === 'derivedData.remove') {
    const parent = path.join(homeDir, 'Library', 'Developer', 'Xcode', 'DerivedData');
    if (!directChild(target, parent) || path.basename(target) === 'ModuleCache.noindex') {
      return { safe: false, reason: 'DerivedData target is outside the exact managed child boundary' };
    }
    const boundary = await physicalChildBoundary(target, parent);
    if (!boundary.safe) return boundary;
    return { safe: true, target, realTarget: boundary.realTarget, requireDirectory: true };
  }
  if (action.kind === 'coreSimulatorCache.remove') {
    const parent = path.join(homeDir, 'Library', 'Developer', 'CoreSimulator', 'Caches');
    if (!directChild(target, parent)) return { safe: false, reason: 'CoreSimulator cache target is outside the exact managed child boundary' };
    const boundary = await physicalChildBoundary(target, parent);
    if (!boundary.safe) return boundary;
    return { safe: true, target, realTarget: boundary.realTarget, requireDirectory: false };
  }
  if (action.kind === 'xcodeTestDevice.remove') {
    const parent = path.join(homeDir, 'Library', 'Developer', 'XCTestDevices');
    if (!directChild(target, parent)) return { safe: false, reason: 'XCTestDevices target is outside the exact managed child boundary' };
    return { safe: true, target, requireDirectory: true };
  }
  if (action.kind === 'evidenceTask.remove') {
    const project = path.resolve(String(action.project || ''));
    let declaredRoot = '.build/devrules/evidence';
    try {
      const profile = JSON.parse(await fs.readFile(path.join(project, 'devrules', 'memory', 'build-cache-profile.json'), 'utf8'));
      if (typeof profile?.evidence?.root === 'string' && profile.evidence.root.trim() !== '' && !profile.evidence.root.includes('..')) {
        declaredRoot = profile.evidence.root;
      }
    } catch {
      return { safe: false, reason: 'project build-cache profile is unreadable; evidence boundary is unknown' };
    }
    if (!directChild(target, path.join(project, declaredRoot))) {
      return { safe: false, reason: 'evidence target is outside the exact managed child boundary' };
    }
    return { safe: true, target, requireDirectory: true };
  }
  if (action.kind === 'evidenceSnapshot.remove') {
    const project = path.resolve(String(action.project || ''));
    let declaredRoot = '.build/devrules/evidence';
    try {
      const profile = JSON.parse(await fs.readFile(path.join(project, 'devrules', 'memory', 'build-cache-profile.json'), 'utf8'));
      if (typeof profile?.evidence?.root === 'string' && profile.evidence.root.trim() !== '' && !profile.evidence.root.includes('..')) {
        declaredRoot = profile.evidence.root;
      }
    } catch {
      return { safe: false, reason: 'project build-cache profile is unreadable; evidence boundary is unknown' };
    }
    const taskDir = path.join(project, declaredRoot, String(action.task || ''));
    if (!directChild(target, taskDir)) {
      return { safe: false, reason: 'evidence snapshot target is outside the exact managed child boundary' };
    }
    return { safe: true, target, requireDirectory: true };
  }
  return { safe: false, reason: 'action is not an artifact-cleanup action' };
}

export async function validateArtifactCleanupAction(action, {
  idleDays,
  homeDir = os.homedir(),
  nowMs = Date.now(),
} = {}) {
  if (!validArtifactObservationPolicy(idleDays, nowMs)) return { safe: false, reason: 'positive finite idle days and valid observation time are required' };
  const contract = await inspectArtifactPathContract(action, homeDir);
  if (!contract.safe) return contract;
  const current = await inspectArtifactTree(contract.target);
  if (!current.available) return { safe: false, reason: current.reason };
  if (contract.requireDirectory && current.rootType !== 'directory') {
    return { safe: false, reason: 'artifact target is no longer a directory' };
  }
  if (!sameIdentity(action.observedIdentity, current.identity)) {
    return { safe: false, reason: 'artifact identity or tree activity changed after planning' };
  }
  const currentIdleDays = (nowMs - current.latestMtimeMs) / DAY_MS;
  if (!Number.isFinite(currentIdleDays) || currentIdleDays < idleDays) {
    return { safe: false, reason: `artifact is no longer idle for ${idleDays} days` };
  }
  return { safe: true, reason: 'exact artifact identity, full-tree age, and project boundary revalidated', current };
}
