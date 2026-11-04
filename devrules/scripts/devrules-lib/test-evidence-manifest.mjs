import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ALLOWED_TEST_RISKS,
  CORE_EVIDENCE_FIELDS,
  TEST_EVIDENCE_MANIFEST_RELATIVE_PATH,
  TEST_EVIDENCE_SCHEMA_VERSION,
  TestEvidenceManifestError,
  hashValue,
  meaningful,
  normalizeProjectRelativePath,
  normalizeRelative,
} from './test-evidence-core.mjs';

export function validateManifestIdentity(manifest, manifestPath) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new TestEvidenceManifestError(`${manifestPath} must contain a JSON object`);
  }
  if (!Number.isSafeInteger(manifest.schemaVersion)) {
    throw new TestEvidenceManifestError(`${manifestPath} requires an integer schemaVersion`);
  }
  if (manifest.schemaVersion > TEST_EVIDENCE_SCHEMA_VERSION) {
    throw new TestEvidenceManifestError(
      `${manifestPath} uses future schemaVersion ${manifest.schemaVersion}; supported=${TEST_EVIDENCE_SCHEMA_VERSION}`,
      'future-test-evidence-schema',
    );
  }
  if (manifest.schemaVersion !== TEST_EVIDENCE_SCHEMA_VERSION) {
    throw new TestEvidenceManifestError(`${manifestPath} uses unsupported schemaVersion ${manifest.schemaVersion}`);
  }
  if (manifest.recordType && manifest.recordType !== 'devrules-test-evidence') {
    throw new TestEvidenceManifestError(`${manifestPath} recordType must be devrules-test-evidence`);
  }
  if (!Array.isArray(manifest.tests)) throw new TestEvidenceManifestError(`${manifestPath} requires a tests array`);
}

export async function loadTestEvidenceManifest(repoPath, options = {}) {
  const repo = path.resolve(repoPath);
  const requestedPath = options.manifestPath || TEST_EVIDENCE_MANIFEST_RELATIVE_PATH;
  const relativePath = normalizeProjectRelativePath(requestedPath);
  if (!relativePath) {
    throw new TestEvidenceManifestError(
      `test evidence manifest path must be canonical and repository-relative: ${requestedPath}`,
      'unsafe-test-evidence-manifest-path',
    );
  }
  const absolutePath = path.join(repo, ...relativePath.split('/'));
  const stat = await fs.lstat(absolutePath).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat) return { present: false, path: relativePath, schemaVersion: null, digest: null, tests: [] };
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TestEvidenceManifestError(
      `${relativePath} must be a regular file and must not be a symbolic link`,
      'unsafe-test-evidence-manifest-file',
    );
  }
  let content;
  let manifest;
  try {
    content = await fs.readFile(absolutePath, 'utf8');
    manifest = JSON.parse(content);
  } catch (error) {
    throw new TestEvidenceManifestError(`${relativePath} cannot be parsed: ${error.message}`);
  }
  validateManifestIdentity(manifest, relativePath);
  return {
    present: true,
    path: relativePath,
    schemaVersion: manifest.schemaVersion,
    digest: hashValue(content),
    tests: manifest.tests,
  };
}

function validateMatchPattern(value) {
  const pattern = normalizeRelative(value);
  if (!pattern || path.posix.isAbsolute(pattern) || pattern === '..' || pattern.startsWith('../') || pattern.includes('/../')) return null;
  return pattern;
}

function globToRegExp(pattern) {
  let expression = '^';
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        index += 1;
        if (pattern[index + 1] === '/') {
          index += 1;
          expression += '(?:.*/)?';
        } else expression += '.*';
      } else expression += '[^/]*';
    } else if (char === '?') expression += '[^/]';
    else expression += char.replace(/[\\^$.*+?()[\]{}|]/gu, '\\$&');
  }
  return new RegExp(`${expression}$`, 'u');
}

function issue(severity, code, message, details = {}) {
  return { severity, code, message, ...details };
}

export function manifestRecordDiagnostics(records) {
  const issues = [];
  const prepared = [];
  const seen = new Map();
  for (const [index, record] of records.entries()) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      issues.push(issue('error', 'invalid-evidence-record', `test evidence record ${index} must be an object`, { recordIndex: index }));
      continue;
    }
    const pattern = validateMatchPattern(record.match || record.path);
    if (!pattern) {
      issues.push(issue('error', 'invalid-evidence-match', `test evidence record ${index} requires a safe match or path`, { recordIndex: index }));
      continue;
    }
    if (seen.has(pattern)) {
      issues.push(issue('error', 'duplicate-evidence-match', `test evidence match is duplicated: ${pattern}`, { path: pattern, recordIndex: index }));
      continue;
    }
    seen.set(pattern, index);
    const risk = record.risk || 'medium';
    if (!ALLOWED_TEST_RISKS.has(risk)) {
      issues.push(issue('error', 'invalid-test-risk', `unsupported test risk ${risk}: ${pattern}`, { path: pattern, recordIndex: index }));
    }
    const wildcardCount = (pattern.match(/[?*]/gu) || []).length;
    prepared.push({
      record,
      pattern,
      risk,
      specificity: pattern.length * 10 - wildcardCount * 25,
      expression: globToRegExp(pattern),
      recordIndex: index,
    });
  }
  return { issues, prepared };
}

export function selectEvidenceRecord(testPath, prepared) {
  const matches = prepared.filter((candidate) => candidate.expression.test(testPath));
  if (matches.length === 0) return { match: null, ambiguous: [] };
  matches.sort((left, right) => right.specificity - left.specificity || left.recordIndex - right.recordIndex);
  const top = matches[0];
  return {
    match: top,
    ambiguous: matches.filter((candidate) => candidate !== top && candidate.specificity === top.specificity),
  };
}

export function oracleIndependence(record) {
  if (meaningful(record?.oracleIndependence)) return true;
  if (record?.oracle && typeof record.oracle === 'object') {
    return meaningful(record.oracle.source) && meaningful(record.oracle.independence);
  }
  return false;
}

export function classificationFor(record) {
  if (!record) return 'legacy-unreviewed';
  if (CORE_EVIDENCE_FIELDS.filter((field) => meaningful(record[field])).length < CORE_EVIDENCE_FIELDS.length) {
    return 'partially-qualified';
  }
  return meaningful(record.challenge) ? 'challenged' : 'behavior-qualified';
}

export function publicEvidenceRecord(record) {
  if (!record) return null;
  return {
    match: record.match || record.path,
    risk: record.risk || 'medium',
    owner: record.owner || null,
    fields: [...CORE_EVIDENCE_FIELDS, 'oracleIndependence', 'challenge', 'limitations']
      .filter((field) => meaningful(record[field])),
  };
}
