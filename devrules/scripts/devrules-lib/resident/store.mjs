import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from '../safe-files.mjs';
import { branchEntriesFromSessionJsonl } from '../goal/replay.mjs';
import { operatorReviewFromBranch } from './directive.mjs';
import {
  dayKey,
  emptyResidentState,
  normalizeResidentState,
  rollResidentDay,
} from './contract.mjs';

export async function loadResidentState(paths, { now = new Date() } = {}) {
  let raw = null;
  let exists = true;
  try {
    raw = JSON.parse(await fs.readFile(paths.statePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      exists = false;
    } else {
      return {
        state: emptyResidentState(now),
        exists: true,
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
  if (!exists) return { state: emptyResidentState(now), exists: false, valid: true, error: '' };
  const state = normalizeResidentState(raw, now);
  if (!state) {
    return { state: emptyResidentState(now), exists: true, valid: false, error: 'resident state record is invalid' };
  }
  return { state: rollResidentDay(state, now), exists: true, valid: true, error: '' };
}

export async function saveResidentState(paths, state, now = new Date()) {
  const normalized = normalizeResidentState({ ...emptyResidentState(now), ...state }, now);
  if (!normalized) throw new Error('resident state record is invalid');
  normalized.updatedAt = new Date(now).toISOString();
  await atomicWriteFile(paths.statePath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
  return normalized;
}

// Several writers touch the same state file (the timer tick, an on-demand
// command, the watchdog audit). A plain load-modify-save loses whichever update
// lands second, so mutations re-read the current file under a lock, apply the
// change to that copy and write it back.
export async function updateResidentState(paths, mutate, { now = new Date(), waitMs = 10_000 } = {}) {
  return withFileLock(`${paths.statePath}.lock`, async () => {
    const { state, valid } = await loadResidentState(paths, { now });
    if (!valid) throw new Error('resident state is invalid; refusing to overwrite it');
    await mutate(state);
    await saveResidentState(paths, state, now);
    return state;
  }, { waitMs, retryDelayMs: 25, staleMs: 120_000 });
}

export async function appendResidentLog(paths, record) {
  await fs.mkdir(path.dirname(paths.logPath), { recursive: true, mode: 0o700 });
  const line = `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-resident-log',
    ts: new Date().toISOString(),
    ...record,
  })}\n`;
  await fs.appendFile(paths.logPath, line, { mode: 0o600 });
}

export async function readResidentLog(paths, { limit = 20 } = {}) {
  let text = '';
  try {
    text = await fs.readFile(paths.logPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const lines = text.split('\n').filter(Boolean);
  return lines.slice(-Math.max(1, Math.min(200, limit))).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

export function budgetSnapshot(state, policy, now = new Date()) {
  const today = dayKey(now);
  const globalRounds = state.budget.day === today ? state.budget.rounds : 0;
  return {
    day: today,
    rounds: globalRounds,
    dailyRounds: policy.budget.dailyRounds,
    remaining: policy.budget.dailyRounds === null ? null : Math.max(0, policy.budget.dailyRounds - globalRounds),
  };
}

export function sessionBudget(state, policy, sessionKeyValue, now = new Date()) {
  const today = dayKey(now);
  const entry = state.sessions[sessionKeyValue] || { day: today, rounds: 0, failures: 0, cooldownUntil: '' };
  const rounds = entry.day === today ? entry.rounds : 0;
  return {
    rounds,
    perSessionDailyRounds: policy.budget.perSessionDailyRounds,
    remaining: policy.budget.perSessionDailyRounds === null ? null : Math.max(0, policy.budget.perSessionDailyRounds - rounds),
    cooldownUntil: entry.cooldownUntil || '',
  };
}

export function recordAdoption(state, sessionKeyValue, now = new Date()) {
  const today = dayKey(now);
  if (state.budget.day !== today) state.budget = { day: today, rounds: 0 };
  state.budget.rounds += 1;
  const entry = state.sessions[sessionKeyValue] || { day: today, rounds: 0, failures: 0, cooldownUntil: '' };
  if (entry.day !== today) {
    entry.day = today;
    entry.rounds = 0;
  }
  entry.rounds += 1;
  entry.failures = 0;
  state.sessions[sessionKeyValue] = entry;
  return entry;
}

export function recordFailure(state, sessionKeyValue, { maxConsecutiveFailures, cooldownHours }, now = new Date()) {
  const today = dayKey(now);
  const entry = state.sessions[sessionKeyValue] || { day: today, rounds: 0, failures: 0, cooldownUntil: '' };
  entry.failures += 1;
  if (entry.failures >= maxConsecutiveFailures) {
    entry.cooldownUntil = new Date(new Date(now).getTime() + cooldownHours * 3600_000).toISOString();
    entry.failures = 0;
  }
  state.sessions[sessionKeyValue] = entry;
  return entry;
}

export function recordCheck(state, sessionKeyValue, { ticket = '', now = new Date() } = {}) {
  const today = dayKey(now);
  if (state.budget.day !== today) state.budget = { day: today, rounds: 0 };
  state.budget.rounds += 1;
  const entry = state.sessions[sessionKeyValue] || {};
  if (entry.checksDay !== today) {
    entry.checksDay = today;
    entry.checks = 0;
  }
  entry.checks = (entry.checks || 0) + 1;
  entry.lastCheckAt = new Date(now).toISOString();
  entry.lastCheckTicket = ticket;
  state.sessions[sessionKeyValue] = entry;
  return entry;
}

export async function saveOperatorReview(paths, sessionFile, ticket, { now = new Date(), previewBranch } = {}) {
  sessionFile = await fs.realpath(sessionFile);
  const stat = await fs.stat(sessionFile);
  if (!stat.isFile() || stat.size > 128 * 1024 * 1024) throw new Error('unreadable review session');
  const review = operatorReviewFromBranch(previewBranch || branchEntriesFromSessionJsonl(await fs.readFile(sessionFile, 'utf8')));
  if (!review || review.ticket !== ticket) return null;
  const { sessionKey } = await import('./contract.mjs');
  const saved = await updateResidentState(paths, (state) => {
    const key = sessionKey(sessionFile);
    const entry = state.sessions[key] || {};
    const prior = entry.review;
    if (prior?.userEntryId === review.userEntryId && prior.assistantEntryId === review.assistantEntryId) return;
    const repeated = review.status === 'continue' && prior?.userEntryId === review.userEntryId && prior.progressHash === review.progressHash;
    entry.review = { userEntryId: review.userEntryId, assistantEntryId: review.assistantEntryId,
      status: repeated ? 'no-progress' : review.status, progressHash: review.progressHash };
    state.sessions[key] = entry;
  }, { now });
  return saved.sessions[sessionKey(sessionFile)].review;
}

export function clearCheckTicket(state, sessionKeyValue) {
  const entry = state.sessions[sessionKeyValue];
  if (!entry) return;
  entry.lastCheckTicket = '';
}

export function clearFailure(state, sessionKeyValue) {
  const entry = state.sessions[sessionKeyValue];
  if (!entry) return;
  entry.failures = 0;
  entry.cooldownUntil = '';
}

export function setPaused(state, paused, { reason = '', now = new Date() } = {}) {
  state.paused = paused;
  state.pausedAt = paused ? new Date(now).toISOString() : '';
  state.pausedReason = paused ? String(reason || '').slice(0, 300) : '';
  return state;
}
