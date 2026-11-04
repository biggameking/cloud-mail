import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { isImmutableTemplateReleasePath, resolveTemplateSourceLocation } from './runtime-location.mjs';
import {
  nowIso,
  pathExists,
  readText,
  today,
  writeText,
  writeTextIfChanged,
} from './fs-actions.mjs';
import { findGitRepos } from './repo-discovery.mjs';
import { isApply, output } from './cli-io.mjs';
import { runProjectTruthCommand } from './project-truth.mjs';
import { discoverProjectMemory } from './project-memory/storage.mjs';
import { withFileLock } from './safe-files.mjs';
import {
  redactRetrospectiveText,
  stableRef,
} from './retrospective-privacy.mjs';

const EVOLUTION_START = '<!-- DEVRULES:COLLECTED-EVOLUTION-START -->';
const EVOLUTION_END = '<!-- DEVRULES:COLLECTED-EVOLUTION-END -->';

function extractLines(content, pattern) {
  return content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^([-*]|\d+\.)\s+/.test(line))
    .filter((line) => pattern.test(line));
}

export async function commandMemoryCompact(options) {
  if (!options.repo) throw new Error('memory compact requires --repo <dir>');
  const apply = isApply(options);
  const repo = path.resolve(String(options.repo));
  const discovery = await discoverProjectMemory(repo);
  const memoryDir = discovery.active ? discovery.memoryRoot : path.join(repo, 'devrules', 'memory');
  return apply
    ? withFileLock(path.join(memoryDir, '.compaction.lock'), () => compactMemoryNotes(options, repo, memoryDir), { waitMs: 2000, staleMs: 300000 })
    : compactMemoryNotes(options, repo, memoryDir);
}

function normalizedNote(line) {
  return line.trim().replace(/^[-*]\s+/, '').replace(/^(?:decision|lesson|决策|决定|经验|教训):\s*/i, '').trim();
}

async function compactMemoryNotes(options, repo, memoryDir) {
  const apply = isApply(options);
  const logPath = path.join(memoryDir, 'interaction-log.md');
  const log = await readText(logPath);
  const actions = [];

  if (!log.trim()) {
    const result = { repo, apply, actions: [{ action: 'skip', reason: 'interaction log is empty' }] };
    output(result, options);
    return result;
  }

  const decisionLines = extractLines(log, /(decision|decided|decide|决策|决定)/i);
  const lessonLines = extractLines(log, /(lesson|learned|root cause|经验|教训|根因)/i);
  const truthLines = extractLines(
    log,
    /(requirement|user correction|preference|external fact|project reality|constraint|non-goal|because|due to|需求|纠正|偏好|外部事实|实际情况|约束|非目标|因为|原因)/i,
  );
  const truthCandidatePreviews = truthLines.map((line) => redactRetrospectiveText(line, {
    homeDir: os.homedir(),
    maxChars: 280,
  }).text);
  const truthReconciliation = options['truth-input']
    ? await runProjectTruthCommand('reconcile', {
        repo,
        input: options['truth-input'],
        apply,
        'dry-run': !apply,
      })
    : null;
  // Regex extraction is not a semantic review. Only remove whole note lines
  // already present in their reviewed owner; every unmatched/open note stays.
  const decisionOwner = new Set((await readText(path.join(memoryDir, 'decisions.md'))).split(/\r?\n/).map(normalizedNote));
  const lessonOwner = new Set((await readText(path.join(memoryDir, 'lessons.md'))).split(/\r?\n/).map(normalizedNote));
  const distilled = new Set([
    ...decisionLines.filter((line) => decisionOwner.has(normalizedNote(line))),
    ...lessonLines.filter((line) => lessonOwner.has(normalizedNote(line))),
  ]);
  if (distilled.size) {
    const archivePath = path.join(memoryDir, 'archive', `interaction-log-${crypto.createHash('sha256').update(log).digest('hex')}.md`);
    const priorArchive = await readText(archivePath, null);
    if (priorArchive !== null && priorArchive !== log) throw new Error('interaction archive content does not match its digest');
    if (priorArchive === null) await writeText(archivePath, log, apply, actions, 'preserve original notes once before removing distilled lines');
    const compactedLog = log.split(/\r?\n/).filter((line) => !distilled.has(line.trim())).join('\n');
    // External writers do not necessarily participate in the compaction lock.
    if (await readText(logPath) !== log) throw new Error('interaction log changed during compaction; preserve new notes');
    await writeText(logPath, compactedLog, apply, actions, 'remove only notes already reconciled into canonical owners');
  } else {
    actions.push({ action: 'skip', reason: 'no already-reconciled note lines; preserve undistilled and unresolved context' });
  }

  const result = {
    repo,
    apply,
    decisionCandidates: decisionLines.length,
    lessonCandidates: lessonLines.length,
    truthCandidates: truthCandidatePreviews.length,
    truthCandidatePreviews,
    truthReconciliation,
    distilledNotes: distilled.size,
    actions,
  };
  output(result, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} memory compaction for ${data.repo}`);
    console.log(`Decision candidates: ${data.decisionCandidates}`);
    console.log(`Lesson candidates: ${data.lessonCandidates}`);
    console.log(`Project truth candidates: ${data.truthCandidates}`);
    if (data.truthReconciliation) {
      console.log(`Explicit project truth reconciliation: ${data.truthReconciliation.status}`);
    } else if (data.truthCandidates > 0) {
      console.log('Project truth candidates remain candidate-only in the archived interaction log; use truth reconcile with reviewed JSON to promote selected claims.');
    }
    for (const action of data.actions) console.log(`- ${action.action}: ${action.path || ''} (${action.reason})`);
  });
  return result;
}

function stripSuggestionBoilerplate(content) {
  return content
    .replace(/^#\s+Evolution Suggestions\s*/i, '')
    .replace(/Suggestions for improving[\s\S]*?template changes\.\s*/i, '')
    .trim();
}

function originRemote(config) {
  const section = config.match(/\[remote\s+"origin"\]([\s\S]*?)(?=\n\[|$)/i)?.[1] || '';
  return section.match(/^\s*url\s*=\s*(.+)$/im)?.[1]?.trim() || '';
}

async function repositoryEvidenceRef(repo) {
  const gitConfig = await readText(path.join(repo, '.git', 'config'));
  const identity = originRemote(gitConfig) || path.basename(repo);
  return stableRef('project-evidence', identity.replace(/\.git$/i, '').toLocaleLowerCase());
}

function structuredSuggestions(content) {
  const starts = [...content.matchAll(/<!-- DEVRULES:(?:RETROSPECTIVE|DEBUG)-CANDIDATE:([A-Za-z0-9_-]+) -->/g)];
  return starts.map((match, index) => {
    const block = content.slice(match.index, starts[index + 1]?.index ?? content.length).trim();
    const rawMetadata = block.match(/<!-- DEVRULES:EVOLUTION-METADATA:(\{[^\n]*\}) -->/)?.[1];
    if (!rawMetadata) return null;
    try {
      const metadata = JSON.parse(rawMetadata);
      if (!metadata.problemFingerprint) return null;
      return { metadata, block };
    } catch {
      return null;
    }
  }).filter(Boolean);
}

function withoutStructuredSuggestions(content) {
  const first = content.search(/<!-- DEVRULES:(?:RETROSPECTIVE|DEBUG)-CANDIDATE:/);
  return first === -1 ? content.trim() : content.slice(0, first).trim();
}

// Collected project suggestions become individual review candidates in a
// device-private queue; Agent decisions live in the tracked source ledger so
// every device sees the same outcome. Nothing here edits rules or workflows.
export const EVOLUTION_DISPOSITIONS = Object.freeze(['covered', 'promoted', 'rejected', 'needs-user']);
const EVOLUTION_LEDGER_RELATIVE = path.join('registry', 'evolution-decisions.json');
const MIN_DECISION_REASON = 20;

function evolutionDataDir(options = {}) {
  return path.resolve(String(options['data-dir'] || process.env.DEVRULES_EVOLUTION_DIR
    || path.join(os.homedir(), '.local', 'share', 'devrules', 'evolution')));
}

function candidateId(project, title) {
  return crypto.createHash('sha256').update(`${project}\u0000${title}`).digest('hex').slice(0, 16);
}

export function splitLegacySuggestions(content) {
  const sections = [];
  let current = null;
  for (const line of String(content || '').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      if (current) sections.push(current);
      current = { title: heading[1], lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) sections.push(current);
  return sections
    .map((section) => ({ title: section.title, body: section.lines.join('\n').trim() }))
    .filter((section) => section.body);
}

function reviewCandidates(collected) {
  const byId = new Map();
  const add = (id, candidate, project, evidenceRef) => {
    const entry = byId.get(id) || { id, ...candidate, projects: [], evidenceRefs: [] };
    if (!entry.projects.includes(project)) entry.projects.push(project);
    if (!entry.evidenceRefs.includes(evidenceRef)) entry.evidenceRefs.push(evidenceRef);
    byId.set(id, entry);
  };
  for (const item of collected) {
    for (const suggestion of item.structured) {
      const body = suggestion.block.replace(/<!-- DEVRULES:[^>]+ -->\s*/g, '').trim();
      const title = (/^##\s+(.+)$/m.exec(body)?.[1] || suggestion.metadata.problemFingerprint).trim();
      add(`fp-${suggestion.metadata.problemFingerprint}`, { kind: 'structured', title, body }, item.name, item.evidenceRef);
    }
    for (const section of splitLegacySuggestions(item.legacy)) {
      add(candidateId(item.name, section.title), { kind: 'project-note', title: section.title, body: section.body }, item.name, item.evidenceRef);
    }
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

async function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw new Error(`${filePath} is not valid JSON: ${error.message}`);
  }
}

async function resolveLedgerPath(options, context) {
  const source = await resolveTemplateSourceLocation(context.runtimeLocation || {}, { sourceRoot: options['source-root'] });
  return path.join(source.sourceRealpath, EVOLUTION_LEDGER_RELATIVE);
}

function emptyLedger() {
  return { schemaVersion: 1, decisions: {} };
}

export async function commandEvolutionCollect(options, context) {
  const apply = isApply(options);
  const root = path.resolve(String(options.root || '..'));
  const repos = await findGitRepos(root, options.recursive === true);
  const collected = [];

  for (const repo of repos) {
    const file = path.join(repo, 'devrules', 'memory', 'evolution-suggestions.md');
    if (!(await pathExists(file))) continue;
    const content = stripSuggestionBoilerplate(await readText(file));
    if (!content || /^no suggestions yet\.?$/i.test(content)) continue;
    collected.push({
      name: path.basename(repo),
      evidenceRef: await repositoryEvidenceRef(repo),
      content,
      structured: structuredSuggestions(content),
      legacy: withoutStructuredSuggestions(content),
    });
  }

  const target = path.join(context.templateRoot, 'memory', 'evolution-suggestions.md');
  const existing = await readText(target, '# Template Evolution Suggestions\n');
  const grouped = new Map();
  for (const item of collected) {
    for (const suggestion of item.structured) {
      const key = suggestion.metadata.problemFingerprint;
      const group = grouped.get(key) || {
        metadata: suggestion.metadata,
        block: suggestion.block,
        evidenceRefs: new Set(),
      };
      group.evidenceRefs.add(item.evidenceRef);
      grouped.set(key, group);
    }
  }
  const sections = [...grouped.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([problemFingerprint, group]) => {
      const generalized = group.block
        .replace(/<!-- DEVRULES:(?:RETROSPECTIVE|DEBUG)-CANDIDATE:[^>]+ -->\s*/g, '')
        .replace(/<!-- DEVRULES:EVOLUTION-METADATA:[^>]+ -->\s*/g, '')
        .trim();
      return `## Problem ${problemFingerprint}\n\n- Independent project evidence: ${group.evidenceRefs.size}.\n- Evidence refs: ${[...group.evidenceRefs].sort().join(', ')}.\n\n${generalized}`;
    });
  for (const item of collected.filter((entry) => entry.legacy)) {
    sections.push(`## Legacy suggestion ${item.evidenceRef}\n\n- Evidence ref: ${item.evidenceRef}.\n\n${item.legacy}`);
  }
  const blockContent = sections.length ? sections.join('\n\n---\n\n') : 'No collected suggestions yet.';

  const collectionDigest = (text) => crypto.createHash('sha256').update(text).digest('hex');
  const generatedBody = `<!-- DEVRULES:EVOLUTION-COLLECTION-DIGEST:${collectionDigest(blockContent)} -->\n${blockContent}`;
  const managed = `${EVOLUTION_START}\n${generatedBody}\n${EVOLUTION_END}`;
  let next;
  let retainedPriorContent = false;
  const start = existing.indexOf(EVOLUTION_START);
  const end = existing.indexOf(EVOLUTION_END);
  if (start !== -1 && end !== -1 && end > start) {
    const priorRaw = existing.slice(start + EVOLUTION_START.length, end);
    const prior = priorRaw.trim();
    const generated = prior.match(/^<!-- DEVRULES:EVOLUTION-COLLECTION-DIGEST:([a-f0-9]{64}) -->\n([\s\S]*)$/);
    const unchangedProjection = generated && collectionDigest(generated[2]) === generated[1];
    retainedPriorContent = Boolean(prior && prior !== 'No collected suggestions yet.' && !unchangedProjection);
    // Legacy or locally edited collections may contain human audit candidates.
    // Preserve their exact body outside the replaceable generated projection.
    const retained = retainedPriorContent ? `\n\n## Retained review candidates\n${priorRaw}` : '';
    const prefix = retainedPriorContent
      ? `${existing.slice(0, start).trimEnd()}${retained}\n`
      : existing.slice(0, start);
    next = `${prefix}${managed}\n${existing.slice(end + EVOLUTION_END.length).trimStart()}`.trimEnd() + '\n';
  } else {
    next = `${existing.trimEnd()}\n\n${managed}\n`;
  }

  const actions = [];
  if (isImmutableTemplateReleasePath(context.templateRoot || '')) {
    actions.push({ action: 'skip', path: target, reason: 'installed releases are immutable; the review queue carries the candidates' });
  } else {
    await writeTextIfChanged(target, next, apply, actions, 'collect project evolution suggestions into template review file');
  }
  const candidates = reviewCandidates(collected);
  const queuePath = path.join(evolutionDataDir(options), 'queue.json');
  const previousQueue = await readJsonFile(queuePath, null);
  const queueBody = { schemaVersion: 1, root, candidates };
  const unchanged = previousQueue && JSON.stringify({ ...previousQueue, collectedAt: undefined }) === JSON.stringify({ ...queueBody, collectedAt: undefined });
  if (unchanged) {
    actions.push({ action: 'skip', path: queuePath, reason: 'already current' });
  } else {
    await writeTextIfChanged(queuePath, `${JSON.stringify({ ...queueBody, collectedAt: new Date().toISOString() }, null, 2)}\n`, apply, actions, 'record collected evolution candidates for Agent review');
  }
  const publicCollected = collected.map(({ name, evidenceRef, structured, legacy }) => ({
    name,
    evidenceRef,
    structuredSuggestionCount: structured.length,
    hasLegacyContent: Boolean(legacy),
  }));
  const result = {
    root,
    apply,
    collectedCount: collected.length,
    deduplicatedProblemCount: grouped.size,
    reviewCandidateCount: candidates.length,
    queuePath,
    retainedPriorContent,
    collected: publicCollected,
    actions,
  };
  output(result, options, (data) => {
    console.log(`${data.apply ? 'Applied' : 'Dry-run'} evolution collection from ${data.root}`);
    console.log(`Collected suggestions from ${data.collectedCount} repositories.`);
    for (const item of data.collected) console.log(`- ${item.name}`);
    for (const action of data.actions) console.log(`- ${action.action}: ${action.path || ''} (${action.reason})`);
  });
  return result;
}

export async function commandEvolutionReview(options, context) {
  const queuePath = path.join(evolutionDataDir(options), 'queue.json');
  const queue = await readJsonFile(queuePath, { schemaVersion: 1, candidates: [] });
  const ledgerPath = await resolveLedgerPath(options, context);
  const ledger = await readJsonFile(ledgerPath, emptyLedger());
  const decisions = ledger.decisions || {};
  const pending = (queue.candidates || []).filter((candidate) => !decisions[candidate.id]);
  const result = {
    schemaVersion: 1,
    command: 'evolution review',
    queuePath,
    ledgerPath,
    collectedAt: queue.collectedAt || '',
    candidateCount: (queue.candidates || []).length,
    decidedCount: (queue.candidates || []).length - pending.length,
    pending,
    dispositions: EVOLUTION_DISPOSITIONS,
  };
  output(result, options, (data) => {
    console.log(`Evolution review: ${data.pending.length} pending of ${data.candidateCount} collected (${data.collectedAt || 'never collected'})`);
    for (const candidate of data.pending) console.log(`- ${candidate.id} [${candidate.projects.join(', ')}] ${candidate.title}`);
  });
  return result;
}

export async function commandEvolutionDecide(options, context) {
  const apply = isApply(options);
  const id = String(options.id || '').trim();
  const disposition = String(options.disposition || '').trim();
  const reason = String(options.reason || '').trim();
  const rules = String(options.rules || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!id) throw new Error('evolution decide requires --id <candidate>');
  if (!EVOLUTION_DISPOSITIONS.includes(disposition)) throw new Error(`--disposition must be one of ${EVOLUTION_DISPOSITIONS.join(', ')}`);
  if (reason.length < MIN_DECISION_REASON) throw new Error(`--reason must explain the decision in at least ${MIN_DECISION_REASON} characters`);
  if (['covered', 'promoted'].includes(disposition) && !rules.length) throw new Error(`${disposition} requires --rules <path,...> naming the template owner that covers it`);
  const queue = await readJsonFile(path.join(evolutionDataDir(options), 'queue.json'), { candidates: [] });
  const candidate = (queue.candidates || []).find((entry) => entry.id === id);
  if (!candidate) throw new Error(`candidate ${id} is not in the collected review queue; run devrules evolution collect first`);
  const ledgerPath = await resolveLedgerPath(options, context);
  const sourceRoot = path.dirname(path.dirname(ledgerPath));
  for (const rule of rules) {
    if (path.isAbsolute(rule) || rule.split(/[\\/]/).includes('..')) throw new Error(`rule reference must be a source-relative path: ${rule}`);
    try { await fs.access(path.join(sourceRoot, rule)); } catch { throw new Error(`rule reference does not exist in the template source: ${rule}`); }
  }
  const ledger = await readJsonFile(ledgerPath, emptyLedger());
  const decisions = { ...(ledger.decisions || {}) };
  decisions[id] = {
    disposition,
    reason,
    rules,
    title: candidate.title,
    projects: candidate.projects,
    decidedAt: new Date().toISOString(),
  };
  const sorted = Object.fromEntries(Object.entries(decisions).sort(([left], [right]) => left.localeCompare(right)));
  const actions = [];
  await writeTextIfChanged(ledgerPath, `${JSON.stringify({ schemaVersion: 1, decisions: sorted }, null, 2)}\n`, apply, actions, `record evolution decision ${id}: ${disposition}`);
  const result = { schemaVersion: 1, command: 'evolution decide', apply, id, disposition, ledgerPath, actions };
  output(result, options, (data) => {
    console.log(`${data.apply ? 'Recorded' : 'Would record'} ${data.disposition} for ${data.id} in ${data.ledgerPath}`);
  });
  return result;
}
