import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const GOVERNED_TOP_LEVEL_DIRECTORIES = Object.freeze([
  '.cursor',
  '.github',
  '.selftest',
  'core-skills',
  'debug',
  'delivery',
  'design-hub',
  'docs',
  'evidence',
  'intelligence-kernel',
  'personal-records',
  'hooks',
  'integrations',
  'memory',
  'modules',
  'profiles',
  'references',
  'registry',
  'routing',
  'rules',
  'scripts',
  'templates',
  'workflows',
  'workrules',
]);

export const REQUIRED_ROOT_DOCUMENTS = Object.freeze([
  'README.md',
  'always-readme.md',
  'system-map.md',
]);

export const REQUIRED_NESTED_ANCHORS = Object.freeze([
  '.cursor/rules/README.md',
  '.github/PULL_REQUEST_TEMPLATE/README.md',
  '.selftest/src/README.md',
  'core-skills/library/README.md',
  'design-hub/knowledge/README.md',
  'design-hub/styles/README.md',
  'design-hub/experience-packs/README.md',
  'design-hub/evaluation/README.md',
  'docs/archive/README.md',
  'docs/debug-experience-system/README.md',
  'docs/debug-experience-system/design-materials/README.md',
  'docs/debug-experience-system/execution-plan/README.md',
  'docs/prd/README.md',
  'routing/domains/README.md',
  'scripts/repository-self-model/README.md',
]);

export const REQUIRED_SYSTEM_MAP_SECTIONS = Object.freeze([
  'map_schema: 2',
  'document_role: canonical_system_map',
  '## 1. Reading And Authority Contract',
  '## 2. State And Transition Model',
  '## 3. Whole-System Causal Graph',
  '## 4. Runtime Spine',
  '## 5. Routing Domain Index',
  '## 6. Subsystem Relationship Index',
  '## 7. Major Dynamic Scenarios',
  '## 9. Trigger Matrix',
  '## 10. Authority And Side-Effect Matrix',
  '## 14. Documentation Responsibility Topology',
  '## 15. Maintenance Contract',
]);

export const FORBIDDEN_PARALLEL_PATHS = Object.freeze([
  'devrules-map.md',
  'docs/development-progress.md',
  'docs/development-handoff.md',
  'docs/project-coordination.md',
  'docs/requirements-traceability.md',
  'docs/project-package.json',
  'docs/execution-plan',
  'docs/design-materials',
  'docs/oh-my-pi-comparative-research.md',
]);

export const REQUIRED_ROLE_MARKERS = Object.freeze([
  ['docs/README.md', '## Document Roles And Authority'],
  ['docs/archive/README.md', 'document_role: historical_archive'],
  ['docs/debug-experience-system/README.md', 'document_role: initiative_package'],
  ['docs/pi-plugin-capability-decoupling-plan.md', 'document_role: plan_status_index'],
  ['docs/deepseek-harness-integration-development-plan.md', 'document_role: plan_status_index'],
  ['rules/context-fractal.md', 'single canonical system map'],
  ['.github/PULL_REQUEST_TEMPLATE/devrules-feature.md', 'Document-role impact'],
]);

export const FUNCTIONAL_PREFIXES = Object.freeze([
  '.cursor/',
  '.github/',
  '.selftest/',
  'core-skills/',
  'debug/',
  'delivery/',
  'design-hub/',
  'hooks/',
  'integrations/',
  'intelligence-kernel/',
  'memory/',
  'modules/',
  'profiles/',
  'registry/',
  'routing/',
  'rules/',
  'scripts/',
  'templates/',
  'workflows/',
  'workrules/',
]);

const FUNCTIONAL_ROOT_FILES = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'always-readme.md',
  'config.json',
  'design-guard.allow.json',
  'design-readme.md',
  'design.config.json',
  'personal-data.json',
  'template.json',
]);

const STRUCTURAL_EXCLUDED_PREFIXES = Object.freeze([
  '.git/',
  '.selftest/out/',
  'delivery/changes/',
  'node_modules/',
  'dist/',
  'build/',
  '.cache/',
  '.tmp/',
]);

const GENERATED_EXACT_PATHS = new Set([
  'hooks/hooks.json',
  'routing/recovery-index.json',
]);
const GENERATED_PREFIXES = Object.freeze(['routing/cards/']);

function normalizeRepoPath(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/$/, '');
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function stat(target) {
  try {
    return await fs.stat(target);
  } catch {
    return null;
  }
}

async function readText(root, relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

// Current documents whose `node scripts/...` commands must name real files.
// Delivery packets, memory and archived audit records are history, not guidance.
const LIVE_DOCUMENT_ROOTS = Object.freeze(['always-readme.md', 'AGENTS.md', 'README.md', 'rules', 'workflows', 'references', 'docs']);
const HISTORICAL_DOCUMENT_PREFIXES = Object.freeze(['docs/repository-audit/']);
const SCRIPT_COMMAND = /\bnode\s+(?:devrules\/)?(scripts\/[A-Za-z0-9_./-]+\.m?js)\b/g;

async function liveMarkdownFiles(root, relative, found = []) {
  const info = await stat(path.join(root, relative));
  if (!info) return found;
  if (info.isFile()) {
    if (relative.endsWith('.md')) found.push(relative);
    return found;
  }
  if (!info.isDirectory() || HISTORICAL_DOCUMENT_PREFIXES.some((prefix) => `${relative}/`.startsWith(prefix))) return found;
  for (const entry of await fs.readdir(path.join(root, relative))) {
    if (!entry.startsWith('.')) await liveMarkdownFiles(root, `${relative}/${entry}`, found);
  }
  return found;
}

function issue(code, message, relativePath = null) {
  return { code, message, path: relativePath };
}

function referenceTokens(entry, isDirectory) {
  if (isDirectory) return [`\`${entry}/\``, `\`${entry}\``];
  return [`\`${entry}\``];
}

function hasReference(text, entry, isDirectory) {
  return referenceTokens(entry, isDirectory).some((token) => text.includes(token));
}

async function rootEntries(root) {
  try {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    const names = new Set(
      stdout
        .split('\0')
        .filter(Boolean)
        .map(normalizeRepoPath)
        .map((relativePath) => relativePath.split('/')[0])
        .filter((name) => name && name !== '.git'),
    );
    const result = [];
    for (const name of names) {
      const entryStat = await stat(path.join(root, name));
      if (!entryStat) continue;
      result.push({ name, isDirectory: entryStat.isDirectory() });
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    const entries = await fs.readdir(root, { withFileTypes: true });
    return entries
      .filter((entry) => entry.name !== '.git')
      .filter((entry) => !entry.name.startsWith('.repository-self-model-'))
      .map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}

function isGeneratedOrExcluded(relativePath) {
  const normalized = normalizeRepoPath(relativePath);
  return GENERATED_EXACT_PATHS.has(normalized)
    || GENERATED_PREFIXES.some((prefix) => normalized.startsWith(prefix))
    || STRUCTURAL_EXCLUDED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isDocumentationOnly(relativePath) {
  const normalized = normalizeRepoPath(relativePath);
  return normalized === 'CHANGELOG.md'
    || normalized.startsWith('docs/')
    || normalized.startsWith('references/')
    || normalized.endsWith('/README.md')
    || normalized === 'README.md'
    || normalized === 'system-map.md'
    || ['memory/decisions.md', 'memory/evolution-suggestions.md', 'registry/change-effectiveness-ledger.json'].includes(normalized)
    || normalized.startsWith('memory/archive/');
}

function isFunctionalPath(relativePath) {
  const normalized = normalizeRepoPath(relativePath);
  if (!normalized || isGeneratedOrExcluded(normalized) || isDocumentationOnly(normalized)) {
    return false;
  }
  return FUNCTIONAL_ROOT_FILES.has(normalized)
    || FUNCTIONAL_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

// system-map.md owns cross-subsystem triggers, dependencies, authority, state
// and effects (its Maintenance Contract). A machine cannot judge whether an
// edit changed a relationship, so this proxy requires the map when topology can
// change: a functional file is added, removed, renamed or copied, or a
// topology-bearing registry or always-on contract file is modified. Editing an
// existing implementation, rule body or test does not force a map edit; that
// rule previously made nearly every commit append prose to the map.
const TOPOLOGY_ROOT_FILES = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'always-readme.md',
  'config.json',
  'personal-data.json',
]);

const TOPOLOGY_REGISTRY_PATTERNS = Object.freeze([
  /^routing\/root\.json$/,
  /^routing\/adaptive-assurance-policy\.json$/,
  /^modules\/[^/]+\/module\.json$/,
  /^hooks\/[^/]+\.module\.json$/,
  /^hooks\/gate-registry\.json$/,
  /^scripts\/devrules-lib\/cli-command-registry\.mjs$/,
  /^delivery\/schema\//,
  /^registry\/[^/]+\.json$/,
]);

const TEST_ONLY_PATH = /(?:^|\/)(?:[^/]*-selftest|selftest|[^/]*-tests?|[^/]*-test-support)\.mjs$|(?:^|\/)fixtures\//;

function topologyChangingPaths(changedEntries) {
  const result = new Set();
  for (const entry of changedEntries || []) {
    const structural = /^[ADRC]/.test(String(entry.status || ''));
    for (const value of entry.paths || []) {
      const normalized = normalizeRepoPath(value);
      if (!isFunctionalPath(normalized) || TEST_ONLY_PATH.test(normalized)) continue;
      if (structural
        || TOPOLOGY_ROOT_FILES.has(normalized)
        || TOPOLOGY_REGISTRY_PATTERNS.some((pattern) => pattern.test(normalized))) {
        result.add(normalized);
      }
    }
  }
  return [...result];
}

function changedPathSet(changedEntries) {
  const result = new Set();
  for (const entry of changedEntries || []) {
    for (const value of entry.paths || []) {
      const normalized = normalizeRepoPath(value);
      if (normalized) result.add(normalized);
    }
  }
  return result;
}

async function nearestAnchorForStructuralPath(root, relativePath) {
  const normalized = normalizeRepoPath(relativePath);
  const segments = normalized.split('/');
  if (segments.length === 1) return 'README.md';

  for (let depth = segments.length - 1; depth >= 1; depth -= 1) {
    const candidateDirectory = segments.slice(0, depth).join('/');
    const candidate = `${candidateDirectory}/README.md`;
    if (candidate === normalized) continue;
    if (await exists(path.join(root, candidate))) return candidate;
  }
  return `${segments[0]}/README.md`;
}

export function parseNameStatus(text) {
  const entries = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields = line.split('\t');
    const status = fields[0];
    if (/^[RC]/.test(status)) {
      if (fields.length < 3) throw new Error(`invalid rename/copy status line: ${line}`);
      entries.push({ status, paths: [fields[1], fields[2]].map(normalizeRepoPath) });
    } else {
      if (fields.length < 2) throw new Error(`invalid name-status line: ${line}`);
      entries.push({ status, paths: [normalizeRepoPath(fields[1])] });
    }
  }
  return entries;
}

export async function readGitChangedEntries({ root, baseRef }) {
  if (!baseRef) return [];
  const { stdout } = await execFileAsync(
    'git',
    ['-C', root, 'diff', '--name-status', '--find-renames=50%', `${baseRef}...HEAD`],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  return parseNameStatus(stdout);
}

export async function auditRepositorySelfModel({ root, changedEntries = null }) {
  const resolvedRoot = path.resolve(root);
  const issues = [];

  for (const relativePath of REQUIRED_ROOT_DOCUMENTS) {
    if (!await exists(path.join(resolvedRoot, relativePath))) {
      issues.push(issue('missing-root-document', `required root document is missing: ${relativePath}`, relativePath));
    }
  }

  for (const relativePath of FORBIDDEN_PARALLEL_PATHS) {
    if (await exists(path.join(resolvedRoot, relativePath))) {
      issues.push(issue(
        'parallel-document-owner',
        `obsolete or parallel document owner must be merged, moved, or removed: ${relativePath}`,
        relativePath,
      ));
    }
  }

  const rootMarkdown = (await fs.readdir(resolvedRoot, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('-map.md'));
  for (const entry of rootMarkdown) {
    if (entry.name !== 'system-map.md') {
      issues.push(issue(
        'parallel-system-map',
        `system-map.md is the only allowed root system map; found ${entry.name}`,
        entry.name,
      ));
    }
  }

  for (const directory of GOVERNED_TOP_LEVEL_DIRECTORIES) {
    const directoryPath = path.join(resolvedRoot, directory);
    const directoryStat = await stat(directoryPath);
    if (!directoryStat?.isDirectory()) {
      issues.push(issue('missing-governed-directory', `governed top-level directory is missing: ${directory}`, directory));
      continue;
    }
    const readmePath = `${directory}/README.md`;
    if (!await exists(path.join(resolvedRoot, readmePath))) {
      issues.push(issue('missing-directory-readme', `governed directory lacks README: ${readmePath}`, readmePath));
    }
  }

  for (const relativePath of REQUIRED_NESTED_ANCHORS) {
    if (!await exists(path.join(resolvedRoot, relativePath))) {
      issues.push(issue('missing-nested-readme', `required semantic boundary lacks README: ${relativePath}`, relativePath));
    }
  }

  let rootReadme = '';
  if (await exists(path.join(resolvedRoot, 'README.md'))) {
    rootReadme = await readText(resolvedRoot, 'README.md');
  }
  let systemMap = '';
  if (await exists(path.join(resolvedRoot, 'system-map.md'))) {
    systemMap = await readText(resolvedRoot, 'system-map.md');
  }

  for (const entry of await rootEntries(resolvedRoot)) {
    if (rootReadme && !hasReference(rootReadme, entry.name, entry.isDirectory)) {
      issues.push(issue('root-index-missing-entry', `root README does not reference ${entry.name}`, 'README.md'));
    }
    // The tracked inventory catches new boundaries without maintaining a second
    // ever-growing allowlist. .devrules is the documented source-test receipt,
    // not a semantic subsystem; ignored device/runtime roots never enter here.
    if (entry.isDirectory && entry.name !== '.devrules' && !GOVERNED_TOP_LEVEL_DIRECTORIES.includes(entry.name)) {
      if (!await exists(path.join(resolvedRoot, entry.name, 'README.md'))) {
        issues.push(issue('missing-directory-readme', `new root boundary lacks README: ${entry.name}/README.md`, `${entry.name}/README.md`));
      }
      if (systemMap && !hasReference(systemMap, entry.name, true)) {
        issues.push(issue('system-map-missing-subsystem', `system map does not reference new subsystem ${entry.name}/`, 'system-map.md'));
      }
    }
  }

  for (const directory of GOVERNED_TOP_LEVEL_DIRECTORIES) {
    if (systemMap && !hasReference(systemMap, directory, true)) {
      issues.push(issue(
        'system-map-missing-subsystem',
        `system map does not reference governed subsystem ${directory}/`,
        'system-map.md',
      ));
    }
  }

  for (const marker of REQUIRED_SYSTEM_MAP_SECTIONS) {
    if (systemMap && !systemMap.includes(marker)) {
      issues.push(issue('system-map-missing-section', `system map lacks required marker: ${marker}`, 'system-map.md'));
    }
  }

  const maintenanceChecks = [
    ['always-readme.md', 'system-map.md'],
    ['always-readme.md', 'scripts/repository-self-model/audit.mjs'],
    ['rules/context-fractal.md', '## DevRules Source Repository Dogfood'],
    ['.github/PULL_REQUEST_TEMPLATE/devrules-feature.md', '## Self-model impact'],
    ['docs/README.md', 'system-map.md'],
  ];
  for (const [relativePath, marker] of maintenanceChecks) {
    if (!await exists(path.join(resolvedRoot, relativePath))) continue;
    const content = await readText(resolvedRoot, relativePath);
    if (!content.includes(marker)) {
      issues.push(issue('maintenance-hook-missing', `${relativePath} lacks maintenance marker: ${marker}`, relativePath));
    }
  }

  for (const document of (await Promise.all(LIVE_DOCUMENT_ROOTS.map((entry) => liveMarkdownFiles(resolvedRoot, entry)))).flat()) {
    const missing = new Set();
    for (const match of (await readText(resolvedRoot, document)).matchAll(SCRIPT_COMMAND)) {
      if (!await exists(path.join(resolvedRoot, match[1]))) missing.add(match[1]);
    }
    for (const script of missing) {
      issues.push(issue('dead-script-command', `${document} runs missing ${script}`, document));
    }
  }

  for (const [relativePath, marker] of REQUIRED_ROLE_MARKERS) {
    if (!await exists(path.join(resolvedRoot, relativePath))) continue;
    const content = await readText(resolvedRoot, relativePath);
    if (!content.includes(marker)) {
      issues.push(issue('document-role-missing', `${relativePath} lacks role marker: ${marker}`, relativePath));
    }
  }

  const entries = changedEntries || [];
  if (changedEntries) {
    const changed = changedPathSet(entries);
    const topology = topologyChangingPaths(entries);
    if (topology.length > 0 && !changed.has('system-map.md')) {
      issues.push(issue(
        'system-map-update-required',
        `topology-bearing paths changed without system-map.md: ${topology.join(', ')}`,
        'system-map.md',
      ));
    }

    for (const entry of entries) {
      if (!/^[ADRC]/.test(entry.status)) continue;
      for (const changedPath of entry.paths || []) {
        const normalized = normalizeRepoPath(changedPath);
        if (!normalized || normalized.endsWith('/README.md') || normalized === 'README.md') continue;
        if (isGeneratedOrExcluded(normalized)) continue;
        const anchor = await nearestAnchorForStructuralPath(resolvedRoot, normalized);
        if (!changed.has(anchor)) {
          issues.push(issue(
            'readme-update-required',
            `structural path ${normalized} changed without nearest anchor ${anchor}`,
            anchor,
          ));
        }
      }
    }
  }

  return {
    status: issues.length === 0 ? 'pass' : 'fail',
    root: resolvedRoot,
    issueCount: issues.length,
    issues,
    changedEntryCount: changedEntries ? changedEntries.length : 0,
  };
}
