import { reconcileSource } from './source-safety-reconcile.mjs';
import { recordCarryOver } from './git-carry-over.mjs';
import { currentDeviceId } from './device-registry.mjs';
import { sourceSyncContinuation } from './source-maintenance-continuation.mjs';

export function publicSourceSync(result, carryOver) {
  if (!result || typeof result !== 'object') {
    const invalid = { status: 'failed', applied: false, reason: 'invalid source reconcile result' };
    return { ...invalid, continuation: sourceSyncContinuation(invalid) };
  }
  const fingerprint = result.after?.fingerprint || result.before?.fingerprint;
  const observation = {
    status: String(result.status || 'unknown'),
    applied: result.applied === true,
    operation: result.operation || '',
    repo: result.repo || '',
    workSettlement: (result.after || result.before)?.hasUniqueLocalContent ? 'pending' : 'not-verified',
    ...(result.checkpoint?.checkpointId ? { checkpointId: result.checkpoint.checkpointId } : {}),
    ...(fingerprint ? { sourceFingerprint: fingerprint } : {}),
    ...(Array.isArray(result.blockers) && result.blockers.length ? { blockers: result.blockers } : {}),
    ...(Array.isArray(result.actions) && result.actions.length ? { actions: result.actions } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    ...(carryOver ? { carryOver } : {}),
  };
  return { ...observation, continuation: sourceSyncContinuation(observation) };
}

export async function attachAppliedSourceSync(result, runtime, options = {}) {
  if (options.apply !== true) return result;
  if (!['pass', 'up-to-date'].includes(result?.status)) {
    return {
      ...result,
      sourceSync: { status: 'skipped', applied: false, reason: 'runtime update did not complete successfully' },
    };
  }
  const sourceRoot = runtime?.sourceRoot;
  if (!sourceRoot) {
    return {
      ...result,
      sourceSync: { status: 'skipped', applied: false, reason: 'no configured sourceRoot' },
    };
  }
  const reconcile = options.reconcileSource || reconcileSource;
  try {
    const synced = await reconcile(sourceRoot, {
      apply: true,
      homeDir: options.homeDir,
      env: options.env,
      fetchTimeout: options.fetchTimeout,
    });
    let carryOver;
    // Injected reconciliation is used by isolated tests; production uses the real
    // read-only observer and local ledger, never a remote write.
    if (!options.reconcileSource || options.recordCarryOver) {
      try {
        const record = await (options.recordCarryOver || recordCarryOver)(sourceRoot, { apply: true, deviceId: currentDeviceId() });
        carryOver = { settlement: record.settlement, outstandingCount: record.outstandingCount, coverage: record.coverage };
      } catch {
        carryOver = { settlement: 'unknown', reason: 'carry-over observation unavailable; prior records retained' };
      }
    }
    return { ...result, sourceSync: publicSourceSync(synced, carryOver) };
  } catch (error) {
    return {
      ...result,
      sourceSync: publicSourceSync({
        status: 'failed',
        applied: false,
        reason: error?.message || String(error),
      }),
    };
  }
}
