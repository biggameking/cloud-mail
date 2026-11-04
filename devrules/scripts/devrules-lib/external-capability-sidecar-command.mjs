import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import * as base from './external-capability-sidecar-command-base.mjs';

const DEVICE_ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/;

export const externalSidecarHelp = base.externalSidecarHelp;

export function parseExternalSidecarArgs(argv) {
  const options = base.parseExternalSidecarArgs(argv);
  if (!DEVICE_ID.test(options.deviceId)) throw new Error('--device-id must be a stable id');
  return options;
}

function targetForWrite(options, dependencies = {}) {
  if (!options.apply) return null;
  if (options.action === 'plan' && options.distribution === 'universal') {
    return path.join(options.repo, 'integrations', 'external-capability-sidecars', 'catalog.json');
  }
  if (options.action === 'realize' || (options.action === 'plan' && options.distribution === 'device-local')) {
    const root = path.resolve(
      options.dataRoot
        || dependencies.dataRoot
        || process.env.DEVRULES_DATA_ROOT
        || path.join(dependencies.homeDir || os.homedir(), '.devrules', 'state'),
    );
    return path.join(root, 'external-capability-sidecars', `${options.deviceId}.json`);
  }
  return null;
}

export async function assertExternalSidecarWriteTarget(target) {
  if (target === null) return;
  const resolved = path.resolve(target);
  const parent = path.dirname(resolved);
  const root = path.parse(parent).root;
  let current = root;
  for (const segment of path.relative(root, parent).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory() || await fs.realpath(current) !== current) {
        throw new Error('sidecar target parent may not traverse a symlink');
      }
    } catch (error) {
      if (error?.code === 'ENOENT') break;
      throw error;
    }
  }
  try {
    const stat = await fs.lstat(resolved);
    if (!stat.isFile() || stat.isSymbolicLink() || await fs.realpath(resolved) !== resolved) {
      throw new Error('sidecar target must be a canonical regular file');
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

export async function runExternalSidecarCli(argv, io = {}, dependencies = {}) {
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseExternalSidecarArgs(argv);
    const target = targetForWrite(options, dependencies);
    await assertExternalSidecarWriteTarget(target);
    if (target === null) return base.runExternalSidecarCli(argv, io, dependencies);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await assertExternalSidecarWriteTarget(target);
    const lock = `${target}.lock`;
    try { await fs.mkdir(lock, { mode: 0o700 }); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('sidecar write is locked; inspect the owning process before recovery');
      throw error;
    }
    try { return await base.runExternalSidecarCli(argv, io, dependencies); }
    finally { await fs.rmdir(lock); }
  } catch (error) {
    err(`external sidecar error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
