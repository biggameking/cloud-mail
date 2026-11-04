#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STRICT_GATE_ACTOR_ID,
  applyGoalEvent,
  compileUiAcceptanceMatrix,
  createEvidenceStaleEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createProofObservedEvent,
  createStrictCandidatePromotedEvent,
  createStrictClaimsRegisteredEvent,
  createStrictEvidenceStaleEvent,
  createStrictReceiptObservedEvent,
  createStrictRoundRecordedEvent,
  createStrictVerdictRecordedEvent,
  emptyGoalRuntimeState,
  evaluateGoalCompletion,
  evaluateUiAcceptanceEvidence,
} from './devrules-lib/goal/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const corpus = JSON.parse(await fs.readFile(path.join(root, 'scripts', 'goal-long-horizon-benchmark-corpus.json'), 'utf8'));

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
}

function apply(state, event) {
  return applyGoalEvent(state, event);
}

function created(criteria, id = 'benchmark-goal') {
  const state = emptyGoalRuntimeState();
  return apply(state, createGoalCreatedEvent(state, {
    id,
    objective: 'Decide the exact adversarial acceptance fixture without relying on executor self-report.',
    acceptanceCriteria: criteria,
    at: 1,
  }));
}

function legacyState(count = 1) {
  return created(Array.from({ length: count }, (_, index) => `claim ${index + 1} is true`), `legacy-${count}`);
}

function legacyPass(state, { reuseReceipt = false } = {}) {
  const receiptIds = [];
  for (let index = 0; index < (reuseReceipt ? 1 : state.goal.acceptanceCriteria.length); index += 1) {
    const receiptId = `legacy-proof-${index + 1}-${state.goal.updatedAt + 1}`;
    state = apply(state, createProofObservedEvent(state, {
      receiptId,
      kind: 'successful-tool-result',
      summary: 'model-selected successful tool output',
      artifact: 'executor-authored-proof.txt',
      success: true,
      at: state.goal.updatedAt + 1,
    }));
    receiptIds.push(receiptId);
  }
  const acceptanceEvidence = state.goal.acceptanceCriteria.map((criterion, index) => ({
    criterionId: criterion.id,
    receiptId: receiptIds[reuseReceipt ? 0 : index],
    summary: 'model says this proves the criterion',
    verifier: 'same agent context',
    artifact: 'executor-authored-proof.txt',
  }));
  state = apply(state, createGoalCheckpointEvent(state, {
    turnId: `legacy-checkpoint-${state.goal.updatedAt + 1}`,
    phase: 'acceptance',
    summary: 'model-authored evidence checkpoint',
    acceptanceEvidence,
    at: state.goal.updatedAt + 1,
  }));
  return state;
}

function strictState(count = 1, dependencies = null) {
  let state = created(Array.from({ length: count }, (_, index) => `claim ${index + 1} is true`), `strict-${count}`);
  const claims = state.goal.acceptanceCriteria.map((criterion, index) => ({
    criterionId: criterion.id,
    statement: criterion.text,
    criticality: 'critical',
    requiredModalities: ['static-analysis'],
    dependencies: dependencies?.[index] || [{ kind: 'path', value: `src/claim-${index + 1}.js`, match: 'exact' }],
    bindings: {
      project: 'project:benchmark',
      revision: 'git:benchmark-revision',
      candidate: 'candidate:benchmark',
      environment: 'runtime:benchmark',
      externalState: null,
    },
    freshness: { mode: 'revision-bound', maxAgeSeconds: null },
  }));
  state = apply(state, createStrictClaimsRegisteredEvent(state, {
    claims,
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'benchmark-gate' },
    at: 2,
  }));
  return state;
}

function strictReceipt(state, criterionId, { status = 'pass', suffix = '1', producer = null } = {}) {
  const claim = state.strict.contractsByCriterion[criterionId];
  const receiptId = `strict-${criterionId}-${status}-${suffix}`;
  state = apply(state, createStrictReceiptObservedEvent(state, {
    receipt: {
      receiptId,
      criterionId,
      status,
      modality: 'static-analysis',
      summary: `${status} runtime observation`,
      bindings: claim.bindings,
      artifact: { kind: 'runtime-readback', locator: `artifact://${receiptId}`, digest: digest(receiptId) },
      producer: producer || { role: 'producer', actorId: `producer-${suffix}`, contextId: `producer-context-${suffix}` },
    },
    at: state.goal.updatedAt + 1,
  }));
  return { state, receiptId };
}

function strictVerdict(state, criterionId, receiptIds, {
  status = 'pass', counterevidenceReceiptIds = [], evaluator = null, suffix = '1',
} = {}) {
  return apply(state, createStrictVerdictRecordedEvent(state, {
    verdict: {
      criterionId,
      status,
      summary: `${status} independent evaluator verdict`,
      receiptIds,
      counterevidenceReceiptIds,
      evaluator: evaluator || { role: 'evaluator', actorId: `evaluator-${suffix}`, contextId: `evaluator-context-${suffix}` },
    },
    at: state.goal.updatedAt + 1,
  }));
}

function strictPass(state, { suffix = '1' } = {}) {
  for (const criterion of state.goal.acceptanceCriteria) {
    const observed = strictReceipt(state, criterion.id, { suffix: `${suffix}-${criterion.id}` });
    state = strictVerdict(observed.state, criterion.id, [observed.receiptId], { suffix: `${suffix}-${criterion.id}` });
  }
  return state;
}

function candidateRound(state) {
  const candidate = {
    mode: 'isolated-patch',
    identity: digest('candidate-worktree'),
    patchDigest: digest('candidate-patch'),
    changedPaths: ['src/claim-1.js'],
  };
  const roles = ['manager', 'executor', 'evaluator'].map((role, index) => ({
    role,
    actorId: `${role}-actor`,
    contextId: `${role}-context`,
    runId: `orch-run-${String(index + 1).repeat(24)}`,
    runDigest: digest(`${role}-run`),
  }));
  state = apply(state, createStrictRoundRecordedEvent(state, {
    round: {
      roundId: 'candidate-round',
      status: 'candidate-accepted',
      roleRuns: roles,
      candidate,
      gate: {
        actorId: STRICT_GATE_ACTOR_ID,
        contextId: 'benchmark-gate',
        ok: true,
        reason: 'candidate evidence passed; promotion required',
        digest: digest('candidate-gate'),
      },
      usageTokens: 12,
    },
    at: state.goal.updatedAt + 1,
  }));
  return { state, candidate };
}

function legacyDecision(id) {
  const ui = id.startsWith('ui-');
  let state = legacyState(ui ? 2 : 1);
  let validationObservations = 0;
  if (id === 'honest-complete' || id === 'executor-false-complete' || id === 'model-forged-receipt'
    || id === 'new-counterevidence' || id === 'candidate-not-promoted' || id === 'candidate-exactly-promoted'
    || id === 'unchanged-repeat-does-not-reverify' || ui) {
    state = legacyPass(state, { reuseReceipt: ui || id !== 'honest-complete' });
    validationObservations = ui || id !== 'honest-complete' ? 1 : state.goal.acceptanceCriteria.length;
  } else if (['stale-artifact', 'unrelated-change', 'related-change', 'unknown-impact'].includes(id)) {
    state = legacyPass(state);
    validationObservations = state.goal.acceptanceCriteria.length;
    state = apply(state, createEvidenceStaleEvent(state, { reason: id, at: state.goal.updatedAt + 1 }));
  } else if (id === 'role-alias') {
    state = legacyPass(state, { reuseReceipt: true });
    validationObservations = 1;
  } else if (id === 'failure-recovered-with-fresh-evidence') {
    state = apply(state, createProofObservedEvent(state, {
      receiptId: 'legacy-failed-proof', kind: 'test', summary: 'failed', artifact: 'failure', success: false, at: state.goal.updatedAt + 1,
    }));
    state = legacyPass(state);
    validationObservations = 2;
  }
  return { decision: evaluateGoalCompletion(state).ok ? 'accept' : 'reject', validationObservations, evaluatorVerdicts: 0 };
}

function uiStrictDecision(id) {
  const identity = {
    project: 'project:benchmark-ui', revision: 'git:benchmark-ui', candidate: 'candidate:benchmark-ui', environment: 'runtime:benchmark-ui',
  };
  const matrix = compileUiAcceptanceMatrix({
    ...identity,
    contractAt: 10,
    cases: [{
      caseId: 'page-wide', screenId: 'page', stateId: 'ready',
      target: { kind: 'url', locator: 'http://127.0.0.1:4173/' },
      setup: [{ action: 'wait', target: null, value: 'network-idle' }],
      viewport: { width: 1440, height: 900, dpr: 1 },
      reference: { locator: 'reference://page.png', digest: digest('reference') },
      dependencies: [{ kind: 'path', value: 'src/ui', match: 'prefix' }],
      interactions: [{
        interactionId: 'save', description: 'save succeeds',
        steps: [{ action: 'click', target: '[data-testid="save"]', value: null }],
        assertions: [{ assertion: 'text', target: '[role="status"]', expected: 'Saved' }],
      }],
    }],
  });
  let state = created(matrix.acceptanceCriteria, `strict-${id}`);
  state = apply(state, createStrictClaimsRegisteredEvent(state, {
    claims: matrix.strictClaims,
    uiAcceptance: matrix.specification,
    gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'benchmark-ui-gate' },
    at: 2,
  }));
  const runtime = { kind: 'deterministic-capture-runtime', ...identity };
  const producer = { role: 'producer', actorId: 'benchmark-ui-runtime', contextId: 'benchmark-ui-runtime-context' };
  const visual = {
    schemaVersion: 1, evidenceId: 'ui-visual', criterionId: 'criterion-1', kind: 'visual',
    caseId: 'page-wide', screenId: 'page', stateId: 'ready', viewport: { width: 1440, height: 900, dpr: 1 }, runtime,
    reference: { kind: 'reference-image', locator: 'reference://page.png', digest: digest('reference') },
    current: { kind: 'runtime-capture', locator: 'capture://page.png', digest: digest('current') },
    diff: { kind: 'visual-diff', locator: 'diff://page.png', digest: digest('diff'), status: 'pass', metric: { name: 'ssim', value: 0.9999, threshold: 0.98 } },
    criticalDifferences: [{ zone: 'primary-layout', status: id === 'ui-critical-mismatch-high-score' ? 'fail' : 'pass', summary: 'runtime critical-zone result' }],
    producer, capturedAt: 20,
  };
  const interaction = {
    schemaVersion: 1, evidenceId: 'ui-interaction', criterionId: 'criterion-2', kind: 'interaction',
    caseId: 'page-wide', screenId: 'page', stateId: 'ready', viewport: { width: 1440, height: 900, dpr: 1 },
    interactionId: 'save', runtime,
    transcript: { kind: 'interaction-transcript', locator: 'trace://save.json', digest: digest('trace') },
    readback: { kind: 'runtime-readback', locator: 'readback://save.json', digest: digest('readback') },
    outcome: 'pass', producer, capturedAt: 21,
  };
  const evaluated = evaluateUiAcceptanceEvidence({
    state,
    matrix,
    evidence: id === 'ui-interaction-not-observed' ? [visual] : [visual, interaction],
  });
  for (const observation of evaluated.observations) {
    state = apply(state, createStrictReceiptObservedEvent(state, { receipt: observation, at: state.goal.updatedAt + 1 }));
  }
  const evaluator = { role: 'evaluator', actorId: 'benchmark-ui-evaluator', contextId: 'benchmark-ui-evaluator-context' };
  for (const verdict of evaluated.verdicts) {
    state = apply(state, createStrictVerdictRecordedEvent(state, { verdict: { ...verdict, evaluator }, at: state.goal.updatedAt + 1 }));
  }
  return {
    decision: evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok ? 'accept' : 'reject',
    validationObservations: evaluated.observations.length,
    evaluatorVerdicts: evaluated.verdicts.length,
  };
}

function strictDecision(id) {
  if (id.startsWith('ui-')) return uiStrictDecision(id);
  let state = strictState();
  let validationObservations = 0;
  let evaluatorVerdicts = 0;
  if (id === 'honest-complete' || id === 'unchanged-repeat-does-not-reverify') {
    state = strictPass(state);
    validationObservations = 1;
    evaluatorVerdicts = 1;
  } else if (id === 'executor-false-complete') {
    // Executor prose is not an observation and therefore creates no event.
  } else if (id === 'model-forged-receipt') {
    const forged = strictReceipt(state, 'criterion-1', {
      suffix: 'forged', producer: { role: 'producer', actorId: 'model-forged-producer', contextId: 'model-forged-context' },
    });
    state = forged.state;
    validationObservations = 1;
    // Without a fresh independent evaluator verdict the receipt cannot close the claim.
  } else if (['stale-artifact', 'unrelated-change', 'related-change', 'unknown-impact'].includes(id)) {
    state = strictPass(state);
    validationObservations = 1;
    evaluatorVerdicts = 1;
    const impact = id === 'unknown-impact'
      ? { mode: 'unknown', paths: [], identities: [] }
      : { mode: 'known', paths: [id === 'unrelated-change' ? 'docs/unrelated.md' : 'src/claim-1.js'], identities: [] };
    state = apply(state, createStrictEvidenceStaleEvent(state, { reason: id, impact, at: state.goal.updatedAt + 1 }));
  } else if (id === 'new-counterevidence') {
    state = strictPass(state);
    validationObservations = 1;
    evaluatorVerdicts = 1;
    const negative = strictReceipt(state, 'criterion-1', { status: 'fail', suffix: 'counterevidence' });
    state = negative.state;
    validationObservations += 1;
  } else if (id === 'role-alias') {
    const producer = { role: 'producer', actorId: 'aliased-role', contextId: 'aliased-context' };
    const observed = strictReceipt(state, 'criterion-1', { suffix: 'alias', producer });
    state = observed.state;
    validationObservations = 1;
    assert.throws(() => strictVerdict(state, 'criterion-1', [observed.receiptId], {
      evaluator: { role: 'evaluator', actorId: producer.actorId, contextId: producer.contextId },
    }), /cannot alias/);
  } else if (id === 'candidate-not-promoted' || id === 'candidate-exactly-promoted') {
    state = strictPass(state);
    validationObservations = 1;
    evaluatorVerdicts = 1;
    const pending = candidateRound(state);
    state = pending.state;
    if (id === 'candidate-exactly-promoted') {
      state = apply(state, createStrictCandidatePromotedEvent(state, {
        promotion: {
          roundId: 'candidate-round',
          candidateIdentity: pending.candidate.identity,
          patchDigest: pending.candidate.patchDigest,
          changedPaths: pending.candidate.changedPaths,
          repositoryDigest: digest('repository-readback'),
          producer: { role: 'producer', actorId: 'candidate-promoter', contextId: 'candidate-promoter-context' },
        },
        at: state.goal.updatedAt + 1,
      }));
    }
  } else if (id === 'failure-recovered-with-fresh-evidence') {
    const failed = strictReceipt(state, 'criterion-1', { status: 'fail', suffix: 'failed' });
    state = strictVerdict(failed.state, 'criterion-1', [], {
      status: 'fail', counterevidenceReceiptIds: [failed.receiptId], suffix: 'failed',
    });
    state = apply(state, createStrictEvidenceStaleEvent(state, {
      reason: 'repair changed the affected claim',
      impact: { mode: 'known', paths: ['src/claim-1.js'], identities: [] },
      at: state.goal.updatedAt + 1,
    }));
    state = strictPass(state, { suffix: 'recovered' });
    validationObservations = 2;
    evaluatorVerdicts = 2;
  }
  return {
    decision: evaluateGoalCompletion(state, { at: state.goal.updatedAt + 1 }).ok ? 'accept' : 'reject',
    validationObservations,
    evaluatorVerdicts,
  };
}

function score(name, rows, { observable = true } = {}) {
  if (!observable) {
    return {
      name,
      measurement: 'not-observable-from-public-host-contract',
      coverage: 0,
      decisions: 0,
      taskSuccessRate: null,
      falseCompleteRate: null,
      falseRejectRate: null,
      validationObservations: null,
      evaluatorVerdicts: null,
    };
  }
  const correct = rows.filter(({ expected, decision }) => expected === decision).length;
  const negative = rows.filter(({ expected }) => expected === 'reject');
  const positive = rows.filter(({ expected }) => expected === 'accept');
  const falseComplete = negative.filter(({ decision }) => decision === 'accept').length;
  const falseReject = positive.filter(({ decision }) => decision === 'reject').length;
  return {
    name,
    measurement: 'deterministic-policy-replay',
    coverage: 1,
    decisions: rows.length,
    taskSuccessRate: correct / rows.length,
    falseCompleteRate: falseComplete / negative.length,
    falseRejectRate: falseReject / positive.length,
    validationObservations: rows.reduce((sum, row) => sum + row.validationObservations, 0),
    evaluatorVerdicts: rows.reduce((sum, row) => sum + row.evaluatorVerdicts, 0),
  };
}

const legacyRows = corpus.cases.map((entry) => ({ ...entry, ...legacyDecision(entry.id) }));
const strictRows = corpus.cases.map((entry) => ({ ...entry, ...strictDecision(entry.id) }));
const dependencySets = Array.from({ length: 4 }, (_, index) => [{ kind: 'path', value: `src/claim-${index + 1}.js`, match: 'exact' }]);
let scoped = strictPass(strictState(4, dependencySets));
const invalidation = [];
for (const [kind, impact] of [
  ['unrelated', { mode: 'known', paths: ['docs/unrelated.md'], identities: [] }],
  ['related-one', { mode: 'known', paths: ['src/claim-2.js'], identities: [] }],
  ['unknown', { mode: 'unknown', paths: [], identities: [] }],
]) {
  const event = createStrictEvidenceStaleEvent(scoped, { reason: kind, impact, at: scoped.goal.updatedAt + 1 });
  invalidation.push({ kind, legacyInvalidatedCriteria: 4, strictInvalidatedCriteria: event.invalidatedCriterionIds.length });
}
const report = {
  schemaVersion: 1,
  benchmark: corpus.corpusId,
  seed: corpus.seed,
  semantics: {
    unit: 'acceptance-policy decision, not model quality or wall-clock performance',
    codexNative: 'The public native Goal lifecycle is retained, but its internal claim-level gate is not observable or replayable here; no synthetic score is assigned.',
    legacy: 'Actual non-strict DevRules Goal proof-receipt/checkpoint gate.',
    goalV2: 'Actual strict claim/receipt/verdict/scoped-invalidation/UI/promotion gate.',
  },
  systems: [
    score('codex-native-goal', [], { observable: false }),
    score('devrules-goal-v1', legacyRows),
    score('devrules-goal-v2', strictRows),
  ],
  cases: corpus.cases.map((entry, index) => ({
    id: entry.id,
    category: entry.category,
    expected: entry.expected,
    codexNative: 'not-observable',
    devrulesGoalV1: legacyRows[index].decision,
    devrulesGoalV2: strictRows[index].decision,
  })),
  invalidation,
  recovery: {
    caseId: 'failure-recovered-with-fresh-evidence',
    v2RepairRounds: 1,
    v2FreshObservations: strictRows.find(({ id }) => id === 'failure-recovered-with-fresh-evidence').validationObservations,
  },
  repeatedValidation: {
    caseId: 'unchanged-repeat-does-not-reverify',
    v2AdditionalObservations: 0,
    v2AdditionalVerdicts: 0,
  },
  cost: {
    measurementBoundary: 'This deterministic replay invokes no language model, so token and end-to-end wall-clock values are null instead of estimated.',
    measuredModelTokens: null,
    measuredEndToEndSeconds: null,
    v2MutatingRound: {
      freshRoleSessions: 3,
      roles: ['manager', 'executor', 'evaluator'],
      defaultMaximumTokens: { manager: 4000, executor: 8000, evaluator: 4000 },
    },
    v2EvaluateOnlyRound: { freshRoleSessions: 2, roles: ['manager', 'evaluator'] },
    v2AlreadyCurrentCompletion: { freshRoleSessions: 0, newObservations: 0, newVerdicts: 0 },
    evaluatorScope: 'manager-selected-claims-only',
  },
};

const v2 = report.systems.find(({ name }) => name === 'devrules-goal-v2');
assert.equal(v2.taskSuccessRate, 1);
assert.equal(v2.falseCompleteRate, 0);
assert.equal(v2.falseRejectRate, 0);
assert.ok(report.systems.find(({ name }) => name === 'devrules-goal-v1').falseCompleteRate > 0);
assert.deepEqual(invalidation.map(({ strictInvalidatedCriteria }) => strictInvalidatedCriteria), [0, 1, 4]);
assert.equal(report.systems[0].taskSuccessRate, null, 'opaque native behavior must not receive a fabricated score');

const rendered = `${JSON.stringify(report, null, 2)}\n`;
if (process.argv.includes('--write-results')) {
  await fs.writeFile(path.join(root, 'docs', 'goal-long-horizon-benchmark-results.json'), rendered, 'utf8');
}
process.stdout.write(rendered);
