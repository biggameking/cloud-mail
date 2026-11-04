import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  aggregateOutcomeMetrics,
  auditChangeEffectivenessLedger,
  declareBaselines,
  defaultChangeEffectivenessLedger,
  evaluateChangeEffectivenessLedger,
  readChangeEffectivenessLedger,
} from './change-effectiveness-ledger.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const ACTIONS = new Set(['status', 'audit', 'evaluate', 'backfill', 'record', 'declare-baseline']);

function usage() {
  return `Usage:
  devrules change-timeline status|audit [--repo <devrules-root>] [--json]
  devrules change-timeline evaluate [--retrospective-state <private-state.json>] [--output <private.json>] [--apply] [--json]
  devrules change-timeline backfill --repo <devrules-root> [--since <git-ref>] [--apply] [--json]
  devrules change-timeline record --repo <devrules-root> --input <declaration.json> --apply [--json]
  devrules change-timeline declare-baseline [--repo <devrules-root>] [--id <change-id>] [--kind post-change-reference] [--runs <n>] [--retrospective-state <private-state.json>] [--apply] [--json]

The shared ledger stores bounded requirement and implementation lineage, never
private conversation URLs or transcripts. Evaluation reads content-free
retrospective metrics and writes only device-private derived state.
declare-baseline snapshots current outcome metrics as the declared baseline
for accepted entries that lack one (default kind: post-change-reference).`;
}

function parseArgs(argv) {
  const values = [...argv];
  const action = values.shift() || 'status';
  const options = { repo: process.cwd(), apply: false, json: false };
  while (values.length) {
    const token = values.shift();
    if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token.startsWith('--')) {
      const value = values.shift();
      if (value === undefined || value.startsWith('--')) throw new Error(`${token} requires a value`);
      options[token.slice(2).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase())] = value;
    } else throw new Error(`unexpected change-timeline argument: ${token}`);
  }
  options.repo = path.resolve(options.repo);
  options.ledger = path.resolve(options.ledger || defaultChangeEffectivenessLedger(options.repo));
  return { action, options };
}

async function regularJson(filePath, label) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} must be a regular JSON file`);
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function privateWrite(filePath, value, repoRoot) {
  const target = path.resolve(filePath);
  const home = path.resolve(os.homedir());
  const repo = path.resolve(repoRoot);
  if (target === home || target === path.parse(target).root || target.startsWith(`${repo}${path.sep}`)) {
    throw new Error('change-effectiveness evaluation output must be device-private and outside the repository');
  }
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await atomicWriteFile(target, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  await fs.chmod(target, 0o600).catch(() => {});
  return target;
}

function ledgerSummary(ledger) {
  return {
    changeCount: ledger.changes.length,
    dispositions: Object.fromEntries([...new Set(ledger.changes.map((entry) => entry.disposition))].sort().map((state) => [state, ledger.changes.filter((entry) => entry.disposition === state).length])),
    effectiveness: Object.fromEntries([...new Set(ledger.changes.map((entry) => entry.effectiveness.state))].sort().map((state) => [state, ledger.changes.filter((entry) => entry.effectiveness.state === state).length])),
  };
}

function gitBackfill(repo, since = '') {
  const range = since ? `${since}..HEAD` : 'HEAD';
  const output = execFileSync('git', ['-C', repo, 'log', '--reverse', '--format=%H%x09%aI%x09%s', range], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return output.trim().split('\n').filter(Boolean).map((line) => {
    const [commit, declaredAt, ...subjectParts] = line.split('\t');
    const subject = subjectParts.join('\t');
    return {
      id: `git-${commit.slice(0, 12)}`,
      title: subject,
      initialNeed: 'Reconstructed from Git history; the original user need is not inferred.',
      analysis: 'Source-only historical record awaiting an explicit requirement declaration and effectiveness contract.',
      declaredAt,
      source: { kind: 'repository-history', locatorStorage: 'device-private', locatorRef: '' },
      disposition: 'research-disposition',
      implementationRefs: [`commit:${commit}`],
      acceptanceRefs: [],
      effectiveness: { state: 'not-applicable', primaryMetric: '', minimumSamples: 0 },
    };
  });
}

async function execute(action, options) {
  const ledger = await readChangeEffectivenessLedger(options.ledger);
  if (action === 'status') return { command: 'status', status: 'pass', ledger: options.ledger, ...ledgerSummary(ledger) };
  if (action === 'audit') {
    const issues = auditChangeEffectivenessLedger(ledger);
    return { command: 'audit', status: issues.length ? 'blocked' : 'pass', ledger: options.ledger, issues, ...ledgerSummary(ledger) };
  }
  if (action === 'evaluate') {
    const statePath = path.resolve(options.retrospectiveState || path.join(os.homedir(), '.local', 'share', 'devrules', 'retrospective', 'state.json'));
    const state = await regularJson(statePath, '--retrospective-state');
    const latest = Array.isArray(state.runs) ? state.runs.at(-1) : null;
    const evaluation = evaluateChangeEffectivenessLedger(ledger, latest?.outcomeMetrics || {}, { observedAt: state.lastCompletedRunAt || new Date().toISOString() });
    if (options.apply !== true) return { command: 'evaluate', status: 'dry-run', applied: false, statePath, evaluation };
    const outputPath = await privateWrite(
      options.output || path.join(os.homedir(), '.local', 'share', 'devrules', 'change-timeline', 'evaluation.json'),
      evaluation,
      options.repo,
    );
    return { command: 'evaluate', status: 'pass', applied: true, statePath, outputPath, evaluation };
  }
  if (action === 'backfill') {
    const reconstructed = gitBackfill(options.repo, options.since || '');
    const existing = new Set(ledger.changes.flatMap((entry) => entry.implementationRefs || []));
    const additions = reconstructed.filter((entry) => !entry.implementationRefs.some((ref) => existing.has(ref)));
    if (options.apply !== true) return { command: 'backfill', status: 'dry-run', applied: false, additionCount: additions.length, additions };
    const next = { ...ledger, updatedAt: new Date().toISOString(), changes: [...ledger.changes, ...additions] };
    const issues = auditChangeEffectivenessLedger(next);
    if (issues.length) throw new Error(`backfilled ledger would be invalid: ${issues.join(', ')}`);
    await atomicWriteFile(options.ledger, `${JSON.stringify(next, null, 2)}\n`);
    return { command: 'backfill', status: 'pass', applied: true, additionCount: additions.length, ledger: options.ledger };
  }
  if (action === 'record') {
    if (!options.input) throw new Error('record requires --input <declaration.json>');
    const entry = await regularJson(path.resolve(options.input), '--input');
    if (ledger.changes.some((candidate) => candidate.id === entry.id)) throw new Error(`change already exists: ${entry.id}`);
    const next = { ...ledger, updatedAt: new Date().toISOString(), changes: [...ledger.changes, entry] };
    const issues = auditChangeEffectivenessLedger(next);
    if (issues.length) throw new Error(`declared change is invalid: ${issues.join(', ')}`);
    if (options.apply !== true) return { command: 'record', status: 'dry-run', applied: false, entry };
    await atomicWriteFile(options.ledger, `${JSON.stringify(next, null, 2)}\n`);
    return { command: 'record', status: 'pass', applied: true, id: entry.id, ledger: options.ledger };
  }
  if (action === 'declare-baseline') {
    const statePath = path.resolve(options.retrospectiveState || path.join(os.homedir(), '.local', 'share', 'devrules', 'retrospective', 'state.json'));
    const state = await regularJson(statePath, '--retrospective-state');
    const allRuns = Array.isArray(state.runs) ? state.runs : [];
    const runWindow = options.runs === undefined ? allRuns : allRuns.slice(-Number(options.runs));
    if (options.runs !== undefined && (!Number.isSafeInteger(Number(options.runs)) || Number(options.runs) < 1)) {
      throw new Error('--runs must be a positive integer');
    }
    // Baselines aggregate across runs: the latest weekly run alone may have
    // zero receipts considered, leaving every rate unavailable.
    const outcomeMetrics = aggregateOutcomeMetrics(runWindow);
    const { next, declared, skipped } = declareBaselines(ledger, outcomeMetrics, {
      id: options.id,
      kind: options.kind,
    });
    if (options.id && !declared.length && !skipped.some((entry) => entry.id === options.id)) {
      throw new Error(`change not found: ${options.id}`);
    }
    if (options.apply !== true) {
      return { command: 'declare-baseline', status: 'dry-run', applied: false, statePath, runsAggregated: runWindow.length, declaredCount: declared.length, declared, skipped };
    }
    const issues = auditChangeEffectivenessLedger(next);
    if (issues.length) throw new Error(`baseline-declared ledger would be invalid: ${issues.join(', ')}`);
    await atomicWriteFile(options.ledger, `${JSON.stringify(next, null, 2)}\n`);
    return { command: 'declare-baseline', status: 'pass', applied: true, ledger: options.ledger, runsAggregated: runWindow.length, declaredCount: declared.length, declared, skipped };
  }
  throw new Error(`unknown change-timeline action: ${action}`);
}

function render(result) {
  const lines = [`Change timeline ${result.command}: ${String(result.status || 'unknown').toUpperCase()}`];
  if (result.changeCount !== undefined) lines.push(`Changes: ${result.changeCount}`);
  if (result.additionCount !== undefined) lines.push(`Additions: ${result.additionCount}`);
  if (result.declaredCount !== undefined) lines.push(`Baselines declared: ${result.declaredCount} (skipped ${result.skipped?.length || 0})`);
  if (result.outputPath) lines.push(`Private evaluation: ${result.outputPath}`);
  for (const issue of result.issues || []) lines.push(`- ${issue}`);
  return lines.join('\n');
}

export async function runChangeEffectivenessCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const { action, options } = parseArgs(argv);
  if (options.help || !ACTIONS.has(action)) {
    if (!options.help && !ACTIONS.has(action)) throw new Error(`unknown change-timeline action: ${action}`);
    stdout(`${usage()}\n`);
    return { exitCode: 0, status: 'help' };
  }
  const mutatesLedger = options.apply === true && ['backfill', 'record', 'declare-baseline'].includes(action);
  const result = mutatesLedger
    ? await withFileLock(`${options.ledger}.lock`, () => execute(action, options))
    : await execute(action, options);
  stdout(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
  return { exitCode: result.status === 'blocked' ? 1 : 0, status: result.status, result };
}
