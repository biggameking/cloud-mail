import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { readlinkSync } from 'node:fs';
import path from 'node:path';
import { normalizeRel } from './fs-actions.mjs';
import { collectRouteHints, parseSkillFrontmatter, readRouteHintsSidecar } from './skills-metadata.mjs';

export {
  collectRouteHints,
  parseSkillFrontmatter,
  ROUTE_HINTS_FILE,
  ROUTE_PATTERN_KEYS,
  ROUTE_PATTERN_LINE_MAX,
  ROUTE_PATTERN_LINES_MAX,
} from './skills-metadata.mjs';

const SKIP_DIRECTORIES = new Set([
  '.devrules',
  '.devrules-backups',
  '.git',
  '.system',
  '__pycache__',
  'backups',
  'cache',
  'node_modules',
]);
const SKIP_FILES = new Set(['.DS_Store']);
const NSSYNC_CONFLICT_PATTERN = /(?:^|[-_.\s])NSConflict(?:[-_.\s]|$)/i;
const NUTSTORE_CONFLICT_PATTERN = /^.+-冲突-.+_[^/]+\.[^/.]+$/u;

export function isSyncConflictArtifact(filename) {
  return NSSYNC_CONFLICT_PATTERN.test(filename)
    || NUTSTORE_CONFLICT_PATTERN.test(filename);
}

function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort(compareText);
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function hasEmbeddedDriveSegment(value) {
  return /(?:\/|\\)[A-Za-z]:(?:\/|\\|$)/.test(String(value || ''));
}

export function normalizeSkillId(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unnamed-skill';
}

export function resolveSkillsLocation(options = {}) {
  const env = options.env || process.env;
  const home = env.USERPROFILE || env.HOME || '';
  const configured = String(env.DEVRULES_SKILLS_ROOT || '').trim();
  const authorityRoot = configured
    ? path.resolve(configured)
    : (home ? path.join(home, '.claude', 'skills') : '');
  return {
    authorityRoot,
    source: configured ? 'environment' : 'default-claude-home',
  };
}

/**
 * Classify where a Skill was discovered without conflating discovery with
 * authority. The Claude root is the mutable global authority; the other
 * device-facing roots are still scanned, but remain non-global inputs until
 * an explicit authority import or projection operation changes their role.
 */
export function skillSourceScope(rootInfo = {}) {
  if (rootInfo.hostProvided === true) return 'host';
  return rootInfo.authority === true ? 'global' : 'non-global';
}

export function agentsSurfaceRoot(home, env, authorityRoot) {
  const configured = env?.DEVRULES_SKILLS_AGENTS_ROOT;
  if (configured) return path.resolve(configured);
  const defaultRoot = path.join(home, '.agents', 'skills');
  let link;
  try {
    link = readlinkSync(defaultRoot);
  } catch {
    // Missing or a plain directory: devrules owns the projection as usual.
    return defaultRoot;
  }
  // The path itself is a symlink owned by another tool. When it does not
  // resolve into the devrules authority, keep devrules projections on its own
  // root so both tools can coexist.
  const resolved = path.resolve(path.dirname(defaultRoot), link);
  if (path.resolve(authorityRoot || '') && resolved !== path.resolve(authorityRoot)) {
    return path.join(home, '.config', 'devrules', 'surfaces', 'agents');
  }
  return defaultRoot;
}

export function defaultSkillRoots(options = {}) {
  const env = options.env || process.env;
  const home = env.USERPROFILE || env.HOME || '';
  const { authorityRoot } = resolveSkillsLocation({ env });
  const roots = [];
  if (authorityRoot) {
    roots.push({
      surface: 'claude',
      root: authorityRoot,
      authority: true,
      priority: 0,
    });
  }
  if (home) {
    roots.push({
      surface: 'agents',
      // The historical `~/.agents/skills` path may be claimed by another tool
      // (for example the mirasim skill mirror). DevRules projects into it only
      // while it is a plain directory; when the path itself is a symlink owned
      // elsewhere, fall back to a devrules-owned root so the two tools coexist.
      // An explicit DEVRULES_SKILLS_AGENTS_ROOT always wins.
      root: agentsSurfaceRoot(home, env, authorityRoot),
      authority: false,
      priority: 10,
    });
    roots.push({ surface: 'codex', root: path.join(home, '.codex', 'skills'), authority: false, priority: 20 });
    roots.push({ surface: 'cursor', root: path.join(home, '.cursor', 'skills'), authority: false, priority: 30 });
    roots.push({ surface: 'gemini', root: path.join(home, '.gemini', 'skills'), authority: false, priority: 40 });
    roots.push({
      surface: 'antigravity',
      root: path.join(home, '.gemini', 'config', 'skills'),
      authority: false,
      priority: 50,
    });
    roots.push({ surface: 'grok', root: path.join(home, '.grok', 'skills'), authority: false, priority: 60 });
  }
  const codexDataRoot = env.DEVRULES_CODEX_DATA_SKILLS
    || (process.platform === 'win32' ? 'D:\\UserData\\.codex\\skills' : '');
  if (codexDataRoot) {
    roots.push({
      surface: 'codex-data',
      root: path.resolve(codexDataRoot),
      authority: false,
      priority: 70,
    });
  }
  const projectRoot = options.projectRoot
    ?? options['project-root']
    ?? env.DEVRULES_PROJECT_ROOT
    ?? options.repo
    ?? process.cwd();
  if (projectRoot) {
    const resolvedProjectRoot = path.resolve(String(projectRoot));
    for (const [surface, relative] of [
      ['agents-project', ['.agents', 'skills']],
      ['claude-project', ['.claude', 'skills']],
      ['codex-project', ['.codex', 'skills']],
      ['cursor-project', ['.cursor', 'skills']],
    ]) {
      roots.push({
        surface,
        root: path.join(resolvedProjectRoot, ...relative),
        authority: false,
        project: true,
        projectRoot: resolvedProjectRoot,
        priority: 75 + roots.length,
      });
    }
  }
  const configuredProjectRoots = options.projectSkillsRoots
    ?? options['project-skills-roots']
    ?? env.DEVRULES_PROJECT_SKILLS_ROOTS
    ?? env.DEVRULES_SKILLS_PROJECT_ROOTS
    ?? '';
  const projectRoots = Array.isArray(configuredProjectRoots)
    ? configuredProjectRoots
    : String(configuredProjectRoots).split(path.delimiter);
  projectRoots
    .map((root) => String(root || '').trim())
    .filter(Boolean)
    .forEach((root, index) => {
      roots.push({
        surface: `project-${index + 1}`,
        root: path.resolve(root),
        authority: false,
        project: true,
        projectRoot: path.resolve(root),
        priority: 100 + index,
      });
    });
  const byPath = new Map();
  for (const rootInfo of roots.filter((entry) => !hasEmbeddedDriveSegment(entry.root))) {
    const key = normalizeRel(path.resolve(rootInfo.root));
    const existing = byPath.get(key);
    if (existing) {
      existing.surfaces = uniqueSorted([...(existing.surfaces || [existing.surface]), rootInfo.surface]);
      continue;
    }
    const normalized = {
      ...rootInfo,
      root: path.resolve(rootInfo.root),
      surfaces: [rootInfo.surface],
    };
    byPath.set(key, { ...normalized, scope: skillSourceScope(normalized) });
  }
  return [...byPath.values()].sort((a, b) => a.priority - b.priority || compareText(a.root, b.root));
}

export function defaultHostSkillRoots(options = {}) {
  const env = options.env || process.env;
  const home = env.USERPROFILE || env.HOME || '';
  if (!home) return [];
  const configured = String(env.DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS || '')
    .split(path.delimiter)
    .map((value) => value.trim())
    .filter(Boolean);
  const roots = configured.length
    ? configured.map((root, index) => ({
      surface: 'codex-host-plugin',
      root: path.resolve(root),
      priority: 90 + index,
      namespaceFromPath: true,
    }))
    : [
      {
        surface: 'codex-host-system',
        root: path.join(home, '.codex', 'skills', '.system'),
        priority: 80,
        namespaceFromPath: false,
      },
      {
        surface: 'codex-host-plugin',
        root: path.join(home, '.codex', 'plugins', 'cache', 'openai-bundled'),
        priority: 90,
        namespaceFromPath: true,
      },
      {
        surface: 'codex-host-plugin',
        root: path.join(home, '.codex', 'plugins', 'cache', 'openai-curated-remote'),
        priority: 91,
        namespaceFromPath: true,
      },
      {
        surface: 'codex-host-plugin',
        root: path.join(home, '.codex', 'plugins', 'cache', 'openai-primary-runtime'),
        priority: 92,
        namespaceFromPath: true,
      },
    ];
  return roots
    .filter((entry) => !hasEmbeddedDriveSegment(entry.root))
    .map((entry) => ({
      ...entry,
      root: path.resolve(entry.root),
      authority: false,
      hostProvided: true,
      portable: false,
      surfaces: [entry.surface],
      scope: 'host',
    }));
}

function fallbackSkillDescription(content) {
  const withoutFrontmatter = String(content || '').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
  const lines = withoutFrontmatter.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.find((line) => !line.startsWith('#')) || '';
}

async function safeRealpath(target) {
  try {
    return await fs.realpath(target);
  } catch {
    return '';
  }
}

async function hashSkillTree(realRoot) {
  const hash = crypto.createHash('sha256');
  const files = [];
  async function walk(current, relative) {
    const entries = await fs.readdir(current, { withFileTypes: true });
    entries.sort((a, b) => compareText(a.name, b.name));
    for (const entry of entries) {
      if (entry.isDirectory() && SKIP_DIRECTORIES.has(entry.name)) continue;
      if (!entry.isDirectory() && SKIP_FILES.has(entry.name)) continue;
      const absolute = path.join(current, entry.name);
      const rel = normalizeRel(path.join(relative, entry.name));
      const stat = await fs.lstat(absolute);
      if (stat.isSymbolicLink()) {
        const target = await fs.readlink(absolute);
        hash.update(`link\0${rel}\0${target}\0`);
        files.push({ path: rel, type: 'symlink', digest: '', target });
      } else if (stat.isDirectory()) {
        hash.update(`directory\0${rel}\0`);
        await walk(absolute, path.join(relative, entry.name));
      } else if (stat.isFile()) {
        const payload = await fs.readFile(absolute);
        const digest = `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
        hash.update(`file\0${rel}\0${payload.length}\0`);
        hash.update(payload);
        files.push({ path: rel, type: 'file', digest, size: payload.length });
      }
    }
  }
  await walk(realRoot, '');
  return {
    digest: `sha256:${hash.digest('hex')}`,
    files,
  };
}

async function buildDefinition(discoveryPath, rootInfo, sourceKind, linkTarget, digestCache) {
  const realPath = await safeRealpath(discoveryPath);
  const skillMdPath = path.join(discoveryPath, 'SKILL.md');
  const content = await fs.readFile(skillMdPath, 'utf8');
  const frontmatter = parseSkillFrontmatter(content);
  const name = frontmatter.name || path.basename(discoveryPath);
  const description = frontmatter.description || fallbackSkillDescription(content);
  const legacyRouteHints = collectRouteHints(frontmatter) || { route: null, issues: [] };
  const sidecarRouteHints = await readRouteHintsSidecar(discoveryPath);
  const routeHints = sidecarRouteHints.exists ? sidecarRouteHints : legacyRouteHints;
  const routeSource = sidecarRouteHints.exists ? 'sidecar' : legacyRouteHints.route ? 'frontmatter' : 'none';
  let tree;
  if (rootInfo.hostProvided) {
    const payload = Buffer.from(content);
    const digest = `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
    tree = {
      digest,
      files: [{
        path: 'SKILL.md',
        type: 'file',
        digest,
        size: payload.length,
      }],
    };
  } else {
    if (!digestCache.has(realPath)) digestCache.set(realPath, hashSkillTree(realPath));
    tree = await digestCache.get(realPath);
  }
  const issues = [];
  const syncConflictArtifacts = tree.files
    .filter((entry) => isSyncConflictArtifact(path.basename(entry.path)))
    .map((entry) => entry.path);
  if (!frontmatter.name) issues.push('missing frontmatter name');
  if (!description) issues.push('missing description');
  if (frontmatter.name && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.name)) {
    issues.push('frontmatter name is not lowercase kebab-case');
  }
  issues.push(...routeHints.issues.map((issue) => `route hints invalid: ${issue}`));
  if (syncConflictArtifacts.length) {
    issues.push(`${syncConflictArtifacts.length} sync conflict artifact(s)`);
  }
  const relativeSegments = normalizeRel(path.relative(rootInfo.root, discoveryPath))
    .split('/')
    .filter(Boolean);
  const hostNamespace = rootInfo.hostProvided && rootInfo.namespaceFromPath
    ? relativeSegments[0] || ''
    : '';
  return {
    skillId: normalizeSkillId(name),
    name,
    description,
    route: routeHints.route,
    routeSource,
    discoveryPath: normalizeRel(discoveryPath),
    realPath: normalizeRel(realPath),
    skillMdPath: normalizeRel(skillMdPath),
    surface: rootInfo.surface,
    surfaces: rootInfo.surfaces,
    scope: skillSourceScope(rootInfo),
    rootPath: normalizeRel(rootInfo.root),
    authority: Boolean(rootInfo.authority),
    project: rootInfo.project === true,
    projectRoot: rootInfo.projectRoot ? normalizeRel(rootInfo.projectRoot) : '',
    priority: rootInfo.priority,
    hostProvided: rootInfo.hostProvided === true,
    portable: rootInfo.portable !== false,
    hostNamespace,
    sourceKind,
    linkTarget,
    digest: tree.digest,
    skillMdDigest: tree.files.find((entry) => entry.path === 'SKILL.md')?.digest || '',
    fileCount: tree.files.filter((entry) => entry.type === 'file').length,
    syncConflictArtifacts,
    issues,
  };
}

async function scanRoot(rootInfo, options = {}) {
  const maxDepth = Number(options.maxDepth ?? 4);
  const definitions = [];
  const candidates = [];
  const issues = [];
  const rootRealPath = await safeRealpath(rootInfo.root);
  if (!rootRealPath) {
    return {
      ...rootInfo,
      path: normalizeRel(rootInfo.root),
      realPath: '',
      exists: false,
      scope: skillSourceScope(rootInfo),
      definitions,
      issues,
    };
  }

  async function walk(discoveryPath, depth, ancestors) {
    let stat;
    try {
      stat = await fs.lstat(discoveryPath);
    } catch (error) {
      issues.push({
        kind: 'unreadable-path',
        path: normalizeRel(discoveryPath),
        message: error.message,
      });
      return;
    }
    let sourceKind = 'directory';
    let linkTarget = '';
    let resolved = discoveryPath;
    if (stat.isSymbolicLink()) {
      sourceKind = 'symlink';
      linkTarget = await fs.readlink(discoveryPath);
      resolved = await safeRealpath(discoveryPath);
      if (!resolved) {
        issues.push({
          kind: 'broken-symlink',
          path: normalizeRel(discoveryPath),
          target: linkTarget,
          message: 'symlink target does not exist',
        });
        return;
      }
      stat = await fs.stat(discoveryPath);
    }
    if (!stat.isDirectory()) return;
    const normalizedResolved = normalizeRel(resolved);
    if (ancestors.has(normalizedResolved)) {
      issues.push({
        kind: 'symlink-cycle',
        path: normalizeRel(discoveryPath),
        target: linkTarget,
        message: 'directory resolves to an ancestor',
      });
      return;
    }
    const skillMdPath = path.join(discoveryPath, 'SKILL.md');
    try {
      const skillStat = await fs.stat(skillMdPath);
      if (skillStat.isFile()) {
        candidates.push({ discoveryPath, sourceKind, linkTarget });
        return;
      }
    } catch {
      // This directory is a container rather than a skill.
    }
    if (depth >= maxDepth) {
      issues.push({
        kind: 'max-depth',
        path: normalizeRel(discoveryPath),
        message: `scan stopped at depth ${maxDepth}`,
      });
      return;
    }
    const nextAncestors = new Set(ancestors);
    nextAncestors.add(normalizedResolved);
    let entries;
    try {
      entries = await fs.readdir(discoveryPath, { withFileTypes: true });
    } catch (error) {
      issues.push({
        kind: 'unreadable-directory',
        path: normalizeRel(discoveryPath),
        message: error.message,
      });
      return;
    }
    entries.sort((a, b) => compareText(a.name, b.name));
    for (const entry of entries) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      await walk(path.join(discoveryPath, entry.name), depth + 1, nextAncestors);
    }
  }

  await walk(rootInfo.root, 0, new Set());
  const digestCache = options.digestCache || new Map();
  const concurrency = Math.max(1, Number(options.hashConcurrency || 8));
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, candidates.length) }, async () => {
    while (cursor < candidates.length) {
      const index = cursor;
      cursor += 1;
      const candidate = candidates[index];
      definitions[index] = await buildDefinition(
        candidate.discoveryPath,
        rootInfo,
        candidate.sourceKind,
        candidate.linkTarget,
        digestCache,
      );
    }
  });
  await Promise.all(workers);
  return {
    ...rootInfo,
    path: normalizeRel(rootInfo.root),
    realPath: normalizeRel(rootRealPath),
    exists: true,
    scope: skillSourceScope(rootInfo),
    definitions,
    issues,
  };
}

export async function collectSkillsInventory(options = {}) {
  const roots = options.roots || defaultSkillRoots(options);
  const digestCache = new Map();
  const scannedRoots = await Promise.all(roots.map((rootInfo) => scanRoot(rootInfo, {
    ...options,
    digestCache,
  })));
  const definitions = scannedRoots
    .flatMap((rootInfo) => rootInfo.definitions)
    .sort((a, b) => (
      a.priority - b.priority
      || compareText(a.skillId, b.skillId)
      || compareText(a.discoveryPath, b.discoveryPath)
    ));
  const issues = scannedRoots.flatMap((rootInfo) => rootInfo.issues);
  const seenSyncArtifacts = new Set();
  for (const definition of definitions) {
    for (const relativePath of definition.syncConflictArtifacts) {
      const key = `${definition.realPath}\0${relativePath}`;
      if (seenSyncArtifacts.has(key)) continue;
      seenSyncArtifacts.add(key);
      issues.push({
        kind: 'sync-conflict-artifact',
        path: normalizeRel(path.join(definition.discoveryPath, relativePath)),
        realPath: normalizeRel(path.join(definition.realPath, relativePath)),
        skillId: definition.skillId,
        message: 'cloud-sync conflict copy must be reconciled before this skill is considered healthy',
      });
    }
  }
  return {
    authorityRoot: normalizeRel(resolveSkillsLocation(options).authorityRoot),
    roots: scannedRoots,
    definitions,
    issues,
  };
}

export async function collectHostSkillsInventory(options = {}) {
  return collectSkillsInventory({
    ...options,
    roots: options.hostRoots || defaultHostSkillRoots(options),
    maxDepth: options.hostMaxDepth ?? 4,
  });
}
