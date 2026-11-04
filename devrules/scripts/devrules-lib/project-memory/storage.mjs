import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile } from '../safe-files.mjs';
import { assertNoKnownSecrets, privateProjectIdentity } from '../retrospective-privacy.mjs';
import { PROJECT_MEMORY_SCHEMA_VERSION, validateProjectMemoryBundle } from './contract.mjs';

export function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function state(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function isFile(target) {
  const value = await state(target);
  return Boolean(value?.isFile() && !value.isSymbolicLink());
}

async function isDirectory(target) {
  const value = await state(target);
  return Boolean(value?.isDirectory() && !value.isSymbolicLink());
}

function parentDirectories(start) {
  const result = [];
  let current = path.resolve(start || process.cwd());
  while (true) {
    result.push(current);
    const parent = path.dirname(current);
    if (parent === current || result.length >= 64) break;
    current = parent;
  }
  return result;
}

export async function discoverProjectMemory(cwd = process.cwd()) {
  for (const candidate of parentDirectories(cwd)) {
    const nestedMemory = path.join(candidate, 'devrules', 'memory');
    if (await isFile(path.join(nestedMemory, 'project-truth.md'))) {
      const root = await fs.realpath(candidate);
      const memoryRoot = await fs.realpath(nestedMemory);
      if (!inside(root, memoryRoot)) continue;
      return {
        active: true,
        layout: 'project-instance',
        root,
        memoryRoot,
        projectId: privateProjectIdentity(root, { includeLabel: false }).projectRef,
      };
    }
    const templateMemory = path.join(candidate, 'memory');
    if (
      await isFile(path.join(candidate, 'always-readme.md'))
      && await isFile(path.join(templateMemory, 'project-truth.md'))
      && await isDirectory(path.join(candidate, 'scripts'))
    ) {
      const root = await fs.realpath(candidate);
      const memoryRoot = await fs.realpath(templateMemory);
      if (!inside(root, memoryRoot)) continue;
      return {
        active: true,
        layout: 'shared-template',
        root,
        memoryRoot,
        projectId: privateProjectIdentity(root, { includeLabel: false }).projectRef,
      };
    }
  }
  const root = await fs.realpath(path.resolve(cwd)).catch(() => path.resolve(cwd));
  return {
    active: false,
    layout: 'unmanaged',
    root,
    memoryRoot: '',
    projectId: privateProjectIdentity(root, { includeLabel: false }).projectRef,
  };
}

export function projectMemoryPrivatePaths(projectId, options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'project-memory'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe project memory data root: ${dataRoot}`);
  }
  if (!/^project-[a-f0-9]{16}$/.test(String(projectId || ''))) throw new Error('invalid project memory projectId');
  return {
    dataRoot,
    statePath: path.join(dataRoot, `${projectId}.json`),
    lockPath: path.join(dataRoot, `${projectId}.lock`),
  };
}

export function emptyPrivateState(projectId) {
  return {
    schemaVersion: PROJECT_MEMORY_SCHEMA_VERSION,
    recordType: 'devrules-project-memory-private-state',
    projectId,
    updatedAt: null,
    bundles: [],
  };
}

export async function readPrivateState(paths, projectId) {
  try {
    const fileState = await state(paths.statePath);
    if (!fileState) return emptyPrivateState(projectId);
    if (fileState.isSymbolicLink() || !fileState.isFile()) {
      throw new Error('project memory private state path is unsafe');
    }
    const value = JSON.parse(await fs.readFile(paths.statePath, 'utf8'));
    if (
      value?.schemaVersion !== PROJECT_MEMORY_SCHEMA_VERSION
      || value?.recordType !== 'devrules-project-memory-private-state'
      || value?.projectId !== projectId
      || !Array.isArray(value?.bundles)
    ) throw new Error('project memory private state has an unsupported schema or identity');
    if (value.bundles.some((bundle) => validateProjectMemoryBundle(bundle).length > 0
      || bundle.projectId !== projectId)) {
      throw new Error('project memory private state contains an invalid or foreign project bundle');
    }
    return value;
  } catch (error) {
    if (error?.code === 'ENOENT') return emptyPrivateState(projectId);
    throw error;
  }
}

export async function writePrivateState(paths, value) {
  await fs.mkdir(paths.dataRoot, { recursive: true, mode: 0o700 });
  await fs.chmod(paths.dataRoot, 0o700).catch(() => {});
  const content = `${JSON.stringify(value, null, 2)}\n`;
  const privacyIssues = assertNoKnownSecrets(content);
  if (privacyIssues.length) throw new Error(`project memory private write rejected: ${privacyIssues.join(', ')}`);
  await atomicWriteFile(paths.statePath, content, { mode: 0o600 });
  await fs.chmod(paths.statePath, 0o600).catch(() => {});
}
