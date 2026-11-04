import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultWatcherStateFile, runWatcherStoreCommand } from './watcher-store.mjs';

function equal(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
function requireLink(value, description) {
  if (value.goalRef !== description.goalRef || !equal(value.criteria, description.criteria)) throw new Error('Watcher mission does not match the current native Goal contract');
  if (value.missionObjective !== undefined && value.missionObjective !== description.objective) throw new Error('Watcher objective differs from the native Goal');
  if (value.objective !== undefined && value.objective !== description.objective) throw new Error('Watcher objective differs from the native Goal');
}
function safePaths(values) {
  if (!Array.isArray(values) || !values.length || values.length > 64) throw new Error('run requires explicit --allowed-path scopes');
  return values.map((entry) => {
    if (typeof entry !== 'string' || entry.includes('\\') || entry.includes('\0') || entry.startsWith('/') || /^[A-Za-z]:/u.test(entry)
      || entry.split('/').some((part) => !part || part === '.' || part === '..' || part === '.git')) throw new Error('unsafe Goal allowed path');
    return entry;
  });
}
async function checkScope(root, paths, stateFile) {
  const relativeState = path.relative(root, stateFile);
  if (!relativeState || (!relativeState.startsWith(`..${path.sep}`) && relativeState !== '..' && !path.isAbsolute(relativeState))) {
    throw new Error('Watcher private state must remain outside the Goal repository');
  }
  for (const scope of paths) {
    let current = root;
    for (const segment of scope.split('/')) {
      current = path.join(current, segment);
      const stat = await fs.lstat(current).catch((error) => { if (error.code === 'ENOENT') return null; throw error; });
      if (!stat) break;
      if (stat.isSymbolicLink()) throw new Error('Goal allowed path traverses a symlink');
    }
  }
}

export function createWatcherPiGoalAdapter({ goalService, ctx, stateFile, homeDir, allowedPaths }) {
  for (const method of ['describe', 'readProof', 'execute', 'reconcile']) if (typeof goalService?.[method] !== 'function') throw new Error(`native Goal supervision service lacks ${method}`);
  const file = path.resolve(stateFile || defaultWatcherStateFile(homeDir));
  const verifyEvidence = async (subject, { signal } = {}) => {
    const description = await goalService.describe(ctx);
    requireLink(subject, description);
    const work = Array.isArray(subject.work) ? subject.work : [subject.work];
    const recovered = work.length > 0 && work.every((item) => item?.recoveryReconciled);
    const proof = await goalService.readProof(ctx, subject.goalRef, { signal, allowPaused: recovered });
    if (!proof.ok) return { schemaVersion: 1, decision: 'fail', subjectDigest: subject.subjectDigest, reason: proof.reason };
    const ids = description.criteria.map((_, index) => `c${index + 1}`);
    if (!Array.isArray(subject.criterionIds) || !subject.criterionIds.length || subject.criterionIds.some((id) => !ids.includes(id))) throw new Error('Watcher asks for an unknown native Goal criterion');
    return { schemaVersion: 1, decision: 'pass', subjectDigest: subject.subjectDigest,
      criterionIds: [...subject.criterionIds], verifierId: proof.verifierId, verifierContextId: proof.verifierContextId,
      subjectRevision: proof.subjectRevision, evidence: proof.evidence, observedAt: proof.observedAt, expiresAt: proof.expiresAt };
  };
  const reconcileEffects = async (subject, { signal } = {}) => {
    requireLink(subject, await goalService.describe(ctx));
    const attemptId = subject.work?.lastAttempt?.executionContextId || subject.work?.lastAttempt?.contextId;
    if (!attemptId) throw new Error('native reconciliation requires the original execution identity');
    const proof = await goalService.reconcile(ctx, subject.goalRef, attemptId, { signal });
    return { ...proof, schemaVersion: 1, subjectDigest: subject.subjectDigest };
  };
  return Object.freeze({
    id: 'pi-goal', verifyEvidence, reconcileEffects,
    execute: async (dispatch, { signal } = {}) => {
      const description = await goalService.describe(ctx);
      requireLink(dispatch, description);
      const scopes = safePaths(allowedPaths);
      await checkScope(description.root, scopes, file);
      const beforeEffect = async () => {
        signal?.throwIfAborted();
        const state = await runWatcherStoreCommand('status', { stateFile: file, mission: dispatch.missionId });
        const current = state.mission;
        if (current.status !== 'active' || current.lease?.token !== dispatch.lease.token
          || current.lease?.fence !== dispatch.lease.fence || current.lease?.itemId !== dispatch.item.id
          || current.lease?.contextId !== dispatch.lease.contextId || Date.parse(current.lease.expiresAt) <= Date.now()
          || state.summary.contractDigest !== dispatch.contractDigest) throw new Error('Watcher claim expired, changed or was withdrawn before Goal effect');
        requireLink(current, description);
      };
      await beforeEffect();
      return goalService.execute(ctx, { goalRef: dispatch.goalRef, allowedPaths: scopes,
        attemptId: dispatch.lease.contextId, signal, beforeEffect });
    },
    plan: async (mission, { signal } = {}) => {
      const description = await goalService.describe(ctx);
      requireLink(mission, description);
      if (!mission.workItems.length) return { items: [{ item: 'linked-goal', title: 'Satisfy the linked native strict Goal',
        criterionIds: description.criteria.map((_, index) => `c${index + 1}`) }] };
      if (mission.workItems.some((item) => item.status !== 'completed')) return { items: [] };
      const proof = await goalService.readProof(ctx, mission.goalRef, { signal, allowPaused: Boolean(mission.recoveryReconciled) });
      return proof.ok ? { finish: true, evidenceCandidate: `goal:${description.goalId}` } : { items: [] };
    },
  });
}

export function createWatcherPiHostContext(goalService, ctx, storeOptions = {}) {
  const make = (allowedPaths) => createWatcherPiGoalAdapter({ goalService, ctx, ...storeOptions, allowedPaths });
  const readonly = make(undefined);
  return {
    adoptGoal: async () => {
      const description = await goalService.describe(ctx);
      return { objective: description.objective, criteria: description.criteria, goalRef: description.goalRef };
    },
    services: {
      verifyEvidence: readonly.verifyEvidence, reconcileEffects: readonly.reconcileEffects,
      verifyRecovery: async (subject, options = {}) => {
        if (typeof goalService.verifyRecovery !== 'function') throw new Error('native Goal recovery service is not registered');
        const description = await goalService.describe(ctx);
        const file = path.resolve(options.stateFile || storeOptions.stateFile || defaultWatcherStateFile(storeOptions.homeDir));
        await checkScope(description.root, [], file);
        return goalService.verifyRecovery(ctx, subject, options);
      },
    },
    resolveAdapter: async (id, options) => {
      if (id !== 'pi-goal') throw new Error('this native host has no registered Watcher adapter with that ID');
      const stateFile = path.resolve(options.stateFile || storeOptions.stateFile || defaultWatcherStateFile(storeOptions.homeDir));
      const allowedPaths = safePaths(options.allowedPaths);
      const description = await goalService.describe(ctx);
      await checkScope(description.root, allowedPaths, stateFile);
      const current = await runWatcherStoreCommand('status', { stateFile, mission: options.mission });
      requireLink(current.mission, description);
      return createWatcherPiGoalAdapter({ goalService, ctx, ...storeOptions, stateFile, allowedPaths });
    },
  };
}
