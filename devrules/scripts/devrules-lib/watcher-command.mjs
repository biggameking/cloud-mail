import fs from 'node:fs/promises';
import path from 'node:path';
import { runWatcherStoreCommand } from './watcher-store.mjs';
import { runWatcherStorageCommand, WATCHER_STORAGE_ACTIONS } from './watcher-storage.mjs';
import { runWatcherRecoveryCommand, WATCHER_RECOVERY_ACTIONS } from './watcher-recovery.mjs';
import { runWatcherSupervisor } from './watcher-supervisor.mjs';
import { parseWatcherArgs, watcherUsage, WATCHER_INPUT_FIELDS } from './watcher-arguments.mjs';

async function mergeInput(options) {
  if (!options.input) return options;
  const inputPath = path.resolve(options.input);
  const stat = await fs.lstat(inputPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024) throw new Error('--input must be a bounded regular JSON file');
  const value = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('--input JSON must be an object');
  for (const key of Object.keys(value)) if (!WATCHER_INPUT_FIELDS.has(key)) throw new Error(`input cannot set ${key}`);
  return { ...value, ...options };
}
export function renderWatcherResult(result) {
  const lines = [`Super Watcher ${result.command || 'run'}: ${String(result.status || 'unknown').toUpperCase()}`];
  const summary = result.summary || result.mission;
  if (summary?.id) lines.push(`Mission: ${summary.id}; state=${summary.status}`);
  if (result.dispatch) {
    lines.push(`Dispatch ${result.dispatch.item.id}; mode=${result.dispatch.mode}; fence=${result.dispatch.lease.fence}; lease=${result.dispatch.lease.token}`);
    lines.push(result.dispatch.executionBoundary);
  }
  if (result.missions) for (const mission of result.missions) lines.push(`- ${mission.id}: ${mission.status}`);
  if (result.reason) lines.push(result.reason);
  if (result.backupId) lines.push(`Backup: ${result.backupId}`);
  if (result.currentState) lines.push(`Current state: ${result.currentState}`);
  if (result.beforeBytes !== undefined) lines.push(`State bytes: ${result.beforeBytes} -> ${result.afterBytes}`);
  if (result.requiresReview) lines.push(result.requiresReview);
  if (result.recoveryBarrier) lines.push('Recovery quarantine: task execution and acceptance are disabled.');
  for (const snapshot of result.snapshots || []) lines.push(`${snapshot.id}: ${snapshot.status}`);
  if (result.phase) lines.push(`Phase: ${result.phase}`);
  if (result.pendingCallbacks) lines.push(`Pending callbacks: ${result.pendingCallbacks}; no takeover until actual settlement.`);
  if (result.mission?.resourceWait) lines.push(`Resource wake: ${result.mission.resourceWait.until}`);
  for (const issue of result.issues || []) lines.push(`- issue: ${issue}`);
  for (const advisory of result.advisories || []) lines.push(`- advisory: ${advisory}`);
  return lines.join('\n');
}
export async function runWatcherCli(argv, io = {}) {
  const stdout = io.stdout || ((value) => process.stdout.write(value));
  const parsed = parseWatcherArgs(argv, { slash: io.slash === true });
  if (parsed.options.help) {
    stdout(`${watcherUsage(io.slash ? '/watcher' : 'devrules watcher')}\n`);
    return { exitCode: 0, status: 'help' };
  }
  const options = await mergeInput(parsed.options);
  const { json, input, help, state, adapter: adapterId, maxTicks, pollMs, heartbeatMs, timeoutMs, callbackTimeoutMs, maxRunMs, allowedPaths, ...storeOptions } = options;
  if (state) storeOptions.stateFile = state;
  // Local store defaults and services are installed by the host, never input JSON.
  const effective = { ...(io.storeOptions || {}), ...storeOptions };
  let result;
  if (WATCHER_RECOVERY_ACTIONS.includes(parsed.action)) {
    if (input) throw new Error('recovery operations do not accept --input');
    result = await runWatcherRecoveryCommand(parsed.action, effective, { ...(io.services || {}), signal: io.environment?.signal || io.services?.signal });
  } else if (WATCHER_STORAGE_ACTIONS.includes(parsed.action)) {
    if (input) throw new Error('storage operations accept named flags only, not --input');
    result = await runWatcherStorageCommand(parsed.action, effective, io.services || {});
  } else if (parsed.action === 'run') {
    const adapter = effective.apply && typeof io.resolveAdapter === 'function'
      ? ({ signal }) => io.resolveAdapter(adapterId, { ...effective, allowedPaths, signal })
      : adapterId && io.adapters instanceof Map ? io.adapters.get(adapterId) : null;
    if (effective.apply && !adapter) throw new Error('run requires an explicitly registered host adapter; no adapter is installed by this command');
    result = await runWatcherSupervisor({ ...effective, maxTicks, pollMs, heartbeatMs, timeoutMs, callbackTimeoutMs, maxRunMs }, adapter, io.environment || {});
  } else if (parsed.action === 'adopt-goal') {
    if (typeof io.adoptGoal !== 'function') throw new Error('adopt-goal requires the current native Goal host');
    if (input || options.objective || options.criteria || options.goalRef) throw new Error('adopt-goal copies the exact native contract; do not supply replacement requirements');
    const description = await io.adoptGoal();
    result = await runWatcherStoreCommand('init', { ...effective, ...description }, io.services || {});
  } else result = await runWatcherStoreCommand(parsed.action, effective, io.services || {});
  stdout(json ? `${JSON.stringify(result, null, 2)}\n` : `${renderWatcherResult(result)}\n`);
  return { exitCode: ['recovery-blocked', 'recovery-reviewable', 'recovery-quarantined', 'blocked', 'failed', 'migration-required', 'reconciliation-required', 'planning-stalled', 'plan-required', 'tick-budget-reached', 'run-budget-reached', 'callback-timeout', 'callbacks-draining', 'runner-busy', 'resource-unavailable', 'state-unavailable', 'control-withdrawn', 'control-changed', 'claim-withdrawn'].includes(result.status) ? 1 : 0,
    status: result.status, result };
}
