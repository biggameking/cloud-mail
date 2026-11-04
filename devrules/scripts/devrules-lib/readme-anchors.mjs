import fs from 'node:fs/promises';
import path from 'node:path';

import {
  expectedAbsentAfter,
  listDirs,
  listFiles,
  normalizeRel,
  pathExists,
  readText,
  writeText,
} from './fs-actions.mjs';
import { isNestedGitRepoDir, SKIP_DIRS } from './repo-discovery.mjs';
import { equalIgnoringLineEndings } from './text-equivalence.mjs';
import {
  assertSafeProjectDirectory,
  projectInstancePathError,
} from './project-instance-manifest.mjs';

const README_ANCHOR_START = '<!-- DEVRULES:README-ANCHOR-START -->';
const README_ANCHOR_END = '<!-- DEVRULES:README-ANCHOR-END -->';
const README_CONTEXT_START = '<!-- DEVRULES:README-CONTEXT-START -->';
const README_CONTEXT_END = '<!-- DEVRULES:README-CONTEXT-END -->';

export const README_ANCHOR_SCHEMA_VERSION = 2;
export const README_ANCHOR_SCAN_FILE_LIMIT = 512;
export const README_ANCHOR_SCAN_DEPTH_LIMIT = 8;
export const README_ANCHOR_FILE_BYTES_LIMIT = 256 * 1024;

export const README_ANCHOR_SKIP_DIRS = new Set([
  ...SKIP_DIRS,
  'gen',
  'generated',
  'icons',
  'assets',
  'static',
  'public',
  'fixtures',
  '__fixtures__',
  '__snapshots__',
]);

export const README_ANCHOR_SOURCE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.rs',
  '.go',
  '.py',
  '.java',
  '.kt',
  '.swift',
  '.vue',
  '.svelte',
  '.astro',
  '.gd',
  '.gdshader',
  '.css',
  '.scss',
  '.html',
]);

function sectionRange(content, startMarker, endMarker) {
  const start = content.indexOf(startMarker);
  const end = content.indexOf(endMarker);
  if (start === -1 || end === -1 || end <= start) return null;
  return { start, end, after: end + endMarker.length };
}

function upsertManagedSection(content, startMarker, endMarker, section) {
  const range = sectionRange(content, startMarker, endMarker);
  if (range) {
    return `${content.slice(0, range.start).trimEnd()}\n\n${section}\n\n${content.slice(range.after).trimStart()}`.trimEnd() + '\n';
  }

  const lines = content.split(/\r?\n/);
  const headingIndex = lines.findIndex((line) => /^#\s+/.test(line));
  if (headingIndex !== -1) {
    const before = lines.slice(0, headingIndex + 1).join('\n');
    const after = lines.slice(headingIndex + 1).join('\n').trimStart();
    return `${before}\n\n${section}\n\n${after}`.trimEnd() + '\n';
  }

  return `${section}\n\n${content.trimStart()}`.trimEnd() + '\n';
}

function insertAfterManagedSection(content, section) {
  const anchorRange = sectionRange(content, README_ANCHOR_START, README_ANCHOR_END);
  if (!anchorRange) return `${content.trimEnd()}\n\n${section}\n`;
  return `${content.slice(0, anchorRange.after).trimEnd()}\n\n${section}\n\n${content.slice(anchorRange.after).trimStart()}`.trimEnd() + '\n';
}

async function directSourceFilesForAnchor(dirPath) {
  const files = await listFiles(dirPath);
  return files
    .filter((file) => README_ANCHOR_SOURCE_EXTENSIONS.has(path.extname(file).toLowerCase()))
    .map((file) => path.basename(file))
    .sort((a, b) => {
      const rank = (name) => (/^(index|main|app|mod|lib)\./i.test(name) ? 0 : 1);
      return rank(a) - rank(b) || a.localeCompare(b);
    })
    .slice(0, 12);
}

async function directChildDirsForAnchor(dirPath) {
  const dirs = await listDirs(dirPath);
  const safeDirs = [];
  for (const dir of dirs) {
    const name = path.basename(dir);
    if (README_ANCHOR_SKIP_DIRS.has(name) || await isNestedGitRepoDir(dir)) continue;
    safeDirs.push(name);
  }
  return safeDirs
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 16);
}

function generatedAnchorSection(anchorRel, kind, sourceFiles, childDirs) {
  const fileRows = sourceFiles.length
    ? sourceFiles.map((file) => `| \`${file}\` | source file |`).join('\n')
    : '| _none at this level_ | — |';
  const childRows = childDirs.length
    ? childDirs.map((dir) => `| \`${dir}/\` | child area |`).join('\n')
    : '| _none at this level_ | — |';

  return `${README_ANCHOR_START}
## devrules Directory Map

- Path: \`${normalizeRel(anchorRel)}\`
- Anchor type: ${kind}
- Schema version: ${README_ANCHOR_SCHEMA_VERSION}
- Default read depth: shallow

Use this compact map for ordinary navigation. Expand the project-owned \`Project Context\` section only when a change, failure, public-boundary question, risky side effect, or explicit capability-routing need makes deeper context relevant.

### Immediate Files

| Path | Signal |
| --- | --- |
${fileRows}

### Immediate Child Areas

| Path | Signal |
| --- | --- |
${childRows}

### Escalation Rule

- Orientation or file lookup: stop after this map unless the code itself leaves the module boundary unclear.
- Implementation, debugging, external effects, or cross-module work: read the nearest applicable \`Project Context\`, then move to a parent or child anchor only when evidence requires it.
- README capability hints are discovery evidence only. Canonical devrules routing, authority, and completion gates remain authoritative.
${README_ANCHOR_END}`;
}

function cleanLegacyText(value) {
  return String(value || '')
    .replace(/<!--[^]*?-->/g, '')
    .replace(/^\s+|\s+$/g, '')
    .trim();
}

function meaningfulLegacyText(value) {
  const cleaned = cleanLegacyText(value);
  if (!cleaned) return '';
  if (/^Fill (?:the stable responsibility|purpose|public surface|child responsibility)/i.test(cleaned)) return '';
  return cleaned;
}

function sectionBody(content, heading, nextHeading) {
  const startPattern = new RegExp(`^###\\s+${heading}\\s*$`, 'm');
  const start = startPattern.exec(content);
  if (!start) return '';
  const bodyStart = start.index + start[0].length;
  const tail = content.slice(bodyStart);
  const end = nextHeading
    ? new RegExp(`^###\\s+${nextHeading}\\s*$`, 'm').exec(tail)?.index
    : new RegExp('^###\\s+', 'm').exec(tail)?.index;
  return tail.slice(0, end === undefined ? tail.length : end).trim();
}

function legacyTableRows(section) {
  return section
    .split(/\r?\n/)
    .filter((line) => /^\|/.test(line) && !/^\|\s*-/.test(line))
    .filter((line) => !/\|\s*(?:Path|File)\s*\|/i.test(line))
    .filter((line) => !/Fill (?:purpose|public surface|child responsibility)/i.test(line))
    .join('\n')
    .trim();
}

function extractLegacyProjectContext(content) {
  const range = sectionRange(content, README_ANCHOR_START, README_ANCHOR_END);
  if (!range) return null;
  const managed = content.slice(range.start, range.after);
  if (/Schema version:\s*2\b/.test(managed)) return null;

  const responsibility = meaningfulLegacyText(sectionBody(managed, 'Responsibility', 'Key Files'));
  const keyFiles = legacyTableRows(sectionBody(managed, 'Key Files', 'Child Areas'));
  const childAreas = legacyTableRows(sectionBody(managed, 'Child Areas', 'Workflows And Checks'));
  const workflows = meaningfulLegacyText(sectionBody(managed, 'Workflows And Checks', 'Update Rules'));
  if (![responsibility, keyFiles, childAreas, workflows].some(Boolean)) return null;
  return { responsibility, keyFiles, childAreas, workflows };
}

function defaultContextSection(migrated = null) {
  const responsibility = migrated?.responsibility || '<!-- Add only stable module responsibility that is not obvious from file names. -->';
  const boundaries = [
    migrated?.keyFiles ? `#### Migrated Key Files\n\n${migrated.keyFiles}` : '',
    migrated?.childAreas ? `#### Migrated Child Areas\n\n${migrated.childAreas}` : '',
  ].filter(Boolean).join('\n\n') || '<!-- Record public interfaces, dependency direction, persistent state, external calls, credentials, user data, or other non-obvious side effects. -->';
  const workflows = migrated?.workflows || '<!-- Reference exact devrules route, workflow, or Skill IDs only when they are genuinely applicable. Do not copy rule bodies or grant authority here. -->';

  return `${README_CONTEXT_START}
## Project Context

This section is project-owned and preserved by devrules upgrades. Keep it compact. Ordinary file discovery should not require reading beyond the directory map above.

### Stable Responsibility

${responsibility}

### Public Boundary And Side Effects

${boundaries}

### Capability Hooks

${workflows}

### Area-Specific Checks

<!-- List the closest existing test, lint, build, or manual proof for this area. These are advisory discovery hints; execution still follows the routed workflow. -->
${README_CONTEXT_END}`;
}

function ensureContextSection(content, migrated) {
  if (sectionRange(content, README_CONTEXT_START, README_CONTEXT_END)) return content;
  return insertAfterManagedSection(content, defaultContextSection(migrated));
}

// True when `next` differs from `previous` only by bytes devrules generates:
// the managed directory map and, when absent before, the initial context
// section. Any edit to an existing project-owned context is project work.
export function readmeChangeIsGenerated(previous, next, anchorRel) {
  const after = String(next ?? '').replaceAll('\r\n', '\n');
  const range = sectionRange(after, README_ANCHOR_START, README_ANCHOR_END);
  if (!range) return false;
  const section = after.slice(range.start, range.after);
  if (previous === null || previous === undefined) {
    return after === `# ${path.basename(normalizeRel(anchorRel))}\n\n${section}\n\n${defaultContextSection()}\n`;
  }
  const before = String(previous).replaceAll('\r\n', '\n');
  const generated = upsertManagedSection(before, README_ANCHOR_START, README_ANCHOR_END, section);
  return ensureContextSection(generated, extractLegacyProjectContext(before)) === after;
}

export function readmeAnchorSchemaVersion(content) {
  const range = sectionRange(String(content || ''), README_ANCHOR_START, README_ANCHOR_END);
  if (!range) return 0;
  const managed = String(content).slice(range.start, range.after);
  const version = Number(managed.match(/Schema version:\s*(\d+)/)?.[1] || 1);
  return Number.isSafeInteger(version) && version > 0 ? version : 1;
}

async function readmeAnchorSection(repoPath, anchorRel, kind) {
  const dirPath = path.join(repoPath, anchorRel);
  const [sourceFiles, childDirs] = await Promise.all([
    directSourceFilesForAnchor(dirPath),
    directChildDirsForAnchor(dirPath),
  ]);
  return generatedAnchorSection(anchorRel, kind, sourceFiles, childDirs);
}

async function safeReadmeTarget(repoPath, anchorRel) {
  const normalized = await assertSafeProjectDirectory(repoPath, anchorRel, `README anchor directory ${anchorRel}`);
  const readmePath = path.join(repoPath, normalized, 'README.md');
  let stat;
  try {
    stat = await fs.lstat(readmePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return { anchorRel: normalized, readmePath, stat: null };
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw projectInstancePathError(`README anchor target ${normalized}`, readmePath);
  }
  return { anchorRel: normalized, readmePath, stat };
}

async function canonicalExistingAnchorPath(repoPath, anchorRel) {
  const full = path.join(repoPath, anchorRel);
  try {
    const [repoRealpath, realpath] = await Promise.all([
      fs.realpath(repoPath),
      fs.realpath(full),
    ]);
    const canonical = normalizeRel(path.relative(repoRealpath, realpath));
    if (!canonical || canonical.startsWith('../') || path.isAbsolute(canonical)) {
      throw projectInstancePathError(`README anchor directory ${anchorRel}`, anchorRel);
    }
    return { path: canonical, identity: realpath };
  } catch (error) {
    if (error?.code === 'ENOENT') return { path: anchorRel, identity: `missing:${anchorRel}` };
    throw error;
  }
}

export async function ensureReadmeAnchor(repoPath, anchorRel, kind, apply, actions) {
  const target = await safeReadmeTarget(repoPath, anchorRel);
  const normalizedAnchor = target.anchorRel;
  const readmePath = target.readmePath;
  if (await isNestedGitRepoDir(path.join(repoPath, normalizedAnchor))) {
    actions.push({ action: 'skip', path: readmePath, reason: 'nested Git repository boundary; README anchor is not managed' });
    return;
  }
  const section = await readmeAnchorSection(repoPath, normalizedAnchor, kind);

  if (!target.stat) {
    const content = `# ${path.basename(normalizedAnchor)}\n\n${section}\n\n${defaultContextSection()}\n`;
    await writeText(readmePath, content, apply, actions, `create ${kind} README context anchor schema ${README_ANCHOR_SCHEMA_VERSION}`);
    return;
  }

  const current = await readText(readmePath);
  const migrated = extractLegacyProjectContext(current);
  const withGenerated = upsertManagedSection(current, README_ANCHOR_START, README_ANCHOR_END, section);
  const next = ensureContextSection(withGenerated, migrated);
  if (equalIgnoringLineEndings(current, next)) {
    actions.push({ action: 'skip', path: readmePath, reason: 'README context anchor already current' });
    return;
  }

  const reason = readmeAnchorSchemaVersion(current) < README_ANCHOR_SCHEMA_VERSION
    ? `upgrade ${kind} README context anchor to schema ${README_ANCHOR_SCHEMA_VERSION}`
    : `refresh ${kind} README directory map`;
  await writeText(readmePath, next, apply, actions, reason);
}

export async function ensureReadmeAnchors(repoPath, sourceRoots, semanticModules, apply, actions) {
  const kinds = new Map();
  const identities = new Set();
  for (const root of sourceRoots || []) {
    const normalized = await assertSafeProjectDirectory(repoPath, root, 'sourceRoots');
    const canonical = await canonicalExistingAnchorPath(repoPath, normalized);
    if (!(await isNestedGitRepoDir(path.join(repoPath, canonical.path))) && !identities.has(canonical.identity)) {
      identities.add(canonical.identity);
      kinds.set(canonical.path, 'source-root');
    }
  }
  for (const moduleRoot of semanticModules || []) {
    const rel = await assertSafeProjectDirectory(repoPath, moduleRoot, 'semanticModules');
    const canonical = await canonicalExistingAnchorPath(repoPath, rel);
    if (!(await isNestedGitRepoDir(path.join(repoPath, canonical.path)))
      && !identities.has(canonical.identity)) {
      identities.add(canonical.identity);
      kinds.set(canonical.path, 'semantic-module');
    }
  }
  for (const [anchorRel, kind] of [...kinds.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    await ensureReadmeAnchor(repoPath, anchorRel, kind, apply, actions);
  }
}

function removeManagedSection(content, startMarker, endMarker) {
  const range = sectionRange(content, startMarker, endMarker);
  if (!range) return content;
  return `${content.slice(0, range.start)}${content.slice(range.after)}`;
}

function contextSectionIsScaffold(content) {
  const range = sectionRange(content, README_CONTEXT_START, README_CONTEXT_END);
  if (!range) return true;
  const actual = content.slice(range.start, range.after).replace(/\s+/g, ' ').trim();
  const expected = defaultContextSection().replace(/\s+/g, ' ').trim();
  return actual === expected;
}

function isGeneratedOnlyReadme(content) {
  if (!content.includes(README_ANCHOR_START) || !content.includes(README_ANCHOR_END)) return false;
  if (!contextSectionIsScaffold(content)) return false;
  const withoutAnchor = removeManagedSection(
    removeManagedSection(content, README_ANCHOR_START, README_ANCHOR_END),
    README_CONTEXT_START,
    README_CONTEXT_END,
  ).trim();
  return withoutAnchor === '' || /^#\s+[^\r\n]+$/.test(withoutAnchor);
}

async function collectReadmes(dirPath, repoPath, results = [], depth = 0) {
  if (depth > README_ANCHOR_SCAN_DEPTH_LIMIT || results.length >= README_ANCHOR_SCAN_FILE_LIMIT) return results;
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return results;
  }

  for (const entry of entries) {
    if (results.length >= README_ANCHOR_SCAN_FILE_LIMIT) break;
    const full = path.join(dirPath, entry.name);
    const rel = normalizeRel(path.relative(repoPath, full));
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name === 'devrules' || await isNestedGitRepoDir(full)) continue;
      await collectReadmes(full, repoPath, results, depth + 1);
    } else if (entry.isFile() && entry.name.toLowerCase() === 'readme.md') {
      try {
        const stat = await fs.lstat(full);
        if (stat.isFile() && !stat.isSymbolicLink() && stat.size <= README_ANCHOR_FILE_BYTES_LIMIT) results.push({ full, rel });
      } catch {
        // A concurrently removed README is not an anchor candidate.
      }
    }
  }

  return results;
}

export async function collectExistingReadmeAnchors(repoPath) {
  const readmes = await collectReadmes(repoPath, repoPath);
  const anchors = [];
  for (const readme of readmes) {
    const content = await readText(readme.full);
    if (!content.includes(README_ANCHOR_START) || !content.includes(README_ANCHOR_END)) continue;
    anchors.push({
      path: normalizeRel(path.dirname(readme.rel)),
      readme: readme.rel,
      schemaVersion: readmeAnchorSchemaVersion(content),
    });
  }
  return anchors.sort((left, right) => left.path.localeCompare(right.path));
}

export async function pruneGeneratedReadmeAnchors(repoPath, keepAnchors, apply, actions) {
  const keep = new Set();
  for (const anchor of keepAnchors || []) {
    const normalized = await assertSafeProjectDirectory(repoPath, anchor, 'keepAnchors');
    if (await isNestedGitRepoDir(path.join(repoPath, normalized))) continue;
    keep.add(normalizeRel(path.join(normalized, 'README.md')));
  }
  const readmes = await collectReadmes(repoPath, repoPath);

  for (const readme of readmes) {
    if (keep.has(readme.rel)) continue;
    const stat = await fs.lstat(readme.full).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error));
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
      actions.push({ action: 'skip', path: readme.full, reason: 'README target is not a regular file; preserve it' });
      continue;
    }
    const content = await readText(readme.full);
    if (!isGeneratedOnlyReadme(content)) {
      if (content.includes(README_ANCHOR_START)) {
        actions.push({ action: 'skip', path: readme.full, reason: 'stale README anchor has project-owned context; preserve file' });
      }
      continue;
    }

    if (!apply) {
      actions.push({ action: 'delete', path: readme.full, reason: 'prune stale generated README anchor', mode: 'dry-run', expectedAfter: expectedAbsentAfter() });
    } else {
      await fs.rm(readme.full);
      actions.push({ action: 'delete', path: readme.full, reason: 'prune stale generated README anchor', mode: 'applied', expectedAfter: expectedAbsentAfter() });
    }
  }
}

export async function hasReadmeAnchor(repoPath, anchorRel) {
  let target;
  try {
    target = await safeReadmeTarget(repoPath, anchorRel);
  } catch {
    return false;
  }
  if (!target.stat || await isNestedGitRepoDir(path.join(repoPath, target.anchorRel))) return false;
  const readmePath = target.readmePath;
  const content = await readText(readmePath);
  return content.includes(README_ANCHOR_START) && content.includes(README_ANCHOR_END);
}

export async function readmeAnchorHasPlaceholders(repoPath, anchorRel) {
  let target;
  try {
    target = await safeReadmeTarget(repoPath, anchorRel);
  } catch {
    return false;
  }
  if (!target.stat || await isNestedGitRepoDir(path.join(repoPath, target.anchorRel))) return false;
  const readmePath = target.readmePath;
  const content = await readText(readmePath);
  if (!content.includes(README_ANCHOR_START)) return false;
  return readmeAnchorSchemaVersion(content) < README_ANCHOR_SCHEMA_VERSION
    || /Fill (?:the stable responsibility|purpose|public surface|child responsibility)/i.test(content);
}
