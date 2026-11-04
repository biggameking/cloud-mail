import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { REPOSITORY_INTAKE_DIRECTORY, parseRepositorySource, repositoryIntakeFilename,
  planRepositoryIntake, validateRepositoryIntake } from './external-capability-repository-intake.mjs';

const MAX_BYTES = 1024 * 1024;
function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
async function directoryChain(target, create = false) {
  const absolute = path.resolve(target);
  let current = path.parse(absolute).root;
  for (const part of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = await fs.lstat(current); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (!create) return false;
      await fs.mkdir(current, { mode: 0o700 }).catch((failure) => { if (failure.code !== 'EEXIST') throw failure; });
      stat = await fs.lstat(current);
    }
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('intake directory must not traverse symlinks');
  }
  return true;
}
export async function repositoryIntakeStorePath({ repo, distribution = 'universal', dataRoot = '' }) {
  const root = path.resolve(repo);
  if (!await directoryChain(root) || await fs.realpath(root) !== root) throw new Error('repository must be an existing canonical directory');
  const marker = await fs.lstat(path.join(root, 'always-readme.md'));
  if (!marker.isFile() || marker.isSymbolicLink()) throw new Error('--repo must identify the devrules source checkout');
  if (distribution === 'universal') return path.join(root, REPOSITORY_INTAKE_DIRECTORY);
  if (distribution !== 'device-local') throw new Error('invalid distribution');
  const privateRoot = path.resolve(dataRoot || process.env.DEVRULES_DATA_ROOT || path.join(os.homedir(), '.devrules', 'state'));
  if (inside(root, privateRoot)) throw new Error('device-local intake state must stay outside the source repository');
  return path.join(privateRoot, 'external-capability-sidecars', 'repository-intakes');
}
async function readRecord(target) {
  let stat;
  try { stat = await fs.lstat(target); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES || await fs.realpath(target) !== target) throw new Error('intake must be a bounded canonical regular file');
  return validateRepositoryIntake(JSON.parse(await fs.readFile(target, 'utf8')));
}
export async function readRepositoryIntakes(options) {
  const directory = await repositoryIntakeStorePath(options);
  if (!await directoryChain(directory)) return [];
  const names = await fs.readdir(directory);
  const files = names.filter((name) => name.endsWith('.json'));
  if (files.length > 1000 || files.some((name) => !/^[a-f0-9]{64}\.json$/.test(name))) throw new Error('invalid or oversized intake directory');
  const records = [];
  for (const name of files.sort()) {
    const record = await readRecord(path.join(directory, name));
    if (!record) throw new Error('intake disappeared during discovery; retry the bounded read');
    if (name !== repositoryIntakeFilename(record.sourceId) || record.distribution !== (options.distribution ?? 'universal')) throw new Error('intake file identity or distribution mismatch');
    records.push(record);
  }
  return records;
}
export async function persistRepositoryIntake(request, options, { apply = false, now = new Date().toISOString() } = {}) {
  let initial = planRepositoryIntake(request, null, now);
  if (initial.status === 'excluded') return { ...initial, applied: false };
  // Ordinary repeated intake must not widen an earlier device-local scope.
  if (initial.record.distribution === 'universal') {
    const privateDirectory = await repositoryIntakeStorePath({ ...options, distribution: 'device-local' });
    const previousLocal = await directoryChain(privateDirectory)
      ? await readRecord(path.join(privateDirectory, repositoryIntakeFilename(initial.record.sourceId))) : null;
    if (previousLocal) {
      if (previousLocal.distribution !== 'device-local' || previousLocal.sourceId !== initial.record.sourceId) throw new Error('private intake scope identity mismatch');
      if (request.distribution === 'universal') throw new Error('scope promotion requires source-owner review; private provenance was not copied');
      request = { ...request, distribution: 'device-local' };
      initial = planRepositoryIntake(request, previousLocal, now);
    }
  }
  const directory = await repositoryIntakeStorePath({ ...options, distribution: initial.record.distribution });
  const target = path.join(directory, repositoryIntakeFilename(parseRepositorySource(request.requestedUrl).sourceId));
  const present = await directoryChain(directory, apply);
  const plan = async () => planRepositoryIntake(request, present ? await readRecord(target) : null, now);
  if (!apply) return { ...await plan(), applied: false, target };
  // Serialize this intake's writers; a crash leaves a visible lock, never an automatic retry/delete.
  const lock = `${target}.lock`;
  await fs.mkdir(lock, { mode: 0o700 }).catch((error) => {
    if (error.code === 'EEXIST') throw new Error('intake write is locked; inspect the owning process before recovery');
    throw error;
  });
  let temporary;
  try {
    const result = await plan();
    if (!result.changed) return { ...result, applied: false, target };
    const body = `${JSON.stringify(result.record, null, 2)}\n`;
    if (Buffer.byteLength(body) > MAX_BYTES) throw new Error('intake exceeds 1 MiB');
    temporary = `${target}.tmp-${crypto.randomUUID()}`;
    await fs.writeFile(temporary, body, { flag: 'wx', mode: initial.record.distribution === 'universal' ? 0o644 : 0o600 });
    await fs.rename(temporary, target);
    temporary = null;
    const readback = await readRecord(target);
    if (readback.digest !== result.record.digest) throw new Error('intake readback mismatch; do not claim successful persistence');
    return { ...result, applied: true, target };
  } finally {
    if (temporary) await fs.rm(temporary, { force: true });
    await fs.rmdir(lock);
  }
}
