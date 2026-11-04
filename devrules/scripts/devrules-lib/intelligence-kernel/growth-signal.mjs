import { exact, string, array, assertIntelligencePublicSafe, intelligenceDigest } from './contract-core.mjs';
import {
  INTELLIGENCE_GROWTH_SCHEMA_VERSION,
  assertGrowthSignal,
  growthRecordId,
} from './growth-contract.mjs';

function compact(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function semanticKey(prefix, value) {
  return `${prefix}-${intelligenceDigest(value).slice(7, 23)}`;
}

export function normalizeGrowthSignal(input = {}, options = {}) {
  exact(input, ['now','signalId','kind','problemKey','problem','scope','sourceOwner','sourceRef','contextKey','evidence'], ['problem'], '$.growthSignalInput');
  assertIntelligencePublicSafe(input);
  for (const key of ['signalId','kind','problemKey','problem','scope','sourceOwner','sourceRef','contextKey']) {
    if (input[key] !== undefined) string(input[key], `$.${key}`);
  }
  if (input.evidence !== undefined) array(input.evidence, '$.evidence');
  const now = options.now || input.now || new Date().toISOString();
  const problem = compact(input.problem);
  if (!problem) throw new Error('growth signal requires a concrete problem');
  const scope = compact(input.scope || 'devrules');
  const sourceOwner = compact(input.sourceOwner || 'devrules-intelligence-kernel');
  const sourceRef = compact(input.sourceRef || 'request:current');
  const problemKey = String(input.problemKey || semanticKey('problem', {
    problem: problem.toLowerCase(),
    scope: scope.toLowerCase(),
  }));
  const contextKey = String(input.contextKey || semanticKey('context', {
    sourceRef: sourceRef.toLowerCase(),
    scope: scope.toLowerCase(),
  }));
  const semantic = {
    kind: input.kind || 'manual',
    problemKey,
    problem,
    scope,
    sourceOwner,
    sourceRef,
    contextKey,
    evidence: structuredClone(input.evidence || []),
    candidateOnly: true,
  };
  const signal = {
    schemaVersion: INTELLIGENCE_GROWTH_SCHEMA_VERSION,
    signalId: String(input.signalId || growthRecordId('signal', semantic)),
    createdAt: now,
    ...semantic,
    dedupeKey: intelligenceDigest({
      kind: semantic.kind,
      problemKey,
      contextKey,
      sourceRef: sourceRef.toLowerCase(),
    }),
  };
  assertGrowthSignal(signal);
  return signal;
}
