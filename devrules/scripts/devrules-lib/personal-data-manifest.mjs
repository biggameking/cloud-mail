import fs from 'node:fs/promises';
import path from 'node:path';

import { scanForSecretMaterial } from './developer-services-secret-scan.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './repo-init-assets.mjs';

const ALLOWED_CLASSIFICATIONS = new Set([
  'personal-account-operational-data',
  'personal-device-inventory',
  'personal-project-portfolio',
  'personal-workspace-inventory',
]);

const TEXT_EXTENSIONS = new Set(['.json', '.md', '.txt']);
const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
  /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/]+:[^\s@]+@/i,
  /\b(?:gh[pousr]_|github_pat_|sk_live_|sk_test_|sb_secret_|xox[baprs]-)[A-Za-z0-9_-]{12,}\b/,
  /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{20,}\b/,
  /\bAIza[A-Za-z0-9_-]{30,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
];

function issue(issues, code, message) {
  issues.push({ code: `personal-data-${code}`, message });
}

async function inspectPath(root, relativePath, issues) {
  let state;
  let current = root;
  for (const segment of relativePath.split('/')) {
    current = path.join(current, segment);
    try { state = await fs.lstat(current); }
    catch (error) {
      issue(issues, error.code === 'ENOENT' ? 'path-missing' : 'path-unreadable', `${relativePath}: ${error.code || 'read failed'}`);
      return null;
    }
    if (state.isSymbolicLink()) {
      issue(issues, 'symlink-forbidden', `${relativePath} must not traverse a symbolic link`);
      return null;
    }
  }
  return state;
}

async function filesUnder(root, relativePath, issues) {
  const absolute = path.join(root, relativePath);
  const entries = await fs.readdir(absolute, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.posix.join(relativePath.split(path.sep).join('/'), entry.name);
    if (entry.isSymbolicLink()) issue(issues, 'symlink-forbidden', `${relative} must not be a symbolic link`);
    else if (entry.isDirectory()) files.push(...await filesUnder(root, relative, issues));
    else if (entry.isFile()) files.push(relative);
    else issue(issues, 'file-kind-invalid', `${relative} must be a regular file or directory`);
  }
  return files;
}

function sharedTemplatePath(relative) {
  return TEMPLATE_SYNC_ROOT_FILES.some((file) => file === relative || file.startsWith(`${relative}/`))
    || TEMPLATE_SYNC_DIRS.some((directory) => relative === directory || relative.startsWith(`${directory}/`));
}

function privateTextFindings(text) {
  const findings = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const assignment = line.replace(/[*`]/g, '').match(/^\s*(?:[-*]\s+)?(?:export\s+)?(?:\{\s*)?["']?((?:[A-Z0-9]+_)*(?:TOKEN|SECRET|PASSWORD|PASSWD|COOKIE|AUTHORIZATION|PRIVATE[_ -]?KEY|API[_ -]?KEY|ACCESS[_ -]?KEY)(?:_[A-Z0-9]+)*)["']?\s*[:=]\s*(.+)$/i);
    const value = assignment?.[2].trim().replace(/^[`"']|[`"',;]$/g, '');
    const placeholder = value !== undefined && /^(?:<[^>]+>|\$\{[A-Z0-9_]+\}|\$[A-Z0-9_]+|example|placeholder|redacted|omitted|none|not[- ](?:stored|recorded)|unknown)$/i.test(value);
    if (SECRET_PATTERNS.some((pattern) => pattern.test(line)) || (assignment && !placeholder && value)) {
      findings.push(`line ${index + 1}: possible credential material; keep only a non-secret reference`);
    }
  }
  return findings;
}

async function auditDeclaredFile(root, relative, issues) {
  if (!TEXT_EXTENSIONS.has(path.posix.extname(relative).toLowerCase())
    || /(^|\/)\.env(?:\.|$)/i.test(relative)) {
    issue(issues, 'file-type-forbidden', `${relative}: personal records must be JSON, Markdown or text, never environment files, media or backups`);
    return;
  }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(path.join(root, relative))); }
  catch { issue(issues, 'text-unreadable', `${relative} is not readable UTF-8 text`); return; }
  if (text.includes('\0')) {
    issue(issues, 'file-type-forbidden', `${relative} contains binary data`);
    return;
  }
  for (const finding of privateTextFindings(text)) issue(issues, 'secret-material', `${relative}:${finding}`);
  if (path.posix.extname(relative).toLowerCase() !== '.json') return;
  let record;
  try { record = JSON.parse(text); }
  catch { issue(issues, 'json-invalid', `${relative} is not valid JSON`); return; }
  if (scanForSecretMaterial(record, { filePath: relative }).length) {
    // Do not echo user-controlled field names or invalid JSON excerpts.
    issue(issues, 'secret-material', `${relative}: forbidden credential field or value`);
  }
}

async function collectEntry(root, entry, index, seen, issues) {
  const relative = String(entry?.path || '');
  const normalized = path.posix.normalize(relative);
  if (!relative || relative.includes('\\') || path.posix.isAbsolute(relative) || path.win32.isAbsolute(relative)
    || normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized !== relative) {
    issue(issues, 'path-invalid', `entries[${index}].path must be a canonical relative path inside the devrules root`);
    return [];
  }
  if (seen.has(normalized)) issue(issues, 'path-duplicate', `${normalized} is declared more than once`);
  seen.add(normalized);
  if (!ALLOWED_CLASSIFICATIONS.has(entry?.classification)) issue(issues, 'classification-invalid', `${normalized} has an unsupported classification`);
  if (sharedTemplatePath(normalized)) {
    issue(issues, 'project-payload-forbidden', `${normalized} overlaps the application template payload`);
    return [];
  }
  const state = await inspectPath(root, normalized, issues);
  if (!state) return [];
  if (state.isDirectory() && entry.recursive === true) return filesUnder(root, normalized, issues);
  issue(issues, 'recursive-required', `${normalized}: manifest entries must name directories with recursive=true`);
  return [];
}

export async function auditPersonalDataManifest(rootPath) {
  const root = path.resolve(rootPath);
  const manifestPath = path.join(root, 'personal-data.json');
  const issues = [];
  let manifest = null;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  } catch {
    return {
      schemaVersion: 1,
      status: 'fail',
      manifestPath,
      declaredFiles: [],
      issues: [{ code: 'personal-data-manifest-unreadable', message: 'personal-data.json is unreadable or invalid JSON' }],
    };
  }
  if (manifest?.schemaVersion !== 1 || manifest?.recordType !== 'devrules-personal-data-manifest') {
    issues.push({ code: 'personal-data-manifest-identity', message: 'personal-data.json must be a schemaVersion 1 devrules-personal-data-manifest' });
  }
  if (manifest?.repositoryVisibilityRequired !== 'private') {
    issues.push({ code: 'personal-data-private-repository-required', message: 'personal data requires a private source repository' });
  }
  const template = await fs.readFile(path.join(root, 'template.json'), 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  if (template?.gitHosting?.visibility !== 'private') {
    issues.push({ code: 'personal-data-repository-not-private', message: 'template.json must declare gitHosting.visibility=private' });
  }
  const sync = manifest?.syncPolicy;
  if (sync?.authority !== 'mutable-source-git'
    || !Array.isArray(sync?.destinations)
    || !sync.destinations.includes('immutable-device-runtime')
    || !Array.isArray(sync?.excludedDestinations)
    || !sync.excludedDestinations.includes('project-template-payload')
    || sync?.secretMaterialAllowed !== false) {
    issues.push({ code: 'personal-data-sync-policy', message: 'personal data must sync from mutable source Git to immutable device runtimes, stay out of project template payloads, and forbid secrets' });
  }
  const entries = Array.isArray(manifest?.entries) ? manifest.entries : [];
  if (!entries.length) issues.push({ code: 'personal-data-entries-required', message: 'at least one personal-data entry is required' });
  const declaredFiles = [];
  const seen = new Set();
  for (const [index, entry] of entries.entries()) {
    declaredFiles.push(...await collectEntry(root, entry, index, seen, issues));
  }
  const uniqueDeclaredFiles = [...new Set(declaredFiles)].sort();
  for (const relative of uniqueDeclaredFiles) await auditDeclaredFile(root, relative, issues);
  const personalRoot = await fs.lstat(path.join(root, 'personal-records')).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (personalRoot?.isSymbolicLink()) issue(issues, 'symlink-forbidden', 'personal-records must not be a symbolic link');
  else if (personalRoot?.isDirectory()) {
    for (const relative of await filesUnder(root, 'personal-records', issues)) {
      if (!uniqueDeclaredFiles.includes(relative)) {
        issue(issues, 'record-undeclared', `${relative} must be classified before publication`);
      }
    }
  }
  const recordDirectories = await fs.readdir(path.join(root, 'registry'), { withFileTypes: true })
    .then((items) => items.filter((entry) => entry.isDirectory() && entry.name.endsWith('-records')).map((entry) => `registry/${entry.name}`))
    .catch(() => []);
  for (const directory of recordDirectories) {
    if (!seen.has(directory)) issues.push({ code: 'personal-data-record-directory-undeclared', message: `${directory} must be classified in personal-data.json` });
  }
  return {
    schemaVersion: 1,
    status: issues.length ? 'fail' : 'pass',
    manifestPath,
    declaredFiles: uniqueDeclaredFiles,
    classifications: entries.map(({ path: entryPath, classification }) => ({ path: entryPath, classification })),
    syncPolicy: sync || null,
    issues,
  };
}
