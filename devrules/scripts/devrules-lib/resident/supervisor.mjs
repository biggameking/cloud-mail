import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectGoalRunnerLease } from '../goal-runner-lease.mjs';
import {
  defaultResidentPolicy,
  normalizeResidentPolicy,
  residentPaths,
  sessionKey,
} from './contract.mjs';
import { discoverSession, discoverSessions } from './discovery.mjs';
import { buildOperatorCheckDirective, readReceipt, writeDirective, pendingOperatorCheck } from './directive.mjs';
import { executeAdoption } from './executor.mjs';
import { runOperatorCheck } from './check-runner.mjs';
import { drainSettled, dispatchSettled } from './settled-supervisor.mjs';
import { evaluateSession } from './policy.mjs';
import { presenceState, prunePresence } from './presence.mjs';
import {
  briefDue,
  loadBrief,
  readProfile,
  renderBrief,
  writeBrief,
} from './brief.mjs';
import { loadAgents, notifyViaAgent } from './agents.mjs';
import {
  loadUnderstanding,
  ownedLocalRepoScope,
  refreshLocalRepos,
  saveUnderstanding,
  scanUnderstanding,
  understandingSummary,
} from './understanding.mjs';
import { missionAdmission, missionSignalHash, modelAllowed, runMissionAdvance } from './mission-runner.mjs';
import { deliverMissionFeedback } from './feedback.mjs';
import { reflectionDue, runResidentReflection } from './reflect.mjs';
import { loadSurprises, surpriseMissions } from './surprises.mjs';
import { loadResearch, researchMissions } from './research.mjs';
import { addEscalation } from './escalations.mjs';

const USAGE_LIMIT_BACKOFF_MS = 60 * 60_000;
import {
  loadEscalations,
  markEscalationsNotified,
  openEscalations,
} from './escalations.mjs';
import {
  loadPortfolio,
  loadWorkspaceRoots,
  portfolioDue,
  portfolioSummary,
  savePortfolio,
  scanPortfolio,
} from './portfolio.mjs';
import {
  appendResidentLog,
  budgetSnapshot,
  clearCheckTicket,
  clearFailure,
  loadResidentState,
  readResidentLog,
  recordAdoption,
  recordCheck,
  recordFailure,
  setPaused,
  updateResidentState,
} from './store.mjs';
import { defaultSessionsRoot } from './executor.mjs';

export { defaultSessionsRoot } from './executor.mjs';

export async function loadResidentPolicy(paths) {
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(paths.policyPath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { policy: defaultResidentPolicy(), exists: false, valid: true, error: '' };
    }
    return { policy: defaultResidentPolicy(), exists: true, valid: false, error: 'resident policy is unreadable' };
  }
  try {
    return { policy: normalizeResidentPolicy(raw), exists: true, valid: true, error: '' };
  } catch (error) {
    return {
      policy: defaultResidentPolicy(),
      exists: true,
      valid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function saveResidentPolicy(paths, policy) {
  const { atomicWriteFile } = await import('../safe-files.mjs');
  const normalized = normalizeResidentPolicy(policy);
  await atomicWriteFile(paths.policyPath, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
  return normalized;
}

function compactSession(session) {
  return {
    sessionFile: session.sessionFile,
    sessionId: session.sessionId || '',
    cwd: session.cwd || '',
    repoKey: session.repoKey || '',
    inRepo: session.inRepo === true,
    goalStatus: session.goalStatus || 'unreadable',
    goalId: session.goalId || '',
    goalObjective: session.goalObjective ? session.goalObjective.slice(0, 200) : '',
    goalUpdatedAt: session.goalUpdatedAt || 0,
    waitingDeadlineAt: session.waitingDeadlineAt || 0,
    lastUserAt: session.lastUserAt || '',
    lastUserEntryId: session.lastUserEntryId || '',
    lastAssistantEntryId: session.lastAssistantEntryId || '',
    operatorCheckPending: session.operatorCheckPending === true,
    evidenceCount: session.evidenceCount || 0,
    criteriaCount: session.criteriaCount || 0,
  };
}

export async function residentScan(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const stateLoad = options.stateLoad || await loadResidentState(paths, { now });
  const sessionsRoot = options.sessionsRoot || defaultSessionsRoot(options.homeDir);
  const sessions = options.sessions || await discoverSessions({ sessionsRoot });
  const inventory = [];
  for (const session of sessions) {
    const presence = session.readable
      ? await presenceState(paths, session.sessionFile, { now, pidProbe: options.pidProbe })
      : { state: 'none', record: null };
    let leaseActive = false;
    if (session.goalStatus === 'active' || session.goalStatus === 'waiting') {
      try {
        leaseActive = Boolean((await inspectGoalRunnerLease({
          sessionFile: session.sessionFile,
          pidAlive: options.pidProbe,
        }))?.active);
      } catch {
        leaseActive = false;
      }
    }
    const evaluation = evaluateSession({
      session,
      presence,
      policy: policyLoad.policy,
      state: stateLoad.state,
      now,
    });
    const ticket = stateLoad.state.sessions[sessionKey(session.sessionFile)]?.lastCheckTicket;
    if (evaluation.eligible && evaluation.reason === 'assisted-check' && await pendingOperatorCheck(paths, session.sessionFile, ticket, now)) {
      evaluation.eligible = false;
      evaluation.reason = 'check-pending';
    }
    inventory.push({
      ...compactSession(session),
      readable: session.readable !== false,
      presence: presence.state,
      runningLease: leaseActive,
      eligible: evaluation.eligible,
      reason: leaseActive && evaluation.eligible ? 'runner-busy' : evaluation.reason,
      allowlisted: Boolean(evaluation.allowlisted),
    });
  }
  return {
    policy: policyLoad,
    state: stateLoad,
    paths,
    sessionsRoot,
    inventory,
  };
}

function sortActions(actions) {
  return [...actions].sort((left, right) => {
    const leftCheck = left.reason === 'assisted-check' ? 1 : 0;
    const rightCheck = right.reason === 'assisted-check' ? 1 : 0;
    if (leftCheck !== rightCheck) return leftCheck - rightCheck;
    const leftWaiting = left.reason === 'goal-waiting-expired' ? 0 : 1;
    const rightWaiting = right.reason === 'goal-waiting-expired' ? 0 : 1;
    if (leftWaiting !== rightWaiting) return leftWaiting - rightWaiting;
    if (leftCheck === 1) return Date.parse(left.lastUserAt || 0) - Date.parse(right.lastUserAt || 0);
    return (left.goalUpdatedAt || 0) - (right.goalUpdatedAt || 0);
  });
}

export async function residentPlan(options = {}) {
  const scan = await residentScan(options);
  const { policy } = scan.policy;
  const now = options.now || new Date();
  const state = scan.state.state;
  const eligible = scan.inventory.filter((item) => item.eligible && item.reason !== 'runner-busy');
  const requested = Number.isSafeInteger(options.maxActions) && options.maxActions >= 0
    ? options.maxActions
    : policy.schedule.maxActionsPerTick;
  const actions = sortActions(eligible).slice(0, Math.max(0, requested)).map((item) => ({
    ...item,
    kind: item.reason === 'assisted-check' ? 'check' : 'adoption',
  }));
  return {
    ...scan,
    budget: budgetSnapshot(state, policy, now),
    actions,
    skipped: scan.inventory.filter((item) => !actions.includes(item)),
  };
}

export async function residentTick(options = {}) {
  const apply = options.apply === true;
  const now = options.now || new Date();
  const paths = options.paths || residentPaths(options);
  let plan = await residentPlan({ ...options, paths, now });
  if (!plan.policy.valid) {
    await appendResidentLog(paths, { action: 'tick', status: 'blocked', reason: 'invalid-policy', error: plan.policy.error });
    return { ...plan, applied: false, executed: [], reason: 'invalid-policy' };
  }
  if (!apply) {
    return { ...plan, applied: false, executed: [], reason: 'dry-run' };
  }
  if (!plan.policy.policy.enabled || plan.policy.policy.mode === 'off') {
    await appendResidentLog(paths, { action: 'tick', status: 'skip', reason: 'policy-disabled' });
    return { ...plan, applied: false, executed: [], reason: 'policy-disabled' };
  }
  if (plan.state.state.paused) {
    await appendResidentLog(paths, { action: 'tick', status: 'skip', reason: 'paused' });
    return { ...plan, applied: false, executed: [], reason: 'paused' };
  }

  await prunePresence(paths, { now }).catch(() => {});
  const maxActions = options.maxActions ?? plan.policy.policy.schedule.maxActionsPerTick;
  const settled = await drainSettled({ paths, now, maxActions });
  const handled = settled.filter((r) => ['consumed', 'declined', 'issued', 'exited', 'failed', 'aborted'].includes(r.status));
  if (handled.length) plan = await residentPlan({ ...options, paths, now, maxActions: Math.max(0, maxActions - handled.length) });
  const state = plan.state.state;
  let policy = plan.policy.policy;
  if (policy.repos.autoAssistOwned) {
    // Keep the monitored scope complete as new private clones appear; the
    // sweep is add-only and reloads the policy so this same tick can use it.
    const scope = await applyOwnedRepoScope({ paths, policy, now, apply: true }).catch(() => null);
    if (scope?.changed) policy = (await loadResidentPolicy(paths)).policy;
  }
  const executed = handled.map((result) => ({ action: 'check', source: 'settled', ...result }));

  // Reconcile host-bridge receipts from previously issued checks before any
  // new injection; a receipt is evidence only for its exact ticket.
  for (const item of plan.inventory) {
    const key = sessionKey(item.sessionFile);
    const entry = state.sessions[key];
    if (!entry?.lastCheckTicket) continue;
    const receipt = await readReceipt(paths, item.sessionFile).catch(() => null);
    if (receipt && receipt.ticket === entry.lastCheckTicket) {
      await appendResidentLog(paths, {
        action: 'check-result',
        status: receipt.status,
        reason: receipt.reason,
        sessionId: item.sessionId,
        sessionKey: key,
        ticket: entry.lastCheckTicket,
      });
      await updateResidentState(paths, (fresh) => clearCheckTicket(fresh, key), { now });
    }
  }

  for (const action of plan.actions) {
    const key = sessionKey(action.sessionFile);
    if (action.kind === 'check') {
      if (action.presence !== 'live') {
        // Re-check ownerlessness immediately before spawning: a user may have
        // opened the session between planning and execution.
        const livePresence = await presenceState(paths, action.sessionFile, { now, pidProbe: options.pidProbe }).catch(() => ({ state: 'none' }));
        if (livePresence.state === 'live') {
          const skipped = { action: 'check', status: 'skipped', lane: 'offline', reason: 'presence-live', sessionId: action.sessionId, sessionKey: key, repoKey: action.repoKey };
          await appendResidentLog(paths, skipped);
          executed.push(skipped);
          continue;
        }
        const result = await runOperatorCheck({
          paths,
          sessionFile: action.sessionFile,
          sessionId: action.sessionId,
          cwd: action.cwd && path.isAbsolute(action.cwd) ? action.cwd : process.cwd(),
          piCommand: policy.piCommand || paths.defaultPiCommand,
          timeoutMs: Math.max(1, policy.checks?.timeoutMinutes || policy.schedule.maxRunMinutes) * 60_000,
          now,
        });
        await updateResidentState(paths, (fresh) => recordCheck(fresh, key, { ticket: result.ticket || '', now }), { now });
        const record = {
          action: 'check',
          status: result.status,
          lane: 'offline',
          reason: result.reason || '',
          sessionId: action.sessionId,
          sessionKey: key,
          repoKey: action.repoKey,
          ticket: result.ticket || '',
        };
        await appendResidentLog(paths, record);
        executed.push(record);
        continue;
      }
      const directive = buildOperatorCheckDirective({
        sessionFile: action.sessionFile,
        sessionId: action.sessionId,
        now,
      });
      await writeDirective(paths, action.sessionFile, directive);
      await updateResidentState(paths, (fresh) => recordCheck(fresh, key, { ticket: directive.ticket, now }), { now });
      const record = {
        action: 'check',
        status: 'issued',
        lane: 'live',
        sessionId: action.sessionId,
        sessionKey: key,
        repoKey: action.repoKey,
        reason: action.reason,
        ticket: directive.ticket,
      };
      await appendResidentLog(paths, record);
      executed.push(record);
      continue;
    }
    const execution = await executeAdoption({
      session: action,
      policy,
      paths,
      runner: options.runner,
      now,
    });
    let after = null;
    try {
      after = await discoverSession(action.sessionFile);
    } catch {
      after = null;
    }
    if (execution.ok) {
      await updateResidentState(paths, (fresh) => recordAdoption(fresh, key, now), { now });
    } else {
      await updateResidentState(paths, (fresh) => recordFailure(fresh, key, {
        maxConsecutiveFailures: 2,
        cooldownHours: 6,
      }, now), { now });
    }
    if (after && !['active', 'waiting', 'managed-run'].includes(after.goalStatus)) {
      clearFailure(state, key);
    }
    const record = {
      action: 'adopt',
      status: execution.ok ? 'completed' : 'failed',
      sessionId: action.sessionId,
      sessionKey: key,
      repoKey: action.repoKey,
      reason: action.reason,
      goalStatusBefore: action.goalStatus,
      goalStatusAfter: after?.goalStatus || 'unknown',
      attempts: execution.result?.launches ?? 0,
      durationMs: execution.durationMs,
      aborted: execution.aborted,
      error: execution.ok ? '' : String(execution.error || '').slice(0, 300),
    };
    await appendResidentLog(paths, record);
    executed.push(record);
  }
  // Daily introspection: reconcile its own records and stop repositories that
  // only spin, without waiting for the owner to notice.
  if (reflectionDue(state, now)) {
    await runResidentReflection({ paths, state, now, apply: true }).catch(() => null);
  }
  await maybeScanPortfolio({
    paths,
    policy,
    state,
    workspaceRoots: options.workspaceRoots,
    homeDir: options.homeDir,
    maxRepos: options.maxRepos,
    now,
  }).catch(() => null);
  await maybeScanUnderstanding({
    paths,
    policy,
    state,
    workspaceRoots: options.workspaceRoots,
    homeDir: options.homeDir,
    maxRepos: options.maxRepos,
    now,
  }).catch(() => null);
  await maybeAdvanceMissions({
    paths,
    policy,
    state,
    inventory: plan.inventory,
    now,
    apply: true,
  }).catch(() => null);
  const briefText = await maybeWriteBrief({ paths, state, plan, now }).catch(() => null);
  if (briefText) {
    const notifyResult = await notifyViaAgent({
      paths,
      subject: `devrules resident brief ${new Date(now).toISOString().slice(0, 10)}`,
      body: briefText,
      now,
    }).catch((error) => ({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
    await appendResidentLog(paths, {
      action: 'notify',
      status: notifyResult.status,
      reason: notifyResult.reason || '',
      agent: notifyResult.agent || '',
    });
  }
  await notifyPendingEscalations({ paths, now }).catch(() => null);
  await updateResidentState(paths, (fresh) => {
    fresh.lastTick = { at: new Date(now).toISOString(), actions: executed.length };
  }, { now });
  return { ...plan, applied: true, executed, state: { ...plan.state, state } };
}

export async function maybeScanPortfolio(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const policy = options.policy || policyLoad.policy;
  const state = options.state || (await loadResidentState(paths, { now })).state;
  if (!(await portfolioDue(state, policy, now))) return null;
  const workspaceRoots = options.workspaceRoots
    || await loadWorkspaceRoots({ homeDir: options.homeDir });
  const portfolio = await scanPortfolio({
    workspaceRoots,
    policy,
    now,
    maxRepos: options.maxRepos,
  });
  if (options.apply === false) return portfolioSummary(portfolio);
  await savePortfolio(paths, portfolio);
  await updateResidentState(paths, (fresh) => {
    fresh.portfolio = { scannedAt: portfolio.generatedAt };
  }, { now });
  await appendResidentLog(paths, {
    action: 'portfolio',
    status: 'ok',
    repos: portfolio.repoCount,
    dirty: portfolio.repos.filter((repo) => repo.dirtyFiles > 0).length,
  });
  return portfolioSummary(portfolio);
}

// Optional operator-usage section: any external generator (device-local tooling)
// may write a plain-text report to paths.dailyUsagePath; it rides along with the
// daily brief instead of sending its own push. Stale (>36h) or missing files are
// skipped, so devices without such a generator keep the brief unchanged.
async function readDailyUsageSection(paths, now) {
  try {
    const stat = await fs.stat(paths.dailyUsagePath);
    const ageMs = new Date(now).getTime() - stat.mtimeMs;
    if (!Number.isFinite(ageMs) || ageMs > 36 * 60 * 60_000) return '';
    const text = await fs.readFile(paths.dailyUsagePath, 'utf8');
    return text.trim() ? text : '';
  } catch {
    return '';
  }
}

export async function maybeWriteBrief(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const state = options.state || (await loadResidentState(paths, { now })).state;
  if (!(await briefDue(state, now))) return null;
  const [portfolioEntry, profileExcerpt, logs, escalationLoad, understandingRecord] = await Promise.all([
    loadPortfolio(paths),
    readProfile(paths),
    readResidentLog(paths, { limit: 10 }),
    loadEscalations(paths, { now }),
    loadUnderstanding(paths),
  ]);
  const usageSection = await readDailyUsageSection(paths, now).catch(() => '');
  const text = renderBrief({
    now,
    status: options.status || await residentStatus({ ...options, paths, now }),
    plan: options.plan,
    portfolio: portfolioSummary(portfolioEntry) || null,
    profileExcerpt,
    logs,
    escalations: openEscalations(escalationLoad.record),
    understanding: understandingSummary(understandingRecord),
    missionRuns: state.missions || {},
    usageSection,
  });
  if (options.apply === false) return text;
  await writeBrief(paths, text);
  await updateResidentState(paths, (fresh) => {
    fresh.brief = { writtenAt: new Date(now).toISOString() };
  }, { now });
  await appendResidentLog(paths, { action: 'brief', status: 'ok' });
  return text;
}

// Ask-once delivery: every open escalation that has never been delivered is
// sent in one bounded message, then marked so it is never repeated.
export async function notifyPendingEscalations({ paths, now = new Date() } = {}) {
  const { record } = await loadEscalations(paths, { now });
  const pending = openEscalations(record).filter((entry) => !entry.notifiedAt);
  if (pending.length === 0) return null;
  const body = [
    `有 ${pending.length} 项需要你决定：`,
    '',
    ...pending.map((entry) => `- [${entry.id}] ${entry.title}${entry.detail ? `\n  ${entry.detail.slice(0, 300)}` : ''}${entry.source ? `\n  来源：${entry.source}` : ''}`),
    '',
    '处理：devrules resident resolve <id> / dismiss <id>',
  ].join('\n');
  const result = await notifyViaAgent({
    paths,
    subject: `[devrules resident] ${pending.length} 项待你决策`,
    body,
    now,
  }).catch((error) => ({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
  if (result.status === 'ok') {
    await markEscalationsNotified(paths, pending.map((entry) => entry.id), now);
  }
  await appendResidentLog(paths, {
    action: 'escalation-notify',
    status: result.status,
    reason: result.reason || '',
    count: pending.length,
    agent: result.agent || '',
  });
  return result;
}

// Understanding refresh: covered by the same daily cadence as the portfolio.
export async function maybeScanUnderstanding(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const policy = options.policy || policyLoad.policy;
  const state = options.state || (await loadResidentState(paths, { now })).state;
  if (!policy.portfolio?.enabled) return null;
  const scannedAt = Date.parse(state.understanding?.scannedAt || '');
  const due = options.force === true
    || !Number.isFinite(scannedAt)
    || new Date(now).getTime() - scannedAt >= policy.portfolio.intervalHours * 3600_000;
  if (!due) return null;
  const workspaceRoots = options.workspaceRoots
    || await loadWorkspaceRoots({ homeDir: options.homeDir });
  const understanding = await scanUnderstanding({
    workspaceRoots,
    homeDir: options.homeDir,
    now,
    maxRepos: options.maxRepos,
  });
  if (options.apply === false) return understandingSummary(understanding);
  await saveUnderstanding(paths, understanding);
  await updateResidentState(paths, (fresh) => {
    fresh.understanding = { scannedAt: understanding.generatedAt };
  }, { now });
  await appendResidentLog(paths, {
    action: 'understanding',
    status: 'ok',
    github: understanding.github.available ? understanding.github.total : 0,
    missions: understanding.missions.length,
  });
  return understandingSummary(understanding);
}

// Mission advancement: for an opted-in repository with an in-flight mission and
// no live session, start one bounded headless pi run carrying the mission
// context. Budget, cooldown and cooldown-per-repository gates are unchanged.
// Widen the assisted scope to every local clone of the operator's own private
// repositories. Add-only: repositories already assisted stay assisted, and a
// repository is removed from the read-only list only when the operator's own
// private clone replaces that blanket default.
export async function applyOwnedRepoScope(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const policy = options.policy || policyLoad.policy;
  const understandingRecord = options.understanding !== undefined
    ? options.understanding
    : await loadUnderstanding(paths);
  if (!understandingRecord) {
    return { command: 'assist-owned', status: 'blocked', reason: 'no understanding record; run `resident understanding scan --apply` first', added: [], skipped: [] };
  }
  // Pick up clones that appeared (or disappeared) since the last full scan, so
  // the scope stays dynamic on every tick instead of once a day.
  let understanding = understandingRecord;
  let refreshed = { added: [], removed: [] };
  if (options.refresh !== false) {
    const result = await refreshLocalRepos({
      paths,
      understanding: understandingRecord,
      workspaceRoots: options.workspaceRoots,
      homeDir: options.homeDir,
      now,
      apply: options.apply === true,
    }).catch(() => null);
    if (result?.changed) {
      understanding = result.understanding;
      refreshed = { added: result.added, removed: result.removed };
    }
  }
  const scope = ownedLocalRepoScope(understanding, { owner: options.owner || '' });
  const assisted = new Set(policy.repos.assisted || []);
  const readOnly = new Set(policy.repos.readOnly || []);
  const added = scope.repos.filter((repo) => !assisted.has(repo));
  // A repository that just entered the monitored scope needs current signals,
  // otherwise it keeps a stale clean record and never becomes a mission.
  if (added.length > 0 && options.refresh !== false) {
    const freshened = await refreshLocalRepos({
      paths,
      understanding,
      workspaceRoots: options.workspaceRoots,
      homeDir: options.homeDir,
      now,
      apply: options.apply === true,
      rescan: added,
    }).catch(() => null);
    if (freshened?.changed) {
      understanding = freshened.understanding;
      refreshed = {
        added: [...new Set([...refreshed.added, ...freshened.added])],
        removed: refreshed.removed,
      };
    }
  }
  for (const repo of scope.repos) {
    assisted.add(repo);
    readOnly.delete(repo);
  }
  const next = {
    ...policy,
    repos: { ...policy.repos, assisted: [...assisted].sort(), readOnly: [...readOnly] },
  };
  const changed = added.length > 0
    || next.repos.assisted.length !== (policy.repos.assisted || []).length
    || next.repos.readOnly.length !== (policy.repos.readOnly || []).length;
  if (options.apply === true && changed) {
    await saveResidentPolicy(paths, next);
    await appendResidentLog(paths, { action: 'scope', status: 'ok', added: added.length, assisted: next.repos.assisted.length });
  }
  return {
    command: 'assist-owned',
    status: options.apply === true ? (changed ? 'applied' : 'unchanged') : 'dry-run',
    changed,
    added,
    refreshed,
    scope: next.repos.assisted,
    localOnly: scope.localOnly,
    policy: next,
    skipped: scope.skipped,
    at: new Date(now).toISOString(),
  };
}

// On-demand check for one session, requested by the device owner. Presence and
// readability are still enforced; the idle/cooldown/budget gates are replaced by
// the caller's explicit request. A live session receives a mailbox directive and
// an ownerless one is served by the bounded offline lane.
export async function runSessionCheck(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const policy = options.policy || policyLoad.policy;
  let target = String(options.session || '').trim();
  if (!target) throw new Error('check requires a session id or session file');
  if (path.isAbsolute(target)) target = await fs.realpath(target);
  const scan = await residentScan({ ...options, paths, now });
  const item = scan.inventory.find((entry) => entry.sessionId === target
    || entry.sessionId.startsWith(target)
    || entry.sessionFile === target
    || entry.sessionFile.endsWith(`/${target}`)
    || sessionKey(entry.sessionFile) === target);
  if (!item) throw new Error(`session not found: ${target}`);
  if (options.afterSettlement) return { command: 'check', ...await dispatchSettled({ paths, sessionFile: item.sessionFile, now, requested: true }) };
  if (item.readable === false) return { command: 'check', status: 'blocked', reason: 'unreadable', sessionId: item.sessionId };
  const state = scan.state.state;
  if (item.operatorCheckPending || item.reason === 'check-pending') return { command: 'check', status: 'deferred', reason: item.operatorCheckPending ? 'check-running' : 'check-pending', sessionId: item.sessionId };
  const { operatorReviewReason } = await import('./policy.mjs');
  if (operatorReviewReason(item, state) === 'request-complete') return { command: 'check', status: 'unchanged', reason: 'request-complete', sessionId: item.sessionId };
  if (item.presence === 'live') {
    const directive = buildOperatorCheckDirective({ sessionFile: item.sessionFile, sessionId: item.sessionId, now });
    await writeDirective(paths, item.sessionFile, directive);
    await appendResidentLog(paths, {
      action: 'check', status: 'issued', lane: 'live', requested: true, sessionId: item.sessionId, sessionKey: sessionKey(item.sessionFile), repoKey: item.repoKey, ticket: directive.ticket, reason: 'assisted-check',
    });
    await updateResidentState(paths, (fresh) => {
      recordCheck(fresh, sessionKey(item.sessionFile), { ticket: directive.ticket, now });
    }, { now });
    return { command: 'check', status: 'issued', lane: 'live', sessionId: item.sessionId, sessionFile: item.sessionFile, ticket: directive.ticket };
  }
  const result = await runOperatorCheck({
    paths,
    sessionFile: item.sessionFile,
    sessionId: item.sessionId,
    cwd: item.cwd && path.isAbsolute(item.cwd) ? item.cwd : process.cwd(),
    piCommand: policy.piCommand || paths.defaultPiCommand,
    timeoutMs: Math.max(1, policy.checks?.timeoutMinutes || policy.schedule.maxRunMinutes) * 60_000,
    now,
  });
  await appendResidentLog(paths, {
    action: 'check', status: result.status, lane: 'offline', requested: true, sessionId: item.sessionId, sessionKey: sessionKey(item.sessionFile), repoKey: item.repoKey, ticket: result.ticket || '', reason: result.reason || '',
  });
  await updateResidentState(paths, (fresh) => {
    recordCheck(fresh, sessionKey(item.sessionFile), { ticket: result.ticket || '', now });
  }, { now });
  return { command: 'check', status: result.status, lane: 'offline', sessionId: item.sessionId, sessionFile: item.sessionFile, ticket: result.ticket || '', reason: result.reason || '' };
}

// Model tier for one run: an idle device does daily work on the local model, a
// loaded device keeps the paid daily model so the box is not asked to generate
// while it is busy. Both must stay inside the device allowlist.
export function chooseMissionModel(policy, { loadavg = os.loadavg()[0] } = {}) {
  const { localProvider, localModel, allowedModels } = policy.missions;
  const localSpec = localProvider && localModel ? `${localProvider}/${localModel}` : '';
  const allowed = Array.isArray(allowedModels) ? allowedModels : [];
  if (localSpec && loadavg < policy.missions.idleMaxLoad && modelAllowed(localSpec, allowed)) {
    return { tier: 'local', provider: localProvider, model: localModel };
  }
  return { tier: 'daily', provider: policy.missions.provider, model: policy.missions.model };
}

export async function maybeAdvanceMissions(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = options.policyLoad || await loadResidentPolicy(paths);
  const policy = options.policy || policyLoad.policy;
  if (!policy.missions.enabled) return null;
  const state = options.state || (await loadResidentState(paths, { now })).state;
  const understandingRecord = options.understanding !== undefined
    ? options.understanding
    : await loadUnderstanding(paths);
  if (!understandingRecord) return null;
  const surprises = await loadSurprises(paths);
  const research = await loadResearch(paths);
  const understanding = {
    ...understandingRecord,
    missions: researchMissions({ ...understandingRecord,
      missions: surpriseMissions(understandingRecord, surprises.events) }, research.requests, now)
      .filter((mission) => !options.repoFilter || mission.repo === options.repoFilter),
  };
  const liveRepos = new Set((options.inventory || [])
    .filter((item) => item.presence === 'live')
    .map((item) => item.repoKey)
    .filter(Boolean));
  // A repository lease means a mission run is already in progress. Other ticks
  // must skip that repository (fairness: the next candidate still advances) and
  // the configured concurrency limit caps how many runs exist at once.
  const busyRepos = new Set();
  for (const mission of understanding.missions) {
    if (!mission.path) continue;
    const lease = await inspectGoalRunnerLease({ sessionFile: mission.path }).catch(() => null);
    if (lease?.active) busyRepos.add(mission.repo);
  }
  const atConcurrencyLimit = busyRepos.size >= Math.max(1, policy.missions.maxConcurrent);
  const quotaUntil = Date.parse(state.usageLimit?.until || '');
  const quotaBackoff = Number.isFinite(quotaUntil) && quotaUntil > new Date(now).getTime();
  const priority = Array.isArray(policy.missions.priority) ? policy.missions.priority : [];
  // Device-level model constraint: a configured pair outside the allowlist must
  // never run, so a wrong provider/model is a blocked plan rather than a bill.
  const allowed = Array.isArray(policy.missions.allowedModels) ? policy.missions.allowedModels : [];
  const primarySpec = `${policy.missions.provider || ''}/${policy.missions.model || ''}`;
  const fallbackSpec = policy.missions.fallbackModel
    ? `${policy.missions.fallbackProvider || policy.missions.provider || ''}/${policy.missions.fallbackModel}`
    : '';
  const disallowed = [
    primarySpec && !modelAllowed(primarySpec, allowed) ? primarySpec : '',
    fallbackSpec && !modelAllowed(fallbackSpec, allowed) ? fallbackSpec : '',
  ].filter(Boolean);
  if (disallowed.length > 0) {
    await addEscalation(paths, {
      title: '模型策略阻止了任务推进（配置不在允许清单内）',
      detail: `不允许的模型：${disallowed.join(', ')}\n允许清单：${allowed.join(', ') || '(空)'}\n任务推进已暂停，直到配置修正。`,
      source: 'resident-model-policy',
      now,
    }).catch(() => null);
    return { planned: understanding.missions.map((mission) => ({ repo: mission.repo, reason: 'model-not-allowed' })), results: [] };
  }
  const priorityRank = (repo) => {
    const index = priority.indexOf(repo);
    return index < 0 ? priority.length : index;
  };
  const orderedMissions = [...understanding.missions].sort((left, right) => priorityRank(left.repo) - priorityRank(right.repo));
  const eligible = [];
  const blocked = [];
  for (const mission of orderedMissions) {
    const admission = missionAdmission({ mission, policy, state, liveRepos, busyRepos, signalHash: missionSignalHash(mission), now });
    if (!admission.eligible) blocked.push({ repo: mission.repo, reason: admission.reason });
    else if (quotaBackoff) blocked.push({ repo: mission.repo, reason: 'usage-limit-backoff' });
    else if (atConcurrencyLimit) blocked.push({ repo: mission.repo, reason: 'mission-concurrency-limit' });
    else eligible.push(mission);
  }
  const selected = eligible.slice(0, policy.missions.maxPerTick);
  // Every eligible mission is reported; only the first maxPerTick ones run in
  // this tick, the rest stay visible as queued work.
  const planned = [
    ...eligible.map((mission, index) => ({
      repo: mission.repo,
      reason: index < policy.missions.maxPerTick ? 'mission-advance' : 'mission-advance-queued',
    })),
    ...blocked,
  ];
  if (options.apply !== true || selected.length === 0) return { planned, results: [] };
  const profileExcerpt = options.profileExcerpt !== undefined
    ? options.profileExcerpt
    : await readProfile(paths);
  const runMission = options.runMission || runMissionAdvance;
  const today = new Date(now).toISOString().slice(0, 10);
  const results = [];
  for (const mission of selected) {
    const entry = state.missions[mission.repo] || {};
    const decisionNote = state.decisions?.[mission.repo]?.note || '';
    const attempt = (provider, model) => runMission({
      paths,
      mission,
      profileExcerpt,
      decisionNote,
      piCommand: policy.piCommand || paths.defaultPiCommand,
      provider,
      model,
      thinking: policy.missions.thinking,
      timeoutMs: policy.missions.timeoutMinutes * 60_000,
      now,
    }).catch((error) => ({ status: 'failed', reason: error instanceof Error ? error.message : String(error) }));
    let result = await attempt(policy.missions.provider, policy.missions.model);
    const choice = chooseMissionModel(policy, { loadavg: options.loadavg });
    if (choice.tier === 'local') result = await attempt(choice.provider, choice.model);
    let fellBackTo = '';
    // The daily model chain: an exhausted quota on the primary provider retries
    // once on the configured fallback inside the same tick.
    if (result.usageLimited === true && policy.missions.fallbackModel) {
      const retried = await attempt(policy.missions.fallbackProvider || policy.missions.provider, policy.missions.fallbackModel);
      if (retried.spawned !== false && retried.usageLimited !== true) {
        fellBackTo = policy.missions.fallbackModel;
        result = retried;
      }
    }
    const spawned = result.spawned !== false;
    const usageLimited = result.usageLimited === true;
    const authFailed = result.authFailed === true;
    // Neither an exhausted quota nor an expired credential learned anything, so
    // the run must not burn the daily budget; one device-level backoff stops
    // every repository from hammering the same broken provider.
    const budgetExempt = usageLimited || authFailed;
    if (spawned && !budgetExempt) {
      await updateResidentState(paths, (fresh) => {
        const current = fresh.missions[mission.repo] || {};
        const runsToday = current.day === today ? current.runs || 0 : 0;
        // A report that says nothing could be advanced holds the repository for a
        // day (or until its signals change); a productive run clears the hold.
        const noProgress = result.noProgress === true;
        fresh.missions[mission.repo] = {
          day: today,
          runs: runsToday + 1,
          lastRunAt: new Date(now).toISOString(),
          lastStatus: result.status,
          lastSummary: String(result.summary || '').slice(0, 1000),
          signalHash: missionSignalHash(mission),
          lastOutcome: result.taskCompleted === true ? 'completed' : noProgress ? 'no-progress' : 'advanced',
          holdUntil: noProgress ? new Date(new Date(now).getTime() + 24 * 3600_000).toISOString() : '',
        };
      }, { now });
    } else {
      await updateResidentState(paths, (fresh) => {
        const current = fresh.missions[mission.repo] || {};
        fresh.missions[mission.repo] = {
          ...current,
          day: today,
          lastStatus: usageLimited ? 'usage-limited' : (authFailed ? 'auth-failed' : current.lastStatus || result.status),
          lastSummary: String(result.summary || '').slice(0, 1000),
        };
      }, { now });
    }
    if (budgetExempt) {
      const until = new Date(new Date(now).getTime() + USAGE_LIMIT_BACKOFF_MS).toISOString();
      await updateResidentState(paths, (fresh) => {
        fresh.usageLimit = { at: new Date(now).toISOString(), until };
      }, { now });
      await addEscalation(paths, {
        title: usageLimited
          ? `模型配额用尽：任务推进已暂停至 ${until.slice(11, 16)}`
          : `模型凭据失效：任务推进已暂停至 ${until.slice(11, 16)}（需要重新登录或更新密钥）`,
        detail: `仓库 ${mission.repo} 的推进运行报告${usageLimited ? '配额用尽' : '鉴权失败'}：${String(result.summary || result.reason || '').slice(0, 500)}`,
        source: usageLimited ? 'resident-mission-quota' : 'resident-mission-auth',
        now,
      }).catch(() => null);
    } else if (result.decisionNeeded === true) {
      // A decision already recorded for this repository is injected into later
      // runs; asking again would only refill the queue with a settled question.
      if (!state.decisions?.[mission.repo]) {
        const firstLine = String(result.summary || '').split('\n').map((line) => line.trim()).find((line) => /下一步|next step/i.test(line)) || String(result.summary || '');
        await addEscalation(paths, {
          title: `待你决策：${mission.repo}`,
          detail: `${firstLine.slice(0, 800)}\n\n（完整报告）\n${String(result.summary || '').slice(0, 1200)}`,
          source: `resident-mission:${mission.repo}`,
          now,
        }).catch(() => null);
      }
    }
    await appendResidentLog(paths, {
      action: 'mission',
      status: result.status,
      repo: mission.repo,
      reason: result.reason || '',
      summary: String(result.summary || '').slice(0, 300),
    });
    results.push({ repo: mission.repo, status: result.status, reason: result.reason, summary: result.summary, fellBackTo });
  }
  // Report what ran back to the owner through the notification lane; a failure
  // here is recorded and retried, never thrown into the tick.
  // Policy gate: policy.notify.missionFeedback === false keeps per-repo pushes
  // quiet; the same progress still lands in the daily brief (自主推进), and
  // escalations (待你决策) keep their own ask-once lane. While disabled the
  // dedupe marks are not advanced, so re-enabling sends one catch-up delta.
  const feedback = await deliverMissionFeedback({
    paths,
    state,
    results,
    now,
    notify: policy?.notify?.missionFeedback === false
      ? async () => ({ status: 'skipped', reason: 'disabled-by-policy' })
      : notifyViaAgent,
    save: (pending) => updateResidentState(paths, (fresh) => {
      const feedback = { ...(fresh.feedback || {}) };
      for (const entry of pending) feedback[entry.repo] = { key: entry.key, at: new Date(now).toISOString() };
      fresh.feedback = feedback;
    }, { now }),
  }).catch((error) => ({
    status: 'failed',
    reason: error instanceof Error ? error.message : String(error),
    sent: [],
  }));
  if (feedback.sent.length > 0 || feedback.status === 'failed') {
    await appendResidentLog(paths, {
      action: 'feedback',
      status: feedback.status,
      reason: feedback.reason || '',
      repos: feedback.sent.join(','),
    });
  }
  return { planned, results, feedback: { status: feedback.status, sent: feedback.sent } };
}

export async function residentStatus(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const policyLoad = await loadResidentPolicy(paths);
  const stateLoad = await loadResidentState(paths, { now });
  const agentsLoad = await loadAgents(paths);
  const notifyAgent = agentsLoad.agents.agents[agentsLoad.agents.notify.agent];
  const escalationLoad = await loadEscalations(paths, { now });
  const openEscalationList = openEscalations(escalationLoad.record);
  const understandingRecord = await loadUnderstanding(paths);
  const sessionsRoot = options.sessionsRoot || defaultSessionsRoot(options.homeDir);
  return {
    command: 'status',
    paths,
    sessionsRoot,
    policyPath: paths.policyPath,
    policyExists: policyLoad.exists,
    policyValid: policyLoad.valid,
    policyError: policyLoad.error,
    enabled: policyLoad.policy.enabled,
    mode: policyLoad.policy.mode,
    paused: stateLoad.state.paused,
    pausedAt: stateLoad.state.pausedAt,
    pausedReason: stateLoad.state.pausedReason,
    budget: budgetSnapshot(stateLoad.state, policyLoad.policy, now),
    lastTick: stateLoad.state.lastTick,
    portfolio: { scannedAt: stateLoad.state.portfolio?.scannedAt || '' },
    brief: { writtenAt: stateLoad.state.brief?.writtenAt || '' },
    notify: {
      enabled: agentsLoad.agents.notify.enabled,
      agent: agentsLoad.agents.notify.agent,
      target: notifyAgent?.target || '',
      configPath: paths.agentsPath,
      valid: agentsLoad.valid,
    },
    escalations: {
      open: openEscalationList.length,
      unNotified: openEscalationList.filter((entry) => !entry.notifiedAt).length,
    },
    understanding: {
      scannedAt: stateLoad.state.understanding?.scannedAt || '',
      githubAvailable: understandingRecord?.github?.available === true,
      github: understandingRecord?.github?.total || 0,
      privateCount: understandingRecord?.github?.privateCount || 0,
      activeCount: understandingRecord?.github?.activeCount || 0,
      missions: understandingRecord?.missions?.length || 0,
    },
    adoption: {
      allowlistSize: policyLoad.policy.adoption.allowlist.length,
      allowUnknownPresence: policyLoad.policy.adoption.allowUnknownPresence,
    },
    schedule: policyLoad.policy.schedule,
  };
}

export async function residentReport(options = {}) {
  const now = options.now || new Date();
  const paths = options.paths || residentPaths(options);
  const [status, plan, logs] = await Promise.all([
    residentStatus({ ...options, paths, now }),
    residentPlan({ ...options, paths, now }),
    readResidentLog(paths, { limit: options.limit || 20 }),
  ]);
  const counts = {};
  for (const item of plan.inventory) {
    const key = item.eligible ? `eligible:${item.reason}` : item.reason;
    counts[key] = (counts[key] || 0) + 1;
  }
  return {
    command: 'report',
    generatedAt: new Date(now).toISOString(),
    status,
    counts,
    actions: plan.actions,
    portfolio: portfolioSummary(await loadPortfolio(paths)) || null,
    brief: await loadBrief(paths).then((text) => (text ? { path: paths.briefPath, writtenAt: status.lastTick?.at || '' } : null)),
    understanding: understandingSummary(await loadUnderstanding(paths)),
    escalations: openEscalations((await loadEscalations(paths, { now })).record),
    recentLogs: logs,
  };
}

export async function setResidentPaused(options = {}) {
  const paths = options.paths || residentPaths(options);
  const now = options.now || new Date();
  const { state } = await loadResidentState(paths, { now });
  await updateResidentState(paths, (fresh) => {
    setPaused(fresh, options.paused === true, { reason: options.reason || '', now });
  }, { now });
  await appendResidentLog(paths, {
    action: options.paused === true ? 'pause' : 'resume',
    status: 'ok',
    reason: String(options.reason || '').slice(0, 300),
  });
  return { command: options.paused === true ? 'pause' : 'resume', paused: state.paused, pausedAt: state.pausedAt };
}

export async function setResidentAllow(options = {}) {
  const paths = options.paths || residentPaths(options);
  const entry = String(options.entry || '').trim();
  if (!entry || entry.length > 300) throw new Error('allow requires a session id, key, or session path');
  const policyLoad = await loadResidentPolicy(paths);
  if (!policyLoad.valid) throw new Error(`resident policy is invalid: ${policyLoad.error}`);
  const allowlist = new Set(policyLoad.policy.adoption.allowlist);
  if (options.remove === true) allowlist.delete(entry);
  else allowlist.add(entry);
  const policy = await saveResidentPolicy(paths, {
    ...policyLoad.policy,
    adoption: { ...policyLoad.policy.adoption, allowlist: [...allowlist] },
  });
  return { command: options.remove === true ? 'disallow' : 'allow', entry, allowlist: policy.adoption.allowlist };
}
