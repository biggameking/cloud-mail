import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const I18N_TOOL_VERSION = '1.0.0';
export const DEFAULT_REPORT_DIR = 'devrules/reports/i18n';
export const DEFAULT_SOURCE_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.swift', '.m', '.mm', '.kt', '.kts', '.java', '.dart',
  '.md', '.mdx', '.html', '.htm', '.xml', '.storyboard', '.xib', '.py', '.rb', '.php',
];
export const DEFAULT_RESOURCE_PATTERNS = [
  '**/*.xcstrings',
  '**/*.strings',
  '**/*.stringsdict',
  '**/{locales,locale,i18n,l10n,translations}/**/*.{json,jsonc,yaml,yml}',
  '**/*.arb',
  '**/values*/strings.xml',
  '**/values*/plurals.xml',
  '**/{locale,locales}/**/*.{po,pot}',
];
export const DEFAULT_EXCLUDE_PATTERNS = [
  '**/.git/**', '**/.hg/**', '**/.svn/**', '**/node_modules/**',
  '**/.next/**', '**/.nuxt/**', '**/.svelte-kit/**', '**/.turbo/**',
  '**/dist/**', '**/build/**', '**/Build/**', '**/coverage/**',
  '**/.build/**', '**/DerivedData/**', '**/Pods/**', '**/vendor/**',
  '**/target/**', '**/devrules/reports/**', '**/.omx/**', '**/.codex/**',
  '**/__tests__/**', '**/tests/**', '**/Tests/**', '**/fixtures/**',
  '**/*.test.*', '**/*.spec.*',
  '**/*.min.js', '**/*.map', '**/*.snap', '**/._*',
];
export const DEFAULT_SOURCE_ROOTS = [
  'src', 'app', 'apps', 'Apps', 'components', 'pages', 'packages', 'Packages',
  'Sources', 'Resources', 'lib', 'content', 'public',
];
export const REVIEW_RISK_KINDS = ['legal', 'billing', 'privacy', 'security', 'brand'];

export function normalizeRelPath(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\/+/, '').replace(/\/+/g, '/');
}

export function assertSafeRelativePath(value, label = 'path') {
  const normalized = normalizeRelPath(value);
  if (!normalized || normalized === '.') throw new Error(`${label} must be a non-empty repository-relative path`);
  if (path.posix.isAbsolute(normalized) || path.win32.isAbsolute(String(value))) {
    throw new Error(`${label} must be repository-relative: ${value}`);
  }
  const parts = normalized.split('/');
  if (parts.includes('..') || parts.includes('')) throw new Error(`${label} escapes or is malformed: ${value}`);
  return normalized;
}

export function resolveRepoPath(repoPath, relativePath, label = 'path') {
  const relPath = assertSafeRelativePath(relativePath, label);
  const root = path.resolve(repoPath);
  const absolute = path.resolve(root, ...relPath.split('/'));
  if (absolute !== root && !absolute.startsWith(`${root}${path.sep}`)) {
    throw new Error(`${label} escapes repository: ${relativePath}`);
  }
  return absolute;
}

export function assertReportPath(relativePath, reportDir, label) {
  const safePath = assertSafeRelativePath(relativePath, label);
  const safeReportDir = assertSafeRelativePath(reportDir, 'i18n.reportDir').replace(/\/+$/, '');
  if (safePath !== safeReportDir && !safePath.startsWith(`${safeReportDir}/`)) {
    throw new Error(`${label} must stay inside i18n.reportDir (${safeReportDir}): ${safePath}`);
  }
  return safePath;
}

export function toArray(value) {
  if (Array.isArray(value)) return value.filter((item) => item != null).map(String);
  if (value == null || value === '') return [];
  return [String(value)];
}

export function uniqueStrings(values) {
  return [...new Set(values.map((value) => String(value).trim()).filter(Boolean))];
}

export function stableHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function shortHash(value) {
  return stableHash(value).slice(0, 12);
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function readJsonIfExists(filePath) {
  try {
    return JSON.parse(await readFileRetry(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new Error(`Failed to read JSON ${filePath}: ${error.message}`, { cause: error });
  }
}

export async function readFileRetry(filePath, encoding = 'utf8') {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await fs.readFile(filePath, encoding);
    } catch (error) {
      lastError = error;
      if (!['EBUSY', 'EPERM'].includes(error.code) || attempt === 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw lastError;
}

export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.tmp-${process.pid}`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(temporary, filePath);
}

export async function safeStat(filePath) {
  try {
    return await fs.stat(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function pathExists(filePath) {
  return Boolean(await safeStat(filePath));
}

function braceExpand(pattern) {
  const match = pattern.match(/\{([^{}]+)\}/);
  if (!match) return [pattern];
  const before = pattern.slice(0, match.index);
  const after = pattern.slice((match.index || 0) + match[0].length);
  return match[1].split(',').flatMap((part) => braceExpand(`${before}${part.trim()}${after}`));
}

function escapeRegex(char) {
  return /[\\^$+?.()|[\]{}]/.test(char) ? `\\${char}` : char;
}

export function globToRegExp(pattern) {
  let source = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    const next = pattern[index + 1];
    if (char === '*') {
      if (next === '*') {
        if (pattern[index + 2] === '/') {
          source += '(?:.*/)?';
          index += 2;
        } else {
          source += '.*';
          index += 1;
        }
      } else {
        source += '[^/]*';
      }
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += escapeRegex(char);
    }
  }
  return new RegExp(`${source}$`);
}

export function expandPatterns(patterns, label = 'pattern') {
  return uniqueStrings(patterns.flatMap((pattern) => {
    const normalized = assertSafeRelativePath(pattern, label);
    return braceExpand(normalized);
  }));
}

function defaultSkipName(name) {
  return ['.git', '.hg', '.svn', 'node_modules', 'DerivedData', 'Build', 'build', 'dist', '.build']
    .includes(name) || name.startsWith('._');
}

export async function collectFiles(repoPath, options = {}) {
  const includeRegexes = expandPatterns(options.includePatterns || ['**/*'], 'include pattern').map(globToRegExp);
  const excludeRegexes = expandPatterns(options.excludePatterns || [], 'exclude pattern').map(globToRegExp);
  const extensions = new Set(options.extensions || []);
  const maxFiles = positiveInteger(options.maxFiles, 20000, 'maxFiles');
  const files = [];
  const issues = [];
  let matchedBeyondLimit = false;

  async function walk(directory) {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (error) {
      issues.push({
        code: 'unreadable_directory',
        path: normalizeRelPath(path.relative(repoPath, directory)) || '.',
        message: error.message,
      });
      return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const absolutePath = path.join(directory, entry.name);
      const relPath = normalizeRelPath(path.relative(repoPath, absolutePath));
      if (!relPath || defaultSkipName(entry.name) || excludeRegexes.some((regex) => regex.test(relPath))) continue;
      if (entry.isDirectory()) {
        await walk(absolutePath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (extensions.size && !extensions.has(path.posix.extname(relPath).toLowerCase())) continue;
      if (!includeRegexes.some((regex) => regex.test(relPath))) continue;
      if (files.length >= maxFiles) {
        matchedBeyondLimit = true;
        continue;
      }
      files.push(relPath);
    }
  }

  await walk(repoPath);
  if (matchedBeyondLimit) {
    const limitLabel = String(options.limitLabel || 'i18n.maxFiles');
    issues.push({
      code: 'scan_file_limit_exceeded',
      limit: maxFiles,
      message: `More than ${maxFiles} files matched; narrow the scan scope or raise ${limitLabel} explicitly.`,
    });
  }
  return { files, issues };
}

export function positiveInteger(value, fallback, label) {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(`${label} must be a positive integer`);
  return parsed;
}

export function lineNumberAtIndex(text, index) {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) if (text.charCodeAt(cursor) === 10) line += 1;
  return line;
}

export function normalizeLocale(value) {
  const raw = String(value || '').trim().replaceAll('_', '-');
  if (!raw) return '';
  const parts = raw.split('-');
  if (!/^[A-Za-z]{2,3}$/.test(parts[0])) return raw;
  return [
    parts[0].toLowerCase(),
    ...parts.slice(1).map((part) => part.length === 2 ? part.toUpperCase() : part),
  ].join('-');
}
