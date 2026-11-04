import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';

import { CORE_EVIDENCE_FIELDS, TestEvidenceManifestError, meaningful, normalizeProjectRelativePath } from './test-evidence-core.mjs';
import { DEFAULT_EXCLUDED_TEST_DIRECTORIES, classifyProjectTestAssetPath, contentLooksLikeTestConfig, couldBeContentDetectedTestConfig, sourceArchiveTestRoots } from './test-evidence-classification.mjs';
import { captureProjectTestInventory } from './test-evidence-inventory.mjs';
import { loadTestEvidenceManifest, manifestRecordDiagnostics, oracleIndependence, selectEvidenceRecord, validateManifestIdentity } from './test-evidence-manifest.mjs';

function fail(message) {
  throw new TestEvidenceManifestError(message, 'test-continuity-unavailable');
}

function git(repo, args, encoding = 'utf8') {
  try {
    return execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, ...args], {
      encoding,
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
    });
  } catch {
    // Do not turn failed/truncated acquisition into an empty, passing baseline.
    fail(`Cannot read the complete Git test baseline (${args[0]}).`);
  }
}

function revision(repo, ref) {
  return git(repo, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`]).trim();
}

function readIndex(repo) {
  const text = git(repo, ['ls-files', '--stage', '-z']);
  const entries = new Map();
  for (const row of text.split('\0').filter(Boolean)) {
    const separator = row.indexOf('\t');
    const [mode, oid, stage] = row.slice(0, separator).split(' ');
    if (separator < 0 || stage !== '0') fail('Unmerged or unreadable index entries cannot prove test continuity.');
    entries.set(row.slice(separator + 1), { mode, oid });
  }
  return { entries, digest: sha256(text) };
}

function cleanIndexPath(repo, file) {
  try {
    execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, 'diff', '--quiet', '--no-ext-diff', '--no-textconv', '--', file], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' },
    });
    return true;
  } catch (error) {
    if (error.status === 1) return false;
    fail('Cannot compare the staged test with its working bytes.');
  }
}

function filterAttribute(repo, file) {
  return git(repo, ['check-attr', '-z', 'filter', '--', file]).split('\0')[2];
}

function readTree(repo, commit) {
  const tree = new Map();
  for (const entry of git(repo, ['ls-tree', '-rz', '--full-tree', commit]).split('\0').filter(Boolean)) {
    const separator = entry.indexOf('\t');
    const [mode, type, oid] = entry.slice(0, separator).split(' ');
    const file = entry.slice(separator + 1);
    if (separator < 0 || normalizeProjectRelativePath(file) !== file) fail('Git test baseline contains an unsupported path.');
    if (type === 'blob') tree.set(file, { path: file, mode, oid });
  }
  return tree;
}

function excluded(file, managed) {
  return file.split('/').slice(0, -1).some((part) => DEFAULT_EXCLUDED_TEST_DIRECTORIES.has(part))
    || managed.some((root) => file === root || file.startsWith(`${root}/`));
}

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function readManifest(repo, entry, manifestPath) {
  if (!entry) return { tests: [], digest: null };
  if (!['100644', '100755'].includes(entry.mode)) fail('The baseline evidence manifest is not a regular file.');
  const bytes = git(repo, ['cat-file', 'blob', entry.oid], null);
  let manifest;
  try { manifest = JSON.parse(bytes.toString('utf8')); } catch { fail('The baseline evidence manifest cannot be parsed.'); }
  validateManifestIdentity(manifest, manifestPath);
  return { tests: manifest.tests, digest: sha256(bytes) };
}

function weakenedFields(before, after) {
  if (!before) return [];
  if (!after) return ['record'];
  const fields = [...CORE_EVIDENCE_FIELDS, 'challenge'].filter((key) => meaningful(before[key]) && !meaningful(after[key]));
  if (oracleIndependence(before) && !oracleIndependence(after)) fields.push('oracleIndependence');
  const risks = ['low', 'medium', 'high', 'critical'];
  if (risks.indexOf(after.risk || 'medium') < risks.indexOf(before.risk || 'medium')) fields.push('risk');
  return fields;
}

// Capture before changed-path discovery, not after it: a later snapshot cannot
// make an earlier inventory current merely because the branch now looks stable.
export function readTestContinuityIdentity(repo, base) {
  if (typeof base !== 'string' || !base || base.startsWith('-') || /[\0\r\n]/u.test(base)) fail('A safe Git base revision is required.');
  return { requestedBase: revision(repo, base), head: revision(repo, 'HEAD'), indexDigest: readIndex(repo).digest };
}

/** Read-only baseline checks for the existing explicit --base audit lane.
 * Byte identity is not runner reachability, behavior equivalence, or approval.
 */
export async function applyTestEvidenceContinuity(audit, options = {}) {
  if (!options.base) return audit;
  if (typeof options.base !== 'string' || options.base.startsWith('-') || /[\0\r\n]/u.test(options.base)) fail('A safe Git base revision is required.');
  const repo = audit.repo;
  const root = git(repo, ['rev-parse', '--show-toplevel']).trim();
  if (await fs.realpath(root) !== await fs.realpath(repo)) fail('--repo must name the Git worktree root.');
  const { requestedBase, head, indexDigest } = readTestContinuityIdentity(repo, options.base);
  if (!options.identity || options.identity.requestedBase !== requestedBase || options.identity.head !== head || options.identity.indexDigest !== indexDigest) {
    fail('Source identity was not captured before test discovery or has changed; rerun the audit.');
  }
  const bases = git(repo, ['merge-base', '--all', requestedBase, head]).trim().split('\n');
  if (bases.length !== 1 || !bases[0]) fail('A unique comparison base is required.');
  const comparisonBase = bases[0];
  const tree = readTree(repo, comparisonBase);
  // Only baseline ownership may exclude baseline tests. Adding a template marker
  // in the candidate cannot retroactively turn project tests into shared assets.
  const managed = tree.has('devrules/template.json') ? ['devrules'] : [];
  const sourceManifest = tree.get('template.json');
  if (sourceManifest && ['100644', '100755'].includes(sourceManifest.mode)) {
    managed.push(...sourceArchiveTestRoots(git(repo, ['cat-file', 'blob', sourceManifest.oid])));
  }
  const current = new Map(audit.inventory.assets.map((asset) => [asset.path, asset]));
  const manifestPath = audit.manifest.path;
  const beforeManifest = readManifest(repo, tree.get(manifestPath), manifestPath);
  const afterManifest = await loadTestEvidenceManifest(repo, { manifestPath });
  if (afterManifest.digest !== audit.manifest.digest) fail('Test evidence changed during the audit; rerun against current bytes.');
  const oldRecords = manifestRecordDiagnostics(beforeManifest.tests);
  const newRecords = manifestRecordDiagnostics(afterManifest.tests);
  if (oldRecords.issues.some((entry) => entry.severity === 'error')) fail('Baseline evidence records are invalid; reconcile the accepted baseline.');
  const issues = [...audit.issues];
  const addIssue = (severity, code, message, details = {}) => issues.push({ severity, code, message, ...details });
  const delta = git(repo, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-status', '-z', comparisonBase, '--']).split('\0');
  if (delta.at(-1) === '') delta.pop();
  if (delta.length % 2 !== 0) fail('Git test delta is incomplete.');
  const changes = new Map();
  for (let index = 0; index < delta.length; index += 2) {
    const [status, file] = [delta[index], delta[index + 1]];
    if (!/^[ADMUT]$/u.test(status) || normalizeProjectRelativePath(file) !== file) fail('Git test delta is not interpretable.');
    changes.set(file, status);
  }
  const untracked = new Set(git(repo, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean));
  const baselineTests = [...tree.values()].filter((entry) => !excluded(entry.path, managed) && classifyProjectTestAssetPath(entry.path) === 'test');
  const removed = baselineTests.filter((entry) => changes.get(entry.path) === 'D' || current.get(entry.path)?.category !== 'test');
  const candidates = audit.inventory.assets.filter((asset) => asset.category === 'test' && asset.kind === 'file'
    && !tree.has(asset.path) && (changes.get(asset.path) === 'A' || untracked.has(asset.path)));
  const relocation = new Map();
  const removedByDigest = new Map();
  const beforeDigests = new Map();
  for (const entry of removed) {
    if (!['100644', '100755'].includes(entry.mode)) continue;
    const digest = sha256(git(repo, ['cat-file', 'blob', entry.oid], null));
    beforeDigests.set(entry.path, digest);
    const key = `${digest}:${entry.mode === '100755'}`;
    if (!removedByDigest.has(key)) removedByDigest.set(key, []);
    removedByDigest.get(key).push(entry);
  }
  for (const [key, entries] of removedByDigest) {
    const matches = candidates.filter((asset) => `${asset.sha256}:${Boolean(asset.mode & 0o111)}` === key);
    // Never let one remaining copy cover several deleted tests, or guess among
    // ambiguous destinations. Modified/reorganized tests need semantic review.
    if (entries.length === 1 && matches.length === 1) relocation.set(entries[0].path, matches[0].path);
  }
  // Staged Git-blob identity also preserves legitimate CRLF checkout moves.
  // Do not guess normalization for an untracked file or invoke a clean filter.
  const index = readIndex(repo);
  if (index.digest !== indexDigest) fail('The Git index changed during the audit.');
  const gitMoves = [];
  for (const entry of removed) {
    if (relocation.has(entry.path) || !['100644', '100755'].includes(entry.mode)) continue;
    if (removed.filter((other) => other.oid === entry.oid && other.mode === entry.mode).length !== 1) continue;
    const matches = candidates.filter((asset) => index.entries.get(asset.path)?.oid === entry.oid
      && index.entries.get(asset.path)?.mode === entry.mode && ![...relocation.values()].includes(asset.path));
    if (matches.length !== 1) continue;
    const asset = matches[0];
    const filter = filterAttribute(repo, asset.path);
    if (!['unspecified', 'unset'].includes(filter) || !cleanIndexPath(repo, asset.path)) continue;
    relocation.set(entry.path, asset.path);
    gitMoves.push({ from: entry.path, to: asset.path, blob: entry.oid, afterSha256: asset.sha256, filter });
  }
  const removals = [];
  for (const entry of removed) {
    if (relocation.has(entry.path)) continue;
    const removal = { path: entry.path, blob: entry.oid, sha256: beforeDigests.get(entry.path) || null };
    removals.push(removal);
    addIssue('error', 'baseline-test-removed', `Baseline test has no unique byte-identical or clean staged Git-identical successor: ${entry.path}`, removal);
  }
  const weakened = [];
  for (const entry of baselineTests) {
    const afterPath = relocation.get(entry.path) || entry.path;
    const asset = current.get(afterPath);
    if (!asset || asset.category !== 'test') continue;
    const old = selectEvidenceRecord(entry.path, oldRecords.prepared);
    const next = selectEvidenceRecord(afterPath, newRecords.prepared);
    if (old.ambiguous.length) fail(`Baseline evidence is ambiguous for ${entry.path}.`);
    const fields = weakenedFields(old.match?.record, next.match?.record);
    if (fields.length) {
      const change = { path: afterPath, previousPath: entry.path, fields };
      weakened.push(change);
      addIssue('error', 'baseline-test-evidence-weakened', `Previously recorded test evidence was removed or weakened: ${afterPath}`, change);
    }
    if (['100644', '100755'].includes(entry.mode) && asset.kind !== 'file') {
      addIssue('error', 'baseline-test-type-changed', `A regular baseline test became a non-regular asset: ${afterPath}`, { path: afterPath });
    }
  }
  if (beforeManifest.digest && !afterManifest.present) {
    addIssue('error', 'baseline-test-manifest-removed', 'The baseline test evidence manifest was removed.', { path: manifestPath });
  }
  const verificationChanges = [];
  for (const [file, status] of changes) {
    if (excluded(file, managed)) continue;
    const previous = tree.get(file);
    let category = classifyProjectTestAssetPath(file) || current.get(file)?.category;
    if (!category && previous && couldBeContentDetectedTestConfig(file)) {
      if (contentLooksLikeTestConfig(file, git(repo, ['cat-file', 'blob', previous.oid]))) category = 'config';
    }
    if (!category) continue;
    verificationChanges.push({ path: file, status, category, beforeBlob: previous?.oid || null, afterSha256: current.get(file)?.sha256 || null });
    if (['config', 'snapshot', 'golden', 'fixture'].includes(category) && previous) {
      addIssue('warn', 'test-verification-surface-changed', `Review the changed ${category} against its independent contract: ${file}`, { path: file });
    }
  }
  // HEAD/base and all observed test assets must still match. This is a bounded
  // observation, not a lock or future guarantee about another Agent's writes.
  if (revision(repo, 'HEAD') !== head || revision(repo, options.base) !== requestedBase
    || readIndex(repo).digest !== indexDigest
    || gitMoves.some((move) => filterAttribute(repo, move.to) !== move.filter)
    || (await captureProjectTestInventory(repo)).digest !== audit.inventory.digest) {
    fail('Source identity or test assets changed during the audit; rerun against current bytes.');
  }
  const errorCount = issues.filter((entry) => entry.severity === 'error').length;
  const warningCount = issues.filter((entry) => entry.severity === 'warn').length;
  return {
    ...audit,
    status: errorCount ? 'blocked' : warningCount ? 'review' : 'pass',
    issues,
    continuity: {
      requestedBaseRef: options.base, requestedBase, comparisonBase, head, indexDigest,
      manifestPath, beforeManifestDigest: beforeManifest.digest,
      afterManifestDigest: afterManifest.digest, inventoryDigest: audit.inventory.digest,
      removedTests: removals,
      gitBlobIdenticalMoves: gitMoves,
      byteIdenticalMoves: [...relocation].filter(([from]) => !gitMoves.some((move) => move.from === from)).map(([from, to]) => ({ from, to, sha256: beforeDigests.get(from) })),
      weakenedEvidence: weakened, verificationChanges,
      limitations: ['Static continuity does not prove runner selection, semantic equivalence, intentional retirement approval or live Agent compliance.'],
    },
    summary: { ...audit.summary, removedTestCount: removals.length, weakenedEvidenceCount: weakened.length, errorCount, warningCount },
  };
}
