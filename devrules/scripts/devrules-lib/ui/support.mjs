import fs from 'node:fs/promises';
import path from 'node:path';
import {
  assertSafeRelativePath,
  collectFiles,
  globToRegExp,
  lineNumberAtIndex,
  normalizeRelPath,
  pathExists,
  positiveInteger,
  readFileRetry,
  readJsonIfExists,
  resolveRepoPath,
  safeStat,
  stableHash,
  stableJson,
  toArray,
  uniqueStrings,
  writeJson,
} from '../i18n/support.mjs';

export {
  assertSafeRelativePath,
  collectFiles,
  globToRegExp,
  lineNumberAtIndex,
  normalizeRelPath,
  pathExists,
  positiveInteger,
  readFileRetry,
  readJsonIfExists,
  resolveRepoPath,
  safeStat,
  stableHash,
  stableJson,
  toArray,
  uniqueStrings,
  writeJson,
};

export const UI_TOOL_VERSION = '2.1.0';
export const DEFAULT_UI_REPORT_DIR = 'devrules/reports/ui';
export const DEFAULT_UI_SOURCE_ROOTS = [
  'src', 'app', 'apps', 'Apps', 'components', 'pages', 'packages', 'Packages',
  'Sources', 'Resources', 'lib', 'content',
];
export const DEFAULT_UI_SOURCE_EXTENSIONS = [
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro',
  '.css', '.scss', '.sass', '.less',
  '.swift', '.m', '.mm', '.storyboard', '.xib',
  '.kt', '.kts', '.java', '.xml', '.dart',
  '.md', '.mdx', '.html', '.htm',
];
export const DEFAULT_UI_EXCLUDE_PATTERNS = [
  '**/.git/**', '**/.hg/**', '**/.svn/**', '**/node_modules/**',
  '**/.next/**', '**/.nuxt/**', '**/.svelte-kit/**', '**/.turbo/**',
  '**/dist/**', '**/build/**', '**/Build/**', '**/coverage/**',
  '**/.build/**', '**/DerivedData/**', '**/Pods/**', '**/vendor/**',
  '**/target/**', '**/devrules/reports/**', '**/.omx/**', '**/.codex/**', '**/.selftest/**',
  '**/__tests__/**', '**/tests/**', '**/Tests/**', '**/fixtures/**',
  '**/*.test.*', '**/*.spec.*', '**/*.min.js', '**/*.map', '**/*.snap', '**/._*',
];
export const UI_EVIDENCE_DIMENSIONS = ['visual', 'interaction', 'semantic', 'motion', 'accessibility', 'performance'];
export const DEFAULT_APPROVAL_DIMENSIONS = ['visual', 'interaction', 'accessibility'];

export function assertUiReportPath(value, reportDir, label) {
  const safePath = assertUiRelativePath(value, label);
  const safeReportDir = assertUiRelativePath(reportDir, 'ui.reportDir').replace(/\/+$/, '');
  if (safePath !== safeReportDir && !safePath.startsWith(`${safeReportDir}/`)) {
    throw new Error(`${label} must stay inside ui.reportDir (${safeReportDir}): ${safePath}`);
  }
  return safePath;
}

export function assertUiRelativePath(value, label = 'path') {
  // Kept as a named UI boundary so callers never have to rely on an i18n label.
  return assertSafeRelativePath(value, label);
}

export function reportAction(apply, relativePath) {
  return { action: apply ? 'write' : 'would_write', path: relativePath };
}

export function findingOrder(level) {
  if (level === 'blocker') return 0;
  if (level === 'review') return 1;
  return 2;
}

export function sortFindings(findings) {
  return findings.sort((left, right) => (
    findingOrder(left.level) - findingOrder(right.level)
    || String(left.rule || left.code || '').localeCompare(String(right.rule || right.code || ''))
    || String(left.path || '').localeCompare(String(right.path || ''))
    || Number(left.line || 0) - Number(right.line || 0)
    || String(left.surfaceId || '').localeCompare(String(right.surfaceId || ''))
  ));
}

export function contentDigest(entries) {
  return `sha256:${stableHash(stableJson(entries))}`;
}

export async function writeUiReport(repoPath, relativePath, value) {
  await writeUiJson(repoPath, relativePath, value, 'ui report path');
}

export async function readUiReport(repoPath, relativePath) {
  return readJsonIfExists(await resolveSafeRepoPath(repoPath, relativePath, 'ui report path'));
}

export async function writeUiJson(repoPath, relativePath, value, label = 'ui path') {
  const target = await resolveSafeRepoPath(repoPath, relativePath, label);
  await writeJson(target, value);
}

export async function resolveSafeRepoPath(repoPath, relativePath, label = 'ui path') {
  const safeRelative = assertSafeRelativePath(relativePath, label);
  const target = resolveRepoPath(repoPath, safeRelative, label);
  const root = path.resolve(repoPath);
  let cursor = root;
  for (const part of safeRelative.split('/')) {
    cursor = path.join(cursor, part);
    try {
      const stat = await fs.lstat(cursor);
      if (stat.isSymbolicLink()) {
        throw new Error(`${label} must not traverse a symbolic link: ${safeRelative}`);
      }
    } catch (error) {
      if (error.code === 'ENOENT') break;
      throw error;
    }
  }
  return target;
}
