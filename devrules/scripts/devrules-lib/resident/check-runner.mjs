import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  acquireGoalRunnerLease,
  releaseGoalRunnerLease,
  renewGoalRunnerLease,
} from '../goal-runner-lease.mjs';
import { buildOperatorCheckDirective, readReceipt, writeDirective } from './directive.mjs';
import { piSpawnEnv } from './mission-runner.mjs';
import { presenceState } from './presence.mjs';
import { writeSettledDirective } from './settled-inbox.mjs';
import { saveOperatorReview } from './store.mjs';

const CHECK_LEASE_GOAL_ID = 'resident-operator-check';

function observeJsonl(stream, onEvent) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    while (true) {
      const newline = buffer.indexOf('\n');
      if (newline < 0) break;
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      try {
        onEvent(JSON.parse(line));
      } catch {
        // Pi diagnostics may write non-protocol text on broken hosts.
      }
    }
  });
}

// Offline operator check: place one single-use directive in the mailbox, then
// launch the session headlessly so its host bridge consumes the directive on
// session_start. Only ownerless sessions reach this lane (the caller gates on
// presence), the run is lease-fenced, bounded, and never passes --approve.
export async function runOperatorCheck({
  paths,
  sessionFile,
  sessionId = '',
  cwd = process.cwd(),
  homeDir = os.homedir(),
  piCommand = 'pi',
  timeoutMs = 300_000,
  heartbeatMs = 15_000,
  spawnProcess = spawn,
  leaseOptions = {},
  now = new Date(),
  signal,
  directive: suppliedDirective,
  tools,
} = {}) {
  const resolved = await fs.realpath(path.resolve(sessionFile));
  const directive = suppliedDirective || buildOperatorCheckDirective({ sessionFile: resolved, sessionId, now });
  const lease = await acquireGoalRunnerLease({
    ...leaseOptions,
    sessionFile: resolved,
    goalId: CHECK_LEASE_GOAL_ID,
  });
  let child = null;
  let heartbeat = null;
  let settle = null;
  const abort = () => {
    try {
      child?.stdin?.end();
    } catch {
      // The close/error path settles the promise.
    }
  };
  const timeout = () => {
    abort();
    settle?.({ status: 'aborted', reason: 'timeout' });
  };
  const timer = setTimeout(timeout, Math.max(1000, timeoutMs));
  const onAbort = () => {
    abort();
    settle?.({ status: 'aborted', reason: 'aborted' });
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    // The caller's presence snapshot can become stale while acquiring the lease.
    if ((await presenceState(paths, resolved)).state === 'live') {
      return { ticket: directive.ticket, sessionFile: resolved, status: 'declined', reason: 'presence-live', receipt: null };
    }
    if (suppliedDirective) await writeSettledDirective(paths, resolved, directive);
    else await writeDirective(paths, resolved, directive);
    const args = ['--mode', 'rpc', '--session', resolved];
    if (Array.isArray(tools)) args.push('--tools', tools.join(','));
    child = spawnProcess(piCommand, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: { ...piSpawnEnv({ homeDir }), DEVRULES_RESIDENT_CHECK: '1' },
      windowsHide: true,
    });
    heartbeat = setInterval(() => {
      renewGoalRunnerLease(lease).catch(() => {});
    }, Math.max(1000, heartbeatMs));
    heartbeat.unref?.();
    const outcome = await new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        settle = null;
        abort();
        resolve(result);
      };
      settle = finish;
      child.once('error', (error) => finish({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
      child.once('close', async (code) => {
        // Process exit can beat the async agent_settled receipt read. Resolve
        // the same ticket before reporting an unconsumed exit; finish still
        // preserves a timeout/abort that has already won.
        const receipt = await readReceipt(paths, resolved).catch(() => null);
        if (receipt?.ticket === directive.ticket && ['consumed', 'declined'].includes(receipt.status)) {
          finish({ status: receipt.status, reason: receipt.reason || (receipt.status === 'consumed' ? 'operator-check' : 'declined') });
        } else {
          finish({ status: 'exited', reason: `exit-${code ?? 'null'}` });
        }
      });
      observeJsonl(child.stdout, async (event) => {
        if (event?.type !== 'agent_settled' || settled) return;
        const receipt = await readReceipt(paths, resolved).catch(() => null);
        if (receipt && receipt.ticket === directive.ticket) {
          finish(receipt.status === 'consumed'
            ? { status: 'consumed', reason: receipt.reason || 'operator-check' }
            : { status: 'declined', reason: receipt.reason || 'declined' });
          return;
        }
        // A live owner consumed nothing yet; a later settle can still carry the
        // receipt, so only the bounded timeout ends a silent run.
      });
    });
    const closed = new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      const closeTimer = setTimeout(resolve, outcome.status === 'aborted' ? 1000 : 5000);
      child.once('close', () => {
        clearTimeout(closeTimer);
        resolve();
      });
    });
    abort();
    await closed;
    const receipt = await readReceipt(paths, resolved).catch(() => null);
    const review = outcome.status === 'consumed' ? await saveOperatorReview(paths, resolved, directive.ticket) : null;
    return {
      review,
      ticket: directive.ticket,
      sessionFile: resolved,
      ...outcome,
      receipt: receipt && receipt.ticket === directive.ticket ? receipt : null,
    };
  } catch (error) {
    abort();
    return {
      ticket: directive.ticket,
      sessionFile: resolved,
      status: 'failed',
      reason: error instanceof Error ? error.message : String(error),
      receipt: null,
    };
  } finally {
    clearTimeout(timer);
    if (heartbeat) clearInterval(heartbeat);
    signal?.removeEventListener('abort', onAbort);
    try {
      await releaseGoalRunnerLease(lease);
    } catch {
      // A failed release leaves an ownerless lease that the next liveness check
      // treats as inactive once this process exits.
    }
  }
}
