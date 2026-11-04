import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

function environment(options) {
  return options.env || process.env;
}

function pathKey(value, platform = process.platform) {
  const normalized = path.resolve(value).replace(/\\/g, '/').replace(/\/$/, '');
  return platform === 'darwin' || platform === 'win32' ? normalized.toLowerCase() : normalized;
}

async function canonicalPath(value) {
  return fs.realpath(value).catch(() => path.resolve(value));
}

function observedAt(options) {
  return (options.now || (() => new Date()))().toISOString();
}

export function defaultCodexGlobalStatePath(options = {}) {
  return path.resolve(environment(options).DEVRULES_CODEX_GLOBAL_STATE
    || path.join(options.homeDir || os.homedir(), '.codex', '.codex-global-state.json'));
}

export async function readCodexProjectRoots(options = {}) {
  const statePath = options.codexGlobalStatePath || defaultCodexGlobalStatePath(options);
  try {
    const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
    const storedProjects = state?.['local-projects'];
    const projects = Array.isArray(storedProjects)
      ? storedProjects
      : storedProjects && typeof storedProjects === 'object'
        ? Object.values(storedProjects)
        : null;
    if (!projects) {
      return { status: 'invalid', statePath, roots: [], observedAt: observedAt(options),
        reason: 'Codex global state does not contain local-projects' };
    }
    const rawRoots = projects
      .flatMap((project) => Array.isArray(project?.rootPaths) ? project.rootPaths : [])
      .filter((root) => typeof root === 'string' && path.isAbsolute(root));
    const canonicalRoots = await Promise.all(rawRoots.map(canonicalPath));
    const platform = options.platform || process.platform;
    const unique = new Map(canonicalRoots.map((root) => [pathKey(root, platform), root]));
    return { status: 'available', statePath, roots: [...unique.values()],
      observedAt: observedAt(options), reason: '' };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { status: 'missing', statePath, roots: [], observedAt: observedAt(options),
        reason: 'Codex global state is unavailable' };
    }
    return { status: 'invalid', statePath, roots: [], observedAt: observedAt(options),
      reason: 'Codex global state could not be read safely' };
  }
}

export function codexProjectRootKeys(roots, options = {}) {
  const platform = options.platform || process.platform;
  return new Set((roots || []).map((root) => pathKey(root, platform)));
}

export function isExactCodexProjectRoot(projectPath, rootKeys, options = {}) {
  return rootKeys.has(pathKey(projectPath, options.platform || process.platform));
}
