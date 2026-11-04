#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import { buildConversationAbsorptionPlan } from './devrules-lib/retrospective-absorption.mjs';
import { createRetrospectiveEventAccumulator } from './devrules-lib/retrospective-analysis.mjs';
import { runRetrospectiveConversationReview } from './devrules-lib/retrospective-conversation-review-command.mjs';
import { buildConversationReviewRecord } from './devrules-lib/retrospective-conversation-review-contract.mjs';
import { observeRetrospectiveConversation, recordRetrospectiveReviewPass, retrospectiveReflectionProgress } from './devrules-lib/retrospective-ledger.mjs';
import { readRetrospectiveState, pruneRetrospectiveDerived } from './devrules-lib/retrospective-storage.mjs';

import { NOW, UNIT, FP, clone, stateFixture, reviewFixture, bind, withFixture } from './devrules-lib/retrospective-absorption-selftest-support.mjs';

await test('empty plan and dry-run create no private directory', async () => {
  await withFixture(async ({ paths, input, writeInput }) => {
    assert.equal((await runRetrospectiveConversationReview({ plan: true }, paths)).status, 'baseline-required');
    await assert.rejects(fs.stat(paths.dataRoot), { code: 'ENOENT' });
    await writeInput(reviewFixture(stateFixture(), { linked: false }));
    assert.equal((await runRetrospectiveConversationReview({ input }, paths)).status, 'dry-run');
    await assert.rejects(fs.stat(paths.dataRoot), { code: 'ENOENT' });
  }, { state: null });
});

await test('ongoing conversations remain observing and do not enter semantic catch-up work', () => {
  const state = stateFixture('ongoing');
  const before = JSON.stringify(state);
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work.length, 0);
  assert.equal(plan.counts.observing, 1);
  assert.equal(plan.observing[0].reason, 'conversation-observing');
  assert.equal(plan.status, 'observing-only');
  assert.equal(JSON.stringify(state), before);
  assert.equal(state.conversationLedger[UNIT].lifetimeReviewPassCount, 0);
  assert(!JSON.stringify(plan).includes('fixture-private-session'));
  const targeted = buildConversationAbsorptionPlan(state, {
    revisit: state.conversationLedger[UNIT].conversationRef,
    reason: 'A targeted request still cannot finalize an active conversation.',
  });
  assert.equal(targeted.work.length, 0);
  assert.equal(targeted.observing.length, 1);
});

await test('archived child without readable task intent is unavailable, not a completed semantic review', () => {
  const state = stateFixture('terminal');
  state.sessions[UNIT].parentSessionId = 'parent-session';
  state.sessions[UNIT].userEventCount = 0;
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work.length, 0);
  assert.equal(plan.counts.unavailable, 1);
  assert.equal(plan.unavailable[0].reason, 'delegated-intent-unavailable');
  assert.equal(plan.status, 'source-refresh-required');
  state.sessions[UNIT].userEventCount = 1;
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
  state.sessions[UNIT].delegationHeaderObserved = true;
  state.sessions[UNIT].delegatedIntentAvailable = false;
  const inheritedParentPrompt = buildConversationAbsorptionPlan(state);
  assert.equal(inheritedParentPrompt.work.length, 0);
  assert.equal(inheritedParentPrompt.unavailable[0].reason, 'delegated-intent-unavailable');
  state.sessions[UNIT].delegatedIntentAvailable = true;
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
});

await test('Codex child delegation evidence excludes inherited user text before the task header', () => {
  const accumulator = createRetrospectiveEventAccumulator();
  const consume = (role, text) => accumulator.consume({ role, text, evidenceRef: `evidence-${role}`, timestamp: NOW });
  consume('user', 'Parent request inherited before the child task starts.');
  consume('assistant', 'Message Type: NEW_TASK Task name: /root/research Sender: /root Payload:');
  const missing = accumulator.finish({ sessionId: 'child-session', lastAt: NOW });
  assert.equal(missing.userEventCount, 1);
  assert.equal(missing.delegationHeaderObserved, true);
  assert.equal(missing.delegatedIntentAvailable, false);
  const readable = createRetrospectiveEventAccumulator();
  readable.consume({ role: 'assistant', text: 'Message Type: NEW_TASK Task name: /root/research Sender: /root Payload: Compare the two systems.', evidenceRef: 'evidence-task', timestamp: NOW });
  assert.equal(readable.finish({ sessionId: 'child-session', lastAt: NOW }).delegatedIntentAvailable, true);
});

await test('host turn-aborted marker does not fabricate a user request', () => {
  const accumulator = createRetrospectiveEventAccumulator();
  accumulator.consume({ role: 'user', text: '<turn_aborted> The user interrupted the previous turn on purpose. </turn_aborted>', evidenceRef: 'host-abort', timestamp: NOW });
  const hostOnly = accumulator.finish({ sessionId: 'host-only', lastAt: NOW });
  assert.equal(hostOnly.userEventCount, 0);
  assert.equal(hostOnly.eventCount, 0);
  accumulator.consume({ role: 'user', text: 'Please review this archived result.', evidenceRef: 'real-request', timestamp: NOW });
  const withUser = accumulator.finish({ sessionId: 'host-only', lastAt: NOW });
  assert.equal(withUser.userEventCount, 1);
  assert.equal(withUser.eventCount, 1);
});

await test('archived root with no direct user intent is unavailable rather than semantic work', () => {
  const state = stateFixture('terminal');
  state.sessions[UNIT].parentSessionId = '';
  state.sessions[UNIT].userEventCount = 0;
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work.length, 0);
  assert.equal(plan.counts.unavailable, 1);
  assert.equal(plan.unavailable[0].reason, 'user-intent-unavailable');
  state.sessions[UNIT].userEventCount = 1;
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
});

await test('metadata-only session without retained events is unavailable', () => {
  const state = stateFixture('terminal');
  const reviewBeforeEmpty = reviewFixture(state);
  state.sessions[UNIT].eventCount = 0;
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work.length, 0);
  assert.equal(plan.unavailable[0].reason, 'no-retained-events');
  state.sessions[UNIT].recordCount = 0;
  assert.equal(buildConversationAbsorptionPlan(state).unavailable[0].reason, 'no-retained-events');
  assert.throws(() => bind(reviewBeforeEmpty, state), /source snapshot changed or is unavailable/);
});

await test('unarchived Codex completion writes provisional history without closing formal reflection', () => {
  const state = stateFixture('terminal');
  state.sessions[UNIT].completion = {
    state: 'terminal', reason: 'explicit-terminal-marker', finality: 'provisional', observedAt: NOW,
  };
  state.conversationLedger[UNIT] = observeRetrospectiveConversation(state.conversationLedger[UNIT], {
    unitRef: UNIT, session: state.sessions[UNIT], contentFingerprint: FP,
    pipelineSchemaVersion: 14, observedAt: NOW,
  });
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work[0].reviewDisposition, 'provisional');
  assert.equal(plan.counts.provisionalPending, 1);
  const targeted = buildConversationAbsorptionPlan(state, {
    revisit: state.conversationLedger[UNIT].conversationRef,
    reason: 'Recheck the provisional conclusion without promoting it.',
  });
  assert.equal(targeted.work[0].reviewDisposition, 'provisional');
  const bound = bind(reviewFixture(state), state);
  assert.equal(bound.progressKind, 'provisional');
  assert.equal(bound.state.conversationLedger[UNIT].reflectionHistory, undefined);
  assert.equal(bound.state.conversationLedger[UNIT].provisionalReflectionHistory.length, 1);
  assert.equal(retrospectiveReflectionProgress(bound.state).counts.provisional, 1);
  const archived = clone(bound.state);
  archived.sessions[UNIT].completion = {
    state: 'terminal', reason: 'archived-store', finality: 'archive-confirmed', observedAt: NOW,
  };
  archived.conversationLedger[UNIT] = observeRetrospectiveConversation(archived.conversationLedger[UNIT], {
    unitRef: UNIT, session: archived.sessions[UNIT], contentFingerprint: FP,
    pipelineSchemaVersion: 14, observedAt: NOW,
  });
  const archivedPlan = buildConversationAbsorptionPlan(archived);
  assert.equal(archivedPlan.work[0].reviewDisposition, 'formal');
  assert.equal(archivedPlan.work[0].previousReviewId, '');
});

await test('semantic catch-up prioritizes changed then partial before new work with resumable cursors', () => {
  const state = stateFixture('terminal');
  const add = (unitRef, conversationRef, fingerprint, history = []) => {
    state.sessions[unitRef] = { ...clone(state.sessions[UNIT]), sessionId: `session-${unitRef}` };
    state.units[unitRef] = { ...clone(state.units[UNIT]), fingerprint };
    state.conversationLedger[unitRef] = {
      ...clone(state.conversationLedger[UNIT]), unitRef, conversationRef,
      lastContentFingerprint: fingerprint, reflectionHistory: history,
    };
  };
  const checkpoint = (unitRef, conversationRef, fingerprint, status) => ({
    reviewId: `review-${unitRef}`, reviewedAt: NOW, sourceFingerprint: fingerprint,
    sourceRecordCount: 6, status,
    checkpoint: { schemaVersion: 1, reviewId: `review-${unitRef}`,
      sourceSnapshot: { unitRef, conversationRef, fingerprint, pipelineSchemaVersion: 14, recordCount: 6 },
      previousReviewId: '', throughEventRef: 'event-last', coverage: status,
      reviewedTurns: status === 'complete' ? 2 : 1, totalTurns: 2, reviewedAt: NOW },
  });
  const oldFingerprint = `sha256:${'b'.repeat(64)}`;
  const changedFingerprint = `sha256:${'c'.repeat(64)}`;
  add('unit-changed', 'conversation-z-changed', changedFingerprint,
    [checkpoint('unit-changed', 'conversation-z-changed', oldFingerprint, 'complete')]);
  add('unit-partial', 'conversation-y-partial', FP,
    [checkpoint('unit-partial', 'conversation-y-partial', FP, 'partial')]);
  add('unit-new', 'conversation-a-new', FP);
  const first = buildConversationAbsorptionPlan(state, { limit: 2 });
  assert.deepEqual(first.work.map((item) => item.reason), ['source-snapshot-changed', 'incomplete-review']);
  assert.match(first.nextAfter, /^review-plan-1-/);
  const second = buildConversationAbsorptionPlan(state, { limit: 2, after: first.nextAfter });
  assert(second.work.every((item) => item.reason === 'not-semantically-reviewed'));
  assert(!second.work.some((item) => first.work.some((prior) => prior.sourceSnapshot.unitRef === item.sourceSnapshot.unitRef)));
});

await test('saturated deterministic passes are not semantic completion', () => {
  const state = stateFixture('terminal');
  let entry = state.conversationLedger[UNIT];
  entry = recordRetrospectiveReviewPass(entry, { perspectiveId: 'first', reviewedAt: NOW, novelty: 'no-new-gap' });
  entry = recordRetrospectiveReviewPass(entry, { perspectiveId: 'second', reviewedAt: '2026-09-16T00:00:00Z', novelty: 'no-new-gap' });
  assert.equal(entry.state, 'saturated');
  state.conversationLedger[UNIT] = entry;
  const result = bind(reviewFixture(state), state);
  assert.deepEqual(result.state.conversationLedger[UNIT].epochs, entry.epochs);
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
  assert.equal(buildConversationAbsorptionPlan(result.state).work.length, 0);
});

await test('complete current snapshot is skipped; generation time does not change identity', () => {
  const state = stateFixture();
  const raw = reviewFixture(state);
  const bound = bind(raw, state);
  const replay = clone(raw);
  replay.generatedAt = '2026-10-06T00:00:00Z';
  assert.equal(bind(replay, bound.state).checkpointCurrent, true);
  assert.equal(buildConversationAbsorptionPlan(bound.state).skipped.length, 1);
});

await test('append changes snapshot and retains explicit prior context pointer', () => {
  const original = stateFixture();
  const completed = bind(reviewFixture(original), original);
  const state = clone(completed.state);
  state.units[UNIT].fingerprint = `sha256:${'b'.repeat(64)}`;
  state.sessions[UNIT].recordCount += 2;
  state.conversationLedger[UNIT] = observeRetrospectiveConversation(state.conversationLedger[UNIT], {
    unitRef: UNIT, session: state.sessions[UNIT], contentFingerprint: state.units[UNIT].fingerprint,
    pipelineSchemaVersion: 14, observedAt: '2026-09-07T00:00:00Z',
  });
  const work = buildConversationAbsorptionPlan(state).work[0];
  assert.equal(work.reason, 'source-snapshot-changed');
  assert.equal(work.previousReviewId, completed.review.reviewId);
  assert.equal(work.resume.throughEventRef, 'event-correction');
  assert.equal(work.resume.reviewFile, `${completed.review.reviewId}.json`);
  assert.equal(bind(reviewFixture(state), state).state.conversationLedger[UNIT].reflectionHistory.at(-1).checkpoint.sourceSnapshot.recordCount, 8);
});

await test('partial remains pending; completing it needs the latest progress identity', () => {
  const initial = stateFixture();
  const partial = bind(reviewFixture(initial, { partial: true }), initial);
  const plan = buildConversationAbsorptionPlan(partial.state);
  assert.equal(plan.work[0].reason, 'incomplete-review');
  const next = reviewFixture(partial.state);
  next.coverage.totalTurns = 3;
  next.coverage.reviewedTurns = 3;
  next.metrics.taskTurns = 3;
  assert.equal(buildConversationAbsorptionPlan(bind(next, partial.state).state).work.length, 0);
  next.absorption.previousReviewId = '';
  assert.throws(() => bind(next, partial.state), /progress changed/);
});

for (const field of ['fingerprint', 'pipelineSchemaVersion', 'recordCount']) {
  await test(`stale ${field} cannot advance coverage`, () => {
    const state = stateFixture();
    const raw = reviewFixture(state);
    raw.absorption.sourceSnapshot[field] = field === 'fingerprint' ? `sha256:${'b'.repeat(64)}` : 999;
    assert.throws(() => bind(raw, state), /snapshot changed/);
    assert(!state.conversationLedger[UNIT].reflectionHistory?.length);
  });
}

await test('absent source retains history and is unavailable rather than work', () => {
  const initial = stateFixture();
  const state = bind(reviewFixture(initial), initial).state;
  state.conversationLedger[UNIT].sourcePresent = false;
  delete state.units[UNIT];
  delete state.sessions[UNIT];
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.counts.unavailable, 1);
  assert.equal(plan.work.length, 0);
  assert(state.conversationLedger[UNIT].reflectionHistory?.length);
});

await test('active/archive aliases use native canonical identity and cannot double review', () => {
  const state = stateFixture();
  const archive = clone(state.conversationLedger[UNIT]);
  archive.unitRef = 'unit-archive';
  archive.completion.state = 'terminal';
  archive.lastScannedAt = '2026-09-05T00:00:00.000Z';
  state.conversationLedger['unit-archive'] = archive;
  state.units['unit-archive'] = clone(state.units[UNIT]);
  state.sessions['unit-archive'] = clone(state.sessions[UNIT]);
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 1);
  const raw = reviewFixture(state);
  raw.absorption.sourceSnapshot.unitRef = 'unit-archive';
  assert.throws(() => bind(raw, state), /canonical conversation/);
});

for (const bad of ['conversation', 'project', 'deterministic', 'cursor', 'user-evidence', 'unknown-event', 'unknown-goal', 'extra-field']) {
  await test(`reject invalid semantic binding: ${bad}`, () => {
    const state = stateFixture();
    const raw = reviewFixture(state);
    if (bad === 'conversation') raw.source.conversationRef = 'conversation-other';
    if (bad === 'project') raw.source.projectRef = 'project-other';
    if (bad === 'deterministic') raw.analysisMode = 'deterministic-local';
    if (bad === 'cursor') raw.absorption.throughEventRef = 'event-request';
    if (bad === 'user-evidence') raw.absorption.intentAssessments[0].evidenceRefs = ['event-advice'];
    if (bad === 'unknown-event') raw.absorption.intentAssessments[0].evidenceRefs = ['event-missing'];
    if (bad === 'unknown-goal') raw.absorption.intentAssessments[0].goalRevisionId = 'goal-missing';
    if (bad === 'extra-field') raw.absorption.sourceSnapshot.rawText = 'must-not-enter-state';
    assert.throws(() => bind(raw, state), /invalid conversation absorption/);
  });
}

await test('complete reviews assess all goal revisions and never infer user intent from assistant text alone', () => {
  const state = stateFixture();
  const raw = reviewFixture(state);
  raw.goalRevisions.push({ ...raw.goalRevisions[0], sequence: 2, revisionId: 'goal-two', supersedes: 'goal-one' });
  assert.throws(() => bind(raw, state), /every goal revision/);
});

await test('archived child task may assess delegated intent without inventing a direct user turn', () => {
  const state = stateFixture();
  const raw = reviewFixture(state);
  raw.coverage.userInterventionCount = 0;
  raw.coverage.mappedUserInterventionCount = 0;
  raw.metrics.userInterventions = 0;
  raw.steeringTimeline = [
    { sequence: 1, eventRef: 'event-request', kind: 'delegated-direction',
      summary: 'The parent assigns a bounded review.', effect: 'The child task has a source-bounded delegated scope.',
      mappedFindingIds: ['finding-intent'] },
    { sequence: 2, eventRef: 'event-advice', kind: 'outcome',
      summary: 'The child returns its review.', effect: 'The delegated task produces an observed result.',
      mappedFindingIds: ['finding-intent'] },
  ];
  raw.coverage.totalTurns = 2;
  raw.coverage.reviewedTurns = 2;
  raw.metrics.taskTurns = 2;
  raw.findings[0].evidenceRefs = ['event-request', 'event-advice'];
  raw.absorption.throughEventRef = 'event-advice';
  raw.absorption.intentAssessments[0].evidenceRefs = ['event-request', 'event-advice'];
  assert.throws(() => bind(raw, state), /source-bound delegated-task evidence/);
  state.sessions[UNIT].parentSessionId = 'fixture-parent-session';
  const bound = bind(raw, state);
  assert.equal(bound.progressKind, 'formal');
  assert.equal(bound.review.coverage.userInterventionCount, 0);
  assert.equal(bound.review.steeringTimeline[0].kind, 'delegated-direction');
  raw.absorption.intentAssessments[0].evidenceRefs = ['event-advice'];
  assert.throws(() => bind(raw, state), /source-bound delegated-task evidence/);
});

await test('targeted repeat requires reason and does not reopen unrelated conversations', () => {
  const state = stateFixture();
  const done = bind(reviewFixture(state), state);
  const ref = done.review.source.conversationRef;
  assert.throws(() => buildConversationAbsorptionPlan(done.state, { revisit: ref }), /both/);
  assert.throws(() => buildConversationAbsorptionPlan(done.state, { reason: 'new evidence' }), /both/);
  assert.throws(() => buildConversationAbsorptionPlan(done.state, { revisit: 'conversation-missing', reason: 'new evidence' }), /selected source scope/);
  const plan = buildConversationAbsorptionPlan(done.state, { revisit: ref, reason: 'A new counterexample challenges this conclusion.' });
  const raw = reviewFixture(state);
  raw.absorption.previousReviewId = done.review.reviewId;
  raw.findings[0].summary = 'A revised bounded finding.';
  assert.throws(() => bind(raw, done.state), /explicit targeted rereview/);
  raw.absorption.rereviewReason = plan.work[0].rereviewReason;
  assert.notEqual(bind(raw, done.state).review.reviewId, done.review.reviewId);
});

await test('same-snapshot partial progress cannot move backwards', () => {
  const state = stateFixture();
  const partial = bind(reviewFixture(state, { partial: true }), state);
  const raw = reviewFixture(partial.state, { partial: true });
  raw.coverage.reviewedTurns = 1;
  assert.throws(() => bind(raw, partial.state), /backwards/);
});

await test('actual command applies privately, replays without rewrite and leaves periodic state untouched', async () => {
  const state = stateFixture();
  await withFixture(async ({ paths, input, writeInput }) => {
    const raw = reviewFixture(state);
    await writeInput(raw);
    const before = await fs.readFile(paths.statePath, 'utf8');
    const preview = await runRetrospectiveConversationReview({ input }, paths);
    assert.equal(preview.applied, false);
    assert.equal(await fs.readFile(paths.statePath, 'utf8'), before);
    const applied = await runRetrospectiveConversationReview({ input, apply: true }, paths);
    assert.equal(applied.progressLinked, true);
    const after = await fs.readFile(paths.statePath, 'utf8');
    const afterStat = await fs.stat(paths.statePath);
    raw.generatedAt = '2026-09-07T00:00:00Z';
    await writeInput(raw);
    assert.equal((await runRetrospectiveConversationReview({ input, apply: true }, paths)).status, 'current');
    assert.equal(await fs.readFile(paths.statePath, 'utf8'), after);
    assert.equal((await fs.stat(paths.statePath)).mtimeMs, afterStat.mtimeMs);
    assert.equal((await runRetrospectiveConversationReview({ plan: true }, paths)).counts.unchanged, 1);
    assert.deepEqual(JSON.parse(after).conversationLedger[UNIT].epochs, state.conversationLedger[UNIT].epochs);
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(paths.dataRoot)).mode & 0o777, 0o700);
      assert.equal((await fs.stat(applied.jsonPath)).mode & 0o777, 0o600);
    }
  }, { state });
});

await test('legacy structured reviews remain compatible and do not pretend progress linkage', async () => {
  await withFixture(async ({ paths, input, writeInput }) => {
    const raw = reviewFixture(stateFixture(), { linked: false });
    await writeInput(raw);
    const output = await runRetrospectiveConversationReview({ input, apply: true }, paths);
    assert.equal(output.reviewId, buildConversationReviewRecord(raw).reviewId);
    assert.equal(output.progressLinked, false);
    await assert.rejects(fs.stat(paths.statePath), { code: 'ENOENT' });
    assert.equal((await runRetrospectiveConversationReview({ input, apply: true }, paths)).status, 'current');
  }, { state: null });
});

await test('privacy rejection cannot advance state or emit artifacts', async () => {
  const state = stateFixture();
  await withFixture(async ({ paths, input, writeInput }) => {
    const before = await fs.readFile(paths.statePath, 'utf8');
    const raw = reviewFixture(state);
    raw.absorption.intentAssessments[0].impact = `synthetic forbidden token: ${'sk-'}${'z'.repeat(32)}`;
    await writeInput(raw);
    await assert.rejects(runRetrospectiveConversationReview({ input, apply: true }, paths), /private artifact boundary/);
    assert.equal(await fs.readFile(paths.statePath, 'utf8'), before);
    await assert.rejects(fs.stat(paths.conversationReviewsDir), { code: 'ENOENT' });
  }, { state });
});

await test('foreign lock blocks apply without losing the lock or state', async () => {
  const state = stateFixture();
  await withFixture(async ({ paths, input, writeInput }) => {
    const lock = 'foreign-lock-fixture';
    await fs.writeFile(paths.lockPath, lock);
    await writeInput(reviewFixture(state));
    await assert.rejects(runRetrospectiveConversationReview({ input, apply: true }, paths), /holds lock/);
    assert.equal(await fs.readFile(paths.lockPath, 'utf8'), lock);
    assert(!(await readRetrospectiveState(paths)).conversationLedger[UNIT].reflectionHistory?.length);
  }, { state });
});

await test('real atomic state-write failure stays pending and existing artifacts recover on retry', async () => {
  const state = stateFixture();
  await withFixture(async ({ paths, input, writeInput }) => {
    await writeInput(reviewFixture(state));
    const before = await fs.readFile(paths.statePath, 'utf8');
    const originalRename = fs.rename;
    let injected = false;
    fs.rename = async (...args) => {
      if (!injected && args[1] === paths.statePath) {
        injected = true;
        throw Object.assign(new Error('injected state commit failure'), { code: 'EIO' });
      }
      return originalRename(...args);
    };
    try {
      await assert.rejects(runRetrospectiveConversationReview({ input, apply: true }, paths), /injected state commit/);
    } finally { fs.rename = originalRename; }
    assert.equal(injected, true);
    assert.equal(await fs.readFile(paths.statePath, 'utf8'), before);
    assert.equal((await fs.readdir(paths.conversationReviewsDir)).length, 2);
    await assert.rejects(fs.stat(paths.lockPath), { code: 'ENOENT' });
    assert.equal((await runRetrospectiveConversationReview({ plan: true }, paths)).work.length, 1);
    const recovered = await runRetrospectiveConversationReview({ input, apply: true }, paths);
    assert.equal(recovered.applied, true);
    assert.equal(recovered.actions[0].action, 'current');
    assert.equal(recovered.actions.at(-1).action, 'write');
    assert.equal((await runRetrospectiveConversationReview({ plan: true }, paths)).work.length, 0);
  }, { state });
});

await test('pruning derived artifacts does not erase completed source progress', async () => {
  const state = stateFixture();
  await withFixture(async ({ paths, input, writeInput }) => {
    await writeInput(reviewFixture(state));
    const result = await runRetrospectiveConversationReview({ input, apply: true }, paths);
    for (const file of [result.jsonPath, result.reportPath]) await fs.utimes(file, new Date(0), new Date(0));
    assert.equal((await pruneRetrospectiveDerived(paths, { retentionDays: 1 })).length, 2);
    assert.equal((await runRetrospectiveConversationReview({ plan: true }, paths)).counts.unchanged, 1);
  }, { state });
});

await test('damaged progress is not accepted as completed', () => {
  const state = stateFixture();
  const done = bind(reviewFixture(state), state).state;
  done.conversationLedger[UNIT].reflectionHistory.at(-1).checkpoint.sourceSnapshot.extra = 'untrusted';
  assert.equal(buildConversationAbsorptionPlan(done).counts.pending, 1);
  assert.equal(retrospectiveReflectionProgress(done).counts['invalid-progress'], 1);
  assert.equal(retrospectiveReflectionProgress(done).counts.complete, undefined);
});

await test('read-only plan refuses write/input combinations', async () => {
  await withFixture(async ({ paths }) => {
    await assert.rejects(runRetrospectiveConversationReview({ plan: true, apply: true }, paths), /read-only/);
    await assert.rejects(runRetrospectiveConversationReview({ plan: true, input: 'fixture.json' }, paths), /read-only/);
    await assert.rejects(fs.stat(paths.dataRoot), { code: 'ENOENT' });
  }, { state: null });
});

await test('unknown selected source is not reported as completed empty work', () => {
  assert.equal(buildConversationAbsorptionPlan(stateFixture(), { source: 'not-installed' }).status, 'no-indexed-conversations');
});

await test('malformed ledger cannot silently disappear from completion accounting', () => {
  const state = stateFixture();
  state.conversationLedger[UNIT].schemaVersion = 999;
  assert.throws(() => buildConversationAbsorptionPlan(state), /malformed conversation ledger/);
});

await test('same-source coverage total cannot shrink to manufacture completion', () => {
  const state = stateFixture();
  const partial = bind(reviewFixture(state, { partial: true }), state);
  assert.throws(() => bind(reviewFixture(partial.state), partial.state), /total turns cannot shrink/);
});

await test('source session/adapter mismatch cannot bind another transcript', () => {
  const state = stateFixture();
  const raw = reviewFixture(state);
  raw.source.adapter = 'other-adapter';
  assert.throws(() => bind(raw, state), /source identity/);
  state.sessions[UNIT].sourceId = 'other-provider';
  assert.equal(buildConversationAbsorptionPlan(state).counts.unavailable, 1);
});

await test('large plan reports exact totals while bounding context; default work resumes after apply', () => {
  const state = stateFixture();
  for (let index = 1; index <= 25; index += 1) {
    const id = `unit-${index}`;
    const session = { ...clone(state.sessions[UNIT]), sessionId: `session-${index}` };
    state.sessions[id] = session;
    state.units[id] = clone(state.units[UNIT]);
    state.conversationLedger[id] = observeRetrospectiveConversation(null, { unitRef: id, session, contentFingerprint: FP, pipelineSchemaVersion: 14, observedAt: NOW });
  }
  const plan = buildConversationAbsorptionPlan(state, { limit: 4 });
  assert.equal(plan.counts.pending, 26);
  assert.equal(plan.work.length, 4);
  assert.equal(plan.truncated.work, true);
  const next = buildConversationAbsorptionPlan(state, { limit: 4, after: plan.nextAfter });
  assert.equal(next.work.length, 4);
  assert.equal(next.counts.pending, 26);
  assert(!next.work.some((item) => plan.work.some((prior) => prior.sourceSnapshot.unitRef === item.sourceSnapshot.unitRef)));
  const all = [...plan.work];
  let page = plan;
  while (page.nextAfter) {
    page = buildConversationAbsorptionPlan(state, { limit: 4, after: page.nextAfter });
    all.push(...page.work);
  }
  assert.equal(new Set(all.map((item) => item.sourceSnapshot.unitRef)).size, 26);
  assert.equal(buildConversationAbsorptionPlan(state).work.length, 20);
  assert.throws(() => buildConversationAbsorptionPlan(state, { limit: 0 }), /limit/);
});

await test('known observed behavior needs action/outcome evidence, not only the request', () => {
  const state = stateFixture();
  const raw = reviewFixture(state);
  raw.absorption.intentAssessments[0].evidenceRefs = ['event-request'];
  assert.throws(() => bind(raw, state), /observed behavior/);
  raw.absorption.intentAssessments[0].observedMode = 'unknown';
  raw.absorption.intentAssessments[0].alignment = 'uncertain';
  assert.equal(bind(raw, state).review.absorption.intentAssessments[0].observedMode, 'unknown');
});

await test('absorption uses the existing history and status without fabricating adapter ranges', () => {
  const state = stateFixture();
  const bound = bind(reviewFixture(state), state);
  const entry = bound.state.conversationLedger[UNIT];
  assert.equal(entry.semanticReview, undefined);
  assert.equal(entry.reflectionHistory.length, 1);
  assert.deepEqual(entry.reflectionHistory[0].readRanges, []);
  assert.equal(entry.reflectionHistory[0].eventCount, null);
  assert.equal(retrospectiveReflectionProgress(bound.state).counts.complete, 1);
  bound.state.units[UNIT].pipelineSchemaVersion++;
  entry.lastPipelineSchemaVersion++;
  assert.equal(retrospectiveReflectionProgress(bound.state).counts.complete, 1);
  assert.equal(buildConversationAbsorptionPlan(bound.state).counts.unchanged, 1);
  const pi = clone(bound.state);
  pi.units[UNIT].sourceId = pi.sessions[UNIT].sourceId = pi.conversationLedger[UNIT].sourceId = 'pi-agent';
  assert.equal(retrospectiveReflectionProgress(pi).items[0].reason, 'source-representation-changed');
  assert.equal(buildConversationAbsorptionPlan(pi).work[0].reason, 'source-snapshot-changed');
  bound.state.units[UNIT].pipelineSchemaVersion++;
  entry.lastPipelineSchemaVersion++;
  assert.equal(retrospectiveReflectionProgress(bound.state).counts.changed, 1);
  assert.equal(buildConversationAbsorptionPlan(bound.state).work[0].reason, 'source-snapshot-changed');
});

await test('legacy processing progress resumes with preserved ranges and no invented event cursor', () => {
  const state = stateFixture();
  const old = { reviewId: 'review-legacy', reviewedAt: NOW, sourceFingerprint: FP,
    sourceRecordCount: 6, status: 'partial', coordinateSystem: 'adapter-event-v1',
    readRanges: [{ start: 1, end: 2 }], reflectedRanges: [{ start: 1, end: 1 }] };
  state.conversationLedger[UNIT].reflectionHistory = [old];
  const plan = buildConversationAbsorptionPlan(state);
  assert.equal(plan.work[0].previousReviewId, old.reviewId);
  assert.equal(plan.work[0].resume.throughEventRef, null);
  assert.deepEqual(plan.work[0].resume.readRanges, old.readRanges);
  const next = bind(reviewFixture(state), state).state;
  assert.equal(next.conversationLedger[UNIT].reflectionHistory.length, 2);
  assert.deepEqual(next.conversationLedger[UNIT].reflectionHistory[0], old);
  assert.equal(retrospectiveReflectionProgress(next).counts.complete, 1);
});

await test('checkpointed partial progress resumes with its persisted adapter ranges', () => {
  const state = stateFixture();
  state.candidates = [{ candidateId: 'candidate-existing' }];
  const raw = reviewFixture(state, { partial: true });
  raw.processing = {
    unitRef: UNIT, sourceFingerprint: FP, sourceRecordCount: 6,
    eventCount: 3, coordinateSystem: 'adapter-event-v1', evidenceScope: 'Synthetic ordered events',
    status: 'partial', readRanges: [{ start: 1, end: 3 }], reflectedRanges: [{ start: 1, end: 2 }],
    reason: 'The third event remains to be reflected.',
    experienceLinks: [{ findingId: 'finding-intent', candidateId: 'candidate-existing',
      implementationStatus: 'proposal-only', effectiveness: 'not-established' }],
  };
  const bound = bind(raw, state);
  const history = bound.state.conversationLedger[UNIT].reflectionHistory.at(-1);
  const resume = buildConversationAbsorptionPlan(bound.state).work[0].resume;
  assert.equal(resume.throughEventRef, 'event-correction');
  assert.deepEqual(resume.readRanges, history.readRanges);
  assert.deepEqual(resume.reflectedRanges, history.reflectedRanges);
  assert.equal(resume.coordinateSystem, 'adapter-event-v1');
});

await test('checkpoint-backed partial reviews resume exact adapter ranges including unread gaps', () => {
  for (const provisional of [false, true]) {
    const state = stateFixture();
    if (provisional) state.conversationLedger[UNIT].completion.finality = 'provisional';
    const raw = reviewFixture(state, { partial: true });
    state.candidates = [{ candidateId: 'candidate-existing' }];
    raw.processing = { unitRef: UNIT, sourceFingerprint: FP, sourceRecordCount: 6,
      eventCount: 3, coordinateSystem: 'adapter-event-v1', evidenceScope: 'synthetic ordered events with an unread gap',
      status: 'partial', readRanges: [{ start: 1, end: 1 }, { start: 3, end: 3 }],
      reflectedRanges: [{ start: 1, end: 1 }], reason: 'The middle event remains unread.',
      experienceLinks: [{ findingId: 'finding-intent', candidateId: 'candidate-existing',
        implementationStatus: 'proposal-only', effectiveness: 'not-established' }] };
    const bound = bind(raw, state);
    const before = JSON.stringify(bound.state);
    const resume = buildConversationAbsorptionPlan(bound.state).work[0].resume;
    assert.deepEqual(resume.readRanges, raw.processing.readRanges);
    assert.deepEqual(resume.reflectedRanges, raw.processing.reflectedRanges);
    assert.equal(resume.coordinateSystem, 'adapter-event-v1');
    assert.equal(resume.throughEventRef, raw.absorption.throughEventRef);
    assert.equal(JSON.stringify(bound.state), before);
  }
});

await test('legacy summary counts cannot certify adapter-event resume ranges', () => {
  for (const provisional of [false, true]) {
    const state = stateFixture();
    if (provisional) state.conversationLedger[UNIT].completion.finality = 'provisional';
    const bound = bind(reviewFixture(state, { partial: true }), state);
    const entry = bound.state.conversationLedger[UNIT];
    const history = provisional ? entry.provisionalReflectionHistory : entry.reflectionHistory;
    const latest = history.at(-1);
    Object.assign(latest, { coordinateSystem: 'adapter-event-v1', eventCount: 100,
      readRanges: [{ start: 1, end: 100 }], reflectedRanges: [{ start: 1, end: 100 }] });
    const before = JSON.stringify(bound.state);
    const item = buildConversationAbsorptionPlan(bound.state).work[0];
    const resume = item.resume;
    assert.equal(item.previousReviewId, latest.reviewId);
    assert.equal(resume.resumeReason, 'legacy-turn-count-does-not-match-adapter-event-count');
    assert.deepEqual(resume.readRanges, []);
    assert.deepEqual(resume.reflectedRanges, []);
    assert.equal(resume.throughEventRef, null);
    assert.equal(resume.totalTurns, 100);
    assert.equal(JSON.stringify(bound.state), before);
  }
});

await test('legacy semantic checkpoint migrates on append and remains byte-equivalent', () => {
  const initial = stateFixture();
  const partial = bind(reviewFixture(initial, { partial: true }), initial);
  const entry = partial.state.conversationLedger[UNIT];
  const old = clone(entry.reflectionHistory[0].checkpoint);
  entry.semanticReview = old;
  delete entry.reflectionHistory;
  const resumed = reviewFixture(partial.state);
  resumed.coverage.totalTurns = 3; resumed.coverage.reviewedTurns = 3; resumed.metrics.taskTurns = 3;
  const next = bind(resumed, partial.state).state.conversationLedger[UNIT];
  assert.deepEqual(next.semanticReview, old);
  assert.equal(next.reflectionHistory.length, 2);
  assert.equal(next.reflectionHistory[0].reviewId, old.reviewId);
});

await test('combined inputs append once and cannot evade existing candidate validation', async () => {
  const state = stateFixture();
  state.candidates = [{ candidateId: 'candidate-existing' }];
  const raw = reviewFixture(state);
  raw.processing = { unitRef: UNIT, sourceFingerprint: FP, sourceRecordCount: 6,
    eventCount: 2, coordinateSystem: 'adapter-event-v1', evidenceScope: 'synthetic adapter events',
    status: 'complete', readRanges: [{ start: 1, end: 2 }], reflectedRanges: [{ start: 1, end: 2 }],
    reason: 'First complete synthetic review.', experienceLinks: [{ findingId: 'finding-intent',
      candidateId: 'candidate-existing', implementationStatus: 'proposal-only', effectiveness: 'not-established' }] };
  await withFixture(async ({ paths, input, writeInput }) => {
    await writeInput(raw);
    await runRetrospectiveConversationReview({ input, apply: true }, paths);
    assert.equal((await readRetrospectiveState(paths)).conversationLedger[UNIT].reflectionHistory.length, 1);
    assert.equal((await runRetrospectiveConversationReview({ input, apply: true }, paths)).status, 'current');
  }, { state });
  const unknown = clone(raw); unknown.processing.experienceLinks[0].candidateId = 'unknown-candidate';
  assert.throws(() => bind(unknown, state), /reuse existing experience/);
  const mismatch = clone(raw); mismatch.processing.unitRef = 'another-unit';
  assert.throws(() => bind(mismatch, state), /same source snapshot/);
});

await test('canonical replica turnover does not repeat an unchanged completed conversation', () => {
  const initial = stateFixture();
  const state = bind(reviewFixture(initial), initial).state;
  const original = state.conversationLedger[UNIT];
  state.conversationLedger['unit-archive'] = { ...clone(original), unitRef: 'unit-archive',
    sourcePresent: true, lastScannedAt: '2026-09-08T00:00:00Z', reflectionHistory: [] };
  original.sourcePresent = false;
  state.units['unit-archive'] = clone(state.units[UNIT]);
  state.sessions['unit-archive'] = clone(state.sessions[UNIT]);
  assert.equal(buildConversationAbsorptionPlan(state).counts.unchanged, 1);
  const progress = retrospectiveReflectionProgress(state);
  assert.equal(progress.counts.complete, 1);
  assert.equal(progress.items[0].unitRef, 'unit-archive');
  assert.equal(state.conversationLedger[UNIT].reflectionHistory.length, 1);
});

await test('append order survives an older review timestamp without losing newer coverage', () => {
  const initial = stateFixture();
  const partial = bind(reviewFixture(initial, { partial: true }), initial).state;
  const next = reviewFixture(partial);
  next.generatedAt = '2026-09-05T00:00:00Z';
  next.coverage.totalTurns = 3; next.coverage.reviewedTurns = 3; next.metrics.taskTurns = 3;
  const complete = bind(next, partial).state;
  assert.equal(complete.conversationLedger[UNIT].reflectionHistory.length, 2);
  assert.equal(retrospectiveReflectionProgress(complete).counts.complete, 1);
  assert.equal(buildConversationAbsorptionPlan(complete).counts.unchanged, 1);
});
