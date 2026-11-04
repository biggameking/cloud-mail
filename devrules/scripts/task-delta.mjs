#!/usr/bin/env node
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const options = { command: argv[0] || 'status', repo: process.cwd(), json: false, replace: false, apply: false };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--id') options.id = argv[++index];
    else if (token === '--task') {
      options.task = argv[++index];
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/.test(options.task || '')) throw new Error('--task requires a safe task identity');
    }
    else if (token === '--replace') options.replace = true;
    else if (token === '--apply') options.apply = true;
    else if (token === '--json') options.json = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
}

function nulList(value) {
  return value.split('\0').filter(Boolean);
}

function gitNulList(repo, args) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', repo, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    const values = [];
    let remainder = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const records = `${remainder}${chunk}`.split('\0');
      remainder = records.pop() || '';
      values.push(...records.filter(Boolean));
    });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `git ${args[0]} failed${signal ? ` (${signal})` : ` with exit code ${code}`}`));
        return;
      }
      if (remainder) values.push(remainder);
      resolve(values);
    });
  });
}

async function changedPaths(repo, baseSha) {
  const [tracked, untracked] = await Promise.all([
    gitNulList(repo, ['diff', '--name-only', '-z', baseSha, '--']),
    gitNulList(repo, ['ls-files', '--others', '--exclude-standard', '-z', '--']),
  ]);
  return [...new Set([...tracked, ...untracked])].sort();
}

function parseTreeObjects(value) {
  const objects = new Map();
  for (const record of nulList(value)) {
    const tab = record.indexOf('\t');
    if (tab < 0) continue;
    const [, , oid] = record.slice(0, tab).split(/\s+/);
    if (oid) objects.set(record.slice(tab + 1), oid);
  }
  return objects;
}

function parseIndexObjects(value) {
  const objects = new Map();
  for (const record of nulList(value)) {
    const tab = record.indexOf('\t');
    if (tab < 0) continue;
    const [, oid, stage] = record.slice(0, tab).split(/\s+/);
    if (oid && stage === '0') objects.set(record.slice(tab + 1), oid);
  }
  return objects;
}

function repositoryObjectMaps(repo, paths) {
  const head = new Map();
  const index = new Map();
  for (let offset = 0; offset < paths.length; offset += 256) {
    const chunk = paths.slice(offset, offset + 256);
    for (const [relative, oid] of parseTreeObjects(execFileSync('git', [
      '-C', repo, 'ls-tree', '-rz', 'HEAD', '--', ...chunk,
    ], { encoding: 'utf8' }))) head.set(relative, oid);
    for (const [relative, oid] of parseIndexObjects(execFileSync('git', [
      '-C', repo, 'ls-files', '--stage', '-z', '--', ...chunk,
    ], { encoding: 'utf8' }))) index.set(relative, oid);
  }
  return { head, index };
}

async function worktreeIdentityMap(repo, paths) {
  const identities = new Map();
  const files = [];
  for (const relative of paths) {
    const target = path.join(repo, relative);
    try {
      const stat = await fs.lstat(target);
      if (stat.isDirectory()) identities.set(relative, 'directory');
      else if (stat.isSymbolicLink()) identities.set(relative, `symlink:${await fs.readlink(target)}`);
      else if (stat.isFile()) files.push({ relative, target });
      else identities.set(relative, `other:${stat.mode}`);
    } catch {
      identities.set(relative, 'absent');
    }
  }
  for (let offset = 0; offset < files.length; offset += 256) {
    const chunk = files.slice(offset, offset + 256);
    const hashes = execFileSync('git', [
      '-C', repo, 'hash-object', '--no-filters', '--', ...chunk.map(({ target }) => target),
    ], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    if (hashes.length !== chunk.length) throw new Error('git hash-object returned an incomplete worktree identity batch');
    chunk.forEach(({ relative }, index) => identities.set(relative, `blob:${hashes[index]}`));
  }
  return identities;
}

async function worktreeSnapshot(repo, baseSha, retainedPaths = []) {
  const observedPaths = await changedPaths(repo, baseSha);
  const paths = [...new Set([...observedPaths, ...retainedPaths])].sort();
  const objects = repositoryObjectMaps(repo, paths);
  const worktree = await worktreeIdentityMap(repo, paths);
  const entries = paths.map((relative) => ({
    path: relative,
    headOid: objects.head.get(relative) || 'absent',
    indexOid: objects.index.get(relative) || 'absent',
    worktreeIdentity: worktree.get(relative) || 'absent',
  }));
  const fingerprint = `sha256:${crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex')}`;
  return { fingerprint, observedPaths, entries };
}

function entryMap(snapshot) {
  return new Map((snapshot?.entries || []).map((entry) => [entry.path, entry]));
}

function classifyOwnership(starting, current) {
  if (!starting?.entries) {
    return {
      status: 'legacy-unscoped',
      taskChangedPaths: [...current.observedPaths],
      startingDirtyPaths: [],
      preexistingUnchangedPaths: [],
      preexistingChangedPaths: [],
      newTaskPaths: [...current.observedPaths],
      limitation: 'The baseline predates dirty-worktree snapshots, so pre-existing changes cannot be distinguished.',
    };
  }
  const before = entryMap(starting);
  const after = entryMap(current);
  const union = [...new Set([...before.keys(), ...current.observedPaths])].sort();
  const taskChangedPaths = union.filter((relative) => JSON.stringify(before.get(relative) || null) !== JSON.stringify(after.get(relative) || null));
  const startingDirtyPaths = [...starting.observedPaths];
  const startingDirty = new Set(startingDirtyPaths);
  return {
    status: 'scoped',
    taskChangedPaths,
    startingDirtyPaths,
    preexistingUnchangedPaths: startingDirtyPaths.filter((relative) => !taskChangedPaths.includes(relative)),
    preexistingChangedPaths: taskChangedPaths.filter((relative) => startingDirty.has(relative)),
    newTaskPaths: taskChangedPaths.filter((relative) => !startingDirty.has(relative)),
    currentDeltaPaths: [...current.observedPaths],
  };
}

async function statePath(repo, task) {
  const gitDir = git(repo, ['rev-parse', '--path-format=absolute', '--git-dir']);
  return task ? path.join(gitDir, 'devrules', 'task-baselines', `${task}.json`)
    : path.join(gitDir, 'devrules', 'task-baseline.json');
}

async function readState(target) {
  try {
    return JSON.parse(await fs.readFile(target, 'utf8'));
  } catch {
    return null;
  }
}

function runJson(script, args) {
  const result = spawnSync(process.execPath, [path.join(scriptDir, script), ...args, '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${script} failed: ${result.error.message}`);
  if (result.status !== 0) throw new Error(result.stderr.trim() || `${script} failed with exit code ${result.status}`);
  return { status: result.status, value: JSON.parse(result.stdout) };
}

const options = parseArgs(process.argv.slice(2));
const repo = path.resolve(git(options.repo, ['rev-parse', '--show-toplevel']));
const target = await statePath(repo, options.task);
const state = await readState(target);

if (options.command === 'start') {
  if (state && !options.replace) throw new Error(`task baseline already exists at ${target}; use --replace for a new task`);
  const baseSha = git(repo, ['rev-parse', 'HEAD']);
  const next = {
    schemaVersion: 2,
    id: options.id || null,
    baseSha,
    startedAt: new Date().toISOString(),
    startingWorktree: await worktreeSnapshot(repo, baseSha),
  };
  if (options.apply) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  }
  const suffix = options.apply ? '' : ' (dry-run; rerun with --apply to record)';
  console.log(options.json
    ? JSON.stringify({ ...next, applied: options.apply }, null, 2)
    : `Task baseline: ${next.baseSha}${next.id ? ` (${next.id})` : ''}${suffix}`);
} else if (options.command === 'status' || options.command === 'audit') {
  if (!state?.baseSha) throw new Error('no task baseline; run task-delta.mjs start first');
  const currentWorktree = await worktreeSnapshot(repo, state.baseSha, state.startingWorktree?.observedPaths || []);
  const ownership = classifyOwnership(state.startingWorktree, currentWorktree);
  const verification = runJson('verification-plan.mjs', ['--repo', repo, '--base', state.baseSha]);
  const health = options.command === 'audit'
    ? runJson('code-health.mjs', ['audit', '--repo', repo, '--base', state.baseSha])
    : null;
  const report = {
    ...state,
    repo,
    ownership,
    currentWorktree,
    verification: verification.value,
    codeHealth: health?.value || null,
  };
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Task baseline: ${state.baseSha}${state.id ? ` (${state.id})` : ''}`);
    console.log(`Delta files: ${verification.value.files.length}; verification tier: ${verification.value.tier}`);
    console.log(`Task-owned paths: ${ownership.taskChangedPaths.length}; pre-existing unchanged paths: ${ownership.preexistingUnchangedPaths.length}`);
    if (health) console.log(`Code health: ${health.value.summary.status}; files: ${health.value.summary.files}`);
  }
  if (health && health.status !== 0) process.exitCode = health.status;
} else if (options.command === 'clear') {
  if (!options.apply) throw new Error('clear requires --apply');
  await fs.rm(target, { force: true });
  console.log('Task baseline cleared.');
} else {
  throw new Error('Usage: task-delta.mjs start|status|audit|clear --repo <dir> [--task <task-id>] [--id <label>] [--replace] [--apply] [--json]; start and clear write only with --apply');
}
