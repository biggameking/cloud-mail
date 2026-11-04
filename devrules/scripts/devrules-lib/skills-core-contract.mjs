import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeRel } from './fs-actions.mjs';
import {
  collectSkillsInventory,
  defaultSkillRoots,
  isSyncConflictArtifact,
} from './skills-inventory.mjs';
import { atomicWriteFile } from './safe-files.mjs';

export const CORE_SKILLS_LIBRARY_ID = 'devrules-core-skills';
export const CORE_SKILLS_ROOT = 'core-skills';
export const CORE_SKILLS_LIBRARY_ROOT = path.posix.join(CORE_SKILLS_ROOT, 'library');

const SKIPPED_DIRECTORIES = new Set([
  '.devrules',
  '.devrules-backups',
  '.git',
  '.hg',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  '.svn',
  '.system',
  '__pycache__',
  'backups',
  'cache',
  'node_modules',
]);
const SKIPPED_FILES = new Set(['.DS_Store', 'Thumbs.db']);
const SENSITIVE_BASENAMES = new Set([
  '.env',
  '.netrc',
  '.npmrc',
  '.pypirc',
  'credentials.json',
  'id_ed25519',
  'id_rsa',
  'secrets.json',
]);
const SENSITIVE_EXTENSIONS = new Set(['.key', '.mobileprovision', '.p12', '.pfx', '.pem']);
const SKILL_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function uniqueSorted(values) {
  return [...new Set(values)].sort(compareText);
}

function digestBuffer(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function assertSafeRelative(value, label = 'path') {
  const normalized = String(value || '').replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error(`${label} must be a non-empty relative path`);
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`${label} contains an unsafe segment: ${value}`);
  }
  return segments.join('/');
}

function containedPath(root, relativePath) {
  const safe = assertSafeRelative(relativePath);
  const target = path.resolve(root, ...safe.split('/'));
  const relative = path.relative(path.resolve(root), target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`path escapes the core skills mirror: ${relativePath}`);
  }
  return target;
}

function treeDigest(files) {
  const hash = crypto.createHash('sha256');
  for (const file of [...files].sort((left, right) => compareText(left.path, right.path))) {
    hash.update(`file\0${file.path}\0${file.size}\0${file.digest}\0`);
  }
  return `sha256:${hash.digest('hex')}`;
}

function publicFile(file) {
  return { path: file.path, digest: file.digest, size: file.size };
}

export function publicCoreSkillSnapshot(tree) {
  return {
    id: tree.id,
    digest: tree.digest,
    skillMdDigest: tree.files.find((file) => file.path === 'SKILL.md')?.digest || '',
    fileCount: tree.files.length,
    byteCount: tree.files.reduce((total, file) => total + file.size, 0),
    files: tree.files.map(publicFile),
  };
}

export function coreSkillsPaths(repo) {
  const root = path.join(path.resolve(repo), CORE_SKILLS_ROOT);
  return {
    repo: path.resolve(repo),
    root,
    manifest: path.join(root, 'manifest.json'),
    snapshot: path.join(root, 'snapshot.json'),
    library: path.join(root, 'library'),
  };
}

export async function readCoreSkillsManifest(repo) {
  const paths = coreSkillsPaths(repo);
  let value;
  try {
    value = JSON.parse(await fs.readFile(paths.manifest, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read core skills manifest ${paths.manifest}: ${error.message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('core skills manifest must be an object');
  if (value.schemaVersion !== 1) throw new Error('core skills manifest schemaVersion must be 1');
  if (value.libraryId !== CORE_SKILLS_LIBRARY_ID) throw new Error(`core skills manifest libraryId must be ${CORE_SKILLS_LIBRARY_ID}`);
  if (value.mirrorOnly !== true) throw new Error('core skills manifest must declare mirrorOnly: true');
  if (value.updateCadence !== 'weekly') throw new Error('core skills manifest updateCadence must be weekly');
  if (!Array.isArray(value.skills) || !value.skills.length) throw new Error('core skills manifest skills must be a non-empty array');
  const seen = new Set();
  const skills = value.skills.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`core skills manifest entry ${index} must be an object`);
    const id = String(entry.id || '').trim();
    if (!SKILL_ID_PATTERN.test(id)) throw new Error(`invalid core skill id: ${id || '<empty>'}`);
    if (seen.has(id)) throw new Error(`duplicate core skill id: ${id}`);
    seen.add(id);
    const addedAt = String(entry.addedAt || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(addedAt)) throw new Error(`core skill ${id} requires addedAt in YYYY-MM-DD form`);
    return { id, addedAt, ...(entry.note ? { note: String(entry.note) } : {}) };
  });
  return { ...value, skills, path: paths.manifest };
}

function validateSnapshotEntry(entry, seenIds) {
  const id = String(entry?.id || '');
  if (!SKILL_ID_PATTERN.test(id)) throw new Error(`invalid core skills snapshot id: ${id || '<empty>'}`);
  if (seenIds.has(id)) throw new Error(`duplicate core skills snapshot id: ${id}`);
  seenIds.add(id);
  if (!DIGEST_PATTERN.test(String(entry.digest || ''))) throw new Error(`invalid core skills snapshot digest for ${id}`);
  if (!DIGEST_PATTERN.test(String(entry.skillMdDigest || ''))) throw new Error(`invalid SKILL.md digest for ${id}`);
  if (!Number.isInteger(entry.fileCount) || entry.fileCount < 1) throw new Error(`invalid fileCount for ${id}`);
  if (!Number.isInteger(entry.byteCount) || entry.byteCount < 0) throw new Error(`invalid byteCount for ${id}`);
  if (!Array.isArray(entry.files) || entry.files.length !== entry.fileCount) throw new Error(`snapshot file list does not match fileCount for ${id}`);
  const seenPaths = new Set();
  let byteCount = 0;
  const files = entry.files.map((file) => {
    const filePath = assertSafeRelative(file?.path, `snapshot path for ${id}`);
    if (seenPaths.has(filePath)) throw new Error(`duplicate snapshot path for ${id}: ${filePath}`);
    seenPaths.add(filePath);
    if (!DIGEST_PATTERN.test(String(file.digest || ''))) throw new Error(`invalid file digest for ${id}: ${filePath}`);
    if (!Number.isInteger(file.size) || file.size < 0) throw new Error(`invalid file size for ${id}: ${filePath}`);
    byteCount += file.size;
    return { path: filePath, digest: file.digest, size: file.size };
  }).sort((left, right) => compareText(left.path, right.path));
  if (byteCount !== entry.byteCount) throw new Error(`snapshot byteCount does not match files for ${id}`);
  if (!seenPaths.has('SKILL.md')) throw new Error(`snapshot for ${id} does not include SKILL.md`);
  if (treeDigest(files) !== entry.digest) throw new Error(`snapshot closure digest does not match files for ${id}`);
  const skillMdDigest = files.find((file) => file.path === 'SKILL.md')?.digest;
  if (skillMdDigest !== entry.skillMdDigest) throw new Error(`snapshot SKILL.md digest does not match files for ${id}`);
  return { ...entry, id, files };
}

export async function readCoreSkillsSnapshot(repo) {
  const paths = coreSkillsPaths(repo);
  let value;
  try {
    value = JSON.parse(await fs.readFile(paths.snapshot, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { schemaVersion: 1, libraryId: CORE_SKILLS_LIBRARY_ID, skills: [], path: paths.snapshot, exists: false };
    }
    throw new Error(`Cannot read core skills snapshot ${paths.snapshot}: ${error.message}`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('core skills snapshot must be an object');
  if (value.schemaVersion !== 1 || value.libraryId !== CORE_SKILLS_LIBRARY_ID || !Array.isArray(value.skills)) {
    throw new Error('core skills snapshot has an invalid schema or library identity');
  }
  const seenIds = new Set();
  const skills = value.skills
    .map((entry) => validateSnapshotEntry(entry, seenIds))
    .sort((left, right) => compareText(left.id, right.id));
  return { ...value, skills, path: paths.snapshot, exists: true };
}

function skipReason(name, directory) {
  if (directory && SKIPPED_DIRECTORIES.has(name)) return 'generated-directory';
  if (!directory && (SKIPPED_FILES.has(name) || /\.(?:pyc|pyo)$/i.test(name))) return 'generated-file';
  if (!directory && isSyncConflictArtifact(name)) return 'sync-conflict-artifact';
  return '';
}

function sensitivePath(relativePath) {
  const basename = path.posix.basename(relativePath);
  const lower = basename.toLowerCase();
  if (SENSITIVE_BASENAMES.has(lower)) return true;
  if (/^\.env\.(?!example$|sample$|template$)/i.test(basename)) return true;
  return SENSITIVE_EXTENSIONS.has(path.posix.extname(lower));
}

export async function readCanonicalSkillTree(id, sourceRoot) {
  const files = [];
  const excluded = [];
  const issues = [];
  const root = await fs.realpath(sourceRoot);

  async function walk(directory, relativeDirectory = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory
        ? `${relativeDirectory}/${entry.name}`
        : entry.name;
      const reason = skipReason(entry.name, entry.isDirectory());
      if (reason) {
        excluded.push({ path: relativePath, reason });
        continue;
      }
      const absolute = path.join(directory, entry.name);
      const stat = await fs.lstat(absolute);
      if (stat.isSymbolicLink()) {
        issues.push({ kind: 'symlink', path: relativePath, message: 'core skill mirrors reject symbolic links' });
        continue;
      }
      if (stat.isDirectory()) {
        await walk(absolute, relativePath);
        continue;
      }
      if (!stat.isFile()) {
        issues.push({ kind: 'special-file', path: relativePath, message: 'core skill mirrors accept only regular files and directories' });
        continue;
      }
      if (sensitivePath(relativePath)) {
        issues.push({ kind: 'sensitive-path', path: relativePath, message: 'possible credential material is never mirrored' });
        continue;
      }
      const buffer = await fs.readFile(absolute);
      files.push({ path: relativePath, digest: digestBuffer(buffer), size: buffer.length, buffer });
    }
  }

  await walk(root);
  files.sort((left, right) => compareText(left.path, right.path));
  if (!files.some((file) => file.path === 'SKILL.md')) {
    issues.push({ kind: 'skill-definition-missing', path: 'SKILL.md', message: 'canonical mirror requires SKILL.md' });
  }
  return {
    id,
    sourceRoot: normalizeRel(root),
    digest: treeDigest(files),
    files,
    excluded,
    issues,
  };
}

function acceptableDefinitionIssues(definition) {
  return (definition.issues || []).filter((issue) => !/sync conflict artifact\(s\)/i.test(issue));
}

async function candidateTrees(definitions) {
  const byRealPath = new Map();
  for (const definition of definitions) {
    if (!byRealPath.has(definition.realPath)) byRealPath.set(definition.realPath, definition);
  }
  return Promise.all([...byRealPath.values()].map(async (definition) => {
    const definitionIssues = acceptableDefinitionIssues(definition);
    let tree;
    try {
      tree = await readCanonicalSkillTree(definition.skillId, definition.realPath);
    } catch (error) {
      tree = { id: definition.skillId, sourceRoot: definition.realPath, digest: '', files: [], excluded: [], issues: [{ kind: 'source-read', path: '', message: error.message }] };
    }
    return {
      definition,
      tree,
      issues: [
        ...definitionIssues.map((message) => ({ kind: 'invalid-skill-definition', path: 'SKILL.md', message })),
        ...tree.issues,
      ],
    };
  }));
}

function chooseCandidate(id, candidates) {
  const healthy = candidates.filter((candidate) => candidate.issues.length === 0);
  if (!healthy.length) {
    return {
      id,
      state: candidates.length ? 'blocked' : 'missing',
      reason: candidates.length ? 'every discovered source is unsafe to mirror' : 'skill was not found in any device-default source root',
      candidates,
    };
  }
  const authoritative = healthy.filter((candidate) => candidate.definition.authority);
  const pool = authoritative.length ? authoritative : healthy;
  const digests = uniqueSorted(pool.map((candidate) => candidate.tree.digest));
  if (digests.length !== 1) {
    return {
      id,
      state: 'ambiguous',
      reason: `multiple ${authoritative.length ? 'authoritative ' : ''}sources have different canonical content`,
      candidates: pool,
    };
  }
  const selected = [...pool].sort((left, right) => (
    left.definition.priority - right.definition.priority
    || compareText(left.definition.discoveryPath, right.definition.discoveryPath)
  ))[0];
  const shadowDigests = uniqueSorted(healthy
    .filter((candidate) => candidate !== selected)
    .map((candidate) => candidate.tree.digest));
  return {
    id,
    state: 'ready',
    selected,
    candidateCount: healthy.length,
    shadowDivergence: shadowDigests.some((digest) => digest !== selected.tree.digest),
  };
}

export async function discoverCoreSkillSources(manifest, options = {}) {
  const roots = options.roots || defaultSkillRoots(options);
  const inventory = await collectSkillsInventory({ ...options, roots });
  const byId = new Map();
  for (const definition of inventory.definitions) {
    if (!byId.has(definition.skillId)) byId.set(definition.skillId, []);
    byId.get(definition.skillId).push(definition);
  }
  const results = [];
  for (const declaration of manifest.skills) {
    const definitions = byId.get(declaration.id) || [];
    results.push(chooseCandidate(declaration.id, await candidateTrees(definitions)));
  }
  return { roots: inventory.roots, results };
}

async function readMirrorFiles(root) {
  const files = [];
  const issues = [];
  let rootStat;
  try {
    rootStat = await fs.lstat(root);
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, files, issues };
    throw error;
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    return { exists: true, files, issues: [{ kind: 'invalid-mirror-root', path: '', message: 'mirror root must be a plain directory' }] };
  }
  async function walk(directory, relativeDirectory = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => compareText(left.name, right.name));
    for (const entry of entries) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${entry.name}` : entry.name;
      const absolute = path.join(directory, entry.name);
      const stat = await fs.lstat(absolute);
      if (stat.isSymbolicLink()) {
        issues.push({ kind: 'mirror-symlink', path: relativePath, message: 'mirrors must not contain symbolic links' });
      } else if (stat.isDirectory()) {
        await walk(absolute, relativePath);
      } else if (stat.isFile()) {
        const buffer = await fs.readFile(absolute);
        files.push({ path: relativePath, digest: digestBuffer(buffer), size: buffer.length, buffer });
      } else {
        issues.push({ kind: 'mirror-special-file', path: relativePath, message: 'mirrors must contain only regular files' });
      }
    }
  }
  await walk(root);
  files.sort((left, right) => compareText(left.path, right.path));
  return { exists: true, files, issues };
}

const CORE_SKILLS_LIBRARY_STRUCTURAL_ENTRIES = new Set(['README.md']);

export async function inspectCoreSkillsLibraryRoot(repo, declaredIds) {
  const paths = coreSkillsPaths(repo);
  const allowed = new Set(declaredIds);
  const unexpected = [];
  let entries;
  try {
    entries = await fs.readdir(paths.library, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, unexpected };
    throw error;
  }
  for (const entry of entries) {
    if (!allowed.has(entry.name) && !CORE_SKILLS_LIBRARY_STRUCTURAL_ENTRIES.has(entry.name)) {
      unexpected.push(entry.name);
    }
  }
  unexpected.sort(compareText);
  return { exists: true, unexpected };
}

export async function inspectCoreSkillMirror(repo, id, snapshotEntry) {
  const paths = coreSkillsPaths(repo);
  const relativeRoot = path.posix.join(CORE_SKILLS_LIBRARY_ROOT, id);
  const root = containedPath(paths.repo, relativeRoot);
  const actual = await readMirrorFiles(root);
  const actualByPath = new Map(actual.files.map((file) => [file.path, file]));
  const expectedByPath = new Map((snapshotEntry?.files || []).map((file) => [file.path, file]));
  const changed = [];
  const missing = [];
  const extra = [];
  if (snapshotEntry) {
    for (const expected of snapshotEntry.files) {
      const file = actualByPath.get(expected.path);
      if (!file) missing.push(expected.path);
      else if (file.digest !== expected.digest || file.size !== expected.size) changed.push(expected.path);
    }
    for (const file of actual.files) {
      if (!expectedByPath.has(file.path)) extra.push(file.path);
    }
  } else if (actual.files.length) {
    extra.push(...actual.files.map((file) => file.path));
  }
  const unsafe = actual.issues.length > 0 || changed.length > 0 || extra.length > 0;
  let state = 'current';
  if (!snapshotEntry && !actual.exists) state = 'missing';
  else if (!snapshotEntry && actual.exists && actual.files.length === 0 && !actual.issues.length) state = 'missing';
  else if (!snapshotEntry) state = 'unmanaged';
  else if (unsafe) state = 'drifted';
  else if (missing.length) state = 'incomplete';
  return {
    id,
    root,
    relativeRoot,
    state,
    safeToWrite: !unsafe,
    exists: actual.exists,
    files: actual.files,
    changed,
    missing,
    extra,
    issues: actual.issues,
  };
}

async function removeEmptyDirectories(root) {
  async function visit(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => (
      error.code === 'ENOENT' ? [] : Promise.reject(error)
    ));
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) await visit(path.join(directory, entry.name));
    }
    if (directory !== root) await fs.rmdir(directory).catch((error) => {
      if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error;
    });
  }
  await visit(root);
}

export async function applyCoreSkillMirror(repo, sourceTree, previousSnapshot, mirrorInspection) {
  if (!mirrorInspection.safeToWrite) throw new Error(`core skill mirror has unmanaged changes: ${sourceTree.id}`);
  const root = mirrorInspection.root;
  const actualByPath = new Map(mirrorInspection.files.map((file) => [file.path, file]));
  const sourceByPath = new Map(sourceTree.files.map((file) => [file.path, file]));
  const actions = [];
  for (const file of sourceTree.files) {
    const current = actualByPath.get(file.path);
    if (current?.digest === file.digest && current.size === file.size) continue;
    const target = containedPath(root, file.path);
    await atomicWriteFile(target, file.buffer, { mode: 0o644 });
    actions.push({ action: current ? 'update' : 'create', path: normalizeRel(path.relative(repo, target)) });
  }
  for (const file of previousSnapshot?.files || []) {
    if (sourceByPath.has(file.path) || !actualByPath.has(file.path)) continue;
    const target = containedPath(root, file.path);
    await fs.rm(target, { force: true });
    actions.push({ action: 'delete', path: normalizeRel(path.relative(repo, target)) });
  }
  await removeEmptyDirectories(root);
  return { entry: publicCoreSkillSnapshot(sourceTree), actions };
}

export async function writeCoreSkillsSnapshot(repo, entries) {
  const paths = coreSkillsPaths(repo);
  const payload = {
    schemaVersion: 1,
    libraryId: CORE_SKILLS_LIBRARY_ID,
    skills: [...entries].sort((left, right) => compareText(left.id, right.id)),
  };
  const content = `${JSON.stringify(payload, null, 2)}\n`;
  const existing = await fs.readFile(paths.snapshot, 'utf8').catch(() => '');
  if (content === existing) return { changed: false, path: paths.snapshot };
  await atomicWriteFile(paths.snapshot, content, { mode: 0o644 });
  return { changed: true, path: paths.snapshot };
}
