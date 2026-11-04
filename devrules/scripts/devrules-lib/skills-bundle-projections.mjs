import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRel, nowIso } from './fs-actions.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import { readCanonicalSkillTree } from './skills-core-contract.mjs';
import { existing, homeDirectory } from './skills-bundle-source.mjs';
import { compareText, declarationTargetsRoot, safeRelative } from './skills-bundle-manifest.mjs';

const BUNDLE_TEXT_EXTENSIONS = new Set([
  '.c', '.cc', '.cpp', '.cs', '.css', '.csv', '.dart', '.gd', '.go', '.h', '.hpp', '.html',
  '.ini', '.java', '.js', '.json', '.jsx', '.kt', '.log', '.md', '.mjs', '.py', '.rb', '.rs',
  '.sh', '.sha256', '.sql', '.svg', '.swift', '.template', '.toml', '.ts', '.tsx', '.txt', '.vue',
  '.xml', '.yaml', '.yml',
]);
const BUNDLE_TEXT_FILENAMES = new Set([
  '.editorconfig', '.gitattributes', '.gitignore', 'license', 'readme', 'skill.md',
]);
const DEFAULT_STATE_RELATIVE = path.join('.config', 'devrules', 'skills-bundle', 'projections.json');

export function containedPath(root, relativePath, label = 'path') {
  const safe = safeRelative(relativePath, label);
  const target = path.resolve(root, ...safe.split('/'));
  const relative = path.relative(path.resolve(root), target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes its root: ${relativePath}`);
  }
  return target;
}

export function statePath(options = {}) {
  const env = options.env || process.env;
  return path.resolve(
    options.statePath
      || env.DEVRULES_SKILLS_BUNDLE_STATE
      || path.join(homeDirectory(options), DEFAULT_STATE_RELATIVE),
  );
}

async function readJsonOptional(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

export function projectionKey(target) {
  return normalizeRel(path.resolve(target));
}

function validProjectionState(value) {
  if (value === undefined) return { schemaVersion: 1, projections: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || value.schemaVersion !== 1 || !value.projections || typeof value.projections !== 'object'
    || Array.isArray(value.projections)
    || Object.values(value.projections).some((entry) => !entry || typeof entry !== 'object'
      || Array.isArray(entry) || typeof entry.baseDigest !== 'string'
      || !/^sha256:[a-f0-9]{64}$/.test(entry.baseDigest))) {
    throw new Error('skills bundle projection state has an invalid schema');
  }
  return value;
}

export async function readProjectionState(options = {}) {
  const filePath = statePath(options);
  return {
    path: filePath,
    value: validProjectionState(await readJsonOptional(filePath)),
  };
}

export async function writeProjectionState(options, value) {
  const filePath = statePath(options);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await atomicWriteFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
  return filePath;
}

function bundleDigestBuffer(buffer) {
  return `sha256:${crypto.createHash('sha256').update(buffer).digest('hex')}`;
}

function bundleTextSemanticBuffer(filePath, buffer) {
  const normalizedPath = normalizeRel(filePath);
  const basename = path.posix.basename(normalizedPath).toLowerCase();
  const extension = path.posix.extname(basename);
  const recognizedText = BUNDLE_TEXT_EXTENSIONS.has(extension) || BUNDLE_TEXT_FILENAMES.has(basename);
  if (!recognizedText || buffer.indexOf(0) >= 0) return { buffer, size: buffer.length };

  const hasUtf8Bom = buffer.length >= 3
    && buffer[0] === 0xef
    && buffer[1] === 0xbb
    && buffer[2] === 0xbf;
  const payload = hasUtf8Bom ? buffer.subarray(3) : buffer;
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
  } catch {
    return { buffer, size: buffer.length };
  }
  const normalized = text.replace(/\r\n?/g, '\n');
  const normalizedPayload = Buffer.from(normalized, 'utf8');
  const semanticBuffer = hasUtf8Bom
    ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), normalizedPayload])
    : normalizedPayload;
  return { buffer: semanticBuffer, size: semanticBuffer.length };
}

function bundleTreeDigest(files) {
  const hash = crypto.createHash('sha256');
  for (const file of [...files].sort((left, right) => compareText(left.path, right.path))) {
    hash.update(`file\0${file.path}\0${file.semanticSize ?? file.size}\0${file.digest}\0`);
  }
  return `sha256:${hash.digest('hex')}`;
}

function normalizeBundleSkillTree(tree) {
  const files = (tree.files || []).map((file) => {
    const semantic = bundleTextSemanticBuffer(file.path, file.buffer);
    return {
      ...file,
      digest: bundleDigestBuffer(semantic.buffer),
      semanticSize: semantic.size,
    };
  });
  return {
    ...tree,
    digest: bundleTreeDigest(files),
    files,
  };
}

// Committed blob bytes for the tracked files below one Skill path. Every device
// projects these same bytes, so a file-sync tool that also carries the Skill
// directories between devices never sees a difference to copy. A working tree
// checked out before `* -text` can hold CRLF copies that Git still reports as
// clean; its bytes must not become the projection.
function committedSkillBlobs(repo, skillPath) {
  const listed = spawnSync('git', ['-C', repo, 'ls-tree', '-r', '-z', 'HEAD', '--', skillPath], { maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) return null;
  const entries = listed.stdout.toString('utf8').split('\0').filter(Boolean).flatMap((record) => {
    const match = /^(\d+) blob ([0-9a-f]+)\t(.+)$/s.exec(record);
    return match ? [{ oid: match[2], path: path.posix.relative(skillPath, match[3]) }] : [];
  });
  if (!entries.length) return null;
  const batch = spawnSync('git', ['-C', repo, 'cat-file', '--batch'], {
    input: `${entries.map((entry) => entry.oid).join('\n')}\n`, maxBuffer: 512 * 1024 * 1024,
  });
  if (batch.status !== 0) return null;
  const blobs = new Map();
  let offset = 0;
  for (const entry of entries) {
    const headerEnd = batch.stdout.indexOf(0x0a, offset);
    const [, type, size] = batch.stdout.subarray(offset, headerEnd).toString('utf8').split(' ');
    if (type !== 'blob') return null;
    const start = headerEnd + 1;
    blobs.set(entry.path, batch.stdout.subarray(start, start + Number(size)));
    offset = start + Number(size) + 1;
  }
  return blobs;
}

export async function readBundleSkillTree(repo, declaration) {
  const root = containedPath(repo, declaration.path, `source path for ${declaration.id}`);
  try {
    const tree = await readCanonicalSkillTree(declaration.id, root);
    const committed = committedSkillBlobs(repo, normalizeRel(declaration.path));
    if (committed) {
      tree.files = tree.files.map((file) => (committed.has(file.path)
        ? { ...file, buffer: committed.get(file.path), size: committed.get(file.path).length }
        : file));
    }
    return normalizeBundleSkillTree(tree);
  } catch (error) {
    return {
      id: declaration.id,
      sourceRoot: normalizeRel(root),
      digest: '',
      files: [],
      excluded: [],
      issues: [{ kind: 'source-read', path: declaration.path, message: error.message }],
    };
  }
}

export async function projectionTree(definition, target) {
  const root = definition?.realPath || target;
  try {
    return normalizeBundleSkillTree(await readCanonicalSkillTree(definition?.skillId || path.basename(target), root));
  } catch (error) {
    return {
      id: definition?.skillId || path.basename(target),
      sourceRoot: normalizeRel(root),
      digest: '',
      files: [],
      excluded: [],
      issues: [{ kind: 'projection-read', path: normalizeRel(target), message: error.message }],
    };
  }
}

const TEMPLATE_MARKER = '.devrules-managed.json';

// A projection the template installer wrote for a Skill the template now
// delegates to the bundle is adoptable when it still holds exactly the
// template's bytes plus the template's own marker: nobody edited it.
async function untouchedDelegatedTemplateCopy(declaration, actual, policy) {
  const delegated = Array.isArray(policy?.templateDelegatedSkillIds) ? policy.templateDelegatedSkillIds : [];
  if (!actual || !delegated.includes(declaration.id) || !policy?.path || !path.isAbsolute(policy.path)) return false;
  const marker = actual.files.find((file) => file.path === TEMPLATE_MARKER);
  if (!marker) return false;
  try {
    const value = JSON.parse(marker.buffer.toString('utf8'));
    if (value?.managedBy !== 'devrules/global-managed-skills' || value?.skillId !== declaration.id) return false;
  } catch {
    return false;
  }
  const templateRoot = path.dirname(path.dirname(policy.path));
  const templateCopy = normalizeBundleSkillTree(await readCanonicalSkillTree(declaration.id,
    path.join(templateRoot, 'templates', 'global-skills', declaration.id)).catch(() => null) || { files: [] });
  const fingerprint = (files) => files.filter((file) => file.path !== TEMPLATE_MARKER)
    .map((file) => `${file.path}:${file.digest}`).join('\n');
  return templateCopy.files?.length > 0 && fingerprint(actual.files) === fingerprint(templateCopy.files);
}

export async function buildProjectionRecords({ inventory, declarations, sourceTrees, projectionState, policy }) {
  const byId = new Map();
  for (const definition of inventory.definitions) {
    if (!byId.has(definition.skillId)) byId.set(definition.skillId, []);
    byId.get(definition.skillId).push(definition);
  }
  const records = [];
  for (const declaration of declarations) {
    const source = sourceTrees.get(declaration.id);
    const definitions = byId.get(declaration.id) || [];
    const roots = [];
    for (const rootInfo of inventory.roots) {
      const target = path.join(rootInfo.root, declaration.id);
      const rootDefinitions = definitions.filter((definition) => definition.surface === rootInfo.surface);
      const targetExists = await existing(target);
      const declaredTarget = declarationTargetsRoot(declaration, rootInfo, policy);
      if (!rootInfo.authority && !declaredTarget && !rootDefinitions.length && !targetExists) continue;
      roots.push({ rootInfo, target, rootDefinitions, targetExists });
    }
    for (const { rootInfo, target, rootDefinitions, targetExists } of roots) {
      const key = projectionKey(target);
      const previous = projectionState.projections[key] || null;
      const definition = rootDefinitions.sort((left, right) => left.priority - right.priority || compareText(left.discoveryPath, right.discoveryPath))[0];
      const actual = targetExists ? await projectionTree(definition, target) : null;
      let state = 'missing';
      let reason = 'projection does not exist on this surface';
      if (actual?.issues?.length) {
        state = 'invalid';
        reason = actual.issues.map((issue) => issue.message).join('; ');
      } else if (actual && actual.digest === source.digest) {
        state = 'current';
        reason = '';
      } else if (actual && previous?.baseDigest && actual.digest === previous.baseDigest) {
        state = 'stale';
        reason = 'projection is unchanged since its last bundle sync and can be updated safely';
      } else if (actual && !previous && await untouchedDelegatedTemplateCopy(declaration, actual, policy)) {
        state = 'stale';
        reason = 'projection is the untouched template copy of a bundle-delegated Skill and can be adopted safely';
      } else if (actual) {
        state = 'local-drift';
        reason = previous
          ? 'projection changed locally after its last bundle sync'
          : 'projection is not recorded as a managed bundle projection';
      }
      records.push({
        skillId: declaration.id,
        domain: declaration.domain,
        surface: rootInfo.surface,
        scope: rootInfo.scope,
        authority: rootInfo.authority === true,
        path: target,
        key,
        state,
        reason,
        digest: actual?.digest || '',
        expectedDigest: source.digest,
        baseDigest: previous?.baseDigest || '',
        source,
        definition,
        actual,
        previous,
      });
    }
  }
  return records;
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

export async function applyProjection(record, { allowLocalDrift = false } = {}) {
  if (record.state === 'current') return { action: 'keep-projection', path: normalizeRel(record.path) };
  if (!['missing', 'stale'].includes(record.state) && !(allowLocalDrift && record.state === 'local-drift')) {
    throw new Error(`Refusing to overwrite ${record.state} Skill projection: ${record.skillId} (${record.surface})`);
  }
  const rootStat = await fs.lstat(record.path).catch(() => null);
  if (rootStat?.isSymbolicLink()) throw new Error(`Refusing to replace symbolic Skill projection: ${record.path}`);
  const previousFiles = record.actual?.files || [];
  const sourceByPath = new Set(record.source.files.map((file) => file.path));
  for (const file of record.source.files) {
    const target = containedPath(record.path, file.path, `projection file for ${record.skillId}`);
    await atomicWriteFile(target, file.buffer, { mode: 0o644 });
  }
  for (const file of previousFiles) {
    if (sourceByPath.has(file.path)) continue;
    await fs.rm(containedPath(record.path, file.path, `projection file for ${record.skillId}`), { force: true });
  }
  await removeEmptyDirectories(record.path);
  return { action: record.state === 'missing' ? 'create-projection' : 'update-projection', path: normalizeRel(record.path) };
}

export function projectionStateEntry(record, sourceCommit) {
  return {
    skillId: record.skillId,
    domain: record.domain,
    surface: record.surface,
    scope: record.scope,
    path: normalizeRel(record.path),
    baseDigest: record.source.digest,
    sourceCommit: sourceCommit || '',
    updatedAt: nowIso(),
  };
}
