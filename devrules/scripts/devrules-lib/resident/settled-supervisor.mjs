import fs from 'node:fs/promises';
import path from 'node:path';

import { residentPaths, sessionKey } from './contract.mjs';
import { discoverSession } from './discovery.mjs';
import { evaluateSession } from './policy.mjs';
import { presenceState } from './presence.mjs';
import { loadResidentState, updateResidentState, recordCheck, appendResidentLog } from './store.mjs';
import { buildOperatorCheckDirective, readReceipt } from './directive.mjs';
import { runOperatorCheck } from './check-runner.mjs';
import { inspectGoalRunnerLease } from '../goal-runner-lease.mjs';
import { SETTLED_KIND, settledInboxPath, readSettledEvent, updateSettledEvent, sessionAnchor, matchesSettledAnchor, writeSettledDirective } from './settled-inbox.mjs';

function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
}

async function loadPolicy(paths) {
  const { normalizeResidentPolicy } = await import('./contract.mjs');
  return normalizeResidentPolicy(JSON.parse(await fs.readFile(paths.policyPath, 'utf8')));
}

// The event is a wake-up hint, not authority. Revalidate the exact branch,
// configured scope, budget, presence and existing runner lease at dispatch.
export async function dispatchSettled({ paths = residentPaths(), sessionFile, now = new Date(), runner = runOperatorCheck, policy: suppliedPolicy, pidProbe = pidAlive, requested = false } = {}) {
  const file = await fs.realpath(path.resolve(sessionFile));
  let event = await readSettledEvent(paths, file);
  if (!event || !['pending', 'issued', 'dispatching'].includes(event.status)) return { status: 'unchanged', reason: event?.status || 'no-event' };
  if (event.status === 'dispatching' && pidProbe(event.dispatchPid)) return { status: 'deferred', reason: 'dispatch-running' };
  const receipt = event.ticket ? await readReceipt(paths, file) : null;
  if (event.ticket && receipt?.ticket === event.ticket && ['consumed', 'declined'].includes(receipt.status)) {
    await updateSettledEvent(paths, file, (e) => e?.id === event.id ? { ...e, status: receipt.status, reason: receipt.reason } : null);
    return { status: receipt.status, reason: receipt.reason, ticket: event.ticket };
  }
  const anchor = await sessionAnchor(file);
  if (!matchesSettledAnchor(event, anchor)) {
    await updateSettledEvent(paths, file, (e) => e?.id === event.id ? { ...e, status: 'superseded', reason: 'branch-changed' } : null);
    return { status: 'superseded', reason: 'branch-changed' };
  }
  const session = await discoverSession(file);
  if (session.sessionId !== event.sessionId) throw new Error('settled session mismatch');
  if (['active', 'waiting', 'managed-run'].includes(session.goalStatus)) return { status: 'deferred', reason: 'goal-owned' };
  const policy = suppliedPolicy || await loadPolicy(paths);
  const presence = await presenceState(paths, file, { now });
  if ((await inspectGoalRunnerLease({ sessionFile: file })).active) return { status: 'deferred', reason: 'runner-busy' };
  const stateLoad = await loadResidentState(paths, { now });
  if (!stateLoad.valid) return { status: 'deferred', reason: 'invalid-state' };
  let reason = '';
  let reserved = false;
  const directive = { ...buildOperatorCheckDirective({ sessionFile: file, sessionId: event.sessionId, now }), kind: SETTLED_KIND, eventId: event.id, userEntryId: event.userEntryId, assistantEntryId: event.assistantEntryId };
  if (event.ticket) directive.ticket = event.ticket;
  let claimed = false;
  const eventId = event.id;
  event = await updateSettledEvent(paths, file, (e) => {
    if (e?.id !== eventId || !['pending', 'issued', 'dispatching'].includes(e.status) || (e.status === 'dispatching' && pidProbe(e.dispatchPid))) return null;
    claimed = true;
    return { ...e, ticket: directive.ticket, status: 'dispatching', dispatchPid: process.pid };
  });
  if (!claimed) return { status: 'deferred', reason: 'dispatch-running' };
  // Serialize budget admission with the existing state owner. An issued live
  // directive reused after shutdown spends exactly one check, not two.
  await updateResidentState(paths, (fresh) => {
    const decision = evaluateSession({ session, presence, policy, state: fresh, now, afterSettlement: true });
    const alreadyReserved = fresh.sessions[sessionKey(file)]?.lastCheckTicket === directive.ticket;
    if (alreadyReserved && (decision.eligible || ['budget-daily-exhausted', 'check-budget-exhausted', 'check-cooldown'].includes(decision.reason))) {
      reserved = true;
    } else if (decision.eligible || (requested && ['budget-daily-exhausted', 'check-budget-exhausted'].includes(decision.reason))) {
      // The existing on-demand check contract lets an exact owner request
      // replace numeric check budgets, never scope, pause or presence gates.
      recordCheck(fresh, sessionKey(file), { ticket: directive.ticket, now });
      reserved = true;
    } else reason = decision.reason;
  }, { now });
  if (!reserved) {
    await updateSettledEvent(paths, file, (e) => e?.id === event.id ? { ...e, status: 'pending', dispatchPid: 0, ticket: '', reason } : null);
    return { status: 'deferred', reason };
  }
  let result;
  if (presence.state === 'live') {
    await writeSettledDirective(paths, file, directive);
    result = { status: 'issued', lane: 'live', ticket: directive.ticket };
  } else {
    try {
      result = await runner({ paths, sessionFile: file, sessionId: event.sessionId, cwd: session.cwd, piCommand: policy.piCommand || paths.defaultPiCommand, timeoutMs: policy.checks.timeoutMinutes * 60_000, now, directive, tools: event.tools });
    } catch {
      const busy = (await inspectGoalRunnerLease({ sessionFile: file })).active;
      result = { status: busy ? 'pending' : 'failed', reason: busy ? 'runner-busy' : 'check-launch-failed', ticket: directive.ticket };
    }
    result.lane = 'offline';
  }
  const status = result.reason === 'presence-live' ? 'pending' : result.status;
  await updateSettledEvent(paths, file, (e) => e?.id === event.id ? { ...e, status, reason: result.reason || '', dispatchPid: 0 } : null);
  await appendResidentLog(paths, { action: 'settled-check', sessionKey: event.sessionKey, eventId: event.id, ticket: directive.ticket, status, lane: result.lane, reason: result.reason || '', requested });
  return { ...result, status, sessionKey: event.sessionKey, eventId: event.id };
}

// Invoked by the existing timer as recovery for a missed wake-up or a closed
// print/RPC process. No second scheduler and no global service restart.
export async function drainSettled({ paths = residentPaths(), maxActions = 1, ...options } = {}) {
  const names = await fs.readdir(paths.mailboxDir).catch((e) => { if (e.code === 'ENOENT') return []; throw e; });
  const results = [];
  for (const name of names.filter((s) => /^[a-f0-9]{24}\.settled\.json$/.test(s)).sort()) {
    if (results.filter((r) => !['unchanged', 'deferred'].includes(r.status)).length >= maxActions) break;
    try {
      const entry = path.join(paths.mailboxDir, name);
      const stat = await fs.lstat(entry);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32_768) throw new Error('invalid settled inbox');
      const raw = JSON.parse(await fs.readFile(entry, 'utf8'));
      if (path.basename(settledInboxPath(paths, raw.sessionFile)) !== name) throw new Error('settled path mismatch');
      results.push(await dispatchSettled({ ...options, paths, sessionFile: raw.sessionFile }));
    } catch {
      results.push({ status: 'blocked', reason: 'invalid-settled-event', sessionKey: name.slice(0, 24) });
    }
  }
  return results;
}
