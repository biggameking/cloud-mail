import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { defaultWatcherStateFile, runWatcherStoreCommand } from './watcher-store.mjs';
import { contractDigest, integer, text, planningSubjectDigest } from './watcher-contract.mjs';
import { acquireWatcherRun, WatcherRunBoundary, watcherReadRetryDelay } from './watcher-run-control.mjs';

function requireAdapter(adapter) {
  text(adapter?.id, 'adapter.id', 300);
  for (const method of ['execute', 'verifyEvidence', 'reconcileEffects']) {
    if (typeof adapter[method] !== 'function') throw new Error(`registered watcher adapter lacks ${method}`);
  }
  if (adapter.execute === adapter.verifyEvidence) throw new Error('executor and verifier must be separate host entrypoints');
}

function wakeDeadline(mission, now) {
  const completed = new Set(mission.workItems.filter((item) => item.status === 'completed').map((item) => item.id));
  const times = [mission.resourceWait?.until, mission.lease?.expiresAt, ...mission.workItems.flatMap((item) => {
    if (item.status === 'waiting') return [item.waitUntil];
    if (['queued', 'verifying'].includes(item.status) && item.dependsOn.every((id) => completed.has(id))) return [item.notBefore];
    return [];
  })].map(Date.parse).filter((at) => Number.isFinite(at) && at > now);
  return times.length ? Math.min(...times) : null;
}

// Foreground/session scope only. A host may resolve a registered adapter lazily;
// resolving, planning, proof and readback all share the same bounded call owner.
export async function runWatcherSupervisor(options, adapterSource, environment = {}) {
  if (options.apply !== true) return { status: 'dry-run', applied: false, adapterRequired: true };
  const maxTicks = integer(options.maxTicks ?? 100, 'maxTicks', 1, 10_000);
  const pollMs = integer(options.pollMs ?? 1_000, 'pollMs', 1, 60_000);
  const leaseSeconds = integer(options.leaseSeconds ?? 900, 'leaseSeconds', 30, 86_400);
  const heartbeatMs = integer(options.heartbeatMs ?? 10_000, 'heartbeatMs', 1, leaseSeconds * 500);
  const timeoutMs = integer(options.timeoutMs ?? 900_000, 'timeoutMs', 1, 86_400_000);
  const callbackTimeoutMs = integer(options.callbackTimeoutMs ?? 60_000, 'callbackTimeoutMs', 1, 86_400_000);
  const maxRunMs = integer(options.maxRunMs ?? 3_600_000, 'maxRunMs', 1, 86_400_000);
  const stateFile = path.resolve(options.stateFile || defaultWatcherStateFile(options.homeDir));
  const base = { stateFile, mission: options.mission, apply: true };
  const read = () => runWatcherStoreCommand('status', base);
  const initialStatus = await read();
  if (initialStatus.recoveryBarrier) return { status: 'recovery-quarantined', applied: false, dispatched: 0, accepted: 0 };
  const initial = initialStatus.mission;
  if (initial.status !== 'active') return { status: initial.status, applied: false, dispatched: 0, accepted: 0 };
  const scope = acquireWatcherRun(JSON.stringify([stateFile, initial.id]), { signal: environment.signal, maxRunMs });
  if (scope.busy) return { status: scope.busy, applied: false, dispatched: 0, accepted: 0 };
  const signal = scope.signal;
  const epoch = initial.controlEpoch ?? 0;
  const initialContract = contractDigest(initial);
  let adapter;
  let dispatched = 0; let accepted = 0; let ticks = 0;
  let monitorBusy = false; let monitorPending = Promise.resolve();
  const result = (status, extra = {}) => ({ status, dispatched, accepted, ticks, applied: true, ...extra });
  const currentTime = () => new Date(environment.now?.() ?? Date.now()).getTime();
  const checkCurrent = async () => {
    signal.throwIfAborted();
    const mission = (await read()).mission;
    if (mission.status !== 'active') scope.abort(mission.status === 'completed' ? 'mission-completed' : 'control-withdrawn');
    else if ((mission.controlEpoch ?? 0) !== epoch || contractDigest(mission) !== initialContract) scope.abort('control-changed');
    signal.throwIfAborted(); return mission;
  };
  const monitor = setInterval(() => {
    if (monitorBusy || signal.aborted) return;
    monitorBusy = true;
    monitorPending = scope.track(checkCurrent().catch(() => {
      if (!signal.aborted) scope.abort('state-unavailable');
    }).finally(() => { monitorBusy = false; }));
  }, Math.min(pollMs, 1_000));
  async function waitFor(ms) {
    // Polling watches user control, not the model. The global run timer remains
    // monotonic even when wall-clock time is adjusted or a test clock is frozen.
    await scope.invoke('wait', async (s) => {
      if (environment.sleep) return environment.sleep(ms, { signal: s });
      return sleep(ms, undefined, { signal: s });
    }, Math.min(86_400_000, ms + callbackTimeoutMs));
    await checkCurrent();
  }
  async function waitResource(parent = signal) {
    let pending = (await checkCurrent()).resourceWait;
    while (pending && Date.parse(pending.until) > currentTime()) {
      parent.throwIfAborted();
      await waitFor(Math.min(pollMs, Math.max(1, Date.parse(pending.until) - currentTime())));
      pending = (await checkCurrent()).resourceWait;
    }
  }
  async function readOnly(phase, operation, parent = signal) {
    for (let retry = 0; ; retry++) {
      await waitResource(parent); parent.throwIfAborted();
      try { return await scope.invoke(phase, operation, callbackTimeoutMs, parent); }
      catch (error) {
        if (signal.aborted || parent.aborted || error instanceof WatcherRunBoundary) throw error;
        const delay = watcherReadRetryDelay(error, retry, pollMs);
        if (delay === null) throw error;
        // No executor replay, no criterion downgrade, no account/network changes.
        const due = currentTime() + delay;
        await call('resource-backoff', { until: new Date(due).toISOString(), phase,
          adapterId: adapter?.id || 'registered-host-resolver',
          reasonCode: String(error.status ?? error.statusCode ?? error.code) });
        if (retry >= 3) throw new WatcherRunBoundary('resource-unavailable', phase);
        await waitResource(parent);
      }
    }
  }
  const services = { now: environment.now, signal,
    verifyEvidence: (subject, context) => readOnly('verification', (s) => adapter.verifyEvidence(subject, { ...context, signal: s }), context.signal || signal),
    reconcileEffects: (subject, context) => readOnly('reconciliation', (s) => adapter.reconcileEffects(subject, { ...context, signal: s }), context.signal || signal) };
  const call = (command, extra = {}, override = {}) => runWatcherStoreCommand(command,
    { ...base, expectedControlEpoch: epoch, ...extra }, { ...services, ...override });

  async function executeClaim(dispatch) {
    const identity = { item: dispatch.item.id, lease: dispatch.lease.token };
    const abort = new AbortController();
    let beatBusy = false; let beatPending = Promise.resolve(); let settling = '';
    const beat = async () => {
      if (beatBusy || signal.aborted || abort.signal.aborted) return;
      beatBusy = true;
      try {
        const mission = await checkCurrent();
        const item = mission.workItems.find((entry) => entry.id === identity.item);
        if (item?.lastAttempt?.contextId === dispatch.lease.contextId
          && ((settling === 'accept' && item.status === 'completed') || (settling === 'wait' && item.status === 'waiting'))) return;
        if (mission.lease?.token !== identity.lease) throw new Error('claim withdrawn');
        if (Date.parse(mission.lease.expiresAt) - currentTime() <= leaseSeconds * 1_000 * 2 / 3) await call('renew', { ...identity, leaseSeconds });
      } catch { abort.abort(new WatcherRunBoundary('claim-withdrawn')); }
      finally { beatBusy = false; }
    };
    const timer = setInterval(() => { if (!beatBusy) beatPending = scope.track(beat()); }, heartbeatMs);
    try {
      return await scope.invoke('attempt', async (s) => {
        const output = dispatch.mode === 'verify' ? { status: 'completed', evidenceCandidate: '' }
          : await adapter.execute(structuredClone(dispatch), { signal: s });
        s.throwIfAborted();
        if (output?.status === 'waiting') {
          settling = 'wait';
          await call('wait', { ...identity, until: output.until, reason: text(output.reason, 'wait reason') }, { signal: s });
          return 'waiting';
        }
        if (output?.status !== 'completed') throw new Error('worker returned no result candidate');
        settling = 'accept';
        await call('accept', { ...identity, evidence: output.evidenceCandidate || '' }, { signal: s });
        return 'accepted';
      }, timeoutMs, abort.signal);
    } catch (error) {
      const mission = (await read()).mission;
      if (mission.status === 'active' && (mission.controlEpoch ?? 0) === epoch && mission.lease?.token === identity.lease) {
        // Cleanup is allowed despite this run's abort, but cannot mutate a newer
        // user control epoch. The store lock rechecks epoch and claim identity.
        if (Date.parse(mission.lease.expiresAt) > currentTime()) {
          await call('fail', { ...identity, reason: 'execution or verification interrupted; independent effect reconciliation required' }, { signal: undefined });
        } else await call('recover', {}, { signal: undefined });
      }
      if (error instanceof WatcherRunBoundary || signal.aborted) throw error;
      return 'reconciliation-required';
    } finally {
      clearInterval(timer); abort.abort(new WatcherRunBoundary('attempt-ended'));
      await beatPending;
    }
  }
  try {
    // A restarted invocation must honor even resolver-level backoff before
    // contacting any host/provider again. Expiry itself remains store-owned.
    await waitResource();
    adapter = typeof adapterSource === 'function'
      ? await readOnly('resolve-adapter', (s) => adapterSource({ signal: s })) : adapterSource;
    requireAdapter(adapter);
    while (ticks < maxTicks) {
      await checkCurrent();
      const selected = await call('tick', { owner: adapter.id, leaseSeconds });
      if (selected.dispatch) {
        ticks++;
        if (selected.dispatch.mode === 'execute') dispatched++;
        const outcome = await executeClaim(selected.dispatch);
        if (outcome === 'accepted') accepted++;
        // Waiting or a settled failure stays in this invocation. The next tick
        // must still honor the stored deadline and independent reconciliation.
        continue;
      }
      const mission = await checkCurrent();
      if (selected.status === 'reconciliation-required') {
        ticks++;
        const item = mission.workItems.find((entry) => entry.status === 'uncertain');
        if (!item) continue; // another owner reconciled before this observation
        await call('reconcile', { item: item.id });
        if ((await checkCurrent()).workItems.find((entry) => entry.id === item.id)?.status === 'uncertain') return result('reconciliation-required');
        continue;
      }
      const due = wakeDeadline(mission, currentTime());
      if (selected.status === 'waiting' || due !== null) {
        await waitFor(Math.min(pollMs, Math.max(1, (due ?? currentTime() + pollMs) - currentTime())));
        continue; // metadata waits do not consume planning/execution budgets
      }
      if (typeof adapter.plan !== 'function') return result('plan-required');
      if (mission.planNoProgress >= 3) return result('planning-stalled');
      ticks++;
      const proposal = await readOnly('planning', (s) => adapter.plan(structuredClone(mission), { signal: s }));
      await checkCurrent();
      if (proposal?.finish === true) {
        await call('complete', { evidence: proposal.evidenceCandidate || '' });
        return result('completed');
      }
      await call('apply-plan', { expectedContractDigest: contractDigest(mission), expectedPlanDigest: planningSubjectDigest(mission), plan: proposal?.items });
      if (!proposal.items.length) return result('plan-required');
    }
    return result('tick-budget-reached');
  } catch (error) {
    const reason = signal.aborted ? signal.reason : error;
    if (!(reason instanceof WatcherRunBoundary)) throw error;
    if (reason.code === 'user-aborted') {
      const mission = (await read()).mission;
      if (mission.status === 'active' && (mission.controlEpoch ?? 0) === epoch) {
        await call('pause', {}, { signal: undefined });
      }
    }
    return result(reason.code === 'user-aborted' ? 'paused' : reason.code, { phase: reason.phase || '', pendingCallbacks: scope.pending() });
  } finally {
    clearInterval(monitor);
    scope.finish();
    // Pending callbacks retain the process owner until they ACTUALLY settle;
    // do not wait forever here or confuse cancellation with process termination.
    void monitorPending;
  }
}
