import {
  assertCandidatePackage,
  assertEvaluation,
  digestObject,
  stableClone,
  stableJson,
} from './contract.mjs';
import {
  rebuildPrivateCandidateAssessment,
  validatePrivateCandidateBundle,
} from './candidate-renderer.mjs';

function uniqueMetrics(observations, label) {
  if (!Array.isArray(observations) || observations.length < 1) {
    throw new Error(`${label}.observations must contain at least one metric`);
  }
  const metrics = new Set();
  for (const [index, observation] of observations.entries()) {
    if (!observation || typeof observation !== 'object' || Array.isArray(observation)) {
      throw new Error(`${label}.observations[${index}] must be an object`);
    }
    if (typeof observation.metric !== 'string' || !observation.metric.trim()) {
      throw new Error(`${label}.observations[${index}].metric is invalid`);
    }
    if (metrics.has(observation.metric)) {
      throw new Error(`${label}.observations duplicates metric ${observation.metric}`);
    }
    metrics.add(observation.metric);
    if (
      ['pass', 'fail'].includes(observation.state)
      && (!Array.isArray(observation.evidenceRefs) || observation.evidenceRefs.length < 1)
    ) throw new Error(`${label}.observations[${index}] requires evidenceRefs`);
  }
  return metrics;
}

function assertComparableRuns(baseline, candidate, comparison, requiredMetrics) {
  const baselineMetrics = uniqueMetrics(baseline.observations, 'baseline');
  const candidateMetrics = uniqueMetrics(candidate.observations, 'candidate');
  if (stableJson([...baselineMetrics].sort()) !== stableJson([...candidateMetrics].sort())) {
    throw new Error('baseline and candidate observations must cover the same metrics');
  }
  if (!Array.isArray(comparison) || comparison.length < 1) {
    throw new Error('comparison must contain at least one metric');
  }
  const comparisonMetrics = new Set();
  for (const [index, entry] of comparison.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`comparison[${index}] must be an object`);
    }
    if (comparisonMetrics.has(entry.metric)) {
      throw new Error(`comparison duplicates metric ${entry.metric}`);
    }
    comparisonMetrics.add(entry.metric);
    if (!baselineMetrics.has(entry.metric) || !candidateMetrics.has(entry.metric)) {
      throw new Error(`comparison metric lacks equivalent observations: ${entry.metric}`);
    }
    if (
      ['improved', 'unchanged', 'regressed'].includes(entry.state)
      && (!Array.isArray(entry.evidenceRefs) || entry.evidenceRefs.length < 1)
    ) throw new Error(`comparison[${index}] requires evidenceRefs`);
  }
  if (requiredMetrics !== undefined) {
    if (!Array.isArray(requiredMetrics) || requiredMetrics.length < 1) {
      throw new Error('requiredMetrics must contain at least one metric');
    }
    const required = [...new Set(requiredMetrics)].sort();
    if (required.length !== requiredMetrics.length) {
      throw new Error('requiredMetrics must not contain duplicates');
    }
    if (stableJson(required) !== stableJson([...comparisonMetrics].sort())) {
      throw new Error('comparison must cover exactly the required metrics');
    }
  }
}

function resultState(baseline, candidate, comparison) {
  const observations = [
    ...(baseline.observations || []),
    ...(candidate.observations || []),
  ];
  if (
    observations.some((entry) => entry.state === 'fail')
    || comparison.some((entry) => entry.state === 'regressed')
  ) return 'fail';
  if (
    observations.some((entry) => entry.state === 'unknown')
    || comparison.some((entry) => entry.state === 'unknown')
  ) return 'unknown';
  return 'pass';
}

function unknownMetrics(evaluation) {
  return [...new Set([
    ...evaluation.comparison
      .filter((entry) => entry.state === 'unknown')
      .map((entry) => entry.metric),
    ...evaluation.baseline.observations
      .filter((entry) => entry.state === 'unknown')
      .map((entry) => entry.metric),
    ...evaluation.candidate.observations
      .filter((entry) => entry.state === 'unknown')
      .map((entry) => entry.metric),
  ])].sort();
}

export function buildComparativeEvaluation({
  candidatePackage,
  baseline,
  candidate,
  comparison,
  requiredMetrics,
} = {}) {
  assertCandidatePackage(candidatePackage);
  assertComparableRuns(baseline, candidate, comparison, requiredMetrics);
  const withoutId = {
    schemaVersion: 1,
    candidateId: candidatePackage.candidateId,
    baseline: stableClone(baseline),
    candidate: stableClone(candidate),
    comparison: stableClone(comparison),
    overallState: resultState(baseline, candidate, comparison),
  };
  const evaluation = {
    ...withoutId,
    evaluationId: digestObject(withoutId),
  };
  assertEvaluation(evaluation);
  return Object.freeze(stableClone(evaluation));
}

export function applyComparativeEvaluation({
  candidatePackage,
  evaluation,
  requestVerification = false,
} = {}) {
  assertCandidatePackage(candidatePackage);
  assertEvaluation(evaluation);
  if (evaluation.candidateId !== candidatePackage.candidateId) {
    throw new Error('evaluation.candidateId does not match candidate package');
  }
  const updated = {
    ...stableClone(candidatePackage),
    state: requestVerification ? 'verified' : candidatePackage.state,
    evaluation: {
      state: evaluation.overallState,
      baselineCompared: true,
      unknownMetrics: unknownMetrics(evaluation),
    },
  };
  assertCandidatePackage(updated);
  return Object.freeze(stableClone(updated));
}

export function applyComparativeEvaluationToBundle({
  bundle,
  evaluation,
  requestVerification = false,
} = {}) {
  const issues = validatePrivateCandidateBundle(bundle);
  if (issues.length) throw new Error(`invalid candidate bundle:\n- ${issues.join('\n- ')}`);
  const candidatePackage = applyComparativeEvaluation({
    candidatePackage: bundle.candidatePackage,
    evaluation,
    requestVerification,
  });
  return rebuildPrivateCandidateAssessment({
    bundle,
    candidatePackage,
    evaluation,
  });
}
