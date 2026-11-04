import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists, writeTextIfChanged } from './fs-actions.mjs';
import { PROJECT_DIRECTORY_RUNTIME_ROOT, normalizeRel, readJson, resolveProjectDirectoryContract, unique, validateRelativePath } from './project-directory-layout.mjs';

const OBSERVATION_ROOT = `${PROJECT_DIRECTORY_RUNTIME_ROOT}/observations/directory-contracts`;
const CACHE_ROOT = `${PROJECT_DIRECTORY_RUNTIME_ROOT}/cache/executions`;
const HASH_SKIP_DIRS = new Set(['.git', 'node_modules', 'devrules/runtime']);

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

// A scoped root may name a child beneath a symlink. Check every existing
// ancestor; checking only the final file would silently read outside the root.
async function requireUnlinkedPath(root, rel) {
  let current = root;
  for (const segment of rel.split('/')) {
    current = path.join(current, segment);
    let stat;
    try { stat = await fs.lstat(current); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (stat.isSymbolicLink()) throw new Error('linked execution inputs or outputs cannot be reused');
  }
}

// Read one existing project-owned checkpoint without creating another state file.
// This limit bounds context work; an unavailable checkpoint never becomes a pass.
export async function readProjectExecutionJson(repoPath, input) {
  const repo = path.resolve(repoPath);
  const rel = validateRelativePath(input, 'execution state');
  await requireUnlinkedPath(repo, rel);
  const target = path.join(repo, rel);
  const initial = await fs.lstat(target);
  if (!initial.isFile() || initial.size > 65536) throw new Error('execution state must be a bounded regular JSON file');
  const handle = await fs.open(target, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.dev !== initial.dev || opened.ino !== initial.ino) throw new Error('execution state changed before reading');
    const bytes = Buffer.alloc(65537);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const settled = await handle.stat();
    await requireUnlinkedPath(repo, rel);
    const current = await fs.lstat(target);
    if (bytesRead !== initial.size || settled.size !== initial.size
      || settled.mtimeMs !== initial.mtimeMs || settled.ctimeMs !== initial.ctimeMs
      || current.dev !== opened.dev || current.ino !== opened.ino) throw new Error('execution state changed while reading');
    return JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
  } finally { await handle.close(); }
}

async function collectFiles(root, rel, result, maxFiles, strict = false) {
  const append = (entry) => {
    if (result.length >= maxFiles) throw new Error(`fingerprint file limit exceeded (${maxFiles}); no reusable fingerprint was produced`);
    result.push(entry);
  };
  const full = path.join(root, rel);
  let stat;
  try { stat = await fs.lstat(full); }
  catch (error) {
    if (strict && error.code !== 'ENOENT') throw error;
    append({ path: normalizeRel(rel), state: 'missing' }); return;
  }
  if (stat.isSymbolicLink()) {
    if (strict) throw new Error('linked execution inputs cannot be reused');
    append({ path: normalizeRel(rel), state: 'symlink', target: await fs.readlink(full).catch(() => '') });
    return;
  }
  if (stat.isFile()) {
    const content = await fs.readFile(full);
    append({ path: normalizeRel(rel), state: 'file', size: stat.size, hash: digest(content), ...(strict ? { mode: stat.mode } : {}) });
    return;
  }
  if (!stat.isDirectory()) {
    if (strict) throw new Error('unsupported execution input type');
    return;
  }
  const normalized = normalizeRel(rel);
  if (strict) {
    if (normalized.split('/').includes('.git') || normalized === PROJECT_DIRECTORY_RUNTIME_ROOT
      || normalized.startsWith(`${PROJECT_DIRECTORY_RUNTIME_ROOT}/`)) {
      throw new Error('scoped execution inputs must exclude Git and their own runtime state');
    }
    append({ path: normalized, state: 'directory', mode: stat.mode });
  } else if (HASH_SKIP_DIRS.has(normalized) || normalized.startsWith('devrules/runtime/')) return;
  const entries = await fs.readdir(full, { withFileTypes: true });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    await collectFiles(root, path.join(rel, entry.name), result, maxFiles, strict);
  }
}

export async function computeProjectExecutionFingerprint(repoPath, options = {}) {
  const maxFiles = Number(options.maxFiles ?? 20000);
  if (!Number.isSafeInteger(maxFiles) || maxFiles <= 0) throw new Error('maxFiles must be a positive safe integer');
  const repo = path.resolve(repoPath);
  const contract = options.contract || await resolveProjectDirectoryContract(repo, options);
  const common = [
    'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
    'pubspec.yaml', 'pubspec.lock', 'pyproject.toml', 'requirements.txt', 'uv.lock',
    'Cargo.toml', 'Cargo.lock', 'go.mod', 'go.sum', 'Package.swift', 'Podfile', 'Podfile.lock',
    'tsconfig.json', 'vite.config.ts', 'vite.config.js', 'next.config.js', 'next.config.mjs',
    'project.config.json', 'project.private.config.json', 'project.godot', 'export_presets.cfg',
    'settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts',
    'gradle.properties', 'metro.config.js', 'babel.config.js', 'app.json',
  ];
  const ownedInputs = ['source', 'tests', 'config', 'tooling', 'generated', 'assets']
    .flatMap((category) => Object.values(contract.roots[category] || {}).flat())
    .filter((item) => typeof item === 'string');
  const inputs = unique(options.inputs?.length ? options.inputs : [...ownedInputs, ...common]);
  const files = [];
  for (const input of inputs) {
    const rel = validateRelativePath(input, 'fingerprint input');
    if (options.strictInputs === true) await requireUnlinkedPath(repo, rel);
    await collectFiles(repo, rel, files, maxFiles, options.strictInputs === true);
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const environment = {};
  for (const name of options.environmentNames || []) environment[name] = String(options.environment?.[name] ?? process.env[name] ?? '');
  const payload = {
    schemaVersion: 1,
    ...(options.strictInputs === true ? { inputScan: 'complete-explicit' } : {}),
    profile: contract.profile,
    catalogVersion: contract.catalogVersion,
    selection: String(options.selection || 'default'),
    toolchain: String(options.toolchain || ''),
    command: String(options.command || ''),
    environment,
    files,
  };
  return { ...payload, fingerprint: `sha256:${digest(stableJson(payload))}` };
}

function cacheKeyPath(repo, key) {
  const safe = String(key || 'default').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 120) || 'default';
  return path.join(repo, CACHE_ROOT, `${safe}.json`);
}

export async function checkProjectExecutionCache(repoPath, key, fingerprint, outputs = []) {
  const repo = path.resolve(repoPath);
  const record = await readJson(cacheKeyPath(repo, key));
  if (record && (record.schemaVersion !== 1 || !Array.isArray(record.outputs)
    || record.outputs.some((output) => typeof output !== 'string'))) {
    return { schemaVersion: 1, key, hit: false, reason: 'invalid-record', record, outputs: [] };
  }
  const outputState = [];
  for (const output of new Set([...(record?.outputs || []), ...outputs])) {
    outputState.push({ path: output, present: await pathExists(path.join(repo, validateRelativePath(output, 'output'))) });
  }
  const hit = Boolean(record?.success === true && record.fingerprint === fingerprint && outputState.every((item) => item.present));
  return { schemaVersion: 1, key, hit, reason: hit ? 'exact-successful-fingerprint-and-outputs' : !record ? 'missing-record' : record.fingerprint !== fingerprint ? 'fingerprint-changed' : 'missing-output-or-unsuccessful-record', record, outputs: outputState };
}

export async function recordProjectExecutionCache(repoPath, key, receipt, apply = false, actions = []) {
  if (receipt.success !== true) throw new Error('only successful executions may be recorded for reuse');
  if (!/^sha256:[a-f0-9]{64}$/.test(String(receipt.fingerprint || ''))) throw new Error('cache receipt requires a sha256 fingerprint');
  const repo = path.resolve(repoPath);
  const outputs = [];
  for (const output of receipt.outputs || []) {
    const rel = validateRelativePath(output, 'cache output');
    if (!(await pathExists(path.join(repo, rel)))) throw new Error(`cache output does not exist: ${rel}`);
    outputs.push(rel);
  }
  const record = { schemaVersion: 1, key, fingerprint: receipt.fingerprint, success: true, outputs, command: String(receipt.command || ''), recordedAt: new Date().toISOString() };
  await writeTextIfChanged(cacheKeyPath(repo, key), `${JSON.stringify(record, null, 2)}\n`, apply, actions, 'record reusable successful execution evidence');
  return { record, actions };
}

// Native tool observations use the same project-local cache, but never inherit
// caller-authored v1 success. A missing or changed output invalidates reuse.
async function observedOutputs(repo, outputs) {
  const result = [];
  for (const output of outputs) {
    const rel = validateRelativePath(output, 'observed output');
    await requireUnlinkedPath(repo, rel);
    const file = path.join(repo, rel);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`observed output is not a regular file: ${rel}`);
    result.push({ path: rel, hash: digest(await fs.readFile(file)) });
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}

export async function checkObservedProjectExecutionCache(repoPath, key, fingerprint, command, outputs = []) {
  const repo = path.resolve(repoPath);
  const record = await readJson(cacheKeyPath(repo, key));
  if (record?.schemaVersion !== 2 || record.origin !== 'native-tool-result'
    || record.success !== true || record.exitCode !== 0 || record.fingerprint !== fingerprint
    || record.command !== command || !Array.isArray(record.outputs)) return { hit: false, reason: 'no-matching-observed-success' };
  const required = [...new Set(outputs.map((output) => validateRelativePath(output, 'observed output')))];
  if (required.some((output) => !record.outputs.some((item) => item.path === output))) {
    return { hit: false, reason: 'required-output-not-observed' };
  }
  try {
    const current = await observedOutputs(repo, record.outputs.map((item) => item.path));
    if (current.length === record.outputs.length && current.every((item, index) =>
      item.path === record.outputs[index]?.path && item.hash === record.outputs[index]?.hash)) {
      return { hit: true, reason: 'settled-native-success-and-unchanged-inputs-and-outputs', record };
    }
  } catch { /* A missing or unsafe output is a miss, not reusable success. */ }
  return { hit: false, reason: 'output-changed-or-missing' };
}

// A new launch retires the previous success before the child can fail or be
// interrupted. Reuse and phase deferral never write; each key still has one file.
export async function invalidateObservedProjectExecutionCache(repoPath, key, command, apply = false, actions = []) {
  const repo = path.resolve(repoPath);
  const target = cacheKeyPath(repo, key);
  const record = await readJson(target);
  if (record?.schemaVersion !== 2 || record.origin !== 'native-tool-result'
    || record.command !== command || record.success !== true) return { invalidated: false, actions };
  await writeTextIfChanged(target, `${JSON.stringify({ ...record, success: false,
    exitCode: null, invalidatedBy: 'new-execution' }, null, 2)}\n`, apply, actions,
  'retire previous observed success before another execution');
  return { invalidated: apply === true, actions };
}

export async function recordObservedProjectExecutionCache(repoPath, key, observation, apply = false, actions = []) {
  if (observation?.exitCode !== 0 || observation?.settled !== true
    || !/^sha256:[a-f0-9]{64}$/u.test(String(observation.fingerprint || ''))
    || !observation.command || !observation.toolUseId) throw new Error('a settled native success is required');
  const repo = path.resolve(repoPath);
  const outputs = await observedOutputs(repo, observation.outputs || []);
  const record = { schemaVersion: 2, origin: 'native-tool-result', key,
    fingerprint: observation.fingerprint, command: observation.command,
    exitCode: 0, success: true, toolUseId: observation.toolUseId,
    outputs, observedAt: new Date().toISOString() };
  await writeTextIfChanged(cacheKeyPath(repo, key), `${JSON.stringify(record, null, 2)}\n`, apply, actions,
    'record native-observed reusable execution');
  return { record, actions };
}

export function evaluateDirectoryContractPromotion(observations, options = {}) {
  const minimumRepos = Number(options.minimumRepos || 3);
  const minimumStacks = Number(options.minimumStacks || 2);
  const groups = new Map();
  for (const observation of observations || []) {
    const key = [observation.profile, observation.category, normalizeRel(observation.proposedPath)].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(observation);
  }
  const candidates = [];
  for (const [key, items] of groups) {
    const repos = new Set(items.map((item) => item.repoId).filter(Boolean));
    const stacks = new Set(items.map((item) => item.stack).filter(Boolean));
    const hasCounterexamples = items.some((item) => Array.isArray(item.counterexamples) && item.counterexamples.length > 0);
    const hasMigration = items.every((item) => item.migration && item.rollback);
    const eligible = repos.size >= minimumRepos && stacks.size >= minimumStacks && hasCounterexamples && hasMigration;
    candidates.push({ key, eligible, repoCount: repos.size, stackCount: stacks.size, observationCount: items.length, hasCounterexamples, hasMigration, reasons: [repos.size < minimumRepos && `requires ${minimumRepos} independent repositories`, stacks.size < minimumStacks && `requires ${minimumStacks} stack contexts`, !hasCounterexamples && 'counterexample analysis required', !hasMigration && 'migration and rollback evidence required'].filter(Boolean) });
  }
  return { schemaVersion: 1, authority: 'candidate-only-human-approved-versioned-promotion', catalogMutation: false, candidates };
}

export async function recordDirectoryContractObservation(repoPath, observation, apply = false, actions = []) {
  const required = ['profile', 'category', 'proposedPath', 'repoId', 'stack', 'reason', 'migration', 'rollback'];
  for (const field of required) if (!observation?.[field]) throw new Error(`directory contract observation requires ${field}`);
  const normalized = { ...observation, proposedPath: validateRelativePath(observation.proposedPath, 'proposedPath') };
  const id = digest(stableJson(normalized)).slice(0, 20);
  const target = path.join(path.resolve(repoPath), OBSERVATION_ROOT, `${id}.json`);
  await writeTextIfChanged(target, `${JSON.stringify({ schemaVersion: 1, id, ...normalized }, null, 2)}\n`, apply, actions, 'record project-local directory contract observation candidate');
  return { id, path: normalizeRel(path.relative(path.resolve(repoPath), target)), actions, catalogMutation: false };
}

export async function planDirectoryRuntimeGc(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const runtime = path.join(repo, PROJECT_DIRECTORY_RUNTIME_ROOT);
  const maxAgeDays = Number(options.maxAgeDays || 30);
  const cutoff = Date.now() - maxAgeDays * 86400000;
  const candidates = [];
  async function walk(current) {
    let entries = [];
    try { entries = await fs.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name !== '.gitignore') {
        const stat = await fs.stat(full);
        if (stat.mtimeMs < cutoff) candidates.push({ path: normalizeRel(path.relative(repo, full)), ageDays: Math.floor((Date.now() - stat.mtimeMs) / 86400000), action: 'candidate-only' });
      }
    }
  }
  await walk(runtime);
  return { schemaVersion: 1, mode: 'dry-run-only', runtimeRoot: PROJECT_DIRECTORY_RUNTIME_ROOT, maxAgeDays, candidates };
}
