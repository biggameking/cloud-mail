import crypto from 'node:crypto';
import { nativeEventFixture } from './watcher-native-event-test-support.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPiGoalWatcherService } from '../hooks/pi-goal-watcher-service.mjs';
import { evaluateGoalCompletion } from './devrules-lib/goal/evidence-gate.mjs';
import * as managed from './devrules-lib/goal/managed-run.mjs';
import { normalizeStrictClaimContract, normalizeStrictReceipt, normalizeStrictVerdict, STRICT_GATE_ACTOR_ID } from './devrules-lib/goal/strict-claims.mjs';

// The model/session transport is a fixture. The evidence gate, managed-run
// constructors/reducer and observation/claim validators are actual repo owners.
// Strict-profile registration and status events also come from native constructors.
export async function goalFixture(t, { count = 1, status = 'active' } = {}) {
  const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'watcher-native-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const nativeEvents = await nativeEventFixture(temp);
  const root = path.join(temp, 'repo'); await fs.mkdir(root);
  const filename = path.join(root, 'source.txt'); await fs.writeFile(filename, 'pending');
  let now = Date.now(); let sessionId = 'native-session';
  let prior = crypto.createHash('sha256').update('pending').digest('hex');
  let observationOverride = null; let calls = 0; let onRound = null;
  const criteria = Array.from({ length: count }, (_, i) => ({ id: `criterion-${i + 1}`, text: `Source contains implementation ${i + 1}` }));
  const at = Math.trunc(now / 1000);
  const state = { schemaVersion: 1, corrupt: false, sessionId, sessionGeneration: 2, branchEpoch: 3,
    goal: { id: 'native-goal', objective: 'Implement the declared source requirements', status: 'active', updatedAt: at,
      tokenBudget: null, tokensUsed: 0, timeUsedSeconds: 0, createdAt: at,
      acceptanceUpdatedAt: at, acceptanceCriteria: criteria }, waiting: null,
    managedRunEnabled: false, managedRun: null, continuation: { stale: true },
    strict: { acceptanceProfile: null, contractsByCriterion: {}, receiptsById: {}, verdictsByCriterion: {},
      invalidatedAtByCriterion: {}, contractRegisteredAt: at, pendingCandidate: null, rounds: [], nextRoundSequence: 1,
      gateActor: { role: 'gate', actorId: STRICT_GATE_ACTOR_ID, contextId: 'native-gate-context' } } };
  for (const { id, text } of criteria) state.strict.contractsByCriterion[id] = structuredClone(normalizeStrictClaimContract({ criterionId: id, statement: text,
    criticality: 'required', requiredModalities: ['static-analysis'], dependencies: [{ kind: 'path', value: 'source.txt', match: 'exact' }],
    bindings: { project: root, revision: 'revision-one', candidate: 'candidate-one', environment: 'fixture', externalState: '' },
    freshness: { mode: 'revision-bound', maxAgeSeconds: null } }));
  const registered = nativeEvents.createStrictClaimsRegisteredEvent(state, {
    claims: Object.values(state.strict.contractsByCriterion), gateActor: state.strict.gateActor, at,
  });
  state.strict.acceptanceProfile = { kind: registered.acceptanceProfile.kind, uiMatrix: null };
  state.strict.contractsByCriterion = Object.fromEntries(registered.claims.map((claim) => [claim.criterionId, structuredClone(claim)]));
  state.strict.contractRegisteredAt = state.goal.acceptanceUpdatedAt = state.goal.updatedAt = registered.at;
  state.goal.status = status;
  async function observeAccepted(index = null) {
    // A fixture independently reads exact filesystem bytes; it does not echo
    // a model's 'pass'. Real model judgment is intentionally not claimed here.
    const content = await fs.readFile(filename, 'utf8');
    const selected = index == null ? criteria : [criteria[index]];
    for (const { id } of selected) {
      if (!content.includes(id)) throw new Error('fixture independent observation did not find required source');
      const receiptId = `receipt-${id}`;
      const observation = normalizeStrictReceipt({ receiptId, criterionId: id, status: 'pass', modality: 'static-analysis',
        summary: 'Independent source readback', bindings: state.strict.contractsByCriterion[id].bindings,
        artifact: { kind: 'file', locator: 'source.txt', digest: `sha256:${crypto.createHash('sha256').update(content).digest('hex')}` },
        producer: { role: 'producer', actorId: 'source-observer', contextId: `observer-${id}` }, observedAt: state.goal.updatedAt + 1 });
      const verdict = normalizeStrictVerdict({ criterionId: id, status: 'pass', summary: 'Expected source found', receiptIds: [receiptId],
        counterevidenceReceiptIds: [], evaluator: { role: 'evaluator', actorId: 'independent-reader', contextId: `evaluator-${id}` },
        evaluatedAt: state.goal.updatedAt + 2, current: true });
      state.strict.receiptsById[receiptId] = structuredClone(observation); state.strict.verdictsByCriterion[id] = structuredClone(verdict);
      state.goal.updatedAt += 2;
    }
    prior = crypto.createHash('sha256').update(content).digest('hex');
  }
  const ctx = { cwd: root, sessionManager: { getSessionId: () => sessionId }, isIdle: () => true, hasPendingMessages: () => false };
  const controller = { getState: () => structuredClone(state), persist: (event) => {
    if (event.kind === 'goal_status_changed') { state.goal.status = event.status; state.goal.updatedAt = event.at; }
    else if (!managed.applyManagedRunEvent(state, event)) throw new Error(`unsupported fixture event ${event.kind}`);
  }, primeWorkspace: async () => {
    const content = await fs.readFile(filename, 'utf8'); const fingerprint = crypto.createHash('sha256').update(content).digest('hex');
    const changed = fingerprint !== prior;
    if (changed && state.goal.status === 'active') for (const criterion of criteria) state.strict.invalidatedAtByCriterion[criterion.id] = state.goal.updatedAt + 1;
    if (changed) state.goal.updatedAt += 1;
    prior = fingerprint;
    return observationOverride || { ready: true, changed, restored: !changed, observation: { mode: 'git', fingerprint } };
  } };
  const bridge = { runRound: async (...args) => {
    calls++; await args[2].beforeEffect(); args[2].signal.throwIfAborted();
    if (onRound) return onRound(...args);
    await fs.writeFile(filename, criteria.map(({ id }) => id).join('\n')); await observeAccepted();
    state.strict.nextRoundSequence++;
    return { completion: evaluateGoalCompletion(state), goal: controller.getState() };
  } };
  const native = { ...managed, evaluateGoalCompletion,
    createGoalStatusEvent: nativeEvents.createGoalStatusEvent };
  const service = createPiGoalWatcherService({ controller, native, getBridge: () => bridge, now: () => now });
  return { root, temp, filename, state, service, ctx, bridge, controller, native, nativeEvents, criteria, observeAccepted,
    calls: () => calls, now: () => now, advance: (ms) => { now += ms; }, setRound: (fn) => { onRound = fn; },
    setSession: (id) => { sessionId = id; }, setObservation: (value) => { observationOverride = value; },
    freshService: () => createPiGoalWatcherService({ controller, native, getBridge: () => bridge, now: () => now }),
    execute: async (options = {}) => service.execute(ctx, { goalRef: (await service.describe(ctx)).goalRef,
      allowedPaths: ['source.txt'], attemptId: 'attempt-1', beforeEffect: async () => {}, ...options }) };
}
