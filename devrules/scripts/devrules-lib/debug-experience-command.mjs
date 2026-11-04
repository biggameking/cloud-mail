import fs from 'node:fs/promises';
import path from 'node:path';

import { output } from './cli-io.mjs';
import { findGitRepos } from './repo-discovery.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';
import { privateProjectIdentity, stableRef } from './retrospective-privacy.mjs';
import {
  buildDebugIndex,
  distillDebugCases,
  normalizeDebugCase,
  publicDebugSearchResult,
  searchDebugCases,
  updateDebugCase,
  validateDebugCase,
} from './debug-experience.mjs';
import { experienceLoopMetrics } from './experience-loop-metrics.mjs';

const LIBRARY_README = `# Debug Experience Library

Canonical case records live under \`cases/\`. \`index.json\` is derived and may be rebuilt with \`devrules debug reindex --repo <repo> --apply\`.

Search this library before changing code for a material failure. New cases bind a stable problem oracle to a pre-change baseline, causal attempts, root-cause scope, and an honest resolution disposition. Preserve recurrences, failed remedies, counterexamples, applicability boundaries, and verification evidence. Schema-version 2 cases may append digest-bound \`diagnosticRuns\` for clean-room D1/D2 consultations only after each independent report is frozen; do not inject prior case memory into the clean-room packet. Store bounded summaries and repository-relative evidence references only; never copy secrets or raw logs.
`;

const CASES_README = `# Debug Cases

Each JSON file is one canonical schema-versioned case. Version 1 remains readable for compatibility; new version 2 cases require same-oracle causal fix evidence. Version 2 may also carry append-only \`diagnosticRuns\`: up to three fresh, read-only D1 scouts followed by at most one blind D2 adjudicator bound to the same oracle and frozen baseline. D2 is terminal and the primary Agent remains the acceptance owner. Create and update cases through the Debug CLI so validation, privacy checks, relations, and the derived index remain consistent.
`;

function canonicalJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

async function exists(filePath) {
  return fs.access(filePath).then(() => true).catch(() => false);
}

export async function resolveDebugLibrary(repoInput) {
  const repo = path.resolve(String(repoInput || '.'));
  const sharedTemplate = await exists(path.join(repo, 'always-readme.md'))
    && await exists(path.join(repo, 'scripts', 'devrules.mjs'))
    && !await exists(path.join(repo, 'devrules', 'always-readme.md'));
  const devrulesRoot = sharedTemplate ? repo : path.join(repo, 'devrules');
  return {
    repo,
    devrulesRoot,
    root: path.join(devrulesRoot, 'debug'),
    casesDir: path.join(devrulesRoot, 'debug', 'cases'),
    indexPath: path.join(devrulesRoot, 'debug', 'index.json'),
  };
}

export async function ensureDebugLibrary(repoInput, options = {}, actions = []) {
  const paths = await resolveDebugLibrary(repoInput);
  const generatedAt = options.now || new Date().toISOString();
  const assets = [
    [path.join(paths.root, 'README.md'), LIBRARY_README, 'create Debug library README'],
    [path.join(paths.casesDir, 'README.md'), CASES_README, 'create Debug cases README'],
    [paths.indexPath, canonicalJson(buildDebugIndex([], generatedAt)), 'create empty Debug index'],
  ];
  for (const [target, content, reason] of assets) {
    if (await exists(target)) {
      actions.push({ action: 'skip', path: target, reason: 'already exists' });
    } else if (options.apply === true) {
      await atomicWriteFile(target, content);
      actions.push({ action: 'write', path: target, reason, mode: 'applied' });
    } else {
      actions.push({ action: 'write', path: target, reason, mode: 'dry-run' });
    }
  }
  return { paths, actions };
}

async function readInput(filePath) {
  if (!filePath) throw new Error('--input <json> is required');
  const parsed = JSON.parse(await fs.readFile(path.resolve(String(filePath)), 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('input JSON must contain an object');
  return parsed;
}

async function loadCases(paths) {
  const entries = await fs.readdir(paths.casesDir, { withFileTypes: true }).catch(() => []);
  const cases = [];
  const issues = [];
  for (const entry of entries.filter((item) => item.isFile() && item.name.endsWith('.json')).sort((a, b) => a.name.localeCompare(b.name))) {
    const casePath = path.join(paths.casesDir, entry.name);
    try {
      const parsed = JSON.parse(await fs.readFile(casePath, 'utf8'));
      const validation = validateDebugCase(parsed);
      if (!validation.valid) issues.push(...validation.issues.map((message) => ({ path: casePath, message })));
      else if (`${validation.case.id}.json` !== entry.name) issues.push({ path: casePath, message: 'filename must equal <case-id>.json' });
      else cases.push(validation.case);
    } catch (error) {
      issues.push({ path: casePath, message: error.message });
    }
  }
  const ids = new Set();
  for (const item of cases) {
    if (ids.has(item.id)) issues.push({ path: paths.casesDir, message: `duplicate case id ${item.id}` });
    ids.add(item.id);
  }
  for (const item of cases) {
    for (const [relation, values] of Object.entries(item.relations)) {
      for (const value of values) {
        if (!ids.has(value)) issues.push({ path: path.join(paths.casesDir, `${item.id}.json`), message: `${relation} references missing case ${value}` });
        else if (['recurrenceOf', 'supersedes'].includes(relation) && cases.find((entry) => entry.id === value)?.problemFingerprint !== item.problemFingerprint) {
          issues.push({ path: path.join(paths.casesDir, `${item.id}.json`), message: `${relation} must preserve the same problem fingerprint as ${value}` });
        }
      }
    }
  }
  return { cases, issues };
}

async function persistCaseAndIndex(paths, item, cases, options, reason) {
  const casePath = path.join(paths.casesDir, `${item.id}.json`);
  const nextCases = [...cases.filter((entry) => entry.id !== item.id), item];
  const nextIndex = buildDebugIndex(nextCases, options.now || new Date().toISOString());
  const actions = [
    { action: await exists(casePath) ? 'update' : 'write', path: casePath, reason },
    { action: 'reindex', path: paths.indexPath, reason: 'derive index from canonical cases' },
  ];
  if (options.apply === true) {
    await atomicWriteFile(casePath, canonicalJson(item));
    await atomicWriteFile(paths.indexPath, canonicalJson(nextIndex));
  }
  return { casePath, nextIndex, actions: actions.map((action) => ({ ...action, mode: options.apply === true ? 'applied' : 'dry-run' })) };
}

function render(result) {
  if (result.command === 'debug loop-metrics') {
    const { projects, loop } = result;
    return `debug loop-metrics: ${projects.withLessons}/${projects.adopted} projects with lessons, ${projects.newLessons} new lessons since ${result.window.since}, `
      + `${loop.capture.repairEpisodeSessions} repair sessions, recall hit rate ${loop.recall.hitRate ?? 'n/a'}, citation rate ${loop.recall.citationRate ?? 'n/a'}`;
  }
  return `${result.command}: ${result.status}${result.case?.id ? ` (${result.case.id})` : ''}`;
}

export async function runDebugCommand(action, options = {}, context = {}) {
  const apply = options.apply === true && options['dry-run'] !== true;
  const repo = path.resolve(String(options.repo || '.'));
  const mutatingActions = new Set(['init', 'capture', 'update', 'resolve', 'reindex', 'migrate-lessons', 'propose-evolution']);
  if (apply && mutatingActions.has(action) && options.__debugLockHeld !== true) {
    const paths = await resolveDebugLibrary(repo);
    return withFileLock(
      path.join(paths.devrulesRoot, '.debug-experience.lock'),
      () => runDebugCommand(action, { ...options, __debugLockHeld: true }, context),
      { waitMs: 5000 },
    );
  }
  if (action === 'init') {
    const initialized = await ensureDebugLibrary(repo, { apply, now: options.now });
    return { schemaVersion: 1, command: 'debug init', status: apply ? 'applied' : 'dry-run', repo, actions: initialized.actions };
  }
  if (action === 'loop-metrics') {
    return experienceLoopMetrics({
      root: path.resolve(String(options.root || path.dirname(repo))),
      sinceDays: options['since-days'],
      now: options.now ? new Date(options.now) : new Date(),
    });
  }
  if (action === 'workspace-search') {
    const root = path.resolve(String(options.root || path.dirname(repo)));
    const repos = await findGitRepos(root, options.recursive === true);
    const results = [];
    const limitations = [];
    for (const candidateRepo of repos) {
      const paths = await resolveDebugLibrary(candidateRepo);
      if (!await exists(paths.root)) continue;
      const loaded = await loadCases(paths);
      if (loaded.issues.length) limitations.push({ projectRef: privateProjectIdentity(candidateRepo, { includeLabel: false }).projectRef, issueCount: loaded.issues.length });
      const identity = privateProjectIdentity(candidateRepo, { includeLabel: false });
      for (const match of searchDebugCases(loaded.cases, options)) results.push(publicDebugSearchResult(identity.projectRef, identity.projectLabel, match));
    }
    results.sort((left, right) => right.score - left.score || right.case.updatedAt.localeCompare(left.case.updatedAt));
    return { schemaVersion: 1, command: 'debug workspace-search', status: 'pass', rootRef: privateProjectIdentity(root, { includeLabel: false }).projectRef, count: results.length, results, limitations };
  }
  const initialized = await ensureDebugLibrary(repo, { apply: false, now: options.now });
  const paths = initialized.paths;
  if (apply && mutatingActions.has(action)) await ensureDebugLibrary(repo, { apply: true, now: options.now });
  const loaded = await loadCases(paths);
  if (action !== 'audit' && loaded.issues.length) throw new Error(`Debug library audit failed: ${loaded.issues.map((item) => item.message).join('; ')}`);
  if (action === 'audit') {
    const structuralIssues = [];
    for (const target of [path.join(paths.root, 'README.md'), path.join(paths.casesDir, 'README.md'), paths.indexPath]) {
      if (!await exists(target)) structuralIssues.push({ path: target, message: 'required Debug library asset is missing' });
    }
    if (await exists(paths.indexPath)) {
      try {
        const current = JSON.parse(await fs.readFile(paths.indexPath, 'utf8'));
        const expected = buildDebugIndex(loaded.cases, current.generatedAt);
        if (JSON.stringify(current.cases) !== JSON.stringify(expected.cases) || current.caseCount !== expected.caseCount) {
          structuralIssues.push({ path: paths.indexPath, message: 'derived index is stale; run debug reindex' });
        }
      } catch (error) {
        structuralIssues.push({ path: paths.indexPath, message: `invalid index: ${error.message}` });
      }
    }
    const issues = [...structuralIssues, ...loaded.issues];
    return { schemaVersion: 1, command: 'debug audit', status: issues.length ? 'fail' : 'pass', repo, caseCount: loaded.cases.length, issues };
  }
  if (action === 'search') {
    const results = searchDebugCases(loaded.cases, options);
    return { schemaVersion: 1, command: 'debug search', status: 'pass', repo, count: results.length, results };
  }
  if (action === 'show') {
    const id = String(options.case || options.id || '');
    const item = loaded.cases.find((entry) => entry.id === id);
    if (!item) throw new Error(`Debug case not found: ${id}`);
    return { schemaVersion: 1, command: 'debug show', status: 'pass', repo, case: item };
  }
  if (action === 'reindex') {
    const next = buildDebugIndex(loaded.cases, options.now || new Date().toISOString());
    if (apply) await atomicWriteFile(paths.indexPath, canonicalJson(next));
    return { schemaVersion: 1, command: 'debug reindex', status: apply ? 'applied' : 'dry-run', repo, caseCount: loaded.cases.length, actions: [{ action: 'reindex', path: paths.indexPath, mode: apply ? 'applied' : 'dry-run' }] };
  }
  if (action === 'distill') {
    const candidates = distillDebugCases(loaded.cases);
    return { schemaVersion: 1, command: 'debug distill', status: 'pass', repo, candidateCount: candidates.length, candidates };
  }
  if (action === 'propose-evolution') {
    const candidates = distillDebugCases(loaded.cases).filter((item) => item.causalStatus === 'confirmed' && item.evolutionCandidate);
    const target = path.join(paths.devrulesRoot, 'memory', 'evolution-suggestions.md');
    const existing = await fs.readFile(target, 'utf8').catch(() => '# Evolution Suggestions\n');
    const additions = [];
    for (const candidate of candidates) {
      const candidateId = stableRef('debug-candidate', candidate.problemFingerprint);
      const marker = `<!-- DEVRULES:DEBUG-CANDIDATE:${candidateId} -->`;
      if (existing.includes(marker)) continue;
      const metadata = JSON.stringify({ schemaVersion: 1, candidateId, problemFingerprint: candidate.problemFingerprint, category: 'failure', theme: 'debug-experience', signature: candidate.problemFingerprint });
      additions.push(`${marker}\n<!-- DEVRULES:EVOLUTION-METADATA:${metadata} -->\n## ${(options.now || new Date().toISOString()).slice(0, 10)} - Debug experience candidate\n\n- Observed in: ${candidate.caseCount} project-local Debug cases.\n- Pattern: A confirmed Debug pattern has reusable project evidence, including ${candidate.recurrenceCount} recorded recurrences.\n- Suggested template change: ${candidate.evolutionCandidate}\n- Confidence: ${candidate.recurrenceCount > 0 ? 'high' : 'medium'}.\n- Supporting Debug cases: ${candidate.caseIds.join(', ')}.\n`);
    }
    const next = additions.length ? `${existing.trimEnd()}\n\n${additions.join('\n')}\n` : existing;
    if (apply && additions.length) await atomicWriteFile(target, next);
    return { schemaVersion: 1, command: 'debug propose-evolution', status: additions.length ? (apply ? 'applied' : 'dry-run') : 'current', repo, candidateCount: candidates.length, proposedCount: additions.length, actions: additions.length ? [{ action: 'append-reviewed-candidates', path: target, mode: apply ? 'applied' : 'dry-run' }] : [] };
  }
  if (action === 'migrate-lessons') {
    const memoryRoot = paths.devrulesRoot;
    const lessonsPath = path.join(memoryRoot, 'memory', 'lessons.md');
    const content = await fs.readFile(lessonsPath, 'utf8').catch(() => '');
    const headings = [...content.matchAll(/^##\s+(.+)$/gm)];
    const sections = headings.map((match, index) => ({
      candidateId: `LESSON-${String(index + 1).padStart(3, '0')}`,
      title: match[1].trim(),
      source: 'memory/lessons.md',
      reviewRequired: true,
      summary: content.slice(match.index + match[0].length, headings[index + 1]?.index ?? content.length).trim().replace(/\s+/g, ' ').slice(0, 1200),
    }));
    const target = path.join(paths.root, 'migration', 'lessons-candidates.json');
    if (apply) await atomicWriteFile(target, canonicalJson({ schemaVersion: 1, generatedAt: options.now || new Date().toISOString(), candidates: sections }));
    return { schemaVersion: 1, command: 'debug migrate-lessons', status: apply ? 'applied' : 'dry-run', repo, candidateCount: sections.length, candidates: sections, actions: [{ action: 'write-candidates', path: target, mode: apply ? 'applied' : 'dry-run', preservesSource: true }] };
  }
  if (action === 'capture') {
    const input = await readInput(options.input);
    const item = normalizeDebugCase({ ...input, devrulesRuntime: input.devrulesRuntime || context.runtime || null }, { now: options.now });
    if (loaded.cases.some((entry) => entry.id === item.id)) throw new Error(`Debug case already exists: ${item.id}`);
    const persisted = await persistCaseAndIndex(paths, item, loaded.cases, { apply, now: options.now }, 'capture validated Debug case');
    return { schemaVersion: 1, command: 'debug capture', status: apply ? 'applied' : 'dry-run', repo, case: item, actions: persisted.actions };
  }
  if (action === 'update' || action === 'resolve') {
    const id = String(options.case || options.id || '');
    const current = loaded.cases.find((entry) => entry.id === id);
    if (!current) throw new Error(`Debug case not found: ${id}`);
    const patch = await readInput(options.input);
    const effectivePatch = action === 'resolve' ? { ...patch, status: 'resolved' } : patch;
    const item = updateDebugCase(current, effectivePatch, { now: options.now });
    const persisted = await persistCaseAndIndex(paths, item, loaded.cases, { apply, now: options.now }, `${action} validated Debug case`);
    return { schemaVersion: 1, command: `debug ${action}`, status: apply ? 'applied' : 'dry-run', repo, case: item, actions: persisted.actions };
  }
  throw new Error(`Unknown debug command: ${action}`);
}

export async function runAndRenderDebugCommand(action, options, context) {
  const result = await runDebugCommand(action, options, context);
  output(result, options, (data) => console.log(render(data)));
  return result;
}
