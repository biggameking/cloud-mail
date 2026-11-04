import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { withFileLock } from './safe-files.mjs';
import {
  TERMINAL_STATES, atTime, budgetAvailable, contractDigest, criterionIds, digest,
  integer, itemById, missionById, missionSummary, optionalText, requireActive,
  requireLease, safeId, stringList, text, validateReconciliation, planningSubjectDigest,
  validateVerification, verificationSubject,
} from './watcher-contract.mjs';
import { appendEvent, checkStatePath, emptyRegistry, readState, sealRegistry, writeState } from './watcher-journal.mjs';
import { migrateWatcherRegistry } from './watcher-migration.mjs';

export function defaultWatcherStateFile(homeDir = os.homedir()) {
  return path.join(path.resolve(homeDir), '.local', 'share', 'devrules', 'super-watcher', 'missions.json');
}
export const emptyWatcherRegistry = emptyRegistry;
export const readWatcherRegistry = (filePath = defaultWatcherStateFile()) => readState(path.resolve(filePath));

function interrupt(mission, now, reason) {
  if (!mission.lease) return;
  const lease = mission.lease;
  const item = itemById(mission, lease.itemId);
  item.status = 'uncertain';
  item.lastError = reason;
  item.updatedAt = now.toISOString();
  mission.lease = null;
  appendEvent(mission, 'work-interrupted', { itemId: item.id, fence: lease.fence, reason }, now.toISOString());
}

// Expiry withdraws authority. It never proves that the old action did not run.
function reconcileClock(mission, now) {
  if (mission.status !== 'active') return;
  if (mission.resourceWait && Date.parse(mission.resourceWait.until) <= now.getTime()) {
    mission.resourceWait = null;
    appendEvent(mission, 'resource-woken', { source: 'deadline' }, now.toISOString());
  }
  if (mission.lease && Date.parse(mission.lease.expiresAt) <= now.getTime()) interrupt(mission, now, 'lease-expired; effect readback required');
  for (const item of mission.workItems) {
    if (item.status === 'waiting' && Date.parse(item.waitUntil) <= now.getTime()) {
      item.status = item.lastAttempt ? 'uncertain' : budgetAvailable(item) ? 'queued' : 'blocked';
      item.waitUntil = '';
      appendEvent(mission, 'work-woken', { itemId: item.id, source: 'deadline', status: item.status }, now.toISOString());
    }
  }
}
function newMission(options, now) {
  const objective = text(options.objective, 'objective', 4_000);
  const id = safeId(options.mission || `mission-${crypto.randomUUID()}`, 'mission');
  return { id, name: optionalText(options.name, 'name', 200) || id, objective,
    objectiveDigest: digest(objective), goalRef: optionalText(options.goalRef, 'goalRef', 300),
    status: 'draft', controlEpoch: 0, criteria: stringList(options.criteria || [], 'criteria'), contractRevision: 1,
    acceptance: null, planNoProgress: 0, createdAt: now.toISOString(), updatedAt: now.toISOString(), nextItemSequence: 1,
    fence: 0, lease: null, workItems: [], events: [] };
}
function enqueue(mission, options, now) {
  const id = safeId(options.item || `work-${mission.nextItemSequence}`, 'item');
  if (mission.workItems.some((item) => item.id === id)) throw new Error(`work item already exists: ${id}`);
  const dependsOn = stringList(options.dependsOn || [], 'dependsOn', { ids: true });
  dependsOn.forEach((dependency) => itemById(mission, dependency));
  const ids = stringList(options.criterionIds || (mission.criteria.length === 1 ? ['c1'] : []), 'criterionIds', { required: true, ids: true });
  if (ids.some((criterion) => !criterionIds(mission).includes(criterion))) throw new Error('work item references unknown criterion');
  const title = text(options.title, 'title', 500);
  const workKey = digest({ contract: contractDigest(mission), title, criterionIds: ids, dependsOn });
  if (mission.workItems.some((item) => item.workKey === workKey)) throw new Error('duplicate work under another ID; reuse the existing item');
  const item = { id, title, criterionIds: ids, workKey, status: 'queued',
    priority: integer(options.priority ?? 50, 'priority', 0, 100), dependsOn,
    attempts: 0, maxAttempts: integer(options.maxAttempts ?? 3, 'maxAttempts', 1, 20), noProgress: 0, reviews: 0,
    createdAt: now.toISOString(), updatedAt: now.toISOString(), notBefore: '', waitUntil: '',
    lastError: '', evidence: '', acceptance: null, lastAttempt: null, reconciliation: null };
  mission.nextItemSequence = integer(mission.nextItemSequence + 1, 'nextItemSequence', 1, Number.MAX_SAFE_INTEGER);
  mission.workItems.push(item);
}
function runnableItems(mission, now) {
  const completed = new Set(mission.workItems.filter((item) => item.status === 'completed').map((item) => item.id));
  return mission.workItems.filter((item) => ['queued', 'verifying'].includes(item.status)
    && item.criterionIds.length > 0 && (!item.notBefore || Date.parse(item.notBefore) <= now.getTime())
    && item.dependsOn.every((dependency) => completed.has(dependency)))
    .sort((a, b) => Number(b.status === 'verifying') - Number(a.status === 'verifying')
      || b.priority - a.priority || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
function claim(mission, options, now) {
  requireActive(mission);
  reconcileClock(mission, now);
  if (mission.resourceWait) return { status: 'waiting', reason: 'resource backoff deadline has not elapsed' };
  if (mission.lease) return { status: 'waiting', reason: 'active lease exists' };
  if (mission.workItems.some((entry) => entry.status === 'uncertain')) return { status: 'reconciliation-required', reason: 'prior effects in this mission remain uncertain' };
  if (mission.workItems.some((entry) => entry.status === 'waiting' && entry.lastAttempt)) return { status: 'waiting', reason: 'waiting execution has not yet been reconciled' };
  for (const item of runnableItems(mission, now)) {
    if ((item.status === 'queued' && !budgetAvailable(item)) || (item.status === 'verifying' && item.reviews >= 3)) {
      item.status = 'blocked';
      item.lastError = 'attempt or no-progress limit; changed evidence is required';
      appendEvent(mission, 'work-budget-blocked', { itemId: item.id }, now.toISOString());
    }
  }
  const item = runnableItems(mission, now)[0];
  if (!item) return { status: mission.workItems.some((entry) => entry.status === 'uncertain') ? 'reconciliation-required' : 'idle', reason: 'no runnable work item; this is not completion' };
  const mode = item.status === 'verifying' ? 'verify' : 'execute';
  mission.fence = integer(mission.fence + 1, 'fence', 1, Number.MAX_SAFE_INTEGER);
  const contextId = crypto.randomUUID();
  const leaseSeconds = integer(options.leaseSeconds ?? 900, 'leaseSeconds', 30, 86_400);
  const lease = { token: crypto.randomUUID(), contextId, owner: optionalText(options.owner, 'owner', 300) || `process:${process.pid}`,
    itemId: item.id, fence: mission.fence, acquiredAt: now.toISOString(), expiresAt: new Date(now.getTime() + leaseSeconds * 1_000).toISOString() };
  if (mode === 'execute') { item.attempts += 1; item.noProgress += 1; } else item.reviews += 1;
  const previousAttempt = item.lastAttempt;
  item.lastAttempt = { contextId, owner: lease.owner, fence: lease.fence, mode,
    startedAt: lease.acquiredAt, workKey: item.workKey,
    executionContextId: mode === 'execute' ? contextId : previousAttempt?.executionContextId || previousAttempt?.contextId || null };
  item.reconciliation = null;
  item.status = 'claimed'; item.updatedAt = now.toISOString(); mission.lease = lease;
  appendEvent(mission, 'work-claimed', { itemId: item.id, fence: lease.fence, mode }, now.toISOString());
  return { status: 'claimed', dispatch: { missionId: mission.id, missionObjective: mission.objective,
    objectiveDigest: mission.objectiveDigest, contractDigest: contractDigest(mission), goalRef: mission.goalRef,
    criteria: mission.criteria, mode, item: structuredClone(item), lease: structuredClone(lease),
    executionBoundary: 'dispatch through an already-authorized Goal, Agent Bridge, or governed orchestration adapter; this receipt grants no new authority' } };
}

function mutate(registry, command, options, now, proof) {
  const at = now.toISOString();
  if (command === 'init') {
    const mission = newMission(options, now);
    if (registry.missions.some((entry) => entry.id === mission.id)) throw new Error('watcher mission already exists');
    appendEvent(mission, 'mission-created', { contractDigest: contractDigest(mission) }, at);
    registry.missions.push(mission);
    return { status: 'created', mission: missionSummary(mission) };
  }
  const mission = missionById(registry, options.mission);
  if (now.getTime() < Date.parse(mission.updatedAt)) throw new Error('watcher clock moved backwards; no mutation applied');
  if (options.expectedControlEpoch !== undefined && options.expectedControlEpoch !== (mission.controlEpoch ?? 0)) {
    throw new Error('Watcher control epoch changed; old run cannot mutate the new session');
  }
  if (TERMINAL_STATES.includes(mission.status)) throw new Error(`mission is terminal: ${mission.status}`);
  if (command === 'recover') { requireActive(mission); reconcileClock(mission, now); return { status: 'updated', mission: missionSummary(mission) }; }
  if (command === 'tick' || command === 'claim') return { ...claim(mission, options, now), mission: missionSummary(mission) };
  if (['start', 'resume'].includes(command)) {
    if (!(command === 'start' ? ['draft', 'paused'] : ['paused']).includes(mission.status)) throw new Error(`cannot ${command} mission while ${mission.status}`);
    if (!mission.criteria.length) throw new Error('configure explicit criteria before starting a mission');
    mission.status = 'active';
  } else if (command === 'configure') {
    if (!['draft', 'paused'].includes(mission.status)) throw new Error('configure requires draft or paused state');
    if (mission.workItems.some((item) => ['uncertain', 'waiting'].includes(item.status))) throw new Error('reconcile outstanding work before changing the contract');
    mission.criteria = stringList(options.criteria, 'criteria', { required: true });
    if (options.objective !== undefined) mission.objective = text(options.objective, 'objective', 4_000);
    mission.objectiveDigest = digest(mission.objective);
    mission.contractRevision = integer(mission.contractRevision + 1, 'contractRevision', 1, Number.MAX_SAFE_INTEGER);
    mission.acceptance = null;
    for (const item of mission.workItems) { item.criterionIds = []; if (item.status === 'completed') item.status = 'verifying'; item.acceptance = null; }
  } else if (command === 'bind') {
    if (!['draft', 'paused'].includes(mission.status)) throw new Error('bind requires draft or paused state');
    const item = itemById(mission, options.item);
    if (['uncertain', 'claimed', 'waiting'].includes(item.status)) throw new Error('outstanding execution cannot be rebound');
    const ids = stringList(options.criterionIds, 'criterionIds', { required: true, ids: true });
    if (ids.some((id) => !criterionIds(mission).includes(id))) throw new Error('unknown criterion');
    item.criterionIds = ids; item.acceptance = null;
    if (item.status === 'completed') item.status = 'verifying';
  } else if (command === 'pause' || command === 'stop') {
    if (command === 'pause') requireActive(mission);
    interrupt(mission, now, `mission-${command}; effect readback required`);
    mission.status = command === 'pause' ? 'paused' : 'stopped';
  } else if (command === 'complete') {
    requireActive(mission);
    if (!mission.criteria.length || mission.workItems.some((item) => item.status !== 'completed' || !item.acceptance)) throw new Error('mission has unmet criteria or unresolved work');
    if (!proof) throw new Error('completion requires a trusted independent verifier');
    mission.acceptance = proof; mission.status = 'completed';
  } else if (command === 'resource-backoff') {
    requireActive(mission);
    const until = atTime(options.until);
    if (until <= now || until.getTime() - now.getTime() > 86_400_000) throw new Error('invalid resource backoff deadline');
    if (!['planning', 'verification', 'reconciliation', 'resolve-adapter'].includes(options.phase)) throw new Error('invalid resource backoff phase');
    if (!['429', '502', '503', '504', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH'].includes(options.reasonCode)) throw new Error('invalid resource backoff reason');
    if (!mission.resourceWait || Date.parse(mission.resourceWait.until) < until.getTime()) {
      mission.resourceWait = { schemaVersion: 1, phase: options.phase, adapterId: text(options.adapterId, 'adapterId', 300),
        reasonCode: options.reasonCode, observedAt: at, until: until.toISOString() };
    }
  } else if (command === 'apply-plan') {
    requireActive(mission);
    if (mission.resourceWait && Date.parse(mission.resourceWait.until) > now.getTime()) throw new Error('plan cannot bypass resource backoff');
    if (options.expectedContractDigest !== contractDigest(mission)) throw new Error('plan contract changed');
    if (options.expectedPlanDigest !== planningSubjectDigest(mission)) throw new Error('plan state changed; discard stale proposal');
    if (mission.lease || mission.workItems.some((item) => ['uncertain', 'waiting'].includes(item.status))) throw new Error('resolve outstanding work before replanning');
    if (mission.planNoProgress >= 3) throw new Error('planning needs new accepted evidence before another round');
    if (!Array.isArray(options.plan) || options.plan.length > 32) throw new Error('plan must contain at most 32 bounded work items');
    for (const candidate of options.plan) {
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)
        || Object.keys(candidate).some((key) => !['item', 'title', 'priority', 'dependsOn', 'criterionIds', 'maxAttempts'].includes(key))) throw new Error('plan attempts to change unsupported fields or authority');
      enqueue(mission, candidate, now);
    }
    mission.planNoProgress += 1;
  } else if (command === 'enqueue') enqueue(mission, options, now);
  else if (['accept', 'fail', 'wait', 'renew'].includes(command)) {
    const item = requireLease(mission, options, now);
    if (command === 'renew') {
      const seconds = integer(options.leaseSeconds ?? 900, 'leaseSeconds', 30, 86_400);
      mission.lease.expiresAt = new Date(now.getTime() + seconds * 1_000).toISOString();
    } else if (command === 'accept') {
      if (!proof) throw new Error('acceptance requires a trusted independent verifier');
      mission.planNoProgress = 0;
      item.status = 'completed'; item.acceptance = proof; item.evidence = proof.evidence[0].ref; mission.lease = null;
    } else {
      item.lastError = text(options.reason, 'reason');
      if (command === 'wait') {
        const until = atTime(options.until);
        if (until <= now) throw new Error('wait requires a future --until');
        item.waitUntil = until.toISOString(); item.status = 'waiting';
      } else {
        item.status = 'uncertain';
        item.notBefore = options.notBefore ? atTime(options.notBefore).toISOString() : '';
      }
      mission.lease = null;
    }
    item.updatedAt = at;
  } else if (command === 'reconcile') {
    if (!['active', 'paused'].includes(mission.status)) throw new Error('reconciliation requires active or paused state');
    const item = itemById(mission, options.item);
    if (item.status !== 'uncertain' || !proof) throw new Error('uncertain work requires trusted effect readback');
    item.reconciliation = proof;
    if (proof.outcome === 'not-applied') item.status = item.lastAttempt.mode === 'verify'
      ? item.reviews < 3 ? 'verifying' : 'blocked' : budgetAvailable(item) ? 'queued' : 'blocked';
    if (proof.outcome === 'applied') item.status = item.reviews < 3 ? 'verifying' : 'blocked';
    item.updatedAt = at;
  } else if (command === 'wake' || command === 'requeue') {
    requireActive(mission);
    const item = itemById(mission, options.item);
    if (command === 'wake' && item.status !== 'waiting') throw new Error('only waiting work can be woken');
    if (command === 'requeue' && !['waiting', 'blocked'].includes(item.status)) throw new Error('only safely blocked or waiting work can be requeued');
    if (!budgetAvailable(item)) throw new Error('attempt or no-progress budget exhausted; requeue cannot reset it');
    item.status = item.lastAttempt ? 'uncertain' : 'queued';
    item.waitUntil = ''; item.notBefore = ''; item.updatedAt = at;
  } else if (command === 'observe') {
    // Observations are candidate data only: they grant no evidence or progress.
    text(options.summary, 'summary');
  } else throw new Error(`unsupported watcher mutation: ${command}`);
  if (['start', 'resume', 'pause', 'stop', 'configure', 'bind'].includes(command)) {
    mission.controlEpoch = integer((mission.controlEpoch ?? 0) + 1, 'controlEpoch', 1, Number.MAX_SAFE_INTEGER);
  }
  appendEvent(mission, `command-${command}`, { itemId: options.item || null,
    ...(command === 'observe' ? { summary: options.summary, evidence: optionalText(options.evidence, 'evidence') } : {}) }, at);
  return { status: 'updated', mission: missionSummary(mission) };
}

const VERIFIED_COMMANDS = new Set(['accept', 'complete', 'reconcile']);
async function verifyOutsideLock(filePath, command, options, services) {
  const registry = await readState(filePath);
  if (registry.schemaVersion !== 2) throw new Error('legacy watcher state requires explicit migrate --apply');
  if (registry.recoveryBarrier) throw new Error('recovered watcher state is quarantined; no host calls are permitted');
  const mission = missionById(registry, options.mission);
  if (command === 'reconcile') {
    if (!['active', 'paused'].includes(mission.status)) throw new Error('reconciliation requires active or paused state');
  } else requireActive(mission);
  const now = atTime(services.now?.() ?? options.now ?? Date.now());
  if (command === 'accept') requireLease(mission, options, now);
  if (command === 'complete' && (!mission.criteria.length || mission.workItems.some((item) => item.status !== 'completed'))) throw new Error('mission has unmet criteria or unresolved work');
  if (command === 'reconcile' && itemById(mission, options.item).status !== 'uncertain') throw new Error('only uncertain work may be reconciled');
  const subject = verificationSubject(mission, command, options);
  if (command !== 'reconcile' && !subject.criterionIds.length) throw new Error('bind explicit criteria before verification');
  const verify = command === 'reconcile' ? services.reconcileEffects : services.verifyEvidence;
  if (typeof verify !== 'function') throw new Error(`${command} requires a trusted host verifier; evidence strings or JSON cannot grant acceptance`);
  // The third argument is a host-owned service, never merged from CLI/JSON input.
  if (services.signal?.aborted) throw new Error('verification cancelled');
  const result = await verify(structuredClone(subject), { evidenceCandidate: options.evidence || '', signal: services.signal });
  if (services.signal?.aborted) throw new Error('verification cancelled');
  return { subject, result };
}

export async function runWatcherStoreCommand(command, options = {}, services = {}) {
  if (options.apply !== undefined && typeof options.apply !== 'boolean') throw new Error('apply must be an explicit boolean');
  const filePath = path.resolve(options.stateFile || defaultWatcherStateFile(options.homeDir));
  if (['list', 'status', 'doctor'].includes(command)) {
    const registry = await readState(filePath);
    const legacy = registry.schemaVersion === 1;
    const base = { command, status: legacy ? 'migration-required' : registry.recoveryBarrier ? 'recovery-quarantined' : 'pass', applied: false, filePath, schemaVersion: registry.schemaVersion, recoveryBarrier: registry.recoveryBarrier || null };
    if (command === 'list') return { ...base, missions: registry.missions.map((mission) => legacy ? { id: mission.id, status: mission.status, historicalOnly: true } : missionSummary(mission)) };
    if (command === 'doctor') return { ...base, missionCount: registry.missions.length, issues: [],
      advisories: legacy ? ['legacy outcomes are unverified; run explicit migration'] : ['hash checks are integrity checks, not protection from same-user arbitrary filesystem writes'] };
    const mission = missionById(registry, options.mission);
    return { ...base, mission: structuredClone(mission), summary: legacy ? { id: mission.id, status: mission.status } : missionSummary(mission) };
  }
  if (VERIFIED_COMMANDS.has(command) && options.apply !== true) {
    const registry = await readState(filePath); missionById(registry, options.mission);
    return { command, status: 'dry-run', applied: false, filePath, requiresTrustedVerifier: true };
  }
  const verified = VERIFIED_COMMANDS.has(command) ? await verifyOutsideLock(filePath, command, options, services) : null;
  const execute = async () => {
    services.signal?.throwIfAborted();
    const registry = await readState(filePath);
    const now = atTime(services.now?.() ?? options.now ?? Date.now());
    if (command === 'migrate') return migrateWatcherRegistry(filePath, registry, options, now);
    if (registry.schemaVersion !== 2) throw new Error('legacy watcher state requires explicit migrate --apply');
    if (registry.recoveryBarrier) throw new Error('recovered watcher state is quarantined; reconcile missing history and effects before a reviewed rebind');
    let proof;
    if (verified) {
      if (services.signal?.aborted) throw new Error('verification cancelled');
      const mission = missionById(registry, options.mission);
      const current = verificationSubject(mission, command, options);
      if (current.subjectDigest !== verified.subject.subjectDigest) throw new Error('mission changed during verification; discard stale result');
      proof = command === 'reconcile' ? validateReconciliation(verified.result, current, now) : validateVerification(verified.result, current, now);
    }
    const before = digest(registry);
    const result = mutate(registry, command, options, now, proof);
    if (options.apply !== true) return { command, ...result, status: 'dry-run', applied: false, filePath, wouldStatus: result.status };
    services.signal?.throwIfAborted();
    if (digest(registry) !== before) await writeState(filePath, sealRegistry(registry, now));
    return { command, ...result, applied: true, filePath };
  };
  if (options.apply !== true) return execute();
  await checkStatePath(filePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  await checkStatePath(filePath);
  return withFileLock(`${filePath}.lock`, execute, { waitMs: 5_000, staleMs: 60_000 });
}
