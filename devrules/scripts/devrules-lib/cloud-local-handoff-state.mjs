import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const HANDOFF_STATE_ENV = 'DEVRULES_CLOUD_LOCAL_HANDOFF_STATE';

function stateRoot(options = {}) {
  const env = options.env || process.env;
  const configured = options.stateRoot || env[HANDOFF_STATE_ENV];
  return path.resolve(configured || path.join(
    env.XDG_STATE_HOME || path.join(options.homeDir || os.homedir(), '.local', 'state'),
    'devrules',
    'cloud-local-project-handoffs',
  ));
}

async function lstatOrMissing(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function physicalDirectory(directory) {
  let current = path.resolve(directory);
  const missing = [];
  while (!await lstatOrMissing(current)) {
    missing.unshift(path.basename(current));
    const parent = path.dirname(current);
    if (parent === current) throw new Error('handoff directory root is unavailable');
    current = parent;
  }
  const physical = await fs.realpath(current);
  if (!(await fs.stat(physical)).isDirectory()) throw new Error('handoff state path is not a directory');
  return { root: path.join(physical, ...missing), existingAncestor: physical };
}

async function insideGitWorktree(filePath) {
  let current = path.resolve(filePath);
  while (true) {
    if (await lstatOrMissing(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return '';
    current = parent;
  }
}

function contains(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export async function validateHandoffStateRoot(options = {}, { repositoryPath = '' } = {}) {
  const location = await physicalDirectory(stateRoot(options));
  const home = (await physicalDirectory(options.homeDir || os.homedir())).root;
  const root = location.root;
  if (root === home || root === path.parse(root).root) throw new Error('unsafe cloud-local handoff state root');
  if (await insideGitWorktree(root)) throw new Error('cloud-local handoff state must remain outside a Git worktree');
  if (repositoryPath) {
    const repository = (await physicalDirectory(repositoryPath)).root;
    if (contains(repository, root)) throw new Error('cloud-local handoff state must remain outside the prospective Git worktree');
  }
  // Admission is read-only and precedes any clone. Recheck before receipt writes.
  await fs.access(location.existingAncestor, constants.W_OK | constants.X_OK);
  return root;
}

export async function writeHandoffReceipt(receipt, options) {
  const root = await validateHandoffStateRoot(options, { repositoryPath: receipt.resolution.localPath });
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  await fs.chmod(root, 0o700);
  const digest = crypto.createHash('sha256').update(JSON.stringify([
    receipt.device.logicalDeviceId,
    receipt.project.repository,
    receipt.resolution.localPath,
  ])).digest('hex').slice(0, 24);
  const filePath = path.join(root, `${digest}.json`);
  await withFileLock(`${filePath}.lock`, async () => {
    await atomicWriteFile(filePath, `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
    await fs.chmod(filePath, 0o600);
  }, { waitMs: 1_000, staleMs: 60_000 });
  return filePath;
}
