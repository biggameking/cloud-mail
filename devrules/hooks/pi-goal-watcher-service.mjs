import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const ADAPTER = 'devrules/super-watcher/pi-goal';
const ACTIVE_RUN = new Set(['running', 'cancelling']);
const HASH = /^sha256:[a-f0-9]{64}$/u;
function hash(value) {
  const canonical = (v) => Array.isArray(v) ? v.map(canonical)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}
function nonempty(value, name) {
  if (typeof value !== 'string' || !value || /[\r\n\0]/u.test(value)) throw new Error(`invalid ${name}`);
  return value;
}
function pathsWithin(values) {
  if (!Array.isArray(values) || !values.length || values.length > 64) throw new Error('explicit allowed paths are required');
  const result = values.map((value) => {
    const p = nonempty(value, 'allowed path');
    if (p.includes('\\') || p.startsWith('/') || /^[A-Za-z]:/u.test(p)
      || p.split('/').some((s) => !s || s === '.' || s === '..' || s === '.git')) throw new Error('allowed paths must be non-root repository-relative paths');
    return p;
  });
  if (new Set(result).size !== result.length) throw new Error('duplicate allowed path');
  return result;
}
function bindingOf(state, root) {
  if (state.corrupt || !state.goal || !state.strict || !state.goal.acceptanceCriteria?.length) throw new Error('a current strict Goal is required');
  nonempty(state.goal.id, 'Goal id'); nonempty(state.sessionId, 'session id');
  const nativeIds = state.goal.acceptanceCriteria.map(({ id }) => id);
  if (new Set(nativeIds).size !== nativeIds.length || nativeIds.some((id) => !state.strict.contractsByCriterion?.[id])) throw new Error('strict Goal contract is incomplete');
  const identity = {
    root, id: state.goal.id, sessionId: state.sessionId, sessionGeneration: state.sessionGeneration,
    branchEpoch: state.branchEpoch, objective: state.goal.objective,
    acceptanceUpdatedAt: state.goal.acceptanceUpdatedAt, contractRegisteredAt: state.strict.contractRegisteredAt,
    criteria: state.goal.acceptanceCriteria,
    // Candidate/revision bindings legitimately change on promotion. The native
    // gate still validates them; policy/requirements remain fixed for this link.
    claims: nativeIds.map((id) => {
      const c = state.strict.contractsByCriterion[id];
      return { id, statement: c.statement, criticality: c.criticality, requiredModalities: c.requiredModalities,
        dependencies: c.dependencies, freshness: c.freshness, project: c.bindings.project, environment: c.bindings.environment,
        externalState: c.bindings.externalState };
    }),
  };
  return { goalRef: `pi-goal:${hash(identity).slice(7)}`, root, goalId: state.goal.id,
    objective: state.goal.objective, criteria: state.goal.acceptanceCriteria.map(({ text }) => text), nativeIds };
}

// These native operations are supplied by registerGoalExtension from its own
// controller/kernel imports, never from model options, command flags or JSON.
export function createPiGoalWatcherService({ controller, getBridge, native, now = () => Date.now() }) {
  let active = null;
  const attempts = new Map();
  const seconds = () => Math.trunc(now() / 1000);
  const current = (ctx, ref, root) => {
    const state = controller.getState();
    if (ctx?.sessionManager?.getSessionId?.() !== state.sessionId) throw new Error('Watcher is linked to another Goal session');
    const binding = bindingOf(state, root);
    if (ref && ref !== binding.goalRef) throw new Error('linked Goal contract or session changed');
    return { state, binding };
  };
  const readyState = (state, allowPaused = false) => {
    if (!(allowPaused ? ['active', 'paused'] : ['active']).includes(state.goal.status) || state.waiting) throw new Error(`linked Goal is not runnable: ${state.goal.status}`);
    // The current Pi bridge offers a file observer, not a test/build oracle.
    // Reject unsupported claims before any write instead of weakening modalities.
    if (state.strict.acceptanceProfile?.kind !== 'generic'
      || Object.values(state.strict.contractsByCriterion).some((c) => c.requiredModalities.some((m) => m !== 'static-analysis'))) {
      throw new Error('pi-goal adapter currently supports strict static-analysis claims only; use the native domain evidence adapter for other modalities');
    }
  };
  async function rootFor(ctx) {
    if (typeof ctx?.cwd !== 'string' || !path.isAbsolute(ctx.cwd)) throw new Error('Goal workspace must be absolute');
    return fs.realpath(ctx.cwd);
  }
  async function describe(ctx) {
    const root = await rootFor(ctx);
    const { state, binding } = current(ctx, null, root);
    readyState(state, true);
    return { ...binding, adapterId: 'pi-goal', support: 'strict-static-analysis' };
  }
  async function readProof(ctx, ref, { signal, allowPaused = false } = {}) {
    signal?.throwIfAborted();
    const root = await rootFor(ctx);
    current(ctx, ref, root);
    // The existing workspace owner both observes and invalidates stale native
    // receipts. Its ready flag is required, not inferred from a command exit.
    const observation = await controller.primeWorkspace(ctx);
    signal?.throwIfAborted();
    const { state, binding } = current(ctx, ref, root);
    readyState(state, allowPaused);
    if (state.goal.status === 'paused' && (observation?.changed || !observation?.restored)) throw new Error('paused Goal workspace is changed or unverified; native revalidation required');
    if (!observation?.ready || observation.observation?.mode !== 'git'
      || !/^[a-f0-9]{64}$/u.test(observation.observation.fingerprint || '')) throw new Error('current Git workspace evidence is unavailable');
    const at = Math.max(seconds(), state.goal.updatedAt);
    const gate = native.evaluateGoalCompletion(state, { at });
    if (gate.ok !== true || state.strict.pendingCandidate) return { ok: false, binding, reason: gate.reason, gate };
    const receipts = new Map();
    let validityMs = 30_000;
    for (const id of binding.nativeIds) {
      const detail = gate.details?.[id];
      const verdict = state.strict.verdictsByCriterion[id];
      if (!detail || detail.issues?.length || !detail.citedReceiptIds?.length || !verdict?.evaluator) throw new Error('native gate has no independent criterion evidence');
      for (const receiptId of detail.citedReceiptIds) {
        const receipt = state.strict.receiptsById[receiptId];
        if (!receipt || !HASH.test(receipt.artifact?.digest || '')) throw new Error('native proof artifact is unavailable');
        receipts.set(receiptId, { ref: `goal-proof:${state.goal.id}:${receiptId}`, digest: receipt.artifact.digest });
        const freshness = state.strict.contractsByCriterion[id].freshness;
        if (freshness.mode === 'mutable-readback') validityMs = Math.min(validityMs, (freshness.maxAgeSeconds - Math.max(0, at - receipt.observedAt)) * 1000);
      }
    }
    if (validityMs <= 0) throw new Error('native evidence needs fresh readback before Watcher acceptance');
    return { ok: true, binding, evidence: [...receipts.values()],
      verifierId: state.strict.gateActor.actorId, verifierContextId: state.strict.gateActor.contextId,
      subjectRevision: `sha256:${observation.observation.fingerprint}`,
      observedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + validityMs).toISOString(),
      managedRun: structuredClone(state.managedRun || null), nativeStateDigest: hash(state) };
  }
  async function execute(ctx, { goalRef, allowedPaths, attemptId, signal, beforeEffect }) {
    if (active) throw new Error('another Watcher execution owns this Goal service');
    const root = await rootFor(ctx);
    const scopes = pathsWithin(allowedPaths);
    const { state: initial } = current(ctx, goalRef, root);
    readyState(initial, true);
    if (initial.strict.pendingCandidate || ACTIVE_RUN.has(initial.managedRun?.status)) throw new Error('an existing Goal candidate or managed run requires reconciliation');
    if (ctx.isIdle?.() !== true || ctx.hasPendingMessages?.() !== false) throw new Error('finish the current host turn before starting Watcher');
    if (typeof beforeEffect !== 'function') throw new Error('Watcher execution requires its live claim guard');
    nonempty(attemptId, 'attempt identity');
    const abort = new AbortController();
    const combined = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
    const runId = `watcher-${hash({ goalRef, attemptId }).slice(7)}`;
    const record = { runId, goalRef, root, abort, settled: false, outcome: 'unknown' };
    if (active) throw new Error('another Watcher execution acquired this Goal service');
    active = record;
    attempts.set(attemptId, record);
    // Bounded bookkeeping; never evict a live record to claim quiescence.
    if (attempts.size > 128) for (const [key, value] of attempts) { if (value.settled) { attempts.delete(key); break; } }
    const generation = initial.sessionGeneration;
    const emit = (factory, args) => controller.persist(factory(controller.getState(), { ...args, at: seconds() }), ctx);
    let started = false;
    try {
      combined.throwIfAborted(); await beforeEffect(); current(ctx, goalRef, root);
      if (controller.getState().goal.status === 'paused') emit(native.createGoalStatusEvent, { status: 'active', source: 'user', reason: 'Explicit Watcher run resumes this exact linked Goal without queuing another continuation.' });
      if (!controller.getState().managedRunEnabled) emit(native.createManagedRunPolicyEvent, { enabled: true, source: 'user' });
      emit(native.createManagedRunStartedEvent, { runId, adapterId: ADAPTER, sessionGeneration: generation });
      started = true;
      let previousPassed = new Set();
      const maximum = initial.goal.acceptanceCriteria.length + 1;
      for (let round = 0; round < maximum; round++) {
        const proof = await readProof(ctx, goalRef, { signal: combined });
        if (proof.ok) {
          emit(native.createManagedRunStateEvent, { runId, sessionGeneration: generation, status: 'succeeded', summary: 'Current native strict Goal proof accepted; no domain evidence was weakened.' });
          record.outcome = 'applied';
          return { status: 'completed', evidenceCandidate: `goal:${initial.goal.id}` };
        }
        combined.throwIfAborted();
        const state = controller.getState();
        const passed = new Set(initial.goal.acceptanceCriteria.filter(({ id }) => proof.gate.details?.[id]?.issues?.length === 0).map(({ id }) => id));
        if (round > 0 && ![...passed].some((id) => !previousPassed.has(id))) throw new Error('native Goal round produced no new accepted criterion; preserve its checkpoint instead of blind replay');
        previousPassed = passed;
        const assertClaim = async () => {
          combined.throwIfAborted();
          if (await rootFor(ctx) !== root) throw new Error('linked Goal workspace changed');
          const snapshot = current(ctx, goalRef, root).state;
          if (snapshot.managedRun?.id !== runId || snapshot.managedRun.status !== 'running') throw new Error('managed Goal ownership was withdrawn');
          await beforeEffect();
        };
        await assertClaim();
        await getBridge().runRound({ task_id: initial.goal.id, allowed_paths: scopes,
          round_id: `watcher-${state.strict.nextRoundSequence}-${crypto.randomUUID()}` }, ctx,
        { signal: combined, beforeEffect: assertClaim, managedRunId: runId });
      }
      throw new Error('native Goal phase did not reach its complete criteria within the bounded round sequence');
    } finally {
      // runRound drains its tracked native operations before returning. If a
      // callback ignores cancellation this finally is not reached: no false
      // quiescence is reported and no replacement executor is admitted.
      record.settled = true;
      if (active === record) active = null;
      const state = controller.getState();
      if (started && state.goal?.id === initial.goal.id && state.sessionGeneration === generation
        && state.sessionId === initial.sessionId && state.branchEpoch === initial.branchEpoch
        && state.managedRun?.id === runId && ACTIVE_RUN.has(state.managedRun.status)) {
        emit(native.createManagedRunCancelledEvent, { runId, sessionGeneration: generation, source: 'runtime',
          reason: 'Watcher stopped at an unaccepted native Goal boundary; inspect native proof before continuing.' });
      }
      const finalState = controller.getState();
      if (combined.aborted && record.outcome !== 'applied' && finalState.goal?.status === 'active'
        && finalState.sessionId === initial.sessionId && bindingOf(finalState, root).goalRef === goalRef) {
        emit(native.createGoalStatusEvent, { status: 'paused', source: 'runtime', reason: 'Watcher execution was interrupted; honor the interruption before any automatic continuation.' });
      }
      // The exact Watcher attempt remains uncertain until reconciled. A failed
      // check does not withdraw the Goal or block independent requirements.
      // This service does not schedule or replay that uncertain attempt.
    }
  }
  async function reconcile(ctx, goalRef, attemptId, options = {}) {
    const known = attempts.get(attemptId);
    if (known && !known.settled) return { outcome: 'unknown' };
    const proof = await readProof(ctx, goalRef, { ...options, allowPaused: true });
    if (!proof.ok) return { outcome: 'unknown' };
    const runId = `watcher-${hash({ goalRef, attemptId }).slice(7)}`;
    // A durable success written by this exact native owner is only eligible
    // after the native gate and workspace have been re-observed. A random
    // cancelled run, missing record or new session never proves termination.
    if (proof.managedRun?.id !== runId || proof.managedRun.adapterId !== ADAPTER
      || proof.managedRun.status !== 'succeeded' || active) return { outcome: 'unknown' };
    return { outcome: 'applied', quiesced: true, observedAt: proof.observedAt,
      verifierContextId: proof.verifierContextId, evidence: { ref: `goal-managed-run:${runId}`, digest: proof.nativeStateDigest } };
  }
  async function verifyRecovery(ctx, subject, { signal } = {}) {
    // A deliberately narrow native recovery path: one exact-session static Goal.
    // It cannot invent lost ledger entries or attest to another host's workers.
    if (subject?.schemaVersion !== 1 || !HASH.test(subject.subjectDigest || '')
      || !Array.isArray(subject.missions) || subject.missions.length !== 1) {
      throw new Error('pi-goal recovery requires exactly one complete native mission');
    }
    const mission = subject.missions[0];
    const root = await rootFor(ctx);
    const stateAtStart = current(ctx, mission.goalRef, root).state;
    readyState(stateAtStart, true);
    const matches = () => {
      const { state, binding } = current(ctx, mission.goalRef, root);
      if (state.goal.status !== 'paused' || state.strict.pendingCandidate || state.waiting
        || ACTIVE_RUN.has(state.managedRun?.status) || ctx.isIdle?.() !== true
        || ctx.hasPendingMessages?.() !== false || mission.objective !== binding.objective
        || JSON.stringify(mission.criteria) !== JSON.stringify(binding.criteria)) {
        throw new Error('native recovery needs an idle, paused, exact linked Goal');
      }
      return state;
    };
    matches();
    if (active || [...attempts.values()].some((attempt) => !attempt.settled)) throw new Error('native callbacks are still draining');
    const abort = new AbortController();
    const combined = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal;
    const record = { abort, root, goalRef: mission.goalRef, settled: false, outcome: 'unknown' };
    active = record;
    let pendingReadbacks = 0;
    let releaseRequested = false;
    const releaseWhenDrained = () => {
      if (releaseRequested && pendingReadbacks === 0) {
        record.settled = true;
        if (active === record) active = null;
      }
    };
    const release = () => { releaseRequested = true; releaseWhenDrained(); };
    const observe = async (readSignal) => {
      pendingReadbacks++;
      try { return await readProof(ctx, mission.goalRef, { signal: readSignal, allowPaused: true }); }
      finally { pendingReadbacks--; releaseWhenDrained(); }
    };
    try {
      combined.throwIfAborted();
      const proof = await observe(combined);
      if (!proof.ok) throw new Error('current native evidence does not satisfy the recovered contract');
      const checked = matches();
      const contextAtStart = ctx.cwd;
      const nativeDigest = hash(checked);
      const items = mission.workItems.map((item) => {
        const attemptId = item.lastAttempt?.executionContextId || item.lastAttempt?.contextId || null;
        if (!attemptId) {
          if (item.attempts !== 0 || item.status !== 'queued') throw new Error('recovery attempt lineage is missing');
          return { id: item.id, attemptContext: null, outcome: 'not-started' };
        }
        const runId = `watcher-${hash({ goalRef: mission.goalRef, attemptId }).slice(7)}`;
        if (proof.managedRun?.id !== runId || proof.managedRun.adapterId !== ADAPTER
          || proof.managedRun.status !== 'succeeded' || attempts.get(attemptId)?.settled === false) {
          throw new Error('recovered attempt lacks its exact native success and quiescence');
        }
        return { id: item.id, attemptContext: attemptId, outcome: 'applied' };
      });
      const assertOwned = () => {
        combined.throwIfAborted();
        if (releaseRequested || active !== record || ctx.cwd !== contextAtStart || hash(matches()) !== nativeDigest) {
          throw new Error('native recovery state changed before commit');
        }
      };
      const assertCurrent = async ({ signal: commitSignal } = {}) => {
        const readSignal = commitSignal ? AbortSignal.any([combined, commitSignal]) : combined;
        readSignal.throwIfAborted(); assertOwned();
        // Memory/lease identity is not an external readback. Re-observe the
        // workspace through the existing native owner immediately before commit.
        const latest = await observe(readSignal);
        readSignal.throwIfAborted(); assertOwned();
        if (!latest.ok || latest.subjectRevision !== proof.subjectRevision
          || latest.nativeStateDigest !== nativeDigest) throw new Error('native recovery readback changed before commit');
        return true;
      };
      assertOwned();
      return { assertCurrent, release, proof: {
        schemaVersion: 1, decision: 'pass', subjectDigest: subject.subjectDigest,
        verifierId: proof.verifierId, verifierContextId: proof.verifierContextId,
        observedAt: proof.observedAt, expiresAt: proof.expiresAt,
        evidence: [...proof.evidence, { ref: `goal-recovery:${mission.goalRef}`, digest: nativeDigest }],
        missions: [{ id: mission.id, goalRef: mission.goalRef, contractDigest: mission.contractDigest, quiesced: true, items }],
      } };
    } catch (error) { release(); throw error; }
    // The caller holds this native exclusion until its storage commit settles.
    // Cancellation invalidates the guard but never claims to stop a remote worker.
  }
  const cancel = () => active?.abort.abort(new Error('Goal host session or user intent changed'));
  return Object.freeze({ describe, readProof, execute, reconcile, verifyRecovery, cancel });
}
