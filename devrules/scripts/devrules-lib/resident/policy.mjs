import { dayKey, sessionKey } from './contract.mjs';
import { budgetSnapshot, sessionBudget } from './store.mjs';

export function resolveRepoPolicy(policy, repoKey) {
  const name = String(repoKey || '');
  // An explicit assisted entry is the more specific device-owner decision and
  // overrides the blanket read-only default for that repository; the read-only
  // list still protects every repository that was not explicitly opted in.
  if (name && Array.isArray(policy.repos.assisted) && policy.repos.assisted.includes(name)) return 'assisted';
  if (name && policy.repos.readOnly.includes(name)) return 'read-only';
  return policy.repos.default;
}

export function inQuietHours(policy, now = new Date()) {
  const { start, end } = policy.quietHours;
  if (!start || !end) return false;
  const minutes = new Date(now).getHours() * 60 + new Date(now).getMinutes();
  const startMinutes = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5));
  const endMinutes = Number(end.slice(0, 2)) * 60 + Number(end.slice(3, 5));
  if (startMinutes === endMinutes) return false;
  if (startMinutes < endMinutes) return minutes >= startMinutes && minutes < endMinutes;
  return minutes >= startMinutes || minutes < endMinutes;
}

export function allowlistMatches(allowlist, session) {
  if (!Array.isArray(allowlist) || allowlist.length === 0) return false;
  const key = sessionKey(session.sessionFile);
  return allowlist.some((entry) => (
    entry === key
    || entry === session.sessionFile
    || (session.sessionId && (entry === session.sessionId || (entry.length >= 8 && session.sessionId.startsWith(entry))))
  ));
}

// A session that predates the heartbeat bridge has no presence record at all.
// The owner's rule: a recent conversation is still live work and must be served;
// an old one is history and is left alone. `unknownPresenceMaxAgeDays` is the
// dividing line and `adoption.allowUnknownPresence` forces the old behaviour.
function recentWithoutHeartbeat(session, policy, now = new Date()) {
  const lastUserMs = Date.parse(session.lastUserAt || '');
  if (!Number.isFinite(lastUserMs)) return false;
  const maxAgeDays = policy.checks?.unknownPresenceMaxAgeDays ?? 3;
  return new Date(now).getTime() - lastUserMs <= maxAgeDays * 86_400_000;
}

export function operatorReviewReason(session, state) {
  const review = state.sessions[sessionKey(session.sessionFile)]?.review;
  if (!review || review.userEntryId !== session.lastUserEntryId || review.assistantEntryId !== session.lastAssistantEntryId) return '';
  return review.status === 'complete' ? 'request-complete' : review.status === 'continue' ? '' : `review-${review.status}`;
}

// Admission for an assisted operator check: the repository opted in, the
// session is live (the host bridge will consume the directive), the user has
// been quiet long enough but the session is not abandoned, and the check
// budget and cooldown still allow one injection.
function evaluateAssistedCheck({ session, presence, policy, state, now, afterSettlement = false }) {
  const blocked = (reason) => ({ eligible: false, reason, checks: [] });
  if (session.operatorCheckPending) return blocked('check-running');
  const reviewReason = operatorReviewReason(session, state);
  if (reviewReason) return blocked(reviewReason);
  if (!policy.checks?.enabled) return blocked('checks-disabled');
  const allowlisted = allowlistMatches(policy.adoption.allowlist, session);
  const ownerless = presence.state === 'closed' || presence.state === 'stale';
  if (presence.state === 'none' && !allowlisted && !policy.adoption.allowUnknownPresence && !recentWithoutHeartbeat(session, policy, now)) {
    return blocked('stale-no-heartbeat');
  }
  if (!ownerless && presence.state !== 'live' && presence.state !== 'none') {
    return blocked('check-presence-unknown');
  }
  const lastUser = Date.parse(session.lastUserAt || '');
  if (!Number.isFinite(lastUser)) return blocked('no-user-intent');
  const idleMs = new Date(now).getTime() - lastUser;
  if (!afterSettlement && idleMs < policy.checks.minIdleMinutes * 60_000) return blocked('recent-user-activity');
  if (idleMs > policy.checks.maxIdleHours * 3600_000) return blocked('stale-session');
  const budget = budgetSnapshot(state, policy, now);
  if (budget.remaining !== null && budget.remaining <= 0) return blocked('budget-daily-exhausted');
  const entry = state.sessions[sessionKey(session.sessionFile)] || {};
  const today = dayKey(now);
  const checksToday = entry.checksDay === today ? entry.checks || 0 : 0;
  if (policy.checks.maxPerDay !== null && checksToday >= policy.checks.maxPerDay) return blocked('check-budget-exhausted');
  if (!afterSettlement && entry.lastCheckAt && new Date(now).getTime() - Date.parse(entry.lastCheckAt) < policy.checks.cooldownMinutes * 60_000) {
    return blocked('check-cooldown');
  }
  return { eligible: true, reason: 'assisted-check', checks: [], repoPolicy: 'assisted', presence: presence.state };
}

// Pure eligibility decision for one discovered session. The supervisor applies
// the additional async runner-lease check immediately before execution.
export function evaluateSession({ session, presence = { state: 'none' }, policy, state, now = new Date(), afterSettlement = false }) {
  const checks = [];
  const blocked = (reason) => ({ eligible: false, reason, checks });

  if (!policy.enabled || policy.mode === 'off') return blocked('policy-disabled');
  if (state.paused) return blocked('paused');
  if (inQuietHours(policy, now)) return blocked('quiet-hours');
  if (!session.readable) return blocked('unreadable');
  if (session.goalStatus === 'corrupt') return blocked('corrupt');

  const repoPolicy = resolveRepoPolicy(policy, session.repoKey);
  if (repoPolicy === 'off') return blocked('repo-off');
  if (repoPolicy === 'read-only') return blocked('repo-read-only');

  if (session.goalStatus !== 'active' && session.goalStatus !== 'waiting') {
    // A finished goal is normally left alone, but when the owner speaks again
    // after it completed the conversation is live work again: the same idle and
    // budget bounds apply before anything is injected.
    const lastUserMs = Date.parse(session.lastUserAt || '');
    const reengaged = session.goalStatus === 'complete'
      && Number.isFinite(lastUserMs)
      && (session.goalUpdatedAt || 0) * 1000 < lastUserMs;
    const checkable = repoPolicy === 'assisted' || (policy.checks?.homeSessions && session.inRepo === false);
    if (session.goalStatus === 'none' && checkable) {
      // `checks.homeSessions` covers conversations that live outside any repository
      // (the home working directory): the same judge-then-continue directive lane
      // applies, so a stopped conversation no longer waits for the user to type
      // "continue".
      return evaluateAssistedCheck({ session, presence, policy, state, now, afterSettlement });
    }
    if (reengaged && checkable) {
      return evaluateAssistedCheck({ session, presence, policy, state, now, afterSettlement });
    }
    return blocked(session.goalStatus === 'none' ? 'no-goal' : `goal-${session.goalStatus}`);
  }
  if (session.goalStatus === 'waiting') {
    const dueAt = Number(session.waitingDeadlineAt) * 1000;
    if (!Number.isFinite(dueAt) || dueAt > new Date(now).getTime()) return blocked('waiting-not-due');
  }

  const budget = budgetSnapshot(state, policy, now);
  checks.push({ id: 'budget-daily', remaining: budget.remaining });
  if (budget.remaining !== null && budget.remaining <= 0) return blocked('budget-daily-exhausted');
  const perSession = sessionBudget(state, policy, sessionKey(session.sessionFile), now);
  checks.push({ id: 'budget-session', remaining: perSession.remaining });
  if (perSession.remaining !== null && perSession.remaining <= 0) return blocked('budget-session-exhausted');
  if (perSession.cooldownUntil && Date.parse(perSession.cooldownUntil) > new Date(now).getTime()) {
    return blocked('cooldown');
  }

  if (presence.state === 'live') return blocked('presence-live');
  const allowlisted = allowlistMatches(policy.adoption.allowlist, session);
  // Goal adoption stays strict: it launches a goal runner, and an unknown owner
  // there is a double-write risk rather than a convenience problem.
  if (presence.state === 'none' && !allowlisted && !policy.adoption.allowUnknownPresence) {
    return blocked('presence-unknown');
  }

  return {
    eligible: true,
    reason: session.goalStatus === 'waiting' ? 'goal-waiting-expired' : 'goal-active',
    checks,
    allowlisted,
    repoPolicy,
  };
}
