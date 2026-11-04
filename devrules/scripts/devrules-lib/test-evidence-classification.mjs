import fs from 'node:fs/promises';
import path from 'node:path';

import {
  TEST_EVIDENCE_MANIFEST_RELATIVE_PATH,
  normalizeRelative,
} from './test-evidence-core.mjs';

export const DEFAULT_EXCLUDED_TEST_DIRECTORIES = new Set([
  '.git', '.gradle', '.idea', '.next', '.nuxt', '.pnpm-store', '.pytest_cache',
  '.svelte-kit', '.tox', '.venv', '.yarn', 'DerivedData', 'Pods', '__pycache__',
  'build', 'coverage', 'dist', 'node_modules', 'out', 'target', 'temp', 'tmp',
  'vendor', 'venv',
]);

const TEST_SOURCE_DIRECTORIES = new Set([
  '__tests__', 'e2e', 'integration-test', 'integration-tests', 'spec', 'specs',
  'test', 'tests', 'ui-test', 'ui-tests',
]);
const FIXTURE_DIRECTORIES = new Set([
  '__fixtures__', '__mocks__', 'fixture', 'fixtures', 'mock', 'mocks', 'stub',
  'stubs', 'test-data', 'testdata',
]);
const SNAPSHOT_DIRECTORIES = new Set(['__snapshots__', 'snapshot', 'snapshots']);
const GOLDEN_DIRECTORIES = new Set(['baseline', 'baselines', 'golden', 'goldens']);
const TEST_SOURCE_EXTENSIONS = new Set([
  '.bash', '.c', '.cc', '.cjs', '.cpp', '.cs', '.dart', '.feature', '.go', '.h',
  '.hpp', '.java', '.js', '.jsx', '.kt', '.kts', '.m', '.mjs', '.mm', '.php',
  '.ps1', '.py', '.rb', '.robot', '.rs', '.sh', '.swift', '.ts', '.tsx', '.zsh',
]);
const TEXT_TEST_EXTENSIONS = new Set([...TEST_SOURCE_EXTENSIONS, '.txt']);
export const MAX_TEST_INSPECTION_BYTES = 2 * 1024 * 1024;

// These are source maintenance/runtime copies, not the current source tests.
// A generic project's releases directory remains part of its test inventory.
export function sourceArchiveTestRoots(manifestText) {
  try {
    const manifest = JSON.parse(manifestText);
    return manifest.templateId === 'jojonax/devrules'
      && manifest.sourceRepository === 'https://github.com/biggameking/devrules'
      ? ['.devrules-source-journal', 'releases'] : [];
  } catch { return []; }
}

const DISABLED_TEST_PATTERNS = [
  { id: 'javascript-focused-or-disabled', expression: /\b(?:describe|it|test)\.(?:only|skip|todo)\s*\(|\b(?:xdescribe|xit|xtest)\s*\(/u },
  { id: 'python-disabled', expression: /@(?:pytest\.mark\.skip|unittest\.skip)\b|\bpytest\.skip\s*\(/u },
  { id: 'jvm-disabled', expression: /@Disabled\b/u },
  { id: 'swift-disabled', expression: /\bXCTSkip(?:If|Unless)?\s*\(/u },
  { id: 'go-disabled', expression: /\b(?:t|b)\.Skip(?:f|Now)?\s*\(/u },
  { id: 'rust-disabled', expression: /#\s*\[\s*ignore(?:\s*=|\s*\])/u },
  { id: 'bdd-focused', expression: /\b(?:fdescribe|fit|fcontext|focus:)\b/u },
];

function pathSegments(relativePath) {
  return normalizeRelative(relativePath).split('/').filter(Boolean);
}

function hasDirectory(relativePath, names) {
  return pathSegments(relativePath).slice(0, -1).some((segment) => names.has(segment));
}

function isTestSourcePath(relativePath, extension = path.posix.extname(relativePath).toLowerCase()) {
  if (!TEST_SOURCE_EXTENSIONS.has(extension)) return false;
  const normalized = normalizeRelative(relativePath);
  const base = path.posix.basename(normalized, extension);
  if (hasDirectory(normalized, TEST_SOURCE_DIRECTORIES)) return true;
  return /(?:^|[._-])(?:selftest|test|tests|spec|specs)$/iu.test(base)
    || /^(?:test|spec)_/iu.test(base)
    || /(?:Test|Tests|Spec|Specs)$/u.test(base);
}

function isKnownTestConfigPath(relativePath) {
  const base = path.posix.basename(normalizeRelative(relativePath)).toLowerCase();
  if (/^(?:jest|vitest|playwright|cypress|karma|ava|nightwatch)\.config\./u.test(base)) return true;
  if (/^(?:wdio|protractor)\.conf\./u.test(base)) return true;
  if (/^\.mocharc(?:\.|$)/u.test(base) || /^\.nycrc(?:\.|$)/u.test(base)) return true;
  if (['.coveragerc', 'noxfile.py', 'pytest.ini', 'tox.ini'].includes(base)) return true;
  return /^phpunit\.xml(?:\.dist)?$/u.test(base) || /\.xctestplan$/u.test(base) || /\.runsettings$/u.test(base);
}

export function classifyProjectTestAssetPath(relativePath) {
  const normalized = normalizeRelative(relativePath);
  const lower = path.posix.basename(normalized).toLowerCase();
  const extension = path.posix.extname(lower);
  if (normalized === TEST_EVIDENCE_MANIFEST_RELATIVE_PATH) return 'evidence-manifest';
  if (hasDirectory(normalized, SNAPSHOT_DIRECTORIES) || /\.snap(?:shot)?$/iu.test(lower)) return 'snapshot';
  if (hasDirectory(normalized, GOLDEN_DIRECTORIES) || /(?:^|[._-])(?:golden|baseline)(?:[._-]|$)/iu.test(lower)) return 'golden';
  if (hasDirectory(normalized, FIXTURE_DIRECTORIES)) return 'fixture';
  if (isKnownTestConfigPath(normalized)) return 'config';
  if (isTestSourcePath(normalized, extension)) return 'test';
  if (hasDirectory(normalized, TEST_SOURCE_DIRECTORIES)) return 'fixture';
  return null;
}

export function couldBeContentDetectedTestConfig(relativePath) {
  const normalized = normalizeRelative(relativePath);
  const base = path.posix.basename(normalized).toLowerCase();
  if (['package.json', 'pyproject.toml', 'setup.cfg', 'makefile', 'cmakelists.txt', 'package.swift'].includes(base)) return true;
  if (/^build\.gradle(?:\.kts)?$/u.test(base)) return true;
  return /^\.github\/workflows\/[^/]+\.(?:ya?ml)$/u.test(normalized.toLowerCase());
}

export function contentLooksLikeTestConfig(relativePath, content) {
  const base = path.posix.basename(relativePath).toLowerCase();
  if (base === 'package.json') {
    return /"(?:test|test:[^"]+|jest|vitest|playwright|cypress)"\s*:/u.test(content)
      || /"(?:jest|vitest|playwright|cypress|mocha|ava)"\s*:/u.test(content);
  }
  if (base === 'pyproject.toml' || base === 'setup.cfg') return /\b(?:pytest|unittest|coverage|tox)\b/iu.test(content);
  if (/^build\.gradle(?:\.kts)?$/u.test(base)) return /\b(?:testImplementation|useJUnit|tasks?\.test|junit)\b/u.test(content);
  if (base === 'makefile') return /^test(?:[-_][^:]*)?\s*:/mu.test(content);
  if (base === 'cmakelists.txt') return /\b(?:enable_testing|add_test)\s*\(/u.test(content);
  if (base === 'package.swift') return /\.testTarget\s*\(/u.test(content);
  if (/^\.github\/workflows\//u.test(normalizeRelative(relativePath).toLowerCase())) {
    return /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|\b(?:pytest|go test|cargo test|swift test|gradle\w* test|xcodebuild[^\n]+test)\b/iu.test(content);
  }
  return false;
}

function maskQuotedTextAndComments(content, extension) {
  const cStyle = new Set([
    '.c', '.cc', '.cjs', '.cpp', '.cs', '.dart', '.go', '.h', '.hpp', '.java',
    '.js', '.jsx', '.kt', '.kts', '.m', '.mjs', '.mm', '.php', '.rs', '.swift',
    '.ts', '.tsx',
  ]).has(extension);
  const hashComments = new Set(['.py', '.rb']).has(extension);
  if (!cStyle && !hashComments) return content;

  const output = [...content];
  let state = 'code';
  let quote = '';
  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    const next = content[index + 1] || '';
    if (state === 'code') {
      if (cStyle && char === '/' && next === '/') {
        output[index] = output[index + 1] = ' ';
        index += 1;
        state = 'line-comment';
      } else if (cStyle && char === '/' && next === '*') {
        output[index] = output[index + 1] = ' ';
        index += 1;
        state = 'block-comment';
      } else if (hashComments && char === '#') {
        output[index] = ' ';
        state = 'line-comment';
      } else if (char === "'" || char === '"' || (cStyle && char === '`')) {
        output[index] = ' ';
        quote = char;
        state = 'quoted';
      }
      continue;
    }
    if (state === 'line-comment') {
      if (char === '\n' || char === '\r') state = 'code';
      else output[index] = ' ';
      continue;
    }
    if (state === 'block-comment') {
      if (char === '*' && next === '/') {
        output[index] = output[index + 1] = ' ';
        index += 1;
        state = 'code';
      } else if (char !== '\n' && char !== '\r') output[index] = ' ';
      continue;
    }
    if (state === 'quoted') {
      if (char === '\\') {
        output[index] = ' ';
        if (index + 1 < content.length) {
          if (content[index + 1] !== '\n' && content[index + 1] !== '\r') output[index + 1] = ' ';
          index += 1;
        }
      } else if (char === quote) {
        output[index] = ' ';
        state = 'code';
      } else if (char !== '\n' && char !== '\r') output[index] = ' ';
    }
  }
  return output.join('');
}

export async function inspectDisabledTestMarkers(filePath, relativePath, size) {
  const extension = path.posix.extname(relativePath).toLowerCase();
  if (size > MAX_TEST_INSPECTION_BYTES || !TEXT_TEST_EXTENSIONS.has(extension)) return [];
  const content = await fs.readFile(filePath, 'utf8').catch((error) => {
    if (error?.code === 'ERR_INVALID_ARG_VALUE') return '';
    throw error;
  });
  const inspectable = maskQuotedTextAndComments(content, extension);
  return DISABLED_TEST_PATTERNS.filter(({ expression }) => expression.test(inspectable)).map(({ id }) => id);
}
