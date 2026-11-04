import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const STATE_REL = 'workrules/.managed-state.json';
const ENTRY_REL = 'AGENTS.md';
const ENTRY_START = '<!-- WORKRULES:ENTRY-START -->';
const ENTRY_END = '<!-- WORKRULES:ENTRY-END -->';
const LOCK_REL = '.workrules-update.lock';
const HASH_PATTERN = /^sha256:[a-f0-9]{64}$/;

const OFFICE_WORKFLOWS = [
  'research-to-brief.md',
  'meeting-to-actions.md',
  'document-production.md',
  'policy-to-sop.md',
  'spreadsheet-to-insight.md',
  'brief-to-presentation.md',
];
const OFFICE_TEMPLATES = [
  'research-brief.md',
  'meeting-action-record.md',
  'document-production-brief.md',
  'policy-to-sop.md',
  'spreadsheet-insight.md',
  'presentation-brief.md',
  'email-response-brief.md',
];

export const STANDALONE_ASSETS = Object.freeze([
  ['workrules/standalone/README.md', 'workrules/README.md'],
  ['workrules/standalone/always-readme.md', 'workrules/always-readme.md'],
  ...OFFICE_WORKFLOWS.map((name) => [`workflows/${name}`, `workrules/workflows/${name}`]),
  ...OFFICE_TEMPLATES.map((name) => [`templates/work/${name}`, `workrules/templates/work/${name}`]),
]);

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function fail(message) {
  throw new Error(`workrules standalone: ${message}`);
}

async function regularFileOrNull(target) {
  const stat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat) return null;
  if (!stat.isFile() || stat.isSymbolicLink()) fail(`expected a regular file: ${target}`);
  return fs.readFile(target);
}

async function safeTarget(root, relative) {
  const segments = relative.split('/');
  if (!segments.length || segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    fail(`unsafe managed path: ${relative}`);
  }
  let current = root;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    const stat = await fs.lstat(current).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) fail(`unsafe managed parent: ${current}`);
  }
  return path.join(root, ...segments);
}

async function workspaceRoot(value) {
  if (!value || !path.isAbsolute(value)) fail('--root must be an explicit absolute directory');
  const resolved = path.resolve(value);
  const real = await fs.realpath(resolved);
  if (real !== resolved || real === path.parse(real).root) fail('root must be an exact physical non-root directory');
  if (!(await fs.stat(real)).isDirectory()) fail('root is not a directory');
  const devrulesPath = path.join(real, 'devrules');
  const devrulesEntry = await fs.lstat(devrulesPath).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (devrulesEntry) fail('this directory already contains devrules/');
  return real;
}

function entryBlock() {
  return `${ENTRY_START}\n## WorkRules workspace\n\nThis exact directory was explicitly enrolled for standalone WorkRules. Read \`workrules/always-readme.md\` before applicable office or creative work, then load only the needed local procedure. This workspace has no local DevRules project; do not infer \`devrules/\` rules from this entry. Preserve project-owned instructions, Skills, and files.\n${ENTRY_END}`;
}

function findEntryBlock(content) {
  const start = content.indexOf(ENTRY_START);
  const end = content.indexOf(ENTRY_END);
  if ((start === -1) !== (end === -1)
    || (start >= 0 && (end <= start || content.indexOf(ENTRY_START, start + ENTRY_START.length) >= 0
      || content.indexOf(ENTRY_END, end + ENTRY_END.length) >= 0))) {
    fail('AGENTS.md has incomplete or ambiguous WorkRules entry markers');
  }
  return start < 0 ? null : { start, end: end + ENTRY_END.length,
    content: content.slice(start, end + ENTRY_END.length) };
}

function renderEntry(current, previousHash) {
  const content = current?.toString('utf8') || '';
  const existing = findEntryBlock(content);
  if (previousHash) {
    if (!existing || digest(existing.content) !== previousHash) fail('AGENTS.md WorkRules entry was locally changed');
  } else if (existing) {
    fail('AGENTS.md already contains an unregistered WorkRules entry');
  }
  if (!previousHash && content.includes('<!-- DEVRULES:ENTRY-START -->')) {
    fail('AGENTS.md already contains a DevRules project entry');
  }
  const block = entryBlock();
  const next = existing
    ? `${content.slice(0, existing.start)}${block}${content.slice(existing.end)}`
    : content
      ? `${content}${content.endsWith('\n\n') ? '' : content.endsWith('\n') ? '\n' : '\n\n'}${block}\n`
      : `# AGENTS.md\n\n${block}\n`;
  return { buffer: Buffer.from(next), blockHash: digest(block) };
}

function validateState(state, root) {
  if (!state || state.schemaVersion !== 1 || state.kind !== 'workrules-standalone'
    || state.root !== root || !state.files || typeof state.files !== 'object' || Array.isArray(state.files)
    || !HASH_PATTERN.test(state.entryBlockHash || '')
    || !HASH_PATTERN.test(state.sourceDigest || '')) fail('managed state is invalid or belongs to another directory');
  for (const [relative, hash] of Object.entries(state.files)) {
    const segments = relative.split('/');
    if (segments[0] !== 'workrules' || segments.length < 2
      || segments.some((segment) => !segment || segment === '.' || segment === '..')
      || relative === STATE_REL || !HASH_PATTERN.test(hash)) {
      fail(`invalid managed state file: ${relative}`);
    }
  }
  return state;
}

async function readState(root) {
  const bytes = await regularFileOrNull(await safeTarget(root, STATE_REL));
  if (!bytes) return null;
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { fail('managed state is not valid JSON'); }
  return validateState(parsed, root);
}

function standaloneContent(source) {
  return source.toString('utf8')
    .replace(/^sync_module: work-system-assets\n/m, '')
    .replaceAll('`templates/work/', '`workrules/templates/work/');
}

async function sourceAssets(sourceRoot) {
  const manifest = JSON.parse((await fs.readFile(path.join(sourceRoot, 'template.json'))).toString('utf8'));
  const desired = new Map();
  for (const [sourceRelative, targetRelative] of STANDALONE_ASSETS) {
    const sourcePath = path.join(sourceRoot, sourceRelative);
    const source = await regularFileOrNull(sourcePath);
    if (!source) fail(`source asset is missing: ${sourceRelative}`);
    desired.set(targetRelative, Buffer.from(standaloneContent(source)));
  }
  return {
    desired,
    version: manifest.version,
    revision: manifest.revision,
    sourceDigest: digest(JSON.stringify([...desired].map(([relative, bytes]) => [relative, digest(bytes)]))),
  };
}

async function plan(root, action, sourceRoot) {
  const state = await readState(root);
  if (action === 'adopt' && state) fail('directory is already adopted; use update');
  if (action === 'update' && !state) fail('directory is not adopted; use adopt');
  const source = await sourceAssets(sourceRoot);
  const currentEntry = await regularFileOrNull(await safeTarget(root, ENTRY_REL));
  const entry = renderEntry(currentEntry, state?.entryBlockHash);
  const writes = [];
  const nextFiles = {};
  for (const [relative, content] of source.desired) {
    const target = await safeTarget(root, relative);
    const current = await regularFileOrNull(target);
    const previousHash = state?.files[relative];
    if (previousHash) {
      if (!current || digest(current) !== previousHash) fail(`locally changed managed file: ${relative}`);
    } else if (current) fail(`unmanaged destination already exists: ${relative}`);
    const nextHash = digest(content);
    nextFiles[relative] = nextHash;
    if (!current || !current.equals(content)) writes.push({ relative, target, before: current, after: content });
  }
  for (const [relative, previousHash] of Object.entries(state?.files || {})) {
    if (source.desired.has(relative)) continue;
    const target = await safeTarget(root, relative);
    const current = await regularFileOrNull(target);
    if (!current || digest(current) !== previousHash) fail(`locally changed retired managed file: ${relative}`);
    writes.push({ relative, target, before: current, after: null });
  }
  if (!currentEntry || !currentEntry.equals(entry.buffer)) {
    writes.push({ relative: ENTRY_REL, target: path.join(root, ENTRY_REL), before: currentEntry, after: entry.buffer });
  }
  const nextState = {
    schemaVersion: 1,
    kind: 'workrules-standalone',
    root,
    sourceVersion: source.version,
    sourceRevision: source.revision,
    sourceDigest: source.sourceDigest,
    entryBlockHash: entry.blockHash,
    files: nextFiles,
  };
  const stateTarget = await safeTarget(root, STATE_REL);
  const oldStateBytes = await regularFileOrNull(stateTarget);
  const stateBytes = Buffer.from(`${JSON.stringify(nextState, null, 2)}\n`);
  if (!oldStateBytes || !oldStateBytes.equals(stateBytes)) {
    writes.push({ relative: STATE_REL, target: stateTarget, before: oldStateBytes, after: stateBytes });
  }
  return { root, state, source, writes };
}

async function atomicWrite(target, content) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}-${crypto.randomUUID()}`;
  const mode = await fs.stat(target).then((stat) => stat.mode & 0o7777).catch((error) => {
    if (error?.code === 'ENOENT') return 0o644;
    throw error;
  });
  try {
    await fs.writeFile(temporary, content, { flag: 'wx', mode });
    await fs.rename(temporary, target);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function applyPlan(root, action, sourceRoot) {
  const lockPath = await safeTarget(root, LOCK_REL);
  let lock;
  try {
    lock = await fs.open(lockPath, 'wx', 0o600);
  } catch (error) {
    if (error?.code === 'EEXIST') fail('another WorkRules update lock exists');
    throw error;
  }
  const completed = [];
  try {
    await lock.writeFile(`${process.pid}\n`);
    const selected = await plan(root, action, sourceRoot);
    for (const operation of selected.writes) {
      const beforeNow = await regularFileOrNull(await safeTarget(root, operation.relative));
      if (!((beforeNow === null && operation.before === null)
        || (beforeNow && operation.before && beforeNow.equals(operation.before)))) {
        fail(`destination changed during update: ${operation.relative}`);
      }
      if (operation.after === null) await fs.unlink(operation.target);
      else await atomicWrite(operation.target, operation.after);
      completed.push(operation);
    }
    return { ...selected, applied: true };
  } catch (error) {
    const rollbackErrors = [];
    for (const operation of completed.reverse()) {
      try {
        const current = await regularFileOrNull(operation.target);
        if (!((current === null && operation.after === null)
          || (current && operation.after && current.equals(operation.after)))) {
          throw new Error('changed after write');
        }
        if (operation.before === null) await fs.unlink(operation.target);
        else await atomicWrite(operation.target, operation.before);
      } catch (rollbackError) {
        rollbackErrors.push(`${operation.relative}: ${rollbackError.message}`);
      }
    }
    if (rollbackErrors.length) fail(`${error.message}; rollback incomplete: ${rollbackErrors.join('; ')}`);
    throw error;
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}

export async function standaloneWorkspace(action, { root: selectedRoot, apply = false, sourceRoot = SOURCE_ROOT } = {}) {
  if (!['status', 'adopt', 'update'].includes(action)) fail(`unknown action: ${action}`);
  const root = await workspaceRoot(selectedRoot);
  const state = await readState(root);
  if (action === 'status' && !state) {
    return { schemaVersion: 1, action, status: 'not-adopted', root };
  }
  const operation = action === 'status' ? 'update' : action;
  const result = apply && action !== 'status'
    ? await applyPlan(root, operation, sourceRoot)
    : await plan(root, operation, sourceRoot);
  return {
    schemaVersion: 1,
    action,
    status: result.writes.length ? (apply ? 'applied' : 'update-available') : 'current',
    root,
    sourceVersion: result.source.version,
    sourceRevision: result.source.revision,
    sourceDigest: result.source.sourceDigest,
    changedPaths: result.writes.map(({ relative }) => relative),
  };
}
