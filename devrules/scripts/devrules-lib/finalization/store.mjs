import fs from 'node:fs/promises';
import path from 'node:path';

import { runGit } from '../git-repository.mjs';
import { assertNoKnownSecrets } from '../retrospective-privacy.mjs';
import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import { finalizationDigest } from './contract.mjs';

function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}
async function ensurePrivateDirectory(directory) {
  const absolute = path.resolve(directory);
  let cursor = absolute;
  while (cursor !== path.dirname(cursor)) {
    const stat = await lstatOrNull(cursor);
    if (stat?.isSymbolicLink()) throw new Error(`finalization state path traverses a symlink: ${cursor}`);
    if (cursor === absolute && stat && !stat.isDirectory()) throw new Error('finalization state root is not a directory');
    cursor = path.dirname(cursor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const final = await fs.lstat(absolute);
  if (final.isSymbolicLink() || !final.isDirectory()) throw new Error('finalization state root is unsafe');
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

export async function finalizationStorePaths(repo, transactionId = '') {
  if (transactionId && !/^finalize-[a-f0-9]{24}$/.test(transactionId)) throw new Error('invalid finalization transaction id');
  const common = await runGit(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const root = path.join(path.resolve(common.stdout), 'devrules', 'finalization');
  return {
    root,
    lock: path.join(root, '.finalization.lock'),
    record: transactionId ? path.join(root, `${transactionId}.json`) : '',
  };
}

function semanticRecord(record) {
  const value = structuredClone(record);
  delete value.integrityDigest;
  return value;
}

export function sealFinalizationRecord(record) {
  const value = semanticRecord(record);
  value.schemaVersion = 1;
  value.recordType = 'devrules-finalization-transaction';
  value.integrityDigest = finalizationDigest(value);
  return value;
}

export function validateFinalizationRecord(record) {
  const issues = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) return ['transaction record must be an object'];
  if (record.schemaVersion !== 1 || record.recordType !== 'devrules-finalization-transaction') issues.push('transaction identity is invalid');
  if (!/^finalize-[a-f0-9]{24}$/.test(record.transactionId || '')) issues.push('transactionId is invalid');
  if (!['active', 'interrupted', 'committed', 'pushed', 'tagged', 'published-awaiting-convergence', 'complete'].includes(record.status)) {
    issues.push('transaction status is invalid');
  }
  if (!/^sha256:[a-f0-9]{64}$/.test(record.planDigest || '')) issues.push('planDigest is invalid');
  if (!Array.isArray(record.featureOrder) || !record.features || !record.publication) issues.push('transaction sections are missing');
  const expected = finalizationDigest(semanticRecord(record));
  if (record.integrityDigest !== expected) issues.push('transaction integrity digest mismatch');
  return issues;
}

export async function readFinalizationRecord(repo, transactionId) {
  const paths = await finalizationStorePaths(repo, transactionId);
  const stat = await lstatOrNull(paths.record);
  if (!stat) return null;
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('finalization transaction entry is unsafe');
  const record = JSON.parse(await fs.readFile(paths.record, 'utf8'));
  const issues = validateFinalizationRecord(record);
  if (issues.length) throw new Error(`invalid finalization transaction: ${issues.join(', ')}`);
  return record;
}

export async function writeFinalizationRecord(repo, record) {
  const paths = await finalizationStorePaths(repo, record.transactionId);
  await ensurePrivateDirectory(paths.root);
  const current = await lstatOrNull(paths.record);
  if (current?.isSymbolicLink() || (current && !current.isFile())) throw new Error('finalization transaction entry is unsafe');
  const sealed = sealFinalizationRecord(record);
  const secretIssues = assertNoKnownSecrets(JSON.stringify(sealed));
  if (secretIssues.length) throw new Error(`finalization transaction privacy gate rejected metadata: ${secretIssues.join(', ')}`);
  await atomicWriteFile(paths.record, `${JSON.stringify(sealed, null, 2)}\n`, { mode: 0o600 });
  return sealed;
}

export async function withFinalizationLock(repo, callback, options = {}) {
  const paths = await finalizationStorePaths(repo);
  await ensurePrivateDirectory(paths.root);
  return withFileLock(paths.lock, callback, options);
}
