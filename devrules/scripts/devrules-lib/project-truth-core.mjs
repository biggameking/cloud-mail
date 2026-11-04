import fs from 'node:fs/promises';
import path from 'node:path';

import { isApply } from './cli-io.mjs';
import {
  pathExists,
  readText,
  today,
  writeTextIfChanged,
} from './fs-actions.mjs';
import {
  buildProjectTruthCandidateInbox,
  historicalProjectTruthContext,
  PROJECT_TRUTH_CANDIDATES_END,
  PROJECT_TRUTH_CANDIDATES_START,
  projectTruthCandidateInboxIssues,
  projectTruthCandidateInboxStatus,
  renderProjectTruthCandidateInbox,
  upsertProjectTruthCandidateInbox,
} from './project-truth-candidates.mjs';
import { renderInitialProjectTruth } from './project-truth-template.mjs';
import {
  PROJECT_TRUTH_START, PROJECT_TRUTH_END, PROJECT_TRUTH_KINDS, PROJECT_TRUTH_STATES,
  parseProjectTruthLedger, renderProjectTruthLedger, validateProjectTruthEntry,
  validateProjectTruthGraph,
} from './project-truth-ledger.mjs';
import { auditProjectTruthFreshness } from './project-truth-freshness.mjs';
export {
  PROJECT_TRUTH_START, PROJECT_TRUTH_END, PROJECT_TRUTH_KINDS, PROJECT_TRUTH_STATES,
  PROJECT_TRUTH_AUTHORITIES, PROJECT_TRUTH_VERIFICATIONS, PROJECT_TRUTH_FRESHNESS,
  normalizeProjectTruthEntry, parseProjectTruthLedger, renderProjectTruthLedger,
  validateProjectTruthEntry,
} from './project-truth-ledger.mjs';
export {
  PROJECT_TRUTH_CANDIDATES_END,
  PROJECT_TRUTH_CANDIDATES_START,
  renderProjectTruthCandidateInbox,
};

async function projectTruthPaths(repoPath) {
  const sharedTemplateLayout = (await pathExists(path.join(repoPath, 'always-readme.md')))
    && (await pathExists(path.join(repoPath, 'rules', 'workflow-management.md')))
    && (await pathExists(path.join(repoPath, 'scripts', 'devrules.mjs')))
    && !(await pathExists(path.join(repoPath, 'devrules', 'always-readme.md')));
  const memoryRoot = sharedTemplateLayout
    ? path.join(repoPath, 'memory')
    : path.join(repoPath, 'devrules', 'memory');
  return {
    truthPath: path.join(memoryRoot, 'project-truth.md'),
    legacyPath: path.join(memoryRoot, 'product-intent.md'),
  };
}

export function initialProjectTruthContent(options = {}) {
  const date = options.date || today();
  const imported = String(options.legacyProductIntent || '').trim();
  const candidateInbox = buildProjectTruthCandidateInbox(
    options.historicalContext || {},
    { limit: options.candidateLimit },
  );
  return renderInitialProjectTruth({
    date,
    imported,
    candidateInbox: candidateInbox.content,
    emptyLedger: renderProjectTruthLedger([]),
  });
}

function replaceManagedLedger(content, entries) {
  const start = content.indexOf(PROJECT_TRUTH_START);
  const end = content.indexOf(PROJECT_TRUTH_END);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('project truth managed ledger markers are missing or invalid');
  }
  return `${content.slice(0, start)}${renderProjectTruthLedger(entries)}${content.slice(end + PROJECT_TRUTH_END.length)}`;
}

export async function ensureProjectTruth(repoPath, apply, actions, options = {}) {
  const { truthPath, legacyPath } = await projectTruthPaths(repoPath);
  const exists = await pathExists(truthPath);
  const existing = exists ? await readText(truthPath) : '';
  const inboxCurrent = exists && projectTruthCandidateInboxIssues(existing).length === 0;
  const historyBackfillPending = exists
    && options.historyBootstrap === true
    && projectTruthCandidateInboxStatus(existing) === 'not-run';
  if (
    exists
    && inboxCurrent
    && !historyBackfillPending
    && options.refreshCandidates !== true
  ) {
    actions.push({ action: 'skip', path: truthPath, reason: 'project truth already exists' });
    return {
      status: 'current',
      path: truthPath,
      created: false,
      changed: false,
      historyStatus: 'not-queried',
      backfillStatus: 'not-needed',
      candidateCount: null,
    };
  }
  const historical = await historicalProjectTruthContext(repoPath, apply, options);
  const candidateInbox = buildProjectTruthCandidateInbox(
    historical.context,
    { limit: options.candidateLimit },
  );
  const legacy = await pathExists(legacyPath) ? await readText(legacyPath) : '';
  const next = exists
    ? upsertProjectTruthCandidateInbox(existing, candidateInbox.content)
    : initialProjectTruthContent({
      legacyProductIntent: legacy,
      historicalContext: historical.context,
      candidateLimit: options.candidateLimit,
    });
  const changed = await writeTextIfChanged(
    truthPath,
    next,
    apply,
    actions,
    exists
      ? 'initialize or refresh managed project truth historical candidate inbox'
      : legacy
        ? 'create project truth with historical candidates and lossless legacy product-intent import'
        : 'create project truth with project-matched historical candidates',
  );
  return {
    status: changed ? apply ? exists ? 'enriched' : 'initialized' : 'planned' : 'current',
    path: truthPath,
    created: !exists,
    changed,
    historyStatus: candidateInbox.status,
    backfillStatus: historical.backfill.status,
    candidateCount: candidateInbox.candidateCount,
    privacyFilteredCount: candidateInbox.privacyFilteredCount,
  };
}

export async function auditProjectTruth(repoPath, options = {}) {
  const { truthPath } = await projectTruthPaths(repoPath);
  if (!(await pathExists(truthPath))) {
    return { path: truthPath, entries: [], issues: ['project truth file is missing'], warnings: [] };
  }
  const content = await readText(truthPath);
  const parsed = parseProjectTruthLedger(content);
  const graph = validateProjectTruthGraph(parsed.entries);
  const evaluated = await auditProjectTruthFreshness(parsed.entries, options);
  return {
    path: truthPath, entries: parsed.entries, activeDecisionIndex: graph.activeDecisionIndex,
    freshness: evaluated.freshness, warnings: evaluated.warnings,
    issues: [...parsed.issues, ...projectTruthCandidateInboxIssues(content), ...graph.issues, ...evaluated.issues],
  };
}

function truthUseStatus(entry) {
  if (!['active', 'clarified', 'satisfied'].includes(entry.state)) return 'historical-or-conflicted';
  if (entry.freshness === 'verify-before-use') return 'verification-required';
  if (entry.freshness === 'snapshot') return 'snapshot-only';
  return 'current-record';
}

async function loadReconcileEntries(inputPath) {
  if (!inputPath) throw new Error('truth reconcile requires --input <json>');
  const parsed = JSON.parse(await fs.readFile(path.resolve(String(inputPath)), 'utf8'));
  const rows = Array.isArray(parsed) ? parsed : parsed.entries;
  if (!Array.isArray(rows) || !rows.length) throw new Error('truth reconcile input must contain a non-empty entries array');
  return rows;
}

export async function runProjectTruthCommand(action, options = {}) {
  if (!options.repo) throw new Error(`truth ${action} requires --repo <dir>`);
  const repo = path.resolve(String(options.repo));

  if (action === 'show') {
    const audited = await auditProjectTruth(repo);
    const kind = options.kind ? String(options.kind) : null;
    const state = options.state ? String(options.state) : null;
    if (kind && !PROJECT_TRUTH_KINDS.has(kind)) throw new Error(`unsupported truth kind filter: ${kind}`);
    if (state && !PROJECT_TRUTH_STATES.has(state)) throw new Error(`unsupported truth state filter: ${state}`);
    return {
      schemaVersion: 1,
      command: 'truth show',
      status: audited.issues.length ? 'invalid' : 'pass',
      repo,
      path: audited.path,
      entries: audited.entries
        .filter((entry) => (!kind || entry.kind === kind) && (!state || entry.state === state))
        .map((entry) => ({ ...entry, useStatus: truthUseStatus(entry) })),
      issues: audited.issues,
      warnings: audited.warnings,
    };
  }

  if (action === 'audit') {
    const audited = await auditProjectTruth(repo);
    return {
      schemaVersion: 1,
      command: 'truth audit',
      status: audited.issues.length ? 'fail' : 'pass',
      repo,
      ...audited,
    };
  }

  if (action === 'bootstrap') {
    const apply = isApply(options);
    const actions = [];
    const bootstrap = await ensureProjectTruth(repo, apply, actions, {
      historyBootstrap: true,
      refreshCandidates: options.refresh === true,
      candidateLimit: options.limit,
      homeDir: options.homeDir || options['home-dir'],
      dataRoot: options.dataRoot || options['data-root'],
      configRoot: options.configRoot || options['config-root'],
    });
    const audited = apply ? await auditProjectTruth(repo) : null;
    return {
      schemaVersion: 1,
      command: 'truth bootstrap',
      repo,
      apply,
      ...bootstrap,
      status: audited?.issues.length
        ? 'fail'
        : apply
          ? bootstrap.changed ? 'applied' : 'current'
          : 'dry-run',
      actions,
      issues: audited?.issues || [],
      warnings: audited?.warnings || [],
    };
  }

  if (action !== 'reconcile') throw new Error(`unknown truth command: ${action}`);
  const apply = isApply(options);
  const { truthPath } = await projectTruthPaths(repo);
  const existing = await readText(truthPath);
  const parsed = parseProjectTruthLedger(existing);
  const parseIssues = [...parsed.issues, ...projectTruthCandidateInboxIssues(existing)];
  if (parseIssues.length) throw new Error(`cannot reconcile invalid project truth: ${parseIssues.join('; ')}`);
  const incomingRows = await loadReconcileEntries(options.input);
  const incoming = [];
  const issues = [];
  const incomingIds = new Set();
  for (const row of incomingRows) {
    const validation = validateProjectTruthEntry(row);
    incoming.push(validation.entry);
    for (const issue of validation.issues) issues.push(`${validation.entry.id || 'unknown'}: ${issue}`);
    if (incomingIds.has(validation.entry.id)) issues.push(`${validation.entry.id}: duplicate id in reconcile input`);
    incomingIds.add(validation.entry.id);
  }
  if (issues.length) throw new Error(`invalid truth entries: ${issues.join('; ')}`);
  const merged = new Map(parsed.entries.map((entry) => [entry.id, entry]));
  for (const entry of incoming) merged.set(entry.id, entry);
  const entries = [...merged.values()];
  const graph = validateProjectTruthGraph(entries);
  if (graph.issues.length) throw new Error(`invalid truth entries: ${graph.issues.join('; ')}`);
  const next = replaceManagedLedger(existing, entries);
  const actions = [];
  await writeTextIfChanged(
    truthPath,
    next,
    apply,
    actions,
    'explicitly reconcile validated project truth entries',
  );
  return {
    schemaVersion: 1,
    command: 'truth reconcile',
    status: apply ? 'applied' : 'dry-run',
    repo,
    path: truthPath,
    apply,
    incomingCount: incoming.length,
    entryCount: entries.length,
    actions,
  };
}
