import { normalizeDebugCase } from './debug-experience-normalization.mjs';

export function updateDebugCase(current, patch, options = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('update input must be an object');
  for (const immutable of ['schemaVersion', 'id', 'problemFingerprint', 'createdAt']) {
    if (patch[immutable] !== undefined && patch[immutable] !== current[immutable]) throw new Error(`${immutable} is immutable`);
  }
  const append = patch.append || {};
  if (append && (typeof append !== 'object' || Array.isArray(append))) throw new Error('append must be an object');
  if (patch.diagnosticRuns !== undefined) throw new Error('diagnosticRuns is append-only; use append.diagnosticRuns');
  if (append.diagnosticRuns !== undefined && !Array.isArray(append.diagnosticRuns)) throw new Error('append.diagnosticRuns must be an array');
  if (current.schemaVersion < 2 && (append.diagnosticRuns || []).length > 0) {
    throw new Error('diagnosticRuns requires schemaVersion 2');
  }
  if (current.schemaVersion >= 2) {
    if ((current.diagnosticRuns || []).some((run) => run.stage === 'D2') && (append.diagnosticRuns || []).length > 0) {
      throw new Error('D2 is terminal; no diagnostic run may follow it');
    }
    if (patch.problemOracle !== undefined) {
      const candidateOracle = { ...current.problemOracle, ...patch.problemOracle };
      if (JSON.stringify(candidateOracle) !== JSON.stringify(current.problemOracle)) {
        throw new Error('problemOracle is immutable after capture; create a new case when the problem contract changes');
      }
    }
    if (patch.baseline !== undefined) {
      const candidateBaseline = { ...current.baseline, ...patch.baseline };
      if (candidateBaseline.oracleId !== current.problemOracle.id) {
        throw new Error('baseline.oracleId must match the immutable problemOracle.id');
      }
      const baselineChanged = JSON.stringify(candidateBaseline) !== JSON.stringify(current.baseline);
      if (baselineChanged && (current.baseline.status === 'reproduced' || current.attempts.length > 0)) {
        throw new Error('the reproduced baseline is immutable after capture or the first causal attempt');
      }
      if (baselineChanged && candidateBaseline.status !== 'reproduced') {
        throw new Error('an unresolved baseline may only transition once to reproduced before causal attempts');
      }
    }
    if (current.status === 'resolved' && current.resolution.disposition === 'fixed') {
      const changesFixedProof = patch.status !== undefined
        || patch.causalStatus !== undefined
        || patch.rootCause !== undefined
        || patch.resolution !== undefined
        || (append.attempts || []).length > 0
        || (append.diagnosticRuns || []).length > 0;
      if (changesFixedProof) {
        throw new Error('fixed causal proof is immutable; record a recurrence, counterexample, or superseding case instead');
      }
    }
  }
  const next = {
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([key]) => key !== 'append')),
    environment: { ...current.environment, ...(patch.environment || {}) },
    reproduction: { ...current.reproduction, ...(patch.reproduction || {}) },
    ...(current.schemaVersion >= 2 ? {
      problemOracle: { ...current.problemOracle, ...(patch.problemOracle || {}) },
      baseline: { ...current.baseline, ...(patch.baseline || {}) },
      scopeAssessment: { ...current.scopeAssessment, ...(patch.scopeAssessment || {}) },
      diagnosticRuns: [...(current.diagnosticRuns || []), ...(append.diagnosticRuns || [])],
    } : {}),
    resolution: { ...current.resolution, ...(patch.resolution || {}) },
    relations: {
      ...current.relations,
      ...(patch.relations || {}),
      recurrenceOf: [...current.relations.recurrenceOf, ...(append.recurrenceOf || [])],
      supersedes: [...current.relations.supersedes, ...(append.supersedes || [])],
      related: [...current.relations.related, ...(append.related || [])],
    },
    applicability: { ...current.applicability, ...(patch.applicability || {}) },
    abstractions: { ...current.abstractions, ...(patch.abstractions || {}) },
    hypotheses: [...current.hypotheses, ...(append.hypotheses || [])],
    attempts: [...current.attempts, ...(append.attempts || [])],
    counterexamples: [...current.counterexamples, ...(append.counterexamples || [])],
    evidenceRefs: [...current.evidenceRefs, ...(append.evidenceRefs || [])],
    updatedAt: options.now || new Date().toISOString(),
  };
  return normalizeDebugCase(next, { now: next.updatedAt });
}
