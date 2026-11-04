#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  buildDebugIndex,
  distillDebugCases,
  normalizeDebugCase,
  searchDebugCases,
  updateDebugCase,
  validateDebugCase,
} from './devrules-lib/debug-experience.mjs';

const firstAt = '2026-08-13T01:00:00.000Z';
const attemptAt = '2026-08-13T01:30:00.000Z';
const resolvedAt = '2026-08-13T02:00:00.000Z';
const requiredDiagnosticExclusions = [
  'parent-transcript',
  'prior-hypotheses',
  'failed-patch-history',
  'debug-cases',
  'ambient-extensions',
  'prior-stage-conclusions',
];

function supportingAttempt(overrides = {}) {
  return {
    at: attemptAt,
    hypothesis: 'The active build lane has an incomplete package cache.',
    prediction: 'The active lane alone will lack a locked package while an unchanged comparison lane resolves it.',
    controlledVariable: 'Active package-cache contents; source, lockfile, and toolchain remain unchanged.',
    action: 'Compare dependency resolution in the active and comparison lanes.',
    outcome: 'succeeded',
    causalDisposition: 'supports',
    observation: 'Only the active lane lacks the locked package.',
    evidenceRefs: ['evidence/cache-diff.txt'],
    ...overrides,
  };
}

function diagnosticRun(stage, suffix, overrides = {}) {
  return {
    id: `CDR-${stage}-${suffix}`,
    stage,
    at: attemptAt,
    role: stage === 'D1' ? 'fresh-diagnostic-scout' : 'fresh-diagnostic-adjudicator',
    contextPolicy: 'clean-room',
    freshContext: true,
    readOnly: true,
    acceptanceOwner: 'primary-agent',
    inputDigest: `sha256-${'a'.repeat(64)}`,
    baselineDigest: `sha256-${'b'.repeat(64)}`,
    outputDigest: `sha256-${(stage === 'D1' ? 'c' : 'd').repeat(64)}`,
    excludedContext: [...requiredDiagnosticExclusions],
    evidenceDeltaRefs: stage === 'D1' ? [] : ['evidence/d2-delta.txt'],
    hypothesisRefs: stage === 'D1' ? ['H-OBVIOUS', 'H-BOUNDARY', 'H-INVARIANT'] : ['H-D2-BOUNDARY'],
    selectedTest: stage === 'D1'
      ? 'Compare the source revision loaded by the active build with the frozen baseline revision.'
      : 'Query the runtime package graph without loading D1 conclusions.',
    outcome: 'inconclusive',
    ...overrides,
  };
}

function baseCase(overrides = {}) {
  return normalizeDebugCase({
    title: 'Xcode package products disappear in the active lane',
    signature: 'missing-package-product',
    boundary: 'apple-build',
    symptom: 'The active build reports missing package modules.',
    expected: 'The same locked packages build in the active lane.',
    actual: 'Dependency scanning reports missing products and cascading module failures.',
    status: 'investigating',
    causalStatus: 'unresolved',
    environment: { platform: 'ios', stack: ['swift'], tools: ['xcode'], tags: ['package-cache'] },
    reproduction: { steps: ['Build the active scheme.'], command: 'xcodebuild build', result: 'Missing package product.' },
    problemOracle: {
      kind: 'command',
      procedure: 'Run xcodebuild build for the active locked scheme.',
      failureSignal: 'Dependency scanning reports the locked package product as missing.',
      passSignal: 'The active scheme completes dependency scanning and builds the locked package product.',
      environmentBinding: ['Same source revision, lockfile, scheme, and Xcode toolchain.'],
    },
    baseline: {
      status: 'reproduced',
      observedAt: firstAt,
      observation: 'The active scheme reports the locked package product as missing.',
      evidenceRefs: ['evidence/build-summary.txt'],
    },
    scopeAssessment: {
      classification: 'local',
      owner: 'active build-lane package cache',
      rationale: 'The comparison lane resolves identical source and lockfile inputs; only the active cache differs.',
      signals: ['One environment owner differs while source and dependency contracts remain unchanged.'],
    },
    betterFirstCheck: 'Compare the active package cache with the lockfile before changing source.',
    evidenceRefs: ['evidence/build-summary.txt'],
    abstractions: { testSignals: ['Add a package-resolution preflight.'] },
    ...overrides,
  }, { now: overrides.updatedAt || firstAt });
}

assert.throws(() => baseCase({ hypotheses: [{ id: 'H1', statement: 'A structured hypothesis would be lost.' }] }), /hypotheses\[0\] must be a string/);
assert.throws(() => baseCase({ hypotheses: [42] }), /hypotheses\[0\] must be a string/);

const unresolved = baseCase();
assert.match(unresolved.id, /^DBG-20260813-/);
assert.match(unresolved.problemFingerprint, /^problem-/);
assert.equal(unresolved.schemaVersion, 2);
assert.match(unresolved.problemOracle.id, /^oracle-/);
assert.equal(unresolved.baseline.oracleId, unresolved.problemOracle.id);
assert.deepEqual(unresolved.diagnosticRuns, []);
assert.equal(validateDebugCase(unresolved).valid, true);
assert.throws(() => updateDebugCase(unresolved, {
  problemOracle: { procedure: 'Run a different command after editing.' },
}), /problemOracle is immutable/);
assert.throws(() => updateDebugCase(unresolved, {
  baseline: { observation: 'Replace the original failing observation.' },
}), /reproduced baseline is immutable/);

const legacy = baseCase({ schemaVersion: 1 });
assert.equal(legacy.schemaVersion, 1);
assert.equal(legacy.problemOracle, undefined);
assert.equal(legacy.diagnosticRuns, undefined);
assert.equal(validateDebugCase(legacy).valid, true);
assert.throws(() => updateDebugCase(legacy, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'LEGACY1')] },
}), /requires schemaVersion 2/);

assert.throws(() => baseCase({ rootCause: 'Cache mismatch.' }), /causalStatus=confirmed/);
assert.throws(() => baseCase({ causalStatus: 'confirmed' }), /requires rootCause/);
assert.throws(() => baseCase({ evidenceRefs: ['/Users/example/raw.log'] }), /repository-relative|private or secret/);
assert.throws(() => baseCase({ symptom: 'token=sk-abcdefghijklmnop' }), /private or secret/);
assert.throws(() => baseCase({ symptom: 'Contact developer@example.com for the raw trace.' }), /private or secret/);

const d1 = updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'SCOUT1')] },
}, { now: attemptAt });
assert.equal(d1.diagnosticRuns.length, 1);
assert.equal(d1.diagnosticRuns[0].oracleId, unresolved.problemOracle.id);
assert.equal(d1.diagnosticRuns[0].acceptanceOwner, 'primary-agent');

const d2 = updateDebugCase(d1, {
  append: { diagnosticRuns: [diagnosticRun('D2', 'ADJ001')] },
}, { now: resolvedAt });
assert.equal(d2.diagnosticRuns.length, 2);
assert.equal(d2.diagnosticRuns.at(-1).stage, 'D2');
assert.equal(validateDebugCase(d2).valid, true);

assert.throws(() => updateDebugCase(unresolved, {
  diagnosticRuns: [diagnosticRun('D1', 'DIRECT1')],
}), /append-only/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: {} },
}), /must be an array/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D2', 'FIRST01')] },
}), /requires at least one preceding D1/);
assert.throws(() => updateDebugCase(unresolved, {
  append: {
    diagnosticRuns: [
      diagnosticRun('D1', 'SCOUT1'),
      diagnosticRun('D1', 'SCOUT2'),
      diagnosticRun('D1', 'SCOUT3'),
      diagnosticRun('D1', 'SCOUT4'),
    ],
  },
}), /at most three D1 scouts|at most three D1 scouts and one D2/);
assert.throws(() => updateDebugCase(d1, {
  append: {
    diagnosticRuns: [
      diagnosticRun('D2', 'ADJ001'),
      diagnosticRun('D2', 'ADJ002'),
    ],
  },
}), /at most one D2|D2 is terminal/);
assert.throws(() => updateDebugCase(d2, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'AFTERD2')] },
}), /D2 is terminal/);
assert.throws(() => updateDebugCase(d1, {
  append: {
    diagnosticRuns: [diagnosticRun('D2', 'BASEBAD', {
      baselineDigest: `sha256-${'e'.repeat(64)}`,
    })],
  },
}), /same frozen baseline digest/);
assert.throws(() => updateDebugCase(d1, {
  append: {
    diagnosticRuns: [diagnosticRun('D2', 'ORABAD', { oracleId: 'oracle-aaaaaaaaaaaa' })],
  },
}), /must match problemOracle.id/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'CTXBAD', { contextPolicy: 'fork' })] },
}), /contextPolicy=clean-room/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'FRESHNO', { freshContext: false })] },
}), /freshContext=true/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'WRITENO', { readOnly: false })] },
}), /readOnly=true/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'OWNERNO', { acceptanceOwner: 'child-agent' })] },
}), /acceptanceOwner must be primary-agent/);
assert.throws(() => updateDebugCase(unresolved, {
  append: {
    diagnosticRuns: [diagnosticRun('D1', 'EXCLNO', {
      excludedContext: requiredDiagnosticExclusions.filter((item) => item !== 'failed-patch-history'),
    })],
  },
}), /missing excluded context: failed-patch-history/);
assert.throws(() => updateDebugCase(unresolved, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'DIGBAD', { inputDigest: 'sha256-short' })] },
}), /sha256-\* digest/);

const confirmed = updateDebugCase(unresolved, {
  append: { attempts: [supportingAttempt()] },
  causalStatus: 'confirmed',
  rootCause: 'The active build lane had an incomplete package cache.',
  status: 'resolved',
  resolution: {
    summary: 'Restore package resolution in the active lane, then rebuild unchanged source.',
    resolvedAt,
    verification: ['The same build command passed after only the package cache changed.'],
    disposition: 'fixed',
    verificationObservation: {
      outcome: 'pass',
      observedAt: resolvedAt,
      observation: 'The same active scheme builds the locked package product.',
      evidenceRefs: ['evidence/fixed-build-summary.txt'],
    },
    regressionVerification: ['The existing package-resolution preflight and adjacent scheme build both pass.'],
  },
  abstractions: {
    lesson: 'Resolve the first missing package product before investigating cascading module errors.',
    architectureSignals: ['Keep build-lane cache ownership explicit.'],
    testSignals: ['Add a package-resolution preflight.'],
    evolutionCandidate: 'Teach package build workflows to check active-lane dependency integrity before source changes.',
  },
  applicability: { conditions: ['The lockfile is unchanged and another lane resolves the same dependency.'], invalidWhen: ['The toolchain version changed after the prior verification.'] },
}, { now: resolvedAt });
assert.equal(confirmed.status, 'resolved');
assert.equal(confirmed.causalStatus, 'confirmed');
assert.equal(confirmed.resolution.disposition, 'fixed');
assert.equal(confirmed.applicability.conditions.length, 1);
assert.throws(() => updateDebugCase(confirmed, {
  resolution: { verification: ['Replace the original fixed proof.'] },
}), /fixed causal proof is immutable/);
assert.throws(() => updateDebugCase(confirmed, {
  append: { diagnosticRuns: [diagnosticRun('D1', 'POSTFIX')] },
}), /fixed causal proof is immutable/);

assert.throws(() => updateDebugCase(unresolved, {
  causalStatus: 'confirmed',
  rootCause: 'The active dependency cache was incomplete.',
  append: { attempts: [supportingAttempt({ causalDisposition: 'inconclusive' })] },
}), /causally supporting attempt/);

const supported = updateDebugCase(unresolved, {
  causalStatus: 'confirmed',
  rootCause: 'The active dependency cache was incomplete.',
  append: { attempts: [supportingAttempt()] },
}, { now: attemptAt });
const fixedResolution = {
  summary: 'Restore dependency resolution in the active lane.',
  resolvedAt,
  verification: ['The same build command passed.'],
  disposition: 'fixed',
  verificationObservation: { outcome: 'pass', observedAt: resolvedAt, observation: 'The same build command passed.' },
  regressionVerification: ['The adjacent locked scheme still builds.'],
};
const nonReproduced = baseCase({
  baseline: {
    status: 'not-reproduced',
    observedAt: firstAt,
    observation: 'The bounded local environment did not reproduce the reported failure.',
    evidenceRefs: [],
  },
});
const nonReproducedSupported = updateDebugCase(nonReproduced, {
  causalStatus: 'confirmed',
  rootCause: 'External evidence identifies an incomplete active dependency cache.',
  append: { attempts: [supportingAttempt()] },
}, { now: attemptAt });
assert.throws(() => updateDebugCase(nonReproducedSupported, {
  status: 'resolved',
  resolution: fixedResolution,
}), /reproduced pre-change baseline/);
assert.throws(() => updateDebugCase(supported, {
  status: 'resolved',
  resolution: { ...fixedResolution, verificationObservation: { ...fixedResolution.verificationObservation, oracleId: 'oracle-aaaaaaaaaaaa' } },
}), /same problem oracle/);
assert.throws(() => updateDebugCase(supported, {
  status: 'resolved',
  resolution: { ...fixedResolution, regressionVerification: [] },
}), /regression or boundary verification/);

const workaround = updateDebugCase(unresolved, {
  status: 'resolved',
  resolution: {
    summary: 'Route the build through the known-good comparison lane.',
    resolvedAt,
    verification: ['The comparison lane builds successfully.'],
    disposition: 'workaround',
    limitations: ['The active lane remains causally unresolved.'],
  },
}, { now: resolvedAt });
assert.equal(workaround.resolution.disposition, 'workaround');

const recurrence = baseCase({
  id: 'DBG-20260813-REC001',
  createdAt: '2026-08-13T03:00:00.000Z',
  updatedAt: '2026-08-13T03:00:00.000Z',
  relations: { recurrenceOf: [confirmed.id] },
  counterexamples: ['The old cache repair did not work after the toolchain version changed.'],
  environment: { platform: 'ios', stack: ['swift'], tools: ['xcode'], versions: { xcode: '27.0' }, tags: ['package-cache'] },
});
assert.deepEqual(recurrence.relations.recurrenceOf, [confirmed.id]);

const web = baseCase({
  id: 'DBG-20260813-WEB001',
  title: 'Web route fails after deployment',
  signature: 'web-route-404',
  boundary: 'web-runtime',
  symptom: 'A deep link returns 404.',
  environment: { platform: 'web', stack: ['typescript'], tools: ['browser'], tags: ['routing'] },
});
const android = baseCase({
  id: 'DBG-20260813-AND001',
  title: 'Android instrumentation cannot find the app',
  signature: 'android-package-mismatch',
  boundary: 'android-test',
  symptom: 'Instrumentation targets a different application ID.',
  environment: { platform: 'android', stack: ['kotlin'], tools: ['gradle'], tags: ['instrumentation'] },
});

const ranked = searchDebugCases([web, recurrence, confirmed, android], {
  problemFingerprint: confirmed.problemFingerprint,
  platform: 'ios',
  stack: ['swift'],
  text: 'package cache',
});
assert.equal(ranked[0].case.problemFingerprint, confirmed.problemFingerprint);
assert.equal(ranked[0].reasons[0], 'exact-problem-fingerprint');
assert(ranked[0].score > ranked.at(-1).score);

const index = buildDebugIndex([web, confirmed, android], resolvedAt);
assert.equal(index.caseCount, 3);
assert.equal(index.cases[0].updatedAt, resolvedAt);

const distilled = distillDebugCases([confirmed, recurrence, web, android]);
const packageCandidate = distilled.find((item) => item.problemFingerprint === confirmed.problemFingerprint);
assert.equal(packageCandidate.caseCount, 2);
assert.equal(packageCandidate.recurrenceCount, 1);
assert.equal(packageCandidate.causalStatus, 'confirmed');
assert.match(packageCandidate.lessonCandidate, /Resolve the first missing package product/);

console.log('debug experience selftest: PASS');
