#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  compileUiAcceptanceMatrix,
  createGoalCreatedEvent,
  createStrictClaimsRegisteredEvent,
  createStrictReceiptObservedEvent,
  createStrictVerdictRecordedEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
  evaluateUiAcceptanceEvidence,
  evaluateVerifiedUiAcceptanceEvidence,
} from './devrules-lib/goal/index.mjs';

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

const identity = {
  project: 'project:ui-fixture',
  revision: 'git:ui-revision',
  candidate: 'candidate:ui-1',
  environment: 'playwright:chromium-fixture',
};

const matrix = compileUiAcceptanceMatrix({
  ...identity,
  contractAt: 50,
  cases: [{
    caseId: 'settings-ready-wide',
    screenId: 'settings',
    stateId: 'ready',
    target: { kind: 'url', locator: 'http://127.0.0.1:4173/settings' },
    setup: [{ action: 'wait', target: null, value: 'network-idle' }],
    viewport: { width: 1440, height: 900, dpr: 1 },
    reference: { locator: 'reference://settings-ready-wide.png', digest: digest('reference') },
    dependencies: [
      { kind: 'path', value: 'src/ui/settings', match: 'prefix' },
      { kind: 'identity', value: 'runtime:web', match: 'exact' },
    ],
    interactions: [{
      interactionId: 'save-profile',
      description: 'Edit the profile and save successfully',
      steps: [
        { action: 'type', target: '[name="displayName"]', value: 'Ada' },
        { action: 'click', target: '[data-testid="save-profile"]', value: null },
      ],
      assertions: [{ assertion: 'text', target: '[role="status"]', expected: 'Saved' }],
    }],
  }],
});
assert.deepEqual(matrix.entries.map(({ kind }) => kind), ['visual', 'interaction']);
assert.deepEqual(matrix.strictClaims[0].requiredModalities, ['capture', 'visual-diff']);
assert.deepEqual(matrix.strictClaims[1].requiredModalities, ['interaction', 'runtime-observation']);
assert.equal(matrix.entries[0].target.locator, 'http://127.0.0.1:4173/settings');
assert.equal(matrix.entries[1].interaction.steps[0].action, 'type');
assert.throws(() => compileUiAcceptanceMatrix({
  ...matrix.specification,
  cases: [{ ...matrix.specification.cases[0], interactions: [{ interactionId: 'bad', description: 'not executable', steps: [], assertions: [] }] }],
}), /executable actions/);

let state = emptyGoalRuntimeState();
state = applyGoalEvent(state, createGoalCreatedEvent(state, {
  id: 'goal-ui-fixture',
  objective: 'Reproduce the settings UI exactly and preserve its save interaction',
  acceptanceCriteria: matrix.acceptanceCriteria,
  tokenBudget: null,
  at: 1,
}));
state = applyGoalEvent(state, createStrictClaimsRegisteredEvent(state, {
  claims: matrix.strictClaims,
  uiAcceptance: matrix.specification,
  gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'ui-gate-context' },
  at: 2,
}));
assert.equal(state.strict.acceptanceProfile.kind, 'ui-reference');

const producer = { role: 'producer', actorId: 'ui-runtime-probe', contextId: 'ui-runtime-probe-context' };
const runtime = { kind: 'deterministic-capture-runtime', ...identity };
const visual = {
  schemaVersion: 1,
  evidenceId: 'visual-settings-ready',
  criterionId: 'criterion-1',
  kind: 'visual',
  caseId: 'settings-ready-wide',
  screenId: 'settings',
  stateId: 'ready',
  viewport: { width: 1440, height: 900, dpr: 1 },
  runtime,
  reference: { kind: 'reference-image', locator: 'reference://settings-ready-wide.png', digest: digest('reference') },
  current: { kind: 'runtime-capture', locator: 'capture://settings-ready-wide.png', digest: digest('current') },
  diff: {
    kind: 'visual-diff',
    locator: 'diff://settings-ready-wide.png',
    digest: digest('diff'),
    status: 'pass',
    metric: { name: 'ssim', value: 0.99, threshold: 0.98 },
  },
  criticalDifferences: [{ zone: 'primary-layout', status: 'pass', summary: 'no critical difference' }],
  producer,
  capturedAt: 60,
};
const interaction = {
  schemaVersion: 1,
  evidenceId: 'interaction-save-profile',
  criterionId: 'criterion-2',
  kind: 'interaction',
  caseId: 'settings-ready-wide',
  screenId: 'settings',
  stateId: 'ready',
  viewport: { width: 1440, height: 900, dpr: 1 },
  interactionId: 'save-profile',
  runtime,
  transcript: { kind: 'interaction-transcript', locator: 'trace://save-profile.json', digest: digest('trace') },
  readback: { kind: 'runtime-readback', locator: 'readback://profile-saved.json', digest: digest('saved') },
  outcome: 'pass',
  producer,
  capturedAt: 61,
};

const passed = evaluateUiAcceptanceEvidence({ state, matrix, evidence: [visual, interaction] });
assert.equal(passed.ok, true);
assert.equal(passed.observations.length, 4);
assert.deepEqual(passed.verdicts.map(({ status }) => status), ['pass', 'pass']);

// Diagnostic similarity cannot override a critical visual mismatch.
const obviousMismatch = structuredClone(visual);
obviousMismatch.diff.metric = { name: 'ssim', value: 0.9999, threshold: 0.98 };
obviousMismatch.criticalDifferences = [{ zone: 'primary-layout', status: 'fail', summary: 'navigation and hero are visibly displaced' }];
const mismatchResult = evaluateUiAcceptanceEvidence({ state, matrix, evidence: [obviousMismatch, interaction] });
assert.equal(mismatchResult.ok, false);
assert.ok(mismatchResult.audits[0].issues.includes('critical-visual-difference'));
assert.equal(mismatchResult.audits[0].diagnosticMetric.value, 0.9999);

const wrongViewport = structuredClone(visual);
wrongViewport.viewport.width = 1280;
assert.ok(evaluateUiAcceptanceEvidence({ state, matrix, evidence: [wrongViewport, interaction] }).audits[0].issues.includes('viewport-mismatch'));

const staleCapture = structuredClone(visual);
staleCapture.capturedAt = 49;
assert.ok(evaluateUiAcceptanceEvidence({ state, matrix, evidence: [staleCapture, interaction] }).audits[0].issues.includes('capture-stale'));

const wrongCandidate = structuredClone(visual);
wrongCandidate.runtime.candidate = 'candidate:other';
assert.ok(evaluateUiAcceptanceEvidence({ state, matrix, evidence: [wrongCandidate, interaction] }).audits[0].issues.includes('runtime-candidate-mismatch'));

const wrongReference = structuredClone(visual);
wrongReference.reference.digest = digest('other-reference');
assert.ok(evaluateUiAcceptanceEvidence({ state, matrix, evidence: [wrongReference, interaction] }).audits[0].issues.includes('reference-binding-mismatch'));

// A screenshot cannot prove interaction behavior; the second claim remains
// not-observed without a transcript and post-interaction readback.
const visualOnly = evaluateUiAcceptanceEvidence({ state, matrix, evidence: [visual] });
assert.equal(visualOnly.verdicts[1].status, 'not-observed');
assert.deepEqual(visualOnly.audits[1].issues, ['evidence-missing']);
const selectedVisualOnly = evaluateUiAcceptanceEvidence({
  state, matrix, evidence: [visual], criterionIds: ['criterion-1'],
});
assert.equal(selectedVisualOnly.ok, true);
assert.deepEqual(selectedVisualOnly.verdicts.map(({ criterionId }) => criterionId), ['criterion-1']);
assert.throws(() => evaluateUiAcceptanceEvidence({
  state, matrix, evidence: [visual, interaction], criterionIds: ['criterion-1'],
}), /outside the selected claim closure/);

const evaluator = { role: 'evaluator', actorId: 'ui-evaluator', contextId: 'ui-evaluator-context' };
for (const observation of passed.observations) {
  state = applyGoalEvent(state, createStrictReceiptObservedEvent(state, { receipt: observation, at: state.goal.updatedAt + 1 }));
}
for (const verdict of passed.verdicts) {
  state = applyGoalEvent(state, createStrictVerdictRecordedEvent(state, {
    verdict: { ...verdict, evaluator },
    at: state.goal.updatedAt + 1,
  }));
}
assert.equal(evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok, true);

const artifactContents = new Map([
  [visual.reference.locator, Buffer.from('reference')],
  [visual.current.locator, Buffer.from('current')],
  [visual.diff.locator, Buffer.from('diff')],
  [interaction.transcript.locator, Buffer.from('trace')],
  [interaction.readback.locator, Buffer.from('saved')],
]);
const verified = await evaluateVerifiedUiAcceptanceEvidence({
  state,
  matrix,
  evidence: [
    { ...visual, producer: { role: 'producer', actorId: 'untrusted-model', contextId: 'untrusted-model' } },
    { ...interaction, producer: { role: 'producer', actorId: 'untrusted-model', contextId: 'untrusted-model' } },
  ],
  resolveArtifact: ({ locator }) => artifactContents.get(locator),
  attestEvidence: ({ evidence: item }) => item.kind === 'visual'
    ? {
      capturedAt: 70,
      diffStatus: 'pass',
      metric: { name: 'fixture-pixel-diff', value: 0, threshold: 0 },
      criticalDifferences: [{ zone: 'primary-layout', status: 'pass', summary: 'runtime attester observed no critical mismatch' }],
    }
    : { capturedAt: 71, outcome: 'pass' },
  producer: { role: 'producer', actorId: 'trusted-ui-runtime', contextId: 'trusted-ui-runtime-context' },
  runtime,
});
assert.equal(verified.ok, true);
assert.ok(verified.observations.every(({ producer: observed }) => observed.actorId === 'trusted-ui-runtime'));
const tampered = structuredClone(visual);
tampered.current.digest = digest('forged-current');
await assert.rejects(() => evaluateVerifiedUiAcceptanceEvidence({
  state, matrix, evidence: [tampered],
  resolveArtifact: ({ locator }) => artifactContents.get(locator),
  attestEvidence: async () => ({
    capturedAt: 70, diffStatus: 'pass', metric: { name: 'forged-score', value: 1, threshold: 0 }, criticalDifferences: [],
  }),
  producer,
  runtime,
}), /artifact digest mismatch/);

console.log('Goal UI acceptance selftest: PASS (viewport/state/interaction, stale and critical-diff veto)');
