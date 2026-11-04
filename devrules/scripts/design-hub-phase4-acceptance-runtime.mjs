import { execFile as execFileCallback } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { snapshotPrivatePilotRepository, privatePilotRepositoryStatesEqual } from './design-hub-critique-private-pilot.mjs';
import { MANIFEST_PATH, fail, errorCode, inside } from './design-hub-phase4-acceptance-contract.mjs';

const execFile = promisify(execFileCallback);
const MAX_COMMAND_OUTPUT_BYTES = 32 * 1024 * 1024;
const COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_MANIFEST_BYTES = 4 * 1024 * 1024;

async function runProgram(program, args, cwd, { allowExit = [0] } = {}) {
  let stdout = Buffer.alloc(0);
  let stderr = Buffer.alloc(0);
  let exitCode = 0;
  try {
    const result = await execFile(program, args, {
      cwd,
      encoding: null,
      maxBuffer: MAX_COMMAND_OUTPUT_BYTES,
      timeout: COMMAND_TIMEOUT_MS,
      windowsHide: true,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    });
    stdout = Buffer.from(result.stdout || '');
    stderr = Buffer.from(result.stderr || '');
  } catch (error) {
    stdout = Buffer.from(error?.stdout || '');
    stderr = Buffer.from(error?.stderr || '');
    exitCode = Number.isInteger(error?.code) ? error.code : 1;
  }
  return {
    ok: allowExit.includes(exitCode),
    exitCode,
    stdout,
    stderr,
  };
}

async function gitText(repo, args) {
  const result = await runProgram('git', args, repo);
  if (!result.ok) fail('git-command-failed');
  return result.stdout.toString('utf8').trim();
}

async function gitBytes(repo, args) {
  const result = await runProgram('git', args, repo);
  if (!result.ok) fail('git-command-failed');
  return result.stdout;
}

async function noSymlinkChain(target, { allowLeafMissing = false } = {}) {
  const absolute = path.resolve(target);
  const parsed = path.parse(absolute);
  const parts = absolute.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  for (let index = 0; index < parts.length; index += 1) {
    current = path.join(current, parts[index]);
    const state = await fs.lstat(current).catch((error) => (
      error?.code === 'ENOENT' ? null : Promise.reject(error)
    ));
    if (!state) {
      if (allowLeafMissing && index === parts.length - 1) return;
      fail('path-unavailable');
    }
    if (state.isSymbolicLink()) fail('symlink-forbidden');
  }
}

async function loadManifest(repo, expectedBranch) {
  const target = path.join(repo, MANIFEST_PATH);
  const state = await fs.lstat(target).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (!state?.isFile()
    || state.isSymbolicLink()
    || state.size < 2
    || state.size > MAX_MANIFEST_BYTES) {
    fail('delivery-manifest-unsafe');
  }
  await noSymlinkChain(target);
  let value;
  try {
    value = JSON.parse(await fs.readFile(target, 'utf8'));
  } catch {
    fail('delivery-manifest-invalid');
  }
  if (value?.status !== 'local-validation-required'
    || value?.source?.baseRef !== 'main'
    || value?.source?.headRef !== expectedBranch
    || !Array.isArray(value?.scope?.changedPaths)) {
    fail('delivery-manifest-state');
  }
  return value;
}

async function changedPaths(repo, expectedMain, expectedHead) {
  const output = await gitBytes(repo, [
    'diff', '--name-only', '-z', `${expectedMain}...${expectedHead}`,
  ]);
  return output.toString('utf8').split('\0').filter(Boolean).sort();
}

async function assertRemoteIdentity(repo, branch, expectedMain, expectedHead) {
  const result = await runProgram('git', [
    'ls-remote', '--heads', 'origin', 'main', branch,
  ], repo);
  if (!result.ok) fail('remote-readback-failed');
  const refs = new Map(result.stdout.toString('utf8').trim().split('\n')
    .filter(Boolean)
    .map((line) => line.trim().split(/\s+/))
    .map(([sha, ref]) => [ref, sha]));
  if (refs.get('refs/heads/main') !== expectedMain
    || refs.get(`refs/heads/${branch}`) !== expectedHead) {
    fail('remote-identity-mismatch');
  }
  return true;
}

async function assertOutputPath(options, roots) {
  if (!path.isAbsolute(options.output)) fail('output-absolute-required');
  const target = path.resolve(options.output);
  if (path.extname(target).toLowerCase() !== '.json') fail('output-json-required');
  for (const root of roots) {
    if (inside(root, target)) fail('output-inside-repository');
  }
  await noSymlinkChain(path.dirname(target));
  await noSymlinkChain(target, { allowLeafMissing: true });
  const state = await fs.lstat(target).catch((error) => (
    error?.code === 'ENOENT' ? null : Promise.reject(error)
  ));
  if (state) fail('output-create-only');
  return target;
}

async function writeReceipt(target, receipt) {
  const content = `${JSON.stringify(receipt, null, 2)}\n`;
  const handle = await fs.open(target, 'wx', 0o600);
  try {
    await handle.writeFile(content, 'utf8');
  } finally {
    await handle.close();
  }
  if (await fs.readFile(target, 'utf8') !== content) fail('receipt-write-readback');
}

async function safePostSnapshot(before, expectedBranch = '') {
  try {
    const after = await snapshotPrivatePilotRepository(before.root, {
      expectedBranch,
      requireClean: false,
    });
    return {
      ok: privatePilotRepositoryStatesEqual(before, after),
      after,
      error: '',
    };
  } catch (error) {
    return { ok: false, after: null, error: errorCode(error, 'repository-post-snapshot-failed') };
  }
}

async function safeRemoteReadback(repo, branch, expectedMain, expectedHead) {
  try {
    await assertRemoteIdentity(repo, branch, expectedMain, expectedHead);
    return { ok: true, error: '' };
  } catch (error) {
    return { ok: false, error: errorCode(error, 'remote-post-readback-failed') };
  }
}

export {
  runProgram,
  gitText,
  gitBytes,
  noSymlinkChain,
  loadManifest,
  changedPaths,
  assertRemoteIdentity,
  assertOutputPath,
  writeReceipt,
  safePostSnapshot,
  safeRemoteReadback,
};
