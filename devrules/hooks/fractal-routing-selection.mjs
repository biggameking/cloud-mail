import { sortMatches } from './fractal-routing-matching.mjs';

// Prompt selection modes. `lexical` lets prompt regex select leaves (the
// primary router). `hint` keeps regex decisions only for hard signals (paths,
// commands, events, explicit protected invocations) and returns prompt regex
// matches as hints for an Agent choice.
export const PROMPT_SELECTION_MODES = Object.freeze(['lexical', 'hint']);
const PROMPT_HITS = new Set(['prompt', 'outcome', 'outcome-phase']);
export const SELECT_NONE = 'none';

export function normalizePromptSelection(value) {
  return PROMPT_SELECTION_MODES.includes(value) ? value : 'lexical';
}

export function normalizeSelectedRoutes(values) {
  const seen = new Set();
  const normalized = [];
  for (const value of Array.isArray(values) ? values : []) {
    const id = String(typeof value === 'string' ? value : value?.id || '').trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
  }
  // `none` records an explicit Agent decision that no leaf applies.
  return normalized.includes(SELECT_NONE) ? [SELECT_NONE] : normalized;
}

export function isHardMatch(match) {
  return match.node?.invocation_policy === 'explicit_protected'
    || match.hits.some((hit) => !PROMPT_HITS.has(hit));
}

function hintEntry({ node, hits }) {
  return { id: node.id, domain: node.domain, via: hits };
}

// Returns the matches that finishRoute should select plus the selection
// record. Hard matches always stay selected; prompt-only matches become hints
// unless the lexical mode selects them without an Agent choice.
export function applyPromptSelection({ mode, matches, selectedRoutes, resolveNode }) {
  const agentChose = selectedRoutes.length > 0;
  if (mode === 'lexical' && !agentChose) return { matches, selection: null };
  const hard = matches.filter(isHardMatch);
  const hints = matches.filter((match) => !isHardMatch(match));
  const chosen = [];
  const unknown = [];
  for (const id of selectedRoutes) {
    if (id === SELECT_NONE) continue;
    const existing = matches.find((match) => match.node.id === id);
    const node = existing?.node || resolveNode(id);
    if (!node) {
      unknown.push(id);
      continue;
    }
    chosen.push({ node, hits: [...new Set([...(existing?.hits || []), 'agent-selected'])] });
  }
  const byId = new Map(hard.map((match) => [match.node.id, match]));
  for (const match of chosen) byId.set(match.node.id, match);
  return {
    matches: sortMatches([...byId.values()]),
    selection: {
      mode,
      status: agentChose ? 'agent-selected' : 'agent-choice-required',
      selected: chosen.map(({ node }) => ({ id: node.id, domain: node.domain })),
      explicitNone: selectedRoutes.includes(SELECT_NONE),
      unknown,
      hardSelected: hard.map(({ node }) => node.id),
      hints: hints.map(hintEntry),
    },
  };
}

export function selectionAssessment(selection, assessment, { prompt, matchedDomains }) {
  if (!selection) return assessment;
  if (selection.status === 'agent-choice-required') {
    return prompt && (selection.hints.length > 0 || matchedDomains.length > 0)
      ? { status: 'uncertain', reason: 'agent-selection-required', advisory: true }
      : assessment;
  }
  if (selection.unknown.length > 0) {
    return { status: 'uncertain', reason: 'unknown-agent-selection', advisory: true };
  }
  if (selection.explicitNone && selection.hardSelected.length === 0) {
    return { status: 'direct', reason: 'agent-selected-none', advisory: true };
  }
  return assessment.status === 'direct'
    ? { ...assessment, reason: 'agent-selected' }
    : assessment;
}

export function selectionAgreement(lexicalIds, agentIds) {
  const lexical = new Set(lexicalIds);
  const agent = new Set(agentIds);
  const added = [...agent].filter((id) => !lexical.has(id)).sort();
  const removed = [...lexical].filter((id) => !agent.has(id)).sort();
  return {
    agreement: added.length === 0 && removed.length === 0 ? 'agree' : 'disagree',
    added,
    removed,
  };
}
