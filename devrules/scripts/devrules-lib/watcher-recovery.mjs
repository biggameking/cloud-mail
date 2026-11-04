import crypto from 'node:crypto';
import path from 'node:path';
import { withFileLock } from './safe-files.mjs';
import { defaultWatcherStateFile } from './watcher-store.mjs';
import { contractDigest, digest, integer, text, atTime } from './watcher-contract.mjs';
import { appendEvent, missionSnapshot, readStateBytes, sealRegistry, serializeState, validateRegistry, writeState } from './watcher-journal.mjs';
import { historyDirectory, immutable, loadBackup, verifyArchiveLineage } from './watcher-storage.mjs';
import { acquireWatcherRun } from './watcher-run-control.mjs';

export const WATCHER_RECOVERY_ACTIONS = Object.freeze(['recovery-inspect', 'recovery-reconcile']);
const identity = (bytes) => bytes === null ? 'missing' : `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
const HASH = /^sha256:[a-f0-9]{64}$/u;
class RecoveryBlocked extends Error {
  constructor(code) { super(`Super Watcher recovery blocked: ${code}`); this.code = code; }
}
function requireCondition(condition, code) { if (!condition) throw new RecoveryBlocked(code); }
function parse(bytes) { return validateRegistry(JSON.parse(bytes.toString('utf8'))); }
function attemptContext(item) { return item.lastAttempt?.executionContextId || item.lastAttempt?.contextId || null; }

function hasAncestor(mission, head, archives) {
  const visited = new Set();
  while (mission) {
    if (mission.events.some((event) => event.hash === head)) return true;
    const id = mission.historyArchive?.backupId;
    if (!id || visited.has(id)) return false;
    visited.add(id);
    mission = archives.get(id)?.missions.find((entry) => entry.id === mission.id);
  }
  return false;
}

// Only the exact pre-restore bytes named by the existing quarantine are eligible.
// We do not search by date or choose a convenient older snapshot. Missing/corrupt
// latest state still needs an external complete history source, not this path.
async function inspect(filePath) {
  const bytes = await readStateBytes(filePath);
  requireCondition(bytes !== null, 'current-state-missing');
  const current = parse(bytes);
  if (!current.recoveryBarrier) return { bytes, current, status: 'not-required' };
  const barrier = current.recoveryBarrier;
  requireCondition(HASH.test(barrier.replacedState), 'latest-state-was-missing');
  const directory = await historyDirectory(filePath, 'preserved');
  requireCondition(directory, 'preserved-state-missing');
  const sourceBytes = await readStateBytes(path.join(directory, `${barrier.replacedState.slice(7)}.raw`));
  requireCondition(sourceBytes && identity(sourceBytes) === barrier.replacedState, 'preserved-state-missing-or-changed');
  let source;
  try { source = parse(sourceBytes); } catch { throw new RecoveryBlocked('latest-state-invalid'); }
  requireCondition(!source.recoveryBarrier, 'nested-recovery-needs-external-history');
  requireCondition(source.missions.every((mission) => mission.status !== 'active' && !mission.lease), 'latest-state-had-active-execution');
  const backup = await loadBackup(filePath, barrier.backupId);
  requireCondition(!backup.registry.recoveryBarrier, 'backup-was-quarantined');
  const archives = await verifyArchiveLineage(filePath, source);
  await verifyArchiveLineage(filePath, backup.registry);
  await verifyArchiveLineage(filePath, current);
  for (const old of backup.registry.missions) {
    const latest = source.missions.find((mission) => mission.id === old.id);
    requireCondition(latest && hasAncestor(latest, old.events.at(-1)?.hash, archives), 'latest-state-not-descended-from-backup');
    for (const item of old.workItems) {
      const present = latest.workItems.find((entry) => entry.id === item.id);
      requireCondition(present && present.workKey === item.workKey, 'task-lineage-missing-or-reidentified');
      requireCondition(present.attempts >= item.attempts && present.noProgress >= item.noProgress
        && (present.reviews ?? 0) >= (item.reviews ?? 0), 'attempt-history-regressed');
    }
  }
  for (const mission of current.missions) {
    requireCondition(source.missions.some((entry) => entry.id === mission.id), 'current-mission-not-in-latest-state');
  }
  const semantic = { schemaVersion: 1, recoveryId: barrier.id, currentState: identity(bytes),
    sourceState: identity(sourceBytes), backupId: barrier.backupId,
    missions: source.missions.map((mission) => ({ ...missionSnapshot(mission), contractDigest: contractDigest(mission) })) };
  const subject = { ...semantic, subjectDigest: digest(semantic) };
  return { status: 'recovery-reviewable', bytes, current, source, sourceBytes, subject };
}
function preview(review, command) {
  if (review.status === 'not-required') return { command, status: 'not-required', applied: false };
  return { command, status: 'recovery-reviewable', applied: false, currentState: review.subject.currentState,
    recoveryId: review.subject.recoveryId, sourceState: review.subject.sourceState,
    missionCount: review.source.missions.length,
    recoveredWorkItems: review.source.missions.reduce((count, mission) => count + mission.workItems.filter((item) =>
      !review.current.missions.find((entry) => entry.id === mission.id)?.workItems.some((entry) => entry.id === item.id)).length, 0),
    requiresReview: 'Latest recorded state is reconstructible. Independent native quiescence/effect verification is still required; nothing may execute yet.' };
}

function validateProof(result, subject, now) {
  const proof = result?.proof;
  requireCondition(typeof result?.assertCurrent === 'function' && typeof result?.release === 'function', 'native-recovery-hold-required');
  requireCondition(proof?.schemaVersion === 1 && proof.decision === 'pass' && proof.subjectDigest === subject.subjectDigest, 'independent-recovery-proof-rejected');
  text(proof.verifierId, 'recovery verifier', 300); text(proof.verifierContextId, 'recovery verifier context', 300);
  const observed = atTime(proof.observedAt).getTime(); const expires = atTime(proof.expiresAt).getTime();
  requireCondition(observed <= +now && +now - observed <= 60_000 && expires > +now && expires > observed, 'stale-recovery-proof');
  requireCondition(Array.isArray(proof.evidence) && proof.evidence.length > 0, 'recovery-evidence-required');
  for (const evidence of proof.evidence) { text(evidence?.ref, 'recovery evidence ref'); requireCondition(HASH.test(evidence.digest), 'recovery-evidence-digest-required'); }
  requireCondition(Array.isArray(proof.missions) && proof.missions.length === subject.missions.length, 'incomplete-mission-coverage');
  const seen = new Set();
  for (const mission of subject.missions) {
    const covered = proof.missions.filter((entry) => entry.id === mission.id);
    requireCondition(covered.length === 1 && !seen.has(mission.id), 'duplicate-or-missing-mission'); seen.add(mission.id);
    const row = covered[0];
    requireCondition(row.quiesced === true && row.goalRef === mission.goalRef
      && row.contractDigest === contractDigest(mission), 'foreign-or-live-mission');
    requireCondition(Array.isArray(row.items) && row.items.length === mission.workItems.length, 'incomplete-work-coverage');
    for (const item of mission.workItems) {
      const entries = row.items.filter((entry) => entry.id === item.id);
      requireCondition(entries.length === 1, 'duplicate-or-missing-work');
      const context = attemptContext(item);
      requireCondition(![item.lastAttempt?.contextId, context].includes(proof.verifierContextId), 'executor-cannot-clear-recovery');
      requireCondition(entries[0].attemptContext === context, 'foreign-attempt');
      // This bounded path never converts an attempted task into replayable work.
      // Uncertain/non-applied outcomes require the separate full recovery owner.
      requireCondition(context ? entries[0].outcome === 'applied'
        : entries[0].outcome === 'not-started' && item.attempts === 0 && item.status === 'queued', 'effect-not-proven');
    }
  }
  return structuredClone(proof);
}
function reconstructed(review, proof, now) {
  const next = structuredClone(review.source);
  const history = { schemaVersion: 1, recoveryId: review.subject.recoveryId, sourceState: review.subject.sourceState,
    previousQuarantine: review.subject.currentState, verifiedAt: now.toISOString(), proof };
  next.recoveryHistory = [...(next.recoveryHistory || []), history];
  for (const mission of next.missions) {
    const quarantined = review.current.missions.find((entry) => entry.id === mission.id);
    mission.controlEpoch = integer(Math.max(mission.controlEpoch ?? 0, quarantined?.controlEpoch ?? 0) + 1, 'controlEpoch', 1, Number.MAX_SAFE_INTEGER);
    mission.fence = integer(Math.max(mission.fence, quarantined?.fence ?? 0) + 1, 'fence', 1, Number.MAX_SAFE_INTEGER);
    if (mission.status !== 'stopped') mission.status = 'paused';
    mission.lease = null;
    if (mission.acceptance) mission.restoredAcceptanceCandidate = mission.acceptance;
    mission.acceptance = null;
    mission.recoveryReconciled = { recoveryId: history.recoveryId, sourceState: history.sourceState };
    for (const item of mission.workItems) {
      if (item.acceptance) item.restoredAcceptanceCandidate = item.acceptance;
      item.acceptance = null;
      item.recoveryReconciled = mission.recoveryReconciled;
      if (attemptContext(item)) item.status = 'verifying';
    }
    appendEvent(mission, 'recovery-reconciled-paused', { recoveryId: history.recoveryId, sourceState: history.sourceState }, now.toISOString());
  }
  return sealRegistry(next, now);
}

export async function runWatcherRecoveryCommand(command, options = {}, services = {}) {
  if (!WATCHER_RECOVERY_ACTIONS.includes(command)) throw new Error('unknown watcher recovery action');
  if (options.apply !== undefined && typeof options.apply !== 'boolean') throw new Error('apply must be an explicit boolean');
  if (options.mission || options.input || options.backup) throw new Error('recovery uses only the quarantined registry and its exact preserved source');
  const filePath = path.resolve(options.stateFile || defaultWatcherStateFile(options.homeDir));
  services.signal?.throwIfAborted();
  let review;
  try { review = await inspect(filePath); }
  catch (error) {
    if (command === 'recovery-inspect' && error instanceof RecoveryBlocked) return { command, status: 'recovery-blocked', applied: false, reason: error.code };
    throw error;
  }
  const report = preview(review, command);
  if (command === 'recovery-inspect' || options.apply !== true || review.status === 'not-required') return report;
  requireCondition(options.expectedCurrent === review.subject.currentState, 'preview-changed');
  requireCondition(typeof services.verifyRecovery === 'function', 'registered-native-recovery-service-required');
  const timeoutMs = integer(services.recoveryTimeoutMs ?? 60_000, 'recoveryTimeoutMs', 1, 60_000);
  const scope = acquireWatcherRun(JSON.stringify([filePath, 'registry-recovery']), { signal: services.signal, maxRunMs: timeoutMs });
  if (scope.busy) return { command, status: scope.busy, applied: false };
  let held;
  try {
    held = await scope.invoke('recovery-verification', async (signal) => {
      const result = await services.verifyRecovery(structuredClone(review.subject), { signal, stateFile: filePath });
      if (signal.aborted) { result?.release?.(); signal.throwIfAborted(); }
      return result;
    }, timeoutMs);
    const now = () => atTime(services.now?.() ?? options.now ?? Date.now());
    const proof = validateProof(held, review.subject, now());
    return await withFileLock(`${filePath}.lock`, async () => {
      scope.signal.throwIfAborted();
      const current = await inspect(filePath);
      requireCondition(current.subject?.subjectDigest === review.subject.subjectDigest, 'recovery-changed-during-verification');
      requireCondition([...current.source.missions, ...current.current.missions].every((mission) => Date.parse(mission.updatedAt) <= +now()), 'storage-clock-moved-backwards');
      const next = reconstructed(current, proof, now());
      serializeState(next);
      // Retain both the quarantined revision and the latest original bytes.
      await immutable(filePath, 'preserved', current.bytes);
      scope.signal.throwIfAborted();
      const currentReadback = await scope.invoke('recovery-commit-readback',
        (signal) => held.assertCurrent({ signal }), timeoutMs);
      requireCondition(currentReadback === true, 'native-recovery-hold-withdrawn');
      scope.signal.throwIfAborted();
      validateProof({ ...held, proof }, current.subject, now());
      requireCondition(identity(await readStateBytes(filePath)) === current.subject.currentState, 'recovery-changed-before-commit');
      scope.signal.throwIfAborted();
      await writeState(filePath, next);
      return { ...report, status: 'recovery-reconciled', applied: true,
        requiresReview: 'Latest recorded work restored; missions remain paused or stopped and prior outcomes require verification. No task was executed.' };
    }, { waitMs: 5_000, staleMs: 60_000 });
  } finally {
    try { if (typeof held?.release === 'function') held.release(); } finally { scope.finish(); }
  }
}
