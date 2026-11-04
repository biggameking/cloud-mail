import { designHubDigest } from './contract.mjs';
import { DIRECTION_AXIS_KEYS } from './direction-contract.mjs';

const STRATEGY_ALIASES = new Map(Object.entries({
  'master-detail': 'split-inspector',
  'split-pane': 'split-inspector',
  'split-view': 'split-inspector',
  'focus-stage': 'single-focus-stage',
  'single-stage': 'single-focus-stage',
  'hero-stage': 'single-focus-stage',
  feed: 'stacked-feed',
  'vertical-feed': 'stacked-feed',
  'editorial-scroll': 'narrative-scroll',
  'story-scroll': 'narrative-scroll',
  'dashboard-grid': 'command-grid',
  'control-grid': 'command-grid',
  board: 'spatial-board',
  'canvas-board': 'spatial-board',
  timeline: 'timeline-trace',
  trace: 'timeline-trace',
  shelf: 'collection-shelf',
  'gallery-shelf': 'collection-shelf',
  ritual: 'ritual-flow',
  'guided-flow': 'ritual-flow',
}));

export function normalizedDirectionText(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalDirectionStrategy(value) {
  const key = String(value ?? '').toLowerCase();
  return STRATEGY_ALIASES.get(key) || key;
}

export function directionSemanticTokens(value) {
  const text = normalizedDirectionText(value);
  if (!text) return [];
  const words = text.split(' ').filter((entry) => entry.length > 1);
  const han = [...text.replace(/[^\p{Script=Han}]/gu, '')];
  const grams = han.flatMap((char, index) => (
    index + 1 < han.length ? [char, `${char}${han[index + 1]}`] : [char]
  ));
  return [...new Set([...words, ...grams])];
}

function jaccard(left, right) {
  const a = new Set(left);
  const b = new Set(right);
  const union = new Set([...a, ...b]);
  if (!union.size) return 1;
  let overlap = 0;
  for (const entry of a) if (b.has(entry)) overlap += 1;
  return overlap / union.size;
}

export function directionAxisMeaning(axis) {
  return {
    strategy: canonicalDirectionStrategy(axis.strategy),
    signals: [...new Set((axis.signals || []).map(canonicalDirectionStrategy))].sort(),
    tokens: directionSemanticTokens(axis.description).filter((entry) => entry.length > 1).sort(),
  };
}

export function directionAxisFingerprint(axis) {
  return designHubDigest(directionAxisMeaning(axis));
}

export function directionAxesDiffer(leftCandidate, rightCandidate, axisKey) {
  const left = directionAxisMeaning(leftCandidate.axes[axisKey]);
  const right = directionAxisMeaning(rightCandidate.axes[axisKey]);
  const signalSimilarity = jaccard(left.signals, right.signals);
  const tokenSimilarity = jaccard(left.tokens, right.tokens);
  if (axisKey === 'macrostructure') {
    return left.strategy !== right.strategy
      && signalSimilarity < 0.8
      && tokenSimilarity < 0.9;
  }
  if (left.strategy === right.strategy && signalSimilarity >= 0.8) return false;
  return jaccard(
    [left.strategy, ...left.signals, ...left.tokens],
    [right.strategy, ...right.signals, ...right.tokens],
  ) < 0.78;
}

export function directionDifferentAxes(leftCandidate, rightCandidate) {
  return DIRECTION_AXIS_KEYS.filter((axis) => directionAxesDiffer(leftCandidate, rightCandidate, axis));
}

export function directionPairKey(leftId, rightId) {
  return [leftId, rightId].sort().join('::');
}
