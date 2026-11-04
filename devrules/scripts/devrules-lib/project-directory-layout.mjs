import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathExists } from './fs-actions.mjs';

export const PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION = 1;
export const PROJECT_DIRECTORY_CATALOG_SCHEMA_VERSION = 1;
export const PROJECT_DIRECTORY_RUNTIME_ROOT = 'devrules/runtime';

const CATALOG_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../templates/project-directory-contracts/catalog.json',
);
const EXTENSION_PATH = 'devrules/project-directory-contract.extend.json';

const INTENT_CATEGORY = Object.freeze({
  source: 'source', code: 'source', production: 'source',
  test: 'tests', tests: 'tests', fixture: 'tests', fixtures: 'tests', snapshot: 'tests',
  doc: 'docs', docs: 'docs', documentation: 'docs',
  asset: 'assets', assets: 'assets', resource: 'assets', resources: 'assets',
  tool: 'tooling', tooling: 'tooling', script: 'tooling', scripts: 'tooling',
  config: 'config', configuration: 'config',
  generated: 'generated', codegen: 'generated',
  build: 'build', binary: 'build', artifact: 'build', artifacts: 'build',
  report: 'reports', reports: 'reports', coverage: 'reports', junit: 'reports',
  log: 'logs', logs: 'logs',
  cache: 'cache',
  temp: 'temp', tmp: 'temp', scratch: 'temp', sandbox: 'temp',
});

const ROOT_TRANSIENT_FILE_RULES = [
  { category: 'tests', pattern: /(?:^|[._-])(?:test|spec)\.(?:[cm]?[jt]sx?|py|rs|go|swift|kt)$/i },
  { category: 'reports', pattern: /^(?:coverage|test-results?|junit|playwright-report)(?:[._-].*)?$/i },
  { category: 'logs', pattern: /\.log(?:\.\d+)?$/i },
  { category: 'temp', pattern: /(?:\.tmp$|\.temp$|^tmp[._-]|^scratch[._-]|^debug[._-])/i },
];
const ROOT_TRANSIENT_DIR_RULES = [
  { category: 'reports', names: new Set(['coverage', 'test-results', 'playwright-report', 'reports']) },
  { category: 'logs', names: new Set(['logs']) },
  { category: 'temp', names: new Set(['tmp', 'temp', '.tmp']) },
];

export function normalizeRel(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/g, '');
}

function isWithin(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

export function unique(values) {
  return [...new Set((values || []).map(normalizeRel).filter(Boolean))];
}

function mergeProfile(base, overlay) {
  const roots = { ...(base.roots || {}) };
  for (const [category, values] of Object.entries(overlay.roots || {})) {
    roots[category] = unique([...values, ...(roots[category] || [])]);
  }
  return {
    ...base,
    ...overlay,
    roots,
    rootFiles: unique([...(base.rootFiles || []), ...(overlay.rootFiles || [])]),
    signals: [...(base.signals || []), ...(overlay.signals || [])],
  };
}

function resolveCatalogProfile(catalog, id, stack = []) {
  const raw = catalog.profiles?.[id];
  if (!raw) throw new Error(`unknown project directory profile: ${id}`);
  if (stack.includes(id)) throw new Error(`cyclic project directory profile inheritance: ${[...stack, id].join(' -> ')}`);
  let result = {};
  for (const parent of raw.extends || []) {
    result = mergeProfile(result, resolveCatalogProfile(catalog, parent, [...stack, id]));
  }
  return { id, ...mergeProfile(result, raw) };
}

export async function loadProjectDirectoryCatalog(options = {}) {
  const catalogPath = path.resolve(String(options.catalogPath || CATALOG_PATH));
  const catalog = await readJson(catalogPath);
  if (!catalog || catalog.schemaVersion !== PROJECT_DIRECTORY_CATALOG_SCHEMA_VERSION) {
    throw new Error(`invalid project directory catalog: ${catalogPath}`);
  }
  if (!catalog.profiles?.generic) throw new Error('project directory catalog requires generic profile');
  for (const id of Object.keys(catalog.profiles)) resolveCatalogProfile(catalog, id);
  return { ...catalog, catalogPath };
}

async function walkNames(root, maxDepth = 3) {
  const result = [];
  async function walk(current, rel, depth) {
    if (depth > maxDepth) return;
    let entries = [];
    try { entries = await fs.readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'devrules') continue;
      const childRel = normalizeRel(path.join(rel, entry.name));
      result.push({ path: childRel, type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other' });
      if (entry.isDirectory()) await walk(path.join(current, entry.name), childRel, depth + 1);
    }
  }
  await walk(root, '', 0);
  return result;
}

function signalMatch(signal, inventory) {
  const wanted = normalizeRel(signal.path || '');
  if (signal.type === 'file') return inventory.some((entry) => entry.type === 'file' && entry.path === wanted);
  if (signal.type === 'directory') return inventory.some((entry) => entry.type === 'directory' && entry.path === wanted);
  if (signal.type === 'suffix') {
    const suffix = normalizeRel(signal.suffix || '');
    return inventory.some((entry) => entry.path.endsWith(suffix));
  }
  return false;
}

export async function detectProjectDirectoryProfile(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const catalog = options.catalog || await loadProjectDirectoryCatalog(options);
  const inventory = await walkNames(repo, 3);
  const scored = [];
  for (const id of Object.keys(catalog.profiles)) {
    if (id === 'generic') continue;
    const profile = resolveCatalogProfile(catalog, id);
    // Layout inheritance is not evidence that the child technology is present.
    // For example package.json alone must not select WeChat, Tauri or React Native.
    const matches = (catalog.profiles[id].signals || []).filter((signal) => signalMatch(signal, inventory));
    const score = matches.reduce((sum, signal) => sum + Number(signal.weight || 1), 0);
    if (score > 0) scored.push({ id, score, priority: Number(profile.priority || 0), matches });
  }
  scored.sort((left, right) => right.score - left.score || right.priority - left.priority || left.id.localeCompare(right.id));
  const selected = options.profile || scored[0]?.id || 'generic';
  if (!catalog.profiles[selected]) throw new Error(`unknown requested project directory profile: ${selected}`);
  return {
    schemaVersion: PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION,
    repo,
    selected,
    confidence: selected === 'generic' ? 'fallback' : scored[0]?.score >= 120 ? 'high' : 'medium',
    candidates: scored.slice(0, 5),
  };
}

function validateExtension(extension) {
  if (!extension) return { schemaVersion: 1, roots: {}, exceptions: [] };
  if (extension.schemaVersion !== 1) throw new Error('directory contract extension schemaVersion must be 1');
  const roots = {};
  for (const [category, values] of Object.entries(extension.roots || {})) {
    if (!Array.isArray(values)) throw new Error(`directory contract extension roots.${category} must be an array`);
    roots[category] = values.map((value) => validateRelativePath(value, `roots.${category}`));
  }
  const exceptions = (extension.exceptions || []).map((item, index) => {
    if (!item || typeof item !== 'object') throw new Error(`directory contract exception ${index} must be an object`);
    const exceptionPath = validateRelativePath(item.path, `exceptions[${index}].path`);
    if (['.', '*'].includes(exceptionPath) || !item.reason || !item.owner || !item.expiresAt) {
      throw new Error(`directory contract exception ${index} must be narrow and include reason, owner, and expiresAt`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.expiresAt)) throw new Error(`directory contract exception ${index} has invalid expiresAt`);
    return { ...item, path: exceptionPath, intent: item.intent ? String(item.intent) : undefined };
  });
  return { ...extension, roots, exceptions };
}

export function validateRelativePath(value, field = 'path') {
  const raw = String(value || '');
  const normalized = normalizeRel(raw);
  if (
    !normalized
    || path.isAbsolute(raw)
    || /^[A-Za-z]:[\\/]/.test(raw)
    || raw.startsWith('\\\\')
    || raw.startsWith('//')
    || raw.includes('\0')
  ) throw new Error(`${field} must be a non-empty repository-relative path`);
  if (normalized.split('/').some((part) => part === '.' || part === '..' || part === '')) {
    throw new Error(`${field} escapes the repository`);
  }
  return normalized;
}

async function existingRoots(repo, values) {
  const found = [];
  for (const value of unique(values)) {
    if (await pathExists(path.join(repo, value))) found.push(value);
  }
  return found;
}

export async function resolveProjectDirectoryContract(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const catalog = options.catalog || await loadProjectDirectoryCatalog(options);
  const extensionPath = path.join(repo, EXTENSION_PATH);
  const extension = validateExtension(options.extension ?? await readJson(extensionPath));
  const detection = await detectProjectDirectoryProfile(repo, {
    ...options,
    catalog,
    profile: options.profile || extension.profile,
  });
  const profile = resolveCatalogProfile(catalog, detection.selected);
  const roots = {};
  for (const category of catalog.categories) {
    const declared = unique([...(profile.roots?.[category] || []), ...(extension.roots?.[category] || [])]);
    const existing = await existingRoots(repo, declared);
    roots[category] = {
      canonical: declared,
      active: existing.length ? existing : declared.slice(0, 1),
      existing,
    };
  }
  return {
    schemaVersion: PROJECT_DIRECTORY_CONTRACT_SCHEMA_VERSION,
    catalogVersion: catalog.catalogVersion,
    profile: detection.selected,
    profileLabel: profile.label,
    confidence: detection.confidence,
    candidates: detection.candidates,
    runtimeRoot: normalizeRel(catalog.runtimeRoot || PROJECT_DIRECTORY_RUNTIME_ROOT),
    roots,
    rootFiles: unique(profile.rootFiles || []),
    exceptions: extension.exceptions || [],
    extensionPath: EXTENSION_PATH,
  };
}

function categoryForIntent(intent) {
  return INTENT_CATEGORY[String(intent || '').toLowerCase()] || null;
}

function pathMatchesRoot(target, root) {
  const normalizedTarget = normalizeRel(target);
  const normalizedRoot = normalizeRel(root);
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}/`);
}

function validException(exception, target, category, today = new Date().toISOString().slice(0, 10)) {
  if (exception.expiresAt < today) return false;
  const exceptionCategory = exception.intent ? categoryForIntent(exception.intent) || String(exception.intent) : null;
  if (exceptionCategory && exceptionCategory !== category) return false;
  return pathMatchesRoot(target, exception.path);
}

async function nearestExistingAncestor(target) {
  let current = target;
  while (true) {
    try { return await fs.realpath(current); } catch { /* keep walking */ }
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export async function guardProjectDirectoryPath(repoPath, targetPath, intent, options = {}) {
  const repo = path.resolve(repoPath);
  const raw = String(targetPath || '');
  if (path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('\\\\') || raw.startsWith('//')) {
    return { allowed: false, rule: 'relative-path-required', reason: 'Agent-created project files must use repository-relative paths.' };
  }
  let target;
  try { target = validateRelativePath(raw, 'targetPath'); } catch (error) {
    return { allowed: false, rule: 'repository-boundary', reason: error.message };
  }
  const repoReal = await fs.realpath(repo).catch(() => repo);
  const ancestorReal = await nearestExistingAncestor(path.join(repo, target));
  if (ancestorReal && !isWithin(repoReal, ancestorReal)) {
    return { allowed: false, rule: 'symlink-escape', reason: 'The target resolves through a symlink outside the repository.' };
  }
  const contract = options.contract || await resolveProjectDirectoryContract(repo, options);
  const category = categoryForIntent(intent);
  const exception = contract.exceptions.find((item) => validException(item, target, category, options.today));
  if (exception) return { allowed: true, rule: 'scoped-exception', category, target, exception };
  if (!target.includes('/') && contract.rootFiles.includes(target)) {
    return { allowed: true, rule: 'approved-root-file', category, target };
  }
  if (!category) {
    return { allowed: false, rule: 'intent-required', reason: 'A known file intent is required before creating or moving a file.', target };
  }
  const allowedRoots = contract.roots[category]?.active || [];
  if (allowedRoots.some((root) => pathMatchesRoot(target, root))) {
    return { allowed: true, rule: 'contract-root', category, target, allowedRoots };
  }
  const basename = path.posix.basename(target);
  const suggestedRoot = allowedRoots[0] || contract.roots[category]?.canonical?.[0] || contract.runtimeRoot;
  return {
    allowed: false,
    rule: target.includes('/') ? 'wrong-directory' : 'root-pollution',
    reason: `${category} content must be placed under a directory owned by that category.`,
    category,
    target,
    allowedRoots,
    suggestedPath: normalizeRel(path.posix.join(suggestedRoot, basename)),
  };
}

export async function scanProjectDirectoryViolations(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const contract = options.contract || await resolveProjectDirectoryContract(repo, options);
  let entries = [];
  try { entries = await fs.readdir(repo, { withFileTypes: true }); } catch { return []; }
  const violations = [];
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'devrules') continue;
    const rel = normalizeRel(entry.name);
    if (entry.isFile()) {
      if (contract.rootFiles.includes(rel)) continue;
      const matched = ROOT_TRANSIENT_FILE_RULES.find((rule) => rule.pattern.test(entry.name));
      if (matched) {
        const guard = await guardProjectDirectoryPath(repo, rel, matched.category, { ...options, contract });
        if (!guard.allowed) violations.push({ severity: 'warning', path: rel, kind: 'root-transient-file', category: matched.category, suggestedPath: guard.suggestedPath });
      }
    } else if (entry.isDirectory()) {
      const matched = ROOT_TRANSIENT_DIR_RULES.find((rule) => rule.names.has(entry.name));
      if (matched) {
        const allowed = (contract.roots[matched.category]?.active || []).some((root) => pathMatchesRoot(rel, root));
        if (!allowed) violations.push({ severity: 'warning', path: rel, kind: 'root-transient-directory', category: matched.category, suggestedPath: contract.roots[matched.category]?.active?.[0] });
      }
    }
  }
  return violations;
}
