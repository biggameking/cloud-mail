import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  stableRef,
} from './retrospective-privacy.mjs';
import { writePrivateJson } from './retrospective-storage.mjs';

export const WORK_RECEIPT_SCHEMA = 1;

const REVIEW_TARGET_KINDS = new Set([
  'local-changes',
  'commit-range',
  'pull-request',
  'named-files',
  'implementation-checkpoint',
]);
const REVIEW_ATTENTION_LENSES = new Set([
  'behavior-contract',
  'integration-compatibility',
  'state-concurrency-lifecycle',
  'data-migration-recovery',
  'security-trust-boundary',
  'external-effects-reliability',
  'configuration-dependency-release',
  'complexity-containment',
  'ui-interaction-accessibility',
  'spec-fidelity',
  'test-evidence',
  'other-project-specific',
]);
const REVIEW_FINDING_OUTCOMES = [
  'verifiedBlocking',
  'verifiedImprovement',
  'preference',
  'unsupported',
  'needsContext',
];
const REVIEW_DIMENSION_RESULTS = new Set([
  'no-confirmed-findings',
  'changes-requested',
  'blocked',
]);
const REVIEW_COVERAGE = new Set(['sufficient', 'limited']);
const CHANGE_PROOF_CONSEQUENCES = new Set(['local', 'consequential']);
const CHANGE_PROOF_WITNESSES = new Set(['not-applicable', 'captured', 'unavailable']);
const CHANGE_PROOF_RESULTS = new Set(['not-applicable', 'pass', 'fail', 'blocked', 'not-run']);
const CHANGE_PROOF_BOUNDARIES = new Set([
  'entry',
  'authorization',
  'state',
  'persistence',
  'external-effect',
  'caller-visible-result',
  'observability',
  'recovery',
]);

function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

export function workReceiptPaths(options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(
    options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'work-receipts'),
  );
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) {
    throw new Error(`unsafe work receipt data root: ${dataRoot}`);
  }
  return { homeDir, dataRoot };
}

function cleanText(value, homeDir, maxChars = 600) {
  return redactRetrospectiveText(value, { homeDir, maxChars }).text;
}

function relativePaths(values, label) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => {
    const normalized = String(value || '').trim().replaceAll('\\', '/');
    if (!normalized || path.posix.isAbsolute(normalized) || /^[A-Za-z]:\//.test(normalized)) {
      throw new Error(`${label} entries must be non-empty repository-relative paths`);
    }
    if (normalized.split('/').includes('..')) {
      throw new Error(`${label} entries must not escape the repository`);
    }
    return normalized.replace(/^\.\//, '');
  }))].sort();
}

function normalizeVerification(values, homeDir) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('work receipt requires at least one verification result');
  }
  return values.map((item) => {
    const status = String(item?.status || '').trim().toLowerCase();
    if (!['pass', 'fail', 'blocked', 'not-run'].includes(status)) {
      throw new Error('verification status must be pass|fail|blocked|not-run');
    }
    const command = cleanText(item?.command || '', homeDir, 500);
    const summary = cleanText(item?.summary || '', homeDir, 500);
    if (!command) throw new Error('verification command is required');
    return { command, status, summary };
  });
}

function normalizeReviewDimension(value, label, allowNotApplicable = false) {
  const result = String(value?.result || '').trim();
  const coverage = String(value?.coverage || '').trim();
  if (allowNotApplicable && result === 'not-applicable') {
    if (coverage !== 'not-applicable') {
      throw new Error(`review dimensions.${label}.coverage must be not-applicable when result is not-applicable`);
    }
    return { result, coverage };
  }
  if (!REVIEW_DIMENSION_RESULTS.has(result)) {
    const allowed = [...REVIEW_DIMENSION_RESULTS, ...(allowNotApplicable ? ['not-applicable'] : [])];
    throw new Error(`review dimensions.${label}.result must be one of: ${allowed.join('|')}`);
  }
  if (!REVIEW_COVERAGE.has(coverage)) {
    throw new Error(`review dimensions.${label}.coverage must be sufficient|limited`);
  }
  return { result, coverage };
}

function normalizeReviewDimensions(value, attention, overallCoverage) {
  const specActivated = attention.includes('spec-fidelity');
  if (value == null) {
    if (specActivated) throw new Error('review dimensions are required when spec-fidelity attention is active');
    return null;
  }
  const engineeringIntegrity = normalizeReviewDimension(value?.engineeringIntegrity, 'engineeringIntegrity');
  const specificationFidelity = normalizeReviewDimension(
    value?.specificationFidelity,
    'specificationFidelity',
    true,
  );
  if (specActivated && specificationFidelity.result === 'not-applicable') {
    throw new Error('review dimensions.specificationFidelity cannot be not-applicable when spec-fidelity attention is active');
  }
  if (!specActivated && specificationFidelity.result !== 'not-applicable') {
    throw new Error('review spec-fidelity attention is required for an applicable specificationFidelity dimension');
  }
  if (overallCoverage === 'sufficient'
    && [engineeringIntegrity.coverage, specificationFidelity.coverage].includes('limited')) {
    throw new Error('review coverage cannot be sufficient when an applicable dimension is limited');
  }
  return { engineeringIntegrity, specificationFidelity };
}

function normalizeSpecClaims(value, attention, dimensions) {
  if (!attention.includes('spec-fidelity')) {
    if (value != null) throw new Error('review specClaims require spec-fidelity attention');
    return null;
  }
  if (value == null) throw new Error('review specClaims are required when spec-fidelity attention is active');
  const specClaims = {};
  for (const key of ['declared', 'assessed', 'driftFindings']) {
    const count = Number(value?.[key] ?? Number.NaN);
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error(`review specClaims.${key} must be a non-negative integer`);
    }
    specClaims[key] = count;
  }
  if (specClaims.declared === 0) throw new Error('review specClaims.declared must be greater than zero');
  if (specClaims.assessed > specClaims.declared) {
    throw new Error('review specClaims.assessed cannot exceed declared');
  }
  if (dimensions?.specificationFidelity?.coverage === 'sufficient'
    && specClaims.assessed !== specClaims.declared) {
    throw new Error('sufficient specification-fidelity coverage must assess every declared claim');
  }
  const result = dimensions?.specificationFidelity?.result;
  if (result === 'no-confirmed-findings' && specClaims.driftFindings !== 0) {
    throw new Error('no-confirmed-findings cannot include specification drift findings');
  }
  if (['changes-requested', 'blocked'].includes(result) && specClaims.driftFindings === 0) {
    throw new Error(`${result} specification fidelity requires at least one drift finding`);
  }
  return specClaims;
}

function normalizeReview(value) {
  if (value == null) return null;
  const targetKind = String(value?.targetKind || '').trim();
  if (!REVIEW_TARGET_KINDS.has(targetKind)) {
    throw new Error(`review targetKind must be one of: ${[...REVIEW_TARGET_KINDS].join('|')}`);
  }
  const attention = [...new Set((Array.isArray(value?.attention) ? value.attention : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean))].sort();
  if (attention.length === 0 || attention.some((item) => !REVIEW_ATTENTION_LENSES.has(item))) {
    throw new Error(`review attention must contain known lens ids: ${[...REVIEW_ATTENTION_LENSES].join('|')}`);
  }
  const coverage = String(value?.coverage || '').trim();
  if (!REVIEW_COVERAGE.has(coverage)) {
    throw new Error('review coverage must be sufficient|limited');
  }
  const findings = {};
  for (const key of REVIEW_FINDING_OUTCOMES) {
    const count = Number(value?.findings?.[key] ?? 0);
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error(`review findings.${key} must be a non-negative integer`);
    }
    findings[key] = count;
  }
  const dimensions = normalizeReviewDimensions(value?.dimensions, attention, coverage);
  const specClaims = normalizeSpecClaims(value?.specClaims, attention, dimensions);
  const review = { targetKind, attention, findings, coverage };
  if (dimensions) review.dimensions = dimensions;
  if (specClaims) review.specClaims = specClaims;
  return review;
}

function normalizeChangeProof(value) {
  if (value == null) return null;
  const consequence = String(value?.consequence || '').trim();
  if (!CHANGE_PROOF_CONSEQUENCES.has(consequence)) {
    throw new Error(`changeProof consequence must be one of: ${[...CHANGE_PROOF_CONSEQUENCES].join('|')}`);
  }
  const preChangeWitness = String(value?.preChangeWitness || '').trim();
  if (!CHANGE_PROOF_WITNESSES.has(preChangeWitness)) {
    throw new Error(`changeProof preChangeWitness must be one of: ${[...CHANGE_PROOF_WITNESSES].join('|')}`);
  }
  const criticalPath = String(value?.criticalPath || '').trim();
  if (!CHANGE_PROOF_RESULTS.has(criticalPath)) {
    throw new Error(`changeProof criticalPath must be one of: ${[...CHANGE_PROOF_RESULTS].join('|')}`);
  }
  const boundaries = [...new Set((Array.isArray(value?.boundaries) ? value.boundaries : [])
    .map((item) => String(item || '').trim()).filter(Boolean))].sort();
  if (boundaries.some((item) => !CHANGE_PROOF_BOUNDARIES.has(item))) {
    throw new Error(`changeProof boundaries must contain known ids: ${[...CHANGE_PROOF_BOUNDARIES].join('|')}`);
  }
  if (criticalPath === 'not-applicable' && boundaries.length !== 0) {
    throw new Error('changeProof boundaries must be empty when criticalPath is not-applicable');
  }
  if (criticalPath !== 'not-applicable' && boundaries.length === 0) {
    throw new Error('changeProof requires at least one boundary when criticalPath is applicable');
  }
  if (consequence === 'consequential') {
    if (criticalPath === 'not-applicable') {
      throw new Error('consequential changeProof requires an applicable criticalPath result');
    }
    if (boundaries.length < 2) {
      throw new Error('consequential changeProof requires at least two critical-path boundaries');
    }
  }
  return { consequence, preChangeWitness, criticalPath, boundaries };
}

function receiptIdentity(receipt) {
  return stableRef('receipt', JSON.stringify({
    repoRef: receipt.repoRef,
    headSha: receipt.headSha,
    objective: receipt.objective,
    summary: receipt.summary,
    changedPaths: receipt.changedPaths,
    verification: receipt.verification,
    artifacts: receipt.artifacts,
    limitations: receipt.limitations,
    review: receipt.review,
    changeProof: receipt.changeProof,
  }), 20);
}

function receiptContent(value) {
  const { completedAt: _completedAt, ...content } = value || {};
  return content;
}

export function normalizeWorkReceipt(raw, options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const repo = path.resolve(String(options.repo || process.cwd()));
  const repoRoot = path.resolve(git(repo, ['rev-parse', '--show-toplevel']));
  const objective = cleanText(raw?.objective || '', homeDir, 500);
  const summary = cleanText(raw?.summary || '', homeDir, 1000);
  if (!objective || !summary) throw new Error('work receipt requires objective and summary');
  const review = normalizeReview(raw?.review);
  const changeProof = normalizeChangeProof(raw?.changeProof);
  const receipt = {
    schemaVersion: WORK_RECEIPT_SCHEMA,
    recordType: 'devrules-work-receipt',
    receiptId: '',
    completedAt: String(raw?.completedAt || options.now || new Date().toISOString()),
    repoRef: stableRef('project', repoRoot),
    headSha: git(repoRoot, ['rev-parse', 'HEAD']),
    objective,
    summary,
    changedPaths: relativePaths(raw?.changedPaths, 'changedPaths'),
    verification: normalizeVerification(raw?.verification, homeDir),
    artifacts: relativePaths(raw?.artifacts, 'artifacts'),
    limitations: (Array.isArray(raw?.limitations) ? raw.limitations : [])
      .map((value) => cleanText(value, homeDir, 500))
      .filter(Boolean),
  };
  if (review) receipt.review = review;
  if (changeProof) receipt.changeProof = changeProof;
  if (changeProof?.criticalPath === 'pass'
    && !receipt.verification.some((item) => item.status === 'pass')) {
    throw new Error('a passing changeProof criticalPath requires at least one passing verification result');
  }
  if (!Number.isFinite(Date.parse(receipt.completedAt))) {
    throw new Error('completedAt must be an ISO-compatible timestamp');
  }
  receipt.receiptId = String(raw?.receiptId || receiptIdentity(receipt));
  if (!/^receipt-[a-f0-9]{12,64}$/.test(receipt.receiptId)) {
    throw new Error('receiptId must be a generated receipt reference');
  }
  const issues = assertNoKnownSecrets(JSON.stringify(receipt));
  if (issues.length) throw new Error(`work receipt privacy gate rejected content: ${issues.join(', ')}`);
  return { receipt, repoRoot };
}

function receiptPath(paths, receipt) {
  return path.join(paths.dataRoot, receipt.repoRef, `${receipt.receiptId}.json`);
}

export async function recordWorkReceipt(raw, options = {}) {
  const paths = workReceiptPaths(options);
  const { receipt } = normalizeWorkReceipt(raw, { ...options, homeDir: paths.homeDir });
  const target = receiptPath(paths, receipt);
  let current = null;
  try {
    current = JSON.parse(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  if (current && JSON.stringify(receiptContent(current)) !== JSON.stringify(receiptContent(receipt))) {
    throw new Error(`receipt identity collision: ${receipt.receiptId}`);
  }
  const status = current ? 'current' : options.apply === true ? 'recorded' : 'dry-run';
  if (!current && options.apply === true) await writePrivateJson(target, receipt);
  return {
    command: 'record',
    status,
    applied: options.apply === true && !current,
    receipt,
    action: current ? 'none' : { action: 'write', path: target },
  };
}

async function readReceipts(paths) {
  const receipts = [];
  let malformedCount = 0;
  let repoDirs = [];
  try {
    repoDirs = await fs.readdir(paths.dataRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return { receipts, malformedCount };
    throw error;
  }
  for (const repoDir of repoDirs.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())) {
    const directory = path.join(paths.dataRoot, repoDir.name);
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries.filter((item) => item.isFile() && !item.isSymbolicLink() && item.name.endsWith('.json'))) {
      try {
        const value = JSON.parse(await fs.readFile(path.join(directory, entry.name), 'utf8'));
        if (value?.schemaVersion === WORK_RECEIPT_SCHEMA && value?.recordType === 'devrules-work-receipt') {
          receipts.push(value);
        } else {
          malformedCount += 1;
        }
      } catch {
        malformedCount += 1;
      }
    }
  }
  receipts.sort((left, right) => String(right.completedAt).localeCompare(String(left.completedAt)));
  return { receipts, malformedCount };
}

export async function queryWorkReceipts(options = {}) {
  const paths = workReceiptPaths(options);
  const query = String(options.query || '').trim().toLocaleLowerCase();
  const repoRef = options.repo
    ? stableRef('project', path.resolve(git(path.resolve(String(options.repo)), ['rev-parse', '--show-toplevel'])))
    : '';
  const all = options.all === true;
  const limit = Math.max(1, Math.min(200, Number(options.limit || 20)));
  const loaded = await readReceipts(paths);
  const matched = loaded.receipts.filter((receipt) => {
    if (repoRef && receipt.repoRef !== repoRef) return false;
    if (!query) return true;
    return JSON.stringify({
      objective: receipt.objective,
      summary: receipt.summary,
      changedPaths: receipt.changedPaths,
      verification: receipt.verification,
      limitations: receipt.limitations,
      review: receipt.review,
      changeProof: receipt.changeProof,
    }).toLocaleLowerCase().includes(query);
  });
  const receipts = all ? matched : matched.slice(0, limit);
  return {
    command: query ? 'search' : 'list',
    status: 'pass',
    count: receipts.length,
    totalCount: matched.length,
    truncated: receipts.length < matched.length,
    malformedCount: loaded.malformedCount,
    receipts,
  };
}

export async function showWorkReceipt(receiptId, options = {}) {
  if (!/^receipt-[a-f0-9]{12,64}$/.test(String(receiptId || ''))) {
    throw new Error('show requires a valid receipt id');
  }
  const matches = (await readReceipts(workReceiptPaths(options))).receipts
    .filter((receipt) => receipt.receiptId === receiptId);
  if (matches.length !== 1) throw new Error(`work receipt not found: ${receiptId}`);
  return { command: 'show', status: 'pass', receipt: matches[0] };
}
