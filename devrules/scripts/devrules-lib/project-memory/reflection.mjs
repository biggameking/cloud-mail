import { sha256 } from '../retrospective-privacy.mjs';
import {
  PROJECT_MEMORY_DEFAULTS,
  createProjectMemoryBundle,
  normalizeMemoryScope,
  parseProjectMemoryModelOutput,
  sourceDigestFromBundleIds,
} from './contract.mjs';

function phase(bundle) {
  return bundle?.phase === 'reflection' ? 'reflection' : 'observation';
}

function scope(bundle) {
  return normalizeMemoryScope(bundle?.scope || {});
}

function sameScope(left, right) {
  return left.kind === right.kind && left.ref === right.ref;
}

export function projectMemoryTimeline(bundles = [], requestedScope = {}) {
  const target = normalizeMemoryScope(requestedScope);
  const scoped = (Array.isArray(bundles) ? bundles : []).filter((bundle) => sameScope(scope(bundle), target));
  const timeline = [];
  for (const bundle of scoped) {
    if (phase(bundle) !== 'reflection') {
      timeline.push(bundle);
      continue;
    }
    const covered = new Set(Array.isArray(bundle.source?.bundleRefs) ? bundle.source.bundleRefs : []);
    const coveredIndexes = timeline.flatMap((candidate, index) => covered.has(candidate.bundleId) ? [index] : []);
    const insertionIndex = coveredIndexes.length ? Math.min(...coveredIndexes) : timeline.length;
    const retained = timeline.filter((candidate) => !covered.has(candidate.bundleId));
    retained.splice(Math.min(insertionIndex, retained.length), 0, bundle);
    timeline.splice(0, timeline.length, ...retained);
  }
  const latestReflection = timeline.filter((bundle) => phase(bundle) === 'reflection').at(-1);
  return Object.freeze({
    scope: target,
    bundles: Object.freeze(timeline),
    epochId: latestReflection?.bundleId
      || `pm-epoch-${sha256(`${target.kind}\0${target.ref}`).slice(0, 24)}`,
  });
}

function bundleChars(bundle) {
  return String(bundle?.summary || '').length
    + (Array.isArray(bundle?.candidates)
      ? bundle.candidates.reduce((sum, candidate) => sum + String(candidate?.text || '').length, 0)
      : 0);
}

export function planProjectMemoryReflection(loaded, options = {}) {
  const requestedScope = normalizeMemoryScope(options.scope || loaded?._scope || {});
  const timeline = projectMemoryTimeline(loaded?._privateState?.bundles, requestedScope);
  const observations = timeline.bundles.filter((bundle) => phase(bundle) === 'observation' && !bundle.domain);
  const observationChars = observations.reduce((sum, bundle) => sum + bundleChars(bundle), 0);
  const bundleThreshold = Math.max(2, Number(options.reflectionBundleCount
    ?? PROJECT_MEMORY_DEFAULTS.reflectionBundleCount));
  const characterThreshold = Math.max(1_000, Number(options.reflectionObservationChars
    ?? PROJECT_MEMORY_DEFAULTS.reflectionObservationChars));
  const reasons = [];
  if (observations.length >= bundleThreshold) reasons.push('observationBundlePressure');
  if (observationChars >= characterThreshold) reasons.push('observationCharacterPressure');
  const eligibleBundles = reasons.length ? timeline.bundles.filter((bundle) => !bundle.domain) : [];
  const maxSourceChars = Math.max(1_000, Number(options.maxSourceChars || 48_000));
  const sourceBundles = [];
  let sourceCharacters = 0;
  for (const bundle of eligibleBundles) {
    const separator = sourceBundles.length ? 2 : 0;
    const nextCharacters = sourceCharacters + separator + reflectionBundleText(bundle).length;
    if (nextCharacters > maxSourceChars) break;
    sourceBundles.push(bundle);
    sourceCharacters = nextCharacters;
  }
  const sourceBundleIds = sourceBundles.map(({ bundleId }) => bundleId);
  const selectedObservationCount = sourceBundles.filter((bundle) => phase(bundle) === 'observation').length;
  return Object.freeze({
    schemaVersion: 1,
    operation: 'project-memory-reflection-plan',
    planId: `pm-reflect-${sha256(`${requestedScope.kind}\0${requestedScope.ref}\0${sourceBundleIds.join('\n')}`).slice(0, 24)}`,
    triggered: reasons.length > 0 && selectedObservationCount > 0,
    reasons: Object.freeze(reasons),
    scope: requestedScope,
    epochId: timeline.epochId,
    observationBundleCount: observations.length,
    observationChars,
    sourceBundleIds: Object.freeze(sourceBundleIds),
    sourceBundles: Object.freeze(sourceBundles),
    sourceCharacters,
    maxSourceCharacters: maxSourceChars,
    deferredReason: reasons.length > 0 && selectedObservationCount === 0
      ? 'oldest-memory-source-exceeds-reflection-bound'
      : null,
    thresholds: Object.freeze({ bundleCount: bundleThreshold, observationChars: characterThreshold }),
  });
}

function reflectionBundleText(bundle) {
  return [
    `[${bundle.bundleId}] phase=${phase(bundle)} createdAt=${bundle.createdAt}`,
    bundle.summary,
    ...(Array.isArray(bundle.candidates)
      ? bundle.candidates.map((candidate) => `- candidate/${candidate.kind}/${candidate.confidence}: ${candidate.text}`)
      : []),
  ].join('\n');
}

function bundleEvidenceRefs(bundles) {
  return [...new Set((Array.isArray(bundles) ? bundles : [])
    .flatMap((bundle) => Array.isArray(bundle?.source?.evidenceRefs) ? bundle.source.evidenceRefs : []))]
    .slice(0, 32);
}

export function buildProjectMemoryReflectionPrompt({ plan, maxSourceChars = 48_000 } = {}) {
  if (!plan?.triggered || !Array.isArray(plan.sourceBundles) || plan.sourceBundles.length === 0) {
    throw new Error('project memory reflection prompt requires a triggered reflection plan');
  }
  const source = plan.sourceBundles.map(reflectionBundleText).join('\n\n');
  if (source.length > maxSourceChars) {
    throw new Error('project memory reflection source exceeds its declared prompt boundary');
  }
  return [
    'DEVRULES_PROJECT_MEMORY_REFLECTION_V1',
    '',
    'Rewrite the supplied candidate-only observation epoch into one smaller, faithful continuation checkpoint.',
    'Rules:',
    '- Preserve current goal, verified completion, active constraints, open loops, and next actions.',
    '- Combine repeated observations and remove obsolete wording without inventing facts.',
    '- Every extracted item remains candidate-only; reflection never changes Project Truth, decisions, lessons, Skills, rules, Goal state, or authorization.',
    '- Keep scope limited to the supplied anonymous memory scope.',
    '- Output JSON only with checkpoint, candidates, and retrievalHints.',
    '- candidates use kind, text, scope, confidence, and optional evidenceRefs.',
    '',
    `Reflection scope: ${plan.scope.kind}/${plan.scope.ref}`,
    `Source bundles: ${plan.sourceBundleIds.join(', ')}`,
    '',
    'Observation epoch:',
    source,
  ].join('\n');
}

export function bundleFromProjectMemoryReflectionOutput({
  text,
  projectId,
  plan,
  host = 'unknown',
  createdAt = new Date().toISOString(),
} = {}) {
  if (!plan?.triggered || !Array.isArray(plan.sourceBundles) || plan.sourceBundles.length === 0) {
    throw new Error('project memory reflection output requires a triggered reflection plan');
  }
  const parsed = parseProjectMemoryModelOutput(text);
  const evidenceRefs = bundleEvidenceRefs(plan.sourceBundles);
  return createProjectMemoryBundle({
    projectId,
    phase: 'reflection',
    scope: plan.scope,
    source: {
      kind: 'reflection',
      sourceDigest: sourceDigestFromBundleIds(plan.sourceBundleIds),
      evidenceRefs,
      bundleRefs: plan.sourceBundleIds,
      host,
    },
    checkpoint: parsed.checkpoint,
    candidates: parsed.candidates.map((candidate) => ({ ...candidate, evidenceRefs })),
    retrievalHints: parsed.retrievalHints,
    createdAt,
  });
}
