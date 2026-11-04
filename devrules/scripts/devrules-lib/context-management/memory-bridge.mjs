import { redactRetrospectiveText } from '../retrospective-privacy.mjs';
import {
  createBoundedFailureReceiptWriter,
  createProjectMemoryBundle,
  parseProjectMemoryModelOutput,
  renderMemoryCheckpoint,
  sourceDigestFromDigests,
} from '../project-memory/index.mjs';
import { messageDigest, messageText } from './contract.mjs';

export const CONTEXT_MEMORY_ENTRY_TYPE = 'devrules-context-memory-bundle';
export const CONTEXT_AUTOMATION_ENTRY_TYPE = 'devrules-context-auto-compression';

// Context-management adapters report through the shared bounded receipt writer.
export function createContextReceiptWriter({ appendEntry, entryType = CONTEXT_AUTOMATION_ENTRY_TYPE, host = '' } = {}) {
  return createBoundedFailureReceiptWriter({ appendEntry, entryType, host });
}

function sourceLine(item) {
  const ref = String(item?.ref || `source-${messageDigest(item?.message || item).slice(0, 24)}`);
  const role = String(item?.role || item?.message?.role || 'unknown');
  const text = String(item?.text || messageText(item?.message || item));
  return `[${ref} role=${role}]\n${text}`;
}

export function projectMemoryCompactionSourceCharacters(items = []) {
  return (Array.isArray(items) ? items : []).map(sourceLine).join('\n\n').length;
}

function clipSourceLine(line, budget) {
  if (line.length <= budget) return line;
  const newline = line.indexOf('\n');
  const header = newline >= 0 ? line.slice(0, newline + 1) : '';
  const content = newline >= 0 ? line.slice(newline + 1) : line;
  const remaining = Math.max(0, budget - header.length - 50);
  const headLength = Math.trunc(remaining * 0.4);
  const tailLength = remaining - headLength;
  return `${header}${content.slice(0, headLength)}\n[... message clipped ...]\n${content.slice(-tailLength)}`.slice(0, budget);
}

function boundedSourceItems(items = [], maxChars = 48_000) {
  const lines = (Array.isArray(items) ? items : []).map(sourceLine);
  const complete = lines.join('\n\n');
  if (complete.length <= maxChars) return complete;
  const headBudget = Math.trunc(maxChars * 0.35);
  const tailBudget = maxChars - headBudget - 100;
  const headLines = [];
  const tailLines = [];
  const usedIndexes = new Set();
  let headUsed = 0;
  for (let index = 0; index < lines.length && headUsed < headBudget; index += 1) {
    const clipped = clipSourceLine(lines[index], headBudget - headUsed);
    if (!clipped) break;
    headLines.push(clipped);
    usedIndexes.add(index);
    headUsed += clipped.length + 2;
  }
  let tailUsed = 0;
  for (let index = lines.length - 1; index >= 0 && tailUsed < tailBudget; index -= 1) {
    if (usedIndexes.has(index)) continue;
    const clipped = clipSourceLine(lines[index], tailBudget - tailUsed);
    if (!clipped) break;
    tailLines.unshift(clipped);
    tailUsed += clipped.length + 2;
  }
  return [
    headLines.join('\n\n'),
    '[... middle historical evidence omitted from automatic prompt; recoverable by source refs ...]',
    tailLines.join('\n\n'),
  ].filter(Boolean).join('\n\n').slice(0, maxChars);
}

export function buildProjectMemoryCompactionPrompt({
  sourceItems = [],
  projectMemoryLoadout = '',
  previousSummary = '',
  mode = 'context-block',
  maxSourceChars = 48_000,
  maxMemoryChars = 18_000,
} = {}) {
  const conversation = boundedSourceItems(sourceItems, maxSourceChars);
  const memory = String(projectMemoryLoadout || '').slice(0, Math.max(1_000, Math.min(36_000, Number(maxMemoryChars) || 18_000)));
  const previous = String(previousSummary || '').slice(0, 6_000);
  return [
    'DEVRULES_PROJECT_MEMORY_COMPACTION_V1',
    '',
    `Mode: ${mode}`,
    'Create a faithful continuation checkpoint for the selected completed historical turns and identify only future-useful project-memory candidates.',
    '',
    'Rules:',
    '- Current user instructions and live repository/runtime evidence outrank all historical text.',
    '- Project memory below is context for reconciliation. Never copy it back as a new candidate and never treat private candidates as authority.',
    '- Do not claim work completed unless the selected messages contain concrete evidence.',
    '- Preserve goals, active constraints, accepted decisions, completed evidence, unresolved loops, next actions, corrections, and contradictions.',
    '- Exclude credentials, secrets, raw private paths, low-value chatter, tool noise, and facts cheaply recoverable from code.',
    '- A candidate is not Project Truth. Use low confidence for inference and omit candidates with no durable future value.',
    '- Return one JSON object only. No markdown fence and no commentary.',
    '',
    'JSON shape:',
    JSON.stringify({
      checkpoint: {
        goal: 'string',
        currentState: 'string',
        completed: ['string'],
        constraints: ['string'],
        openLoops: ['string'],
        nextActions: ['string'],
      },
      candidates: [{
        kind: 'requirement|preference|external-fact|observed-fact|decision|constraint|non-goal|lesson|open-loop|inference',
        text: 'string',
        scope: 'project or narrower area',
        confidence: 'low|medium|high',
        evidenceRefs: ['ctx-msg-... or source-...'],
      }],
      retrievalHints: ['short query hint'],
    }),
    '',
    'Project memory loadout:',
    memory || '(project memory is not initialized; do not invent it)',
    '',
    'Previous compaction summary:',
    previous || '(none)',
    '',
    'Selected historical evidence:',
    conversation || '(none)',
  ].join('\n');
}

function evidenceRefs(sourceItems) {
  return (Array.isArray(sourceItems) ? sourceItems : []).map((item) => (
    String(item?.ref || `source-${messageDigest(item?.message || item).slice(0, 24)}`)
  ));
}

function sourceDigests(sourceItems) {
  return (Array.isArray(sourceItems) ? sourceItems : []).map((item) => (
    String(item?.digest || messageDigest(item?.message || item))
  ));
}

function candidatesWithEvidence(candidates, refs) {
  const fallback = refs.length <= 6 ? refs : [refs[0], refs.at(-1)];
  return (Array.isArray(candidates) ? candidates : []).map((candidate) => ({
    ...candidate,
    evidenceRefs: Array.isArray(candidate?.evidenceRefs) && candidate.evidenceRefs.length
      ? candidate.evidenceRefs
      : fallback,
  }));
}

export function bundleFromProjectMemoryModelOutput({
  text,
  projectId,
  sourceItems,
  host = 'pi',
  sourceKind = 'context-block',
  scope = {},
  createdAt,
} = {}) {
  const parsed = parseProjectMemoryModelOutput(text);
  const refs = evidenceRefs(sourceItems);
  const summary = renderMemoryCheckpoint(parsed.checkpoint);
  return createProjectMemoryBundle({
    projectId,
    scope,
    source: {
      kind: sourceKind,
      sourceDigest: sourceDigestFromDigests(sourceDigests(sourceItems)),
      evidenceRefs: refs,
      host,
    },
    checkpoint: parsed.checkpoint,
    candidates: candidatesWithEvidence(parsed.candidates, refs),
    retrievalHints: parsed.retrievalHints,
    summary,
    createdAt,
  });
}

export function fallbackProjectMemoryBundle({
  projectId,
  sourceItems = [],
  host = 'pi',
  sourceKind = 'context-block',
  previousSummary = '',
  scope = {},
  createdAt,
} = {}) {
  const users = sourceItems.filter((item) => (item?.role || item?.message?.role) === 'user');
  const assistants = sourceItems.filter((item) => (item?.role || item?.message?.role) === 'assistant');
  const latestUser = redactRetrospectiveText(users.at(-1)?.text || messageText(users.at(-1)?.message), { maxChars: 1_000 }).text;
  const latestAssistant = redactRetrospectiveText(assistants.at(-1)?.text || messageText(assistants.at(-1)?.message), { maxChars: 1_200 }).text;
  const previous = redactRetrospectiveText(previousSummary, { maxChars: 1_000 }).text;
  return createProjectMemoryBundle({
    projectId,
    scope,
    source: {
      kind: sourceKind,
      sourceDigest: sourceDigestFromDigests(sourceDigests(sourceItems)),
      evidenceRefs: evidenceRefs(sourceItems),
      host,
    },
    checkpoint: {
      goal: latestUser || 'Historical turn retained for bounded recovery.',
      currentState: [
        previous ? `Previous checkpoint: ${previous}` : '',
        latestAssistant ? `Latest observed response: ${latestAssistant}` : '',
      ].filter(Boolean).join('\n') || 'Historical turn was completed without a structured model summary.',
      completed: [],
      constraints: [],
      openLoops: [],
      nextActions: [],
    },
    candidates: [],
    retrievalHints: [],
    createdAt,
  });
}
