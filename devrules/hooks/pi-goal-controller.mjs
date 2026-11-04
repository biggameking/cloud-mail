import crypto from 'node:crypto';

import {
  alignedGoalCheckpointCount,
  applyGoalEvent,
  continuationPrompt,
  createContinuationConsumedEvent,
  createContinuationScheduledEvent,
  createEvidenceStaleEvent,
  createStrictEvidenceStaleEvent,
  createGoalSessionGenerationEvent,
  createGoalProgressObservedEvent,
  createGoalStatusEvent,
  createGoalWakeEvent,
  createOwnedToolVisibilityAdapter,
  currentGoalEvidenceCount,
  currentGoalWaitTicket,
  emptyGoalProgressGuard,
  emptyGoalRuntimeState,
  GOAL_NO_PROGRESS_TURN_LIMIT,
  goalEventsFromBranch,
  goalProductStateDigest,
  goalSnapshot,
  evaluateGoalCompletion,
  isGoalEvidenceCurrent,
  reconcileGoalProgressGuard,
  replayGoalEvents,
} from './goal/index.mjs';
import {
  createPiGoalWorkspaceEvidence,
  latestPiGoalWorkspaceObservation,
  PI_GOAL_WORKSPACE_EVENT_TYPE,
} from './pi-goal-workspace-evidence.mjs';

import {
  changedDirectiveEntries,
  directiveRef,
  emptyDirectiveLedger,
  excerptOf,
  formatDirectiveLedger,
  mergeDirectiveEntries,
  recordDirective,
  settleDirectives,
} from './user-directive-ledger.mjs';

export { goalSystemContext } from './pi-goal-context.mjs';

export const DIRECTIVE_ENTRY_TYPE = 'devrules-directive';
// A direct message that only asks to go on. It resumes a stopped Goal with a
// fresh bounded no-progress window; any other message keeps the stop.
const RESUME_MESSAGE = /^(?:请)?(?:回到原(?:来的)?任务[，,、\s]*)?(?:继续|接着|推进|continue\b|keep going\b|resume\b|go on\b)/iu;
export function isGoalResumeMessage(text) {
  const value = String(text || '').trim();
  return value.length <= 80 && RESUME_MESSAGE.test(value);
}

export const GOAL_TOOL_NAMES = new Set([
  'create_goal', 'get_goal', 'record_goal_checkpoint', 'update_goal',
  'wait_goal', 'wake_goal', 'manage_goal_run', 'configure_goal_acceptance', 'run_goal_round',
]);
const LEGACY_ACTIVE_GOAL_TOOLS = ['get_goal', 'record_goal_checkpoint', 'update_goal'];
const STRICT_ACTIVE_GOAL_TOOLS = ['get_goal', 'run_goal_round', 'update_goal'];
const MAX_TIMER_DELAY_MS = 2_147_000_000;

export function nowSeconds() {
  return Math.trunc(Date.now() / 1000);
}

export function textResult(value, isError = false) {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    details: value,
    ...(isError ? { isError: true } : {}),
  };
}

export function conciseToolContent(content) {
  if (!Array.isArray(content)) return 'tool result observed';
  const text = content.filter((item) => item?.type === 'text').map((item) => item.text).join(' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, 600) || 'non-text tool result observed';
}

function assistantVisibleText(message) {
  if (typeof message?.content === 'string') return message.content;
  if (!Array.isArray(message?.content)) return '';
  return message.content.filter((item) => item?.type === 'text').map((item) => item.text || '').join('\n');
}

function evidenceStatus(state) {
  if (!state.goal) return '0/0';
  return `${currentGoalEvidenceCount(state)}/${state.goal.acceptanceCriteria.length}`;
}

export function renderGoalSummary(state) {
  if (state.corrupt) return 'Goal state is corrupt; automatic continuation is disabled.';
  if (!state.goal) return 'No goal is set.';
  const budget = state.goal.tokenBudget === null ? `${state.goal.tokensUsed} tokens` : `${state.goal.tokensUsed}/${state.goal.tokenBudget} tokens`;
  const blocker = state.blocker ? `; blocker=${state.blocker.key} (${state.blocker.observations}/3 observations)` : '';
  const waiting = state.waiting ? `; waiting until ${state.waiting.deadlineAt}: ${state.waiting.reason}` : '';
  const run = state.managedRun ? `; managed-run=${state.managedRun.id}/${state.managedRun.status}` : '';
  return `${state.goal.status}: ${state.goal.objective}\nEvidence ${evidenceStatus(state)}; ${budget}; ${state.goal.timeUsedSeconds}s${waiting}${run}${blocker}`;
}

const DEFAULT_GOAL_STALL_LIMIT = GOAL_NO_PROGRESS_TURN_LIMIT;
const DEFAULT_VISIBLE_STALL_LIMIT = GOAL_NO_PROGRESS_TURN_LIMIT;
// Mirrors CONTEXT_AUTOMATION_DEFAULTS.criticalUsagePercent (context-management).
// Kept local so the goal library stays dependency-free; if the automation
// default changes, change this constant in the same release.
const GOAL_CONTEXT_CRITICAL_USAGE_PERCENT = 72;
function integerSetting(name, fallback) {
  const parsed = Number(process.env[name]);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? Math.min(parsed, GOAL_NO_PROGRESS_TURN_LIMIT) : fallback;
}
let goalStallLimit = integerSetting('DEVRULES_GOAL_STALL_LIMIT', DEFAULT_GOAL_STALL_LIMIT);
let visibleStallLimit = integerSetting('DEVRULES_GOAL_VISIBLE_STALL_LIMIT', DEFAULT_VISIBLE_STALL_LIMIT);

export function __setGoalStallLimitForTests(value) {
  goalStallLimit = value === null
    ? DEFAULT_GOAL_STALL_LIMIT
    : Math.min(GOAL_NO_PROGRESS_TURN_LIMIT, Math.max(1, Math.trunc(value)));
}

export function __setGoalVisibleStallLimitForTests(value) {
  visibleStallLimit = value === null
    ? DEFAULT_VISIBLE_STALL_LIMIT
    : Math.min(GOAL_NO_PROGRESS_TURN_LIMIT, Math.max(1, Math.trunc(value)));
}

export function createGoalController(pi, options = {}) {
  let state = emptyGoalRuntimeState();
  let turnStartedAt = 0;
  let turnId = crypto.randomUUID();
  let lastContext = null;
  let stallCount = 0;
  let stallBaseline = 0;
  let progressGuard = emptyGoalProgressGuard();
  let turnAttemptedTool = false;
  let observedSinceSettled = false;
  let pendingTurnObservation = Promise.resolve();
  let waitTimer = null;
  let lifecycleReady = false;
  let contextStopNotified = false;
  let contextRecoveryTriggered = false;
  let directiveLedger = emptyDirectiveLedger();
  const directiveExcerpts = new Map();
  let runOrigin = 'continuation';
  let runRef = '';
  let lastAssistantText = '';
  const workspaceEvidence = createPiGoalWorkspaceEvidence({ exec: pi.exec.bind(pi) });
  const toolVisibility = typeof pi.getActiveTools === 'function' && typeof pi.setActiveTools === 'function'
    ? createOwnedToolVisibilityAdapter({
      getActiveTools: () => pi.getActiveTools(),
      setActiveTools: (names) => pi.setActiveTools(names),
      getAvailableTools: () => typeof pi.getAllTools === 'function' ? pi.getAllTools().map(({ name }) => name) : [],
    })
    : null;

  const progressCount = () => currentGoalEvidenceCount(state);
  const progressEvidenceIds = () => state.strict
    ? Object.entries(state.strict.verdictsByCriterion)
      .filter(([criterionId, verdict]) => verdict.status === 'pass'
        && !(evaluateGoalCompletion(state).details?.[criterionId]?.issues || []).length)
      .map(([criterionId, verdict]) => `criterion:${criterionId}:verdict:${verdict.evaluatedAt}`)
      .sort()
    : Object.entries(state.evidenceByCriterion)
      .filter(([, evidence]) => isGoalEvidenceCurrent(state, evidence))
      .map(([criterionId, evidence]) => `criterion:${criterionId}:receipt:${evidence.receiptId}`)
      .sort();

  const resetProgressWindows = () => {
    stallCount = 0;
    stallBaseline = progressCount();
    progressGuard = {
      ...emptyGoalProgressGuard(),
      checkpointCount: alignedGoalCheckpointCount(state),
      acceptanceEvidenceCount: progressCount(),
      acceptanceEvidenceIds: progressEvidenceIds(),
    };
  };

  const updateUi = (ctx = lastContext) => {
    if (!ctx?.hasUI) return;
    const status = state.goal ? `goal:${state.waiting ? 'waiting' : state.goal.status} ${evidenceStatus(state)}` : undefined;
    ctx.ui.setStatus('devrules-goal', status);
  };

  const clearWaitTimer = () => {
    if (waitTimer) clearTimeout(waitTimer);
    waitTimer = null;
  };

  let armWaitDeadline = () => {};
  const persist = (event, ctx = lastContext) => {
    state = applyGoalEvent(state, event);
    if (
      event.kind === 'goal_created'
      || event.kind === 'goal_cleared'
      || (event.kind === 'goal_edited' && event.acceptanceChanged)
    ) resetProgressWindows();
    pi.appendEntry('devrules-goal', event);
    updateUi(ctx);
    armWaitDeadline(ctx);
    return state;
  };

  const reconstruct = (ctx) => {
    lastContext = ctx;
    lifecycleReady = false;
    observedSinceSettled = false;
    clearWaitTimer();
    directiveLedger = emptyDirectiveLedger();
    directiveExcerpts.clear();
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry?.type !== 'custom' || entry.customType !== DIRECTIVE_ENTRY_TYPE) continue;
      directiveLedger = mergeDirectiveEntries(directiveLedger, entry.data?.entries);
      for (const [turnRef, excerpt] of Object.entries(entry.data?.excerpts || {})) directiveExcerpts.set(turnRef, excerpt);
    }
    const replayed = replayGoalEvents(goalEventsFromBranch(ctx.sessionManager.getBranch()));
    state = replayed.state;
    resetProgressWindows();
    progressGuard = state.continuationProgressGuard || emptyGoalProgressGuard();
    stallCount = progressGuard.noProgressTurnCount;
    stallBaseline = progressCount();
    if (replayed.issues.length > 0 && ctx.hasUI) ctx.ui.notify(`Goal state disabled: ${replayed.issues[0].error}`, 'error');
    updateUi(ctx);
    return replayed;
  };

  const persistWorkspaceObservation = (observation) => {
    if (observation) pi.appendEntry(PI_GOAL_WORKSPACE_EVENT_TYPE, observation);
  };
  const workspaceStaleEvent = (result, reason) => state.strict
    ? createStrictEvidenceStaleEvent(state, {
      reason,
      impact: result.impactKnown && result.changedPaths?.length
        ? { mode: 'known', paths: result.changedPaths, identities: [] }
        : { mode: 'unknown', paths: [], identities: [] },
      at: nowSeconds(),
    })
    : createEvidenceStaleEvent(state, { reason, at: nowSeconds() });
  const primeWorkspace = async (ctx) => {
    const previous = latestPiGoalWorkspaceObservation(ctx.sessionManager.getBranch());
    const result = await workspaceEvidence.prime(ctx.cwd, previous);
    if (!result.ready) return result;
    if (state.goal && ['active', 'blocked'].includes(state.goal.status)
      && currentGoalEvidenceCount(state) > 0 && (result.changed || !result.restored)) {
      persist(workspaceStaleEvent(
        result,
        result.changed ? 'workspace content or scope changed while Pi was not observing it' : 'workspace baseline unavailable after session restore',
      ), ctx);
    }
    if (result.changed || !result.restored) persistWorkspaceObservation(result.observation);
    return result;
  };
  const syncWorkspaceSignature = async (ctx) => {
    const result = await workspaceEvidence.sync(ctx.cwd);
    if (result.ready) persistWorkspaceObservation(result.observation);
    return result;
  };
  const reconcileWorkspaceEvidence = async (ctx) => {
    if (!state.goal || !['active', 'blocked'].includes(state.goal.status)) return;
    const result = await workspaceEvidence.reconcile(ctx.cwd);
    if (result.changed) {
      persist(workspaceStaleEvent(result, result.reason), ctx);
      persistWorkspaceObservation(result.observation);
    }
  };

  const persistDirectives = (next, excerpts = {}) => {
    const changed = changedDirectiveEntries(directiveLedger, next);
    directiveLedger = next;
    if (changed.length) pi.appendEntry(DIRECTIVE_ENTRY_TYPE, { schemaVersion: 1, entries: changed, excerpts });
  };

  // Every agent run starts from either a direct user message or a Goal
  // continuation ticket. Only continuation-driven runs spend the no-progress
  // budget; a user run is recorded in the directive ledger instead.
  const beginRun = ({ continuation, prompt }) => {
    runOrigin = continuation ? 'continuation' : 'user';
    lastAssistantText = '';
    runRef = '';
    const text = String(prompt || '').trim();
    if (continuation || !text) return;
    runRef = crypto.randomUUID();
    const turnRef = directiveRef(runRef);
    const excerpt = excerptOf(text);
    directiveExcerpts.set(turnRef, excerpt);
    persistDirectives(recordDirective(directiveLedger, { turnId: runRef, text, at: Date.now() }), { [turnRef]: excerpt });
  };

  const settleRun = () => {
    if (!runRef && !lastAssistantText) return;
    persistDirectives(settleDirectives(directiveLedger, { turnId: runRef, reply: lastAssistantText, at: Date.now() }));
    runRef = '';
  };

  const directiveView = () => formatDirectiveLedger(directiveLedger, { excerpts: directiveExcerpts });

  // An explicit user resume opens one fresh bounded no-progress window. The
  // diagnosis threshold still applies after three unchanged continuation turns.
  const resumeFromUser = (ctx, reason = '') => {
    if (state.executionTransfer?.status === 'released') throw new Error('Goal execution belongs to the confirmed successor');
    persist(createGoalStatusEvent(state, { status: 'active', source: 'user', reason, at: nowSeconds() }), ctx);
    progressGuard = { ...progressGuard, noProgressTurnCount: 0 };
    stallCount = 0;
    stallBaseline = progressCount();
    persist(createGoalProgressObservedEvent(state, { guard: progressGuard, reason: 'user-resume-fresh-window', at: nowSeconds() }), ctx);
    return state;
  };

  const refreshSessionGeneration = (ctx, reason) => {
    if (!state.goal || state.goal.status !== 'active' || state.executionTransfer?.status === 'released') return { changed: false, replaced: false };
    const event = createGoalSessionGenerationEvent(state, {
      sessionId: ctx.sessionManager.getSessionId(), reason, at: nowSeconds(),
    });
    lifecycleReady = true;
    persist(event, ctx);
    return { changed: true, replaced: event.replaced };
  };

  const ensureSessionClaim = (ctx, reason) => {
    if (!state.goal || state.goal.status !== 'active' || state.executionTransfer?.status === 'released') return false;
    const sessionId = ctx.sessionManager.getSessionId();
    if (state.sessionId === sessionId) {
      lifecycleReady = true;
      return true;
    }
    const result = refreshSessionGeneration(ctx, reason);
    return result.changed && !result.replaced && state.goal.status === 'active';
  };

  const ensureRequiredGoalTools = (ctx) => {
    if (!toolVisibility || !state.goal || state.goal.status !== 'active') return true;
    const required = state.strict ? STRICT_ACTIVE_GOAL_TOOLS : LEGACY_ACTIVE_GOAL_TOOLS;
    toolVisibility.restoreRequired(required);
    const missing = toolVisibility.missingRequired(required);
    if (missing.length === 0) return true;
    // Visibility is host capability, not withdrawal of user authority. The
    // hidden continuation asks for repair while other task work stays runnable.
    return true;
  };

  const sendPendingContinuation = (ctx) => {
    if (!state.continuation || !state.goal) return false;
    const ticket = state.continuation;
    const routedContext = options.continuationContext?.(state.goal.objective) || '';
    const ledgerView = formatDirectiveLedger(directiveLedger, { excerpts: directiveExcerpts });
    pi.sendMessage({
      customType: 'devrules-goal',
      content: [continuationPrompt(state, ticket),
        Math.max(stallCount, progressGuard.noProgressTurnCount) >= goalStallLimit
          ? 'Repeated attempts have produced no current acceptance evidence. Diagnose the cause, change the next executable approach, or work on another unmet requirement. Do not repeat the same command, plan, or status. Counters alone do not pause the Goal; use an evidenced wait only when no independent safe work remains.' : '',
        toolVisibility?.missingRequired(state.strict ? STRICT_ACTIVE_GOAL_TOOLS : LEGACY_ACTIVE_GOAL_TOOLS).length
          ? 'Required Goal bookkeeping tools are unavailable. Repair their registered visibility or adapter; continue independent authorized work and keep completion unproven until the tools and evidence are restored.' : '',
        ledgerView, routedContext].filter(Boolean).join('\n\n'),
      display: false,
      details: { kind: 'continuation', ticket },
    }, { triggerTurn: true, deliverAs: 'followUp' });
    return true;
  };

  const wakeWaitingGoal = (ctx, { source, observed = currentGoalWaitTicket(state), ownerId = '', at = nowSeconds() }) => {
    lastContext = ctx;
    if (!ensureRequiredGoalTools(ctx)) throw new Error('required Goal tools are unavailable');
    const event = createGoalWakeEvent(state, {
      observed, source, ownerId, sessionId: ctx.sessionManager.getSessionId(),
      leafId: ctx.sessionManager.getLeafId() || '', at,
    });
    persist(event, ctx);
    sendPendingContinuation(ctx);
    return state;
  };

  const evaluateWaitDeadline = (ctx, at = nowSeconds()) => {
    if (!state.waiting || at < state.waiting.deadlineAt) return { due: false, woken: false };
    const observed = currentGoalWaitTicket(state);
    try {
      wakeWaitingGoal(ctx, { source: 'deadline', observed, ownerId: observed.ownerId, at });
      return { due: true, woken: true };
    } catch {
      return { due: true, woken: false };
    }
  };

  armWaitDeadline = (ctx = lastContext) => {
    clearWaitTimer();
    if (!lifecycleReady || !state.waiting || !ctx) return;
    const observed = currentGoalWaitTicket(state);
    const remainingMs = Math.max(0, (state.waiting.deadlineAt - nowSeconds()) * 1000);
    waitTimer = setTimeout(() => {
      waitTimer = null;
      if (!waitTicketMatches(observed, currentGoalWaitTicket(state))) return;
      if (nowSeconds() < state.waiting.deadlineAt) armWaitDeadline(ctx);
      else evaluateWaitDeadline(ctx);
    }, Math.min(MAX_TIMER_DELAY_MS, remainingMs));
    waitTimer.unref?.();
  };

  const maybeQueueContinuation = (ctx = lastContext, { consumePending = false } = {}) => {
    lastContext = ctx;
    if (state.corrupt || !ctx || !ctx.isIdle() || ctx.hasPendingMessages()) return { scheduled: false, consumed: false };
    if (!ensureSessionClaim(ctx, 'continuation session claim')) return { scheduled: false, consumed: false };
    if (state.waiting) {
      armWaitDeadline(ctx);
      return { scheduled: false, consumed: false, waiting: true };
    }
    if (!ensureRequiredGoalTools(ctx)) return { scheduled: false, consumed: false };
    // Map host context usage into the continuation pressure stop. The
    // threshold mirrors CONTEXT_AUTOMATION_DEFAULTS.criticalUsagePercent so
    // the settled-phase automatic compression owns the reclaim before any
    // further continuation turn is scheduled into a nearly full window.
    const usagePercent = Number(ctx.getContextUsage?.()?.percent);
    const contextPressure = {
      critical: Number.isFinite(usagePercent) && usagePercent >= GOAL_CONTEXT_CRITICAL_USAGE_PERCENT,
    };
    let consumed = false;
    if (consumePending && state.continuation) {
      try {
        persist(createContinuationConsumedEvent(state, { observed: state.continuation, at: nowSeconds() }), ctx);
        consumed = true;
      } catch {
        return { scheduled: false, consumed: false };
      }
    }
    const planned = createContinuationScheduledEvent(state, {
      sessionId: ctx.sessionManager.getSessionId(), leafId: ctx.sessionManager.getLeafId() || '', at: nowSeconds(),
      contextPressure,
    });
    if (!planned.event) {
      if (planned.disposition?.reason === 'context-critical') {
        if (!contextStopNotified) {
          contextStopNotified = true;
          if (ctx.hasUI) ctx.ui.notify(`DevRules goal continuation held: context window usage is at ${Math.round(usagePercent)}%; automatic compression runs first and continuation resumes automatically once pressure drops.`, 'warning');
        }
        triggerContextPressureRecovery(ctx);
      }
      return { scheduled: false, consumed, contextHold: planned.disposition?.reason === 'context-critical' };
    }
    contextStopNotified = false;
    contextRecoveryTriggered = false;
    persist(planned.event, ctx);
    stallBaseline = progressCount();
    sendPendingContinuation(ctx);
    return { scheduled: true, consumed };
  };

  // The context-critical hold promises that automatic compression reclaims the
  // window and continuation resumes once pressure drops. DevRules bounded
  // compression (context-management, settled phase) reclaims at most a few
  // complete turns, which cannot move a near-full window below the threshold,
  // and Pi threshold/overflow compaction only evaluates after an assistant
  // response inside an agent run. With the continuation held there is no next
  // run, so the hold previously dead-locked until the user compacted manually.
  // Escalate exactly once per hold episode to the host compaction (ctx.compact)
  // and re-run continuation scheduling when it completes: post-compaction
  // usage is unknown (percent null), so the pressure check clears and the held
  // continuation is scheduled. A failed host compaction rearms nothing; the
  // goal stays held exactly as before instead of looping.
  const triggerContextPressureRecovery = (ctx) => {
    if (contextRecoveryTriggered || typeof ctx?.compact !== 'function') return;
    contextRecoveryTriggered = true;
    try {
      ctx.compact({
        onComplete: () => {
          try { maybeQueueContinuation(ctx, { consumePending: true }); } catch { /* resumed by the next settled cycle */ }
        },
        onError: (error) => {
          if (ctx.hasUI) ctx.ui.notify(`DevRules automatic context compaction failed while a goal continuation is held: ${error instanceof Error ? error.message : String(error)}`, 'warning');
        },
      });
    } catch (error) {
      contextRecoveryTriggered = false;
      if (ctx.hasUI) ctx.ui.notify(`DevRules automatic context compaction could not start while a goal continuation is held: ${error instanceof Error ? error.message : String(error)}`, 'warning');
    }
  };

  const handleAgentSettled = async (ctx) => {
    // Pi does not await turn_end subscribers before announcing agent_settled.
    await pendingTurnObservation;
    const stateBefore = state;
    if (!stateBefore.goal || stateBefore.goal.status !== 'active' || stateBefore.waiting) return;
    const cycleObserved = observedSinceSettled;
    observedSinceSettled = false;
    if (cycleObserved) {
      // turn_end already reconciled this completed cycle, including workspace progress.
      stallCount = progressGuard.noProgressTurnCount;
    } else if (stateBefore.continuation) {
      const progressed = progressCount() > stallBaseline;
      stallCount = progressed ? 0 : stallCount + 1;
      // No-progress counts select diagnosis/adaptation in the next hidden turn.
      // They are not evidence that every executable requirement is blocked.
    } else {
      stallCount = 0;
    }
    maybeQueueContinuation(ctx, { consumePending: true });
  };

  const observeTurnEnd = async (message, ctx = lastContext) => {
    const replyText = assistantVisibleText(message);
    if (replyText.trim()) lastAssistantText = replyText;
    if (!state.goal || state.goal.status !== 'active' || state.waiting) return { pause: false, reason: 'goal-not-observable' };
    // Pi turn_end also fires between tool calls inside one running agent cycle.
    // Only completed work consumes continuation budget; human-presence waits
    // still stop immediately, even when recorded by a tool in that cycle.
    if (message?.stopReason === 'toolUse' && state.attempt?.state !== 'awaiting-user-presence') {
      return { pause: false, reason: 'work-cycle-in-progress' };
    }
    const previousWorkspace = latestPiGoalWorkspaceObservation(ctx?.sessionManager?.getBranch());
    if (!progressGuard.lastAuthoritativeStateFingerprint && previousWorkspace?.mode === 'git') {
      progressGuard.lastAuthoritativeStateFingerprint = crypto.createHash('sha256')
        .update(previousWorkspace.fingerprint).digest('hex').slice(0, 24);
    }
    // Bash mutations do not emit edit/write events. Reconcile at the decision
    // boundary so stale acceptance proof and liveness use the same observation.
    await reconcileWorkspaceEvidence(ctx);
    observedSinceSettled = true;
    // Answering the user's own message is not a Goal continuation: it neither
    // spends nor refreshes the no-progress budget.
    if (runOrigin === 'user' && state.attempt?.state !== 'awaiting-user-presence') {
      return { pause: false, reason: 'user-directed-cycle' };
    }
    const workspaceObservation = (() => {
      try {
        return latestPiGoalWorkspaceObservation(ctx?.sessionManager?.getBranch());
      } catch {
        return null;
      }
    })();
    // Only product files count as progress once they are observable; a
    // receipt, readback or evidence commit alone does not reset the window.
    const productStateDigest = await goalProductStateDigest(ctx?.cwd, { exec: pi.exec.bind(pi) });
    const result = reconcileGoalProgressGuard(progressGuard, {
      visibleOutput: assistantVisibleText(message),
      productStateDigest,
      // The workspace fingerprint (git content digest, refreshed by
      // syncWorkspaceSignature) is authoritative progress evidence: real
      // commits between observations reset the no-progress budget instead of
      // tripping the stall guard mid-delivery on open-ended goals.
      authoritativeStateDigest: workspaceObservation?.mode === 'git'
        ? (workspaceObservation.fingerprint || '')
        : '',
      checkpointCount: alignedGoalCheckpointCount(state),
      acceptanceEvidenceCount: progressCount(),
      acceptanceEvidenceIds: progressEvidenceIds(),
      attemptedTool: turnAttemptedTool,
      attemptKey: state.attempt?.attemptKey || '',
      blockerKey: state.blocker?.key || '',
      waitState: state.attempt?.state || '',
      resumeCondition: state.attempt?.resumeCondition || '',
    }, { threshold: visibleStallLimit });
    progressGuard = result.state;
    persist(createGoalProgressObservedEvent(state, {
      guard: result.state,
      reason: result.reason,
      at: nowSeconds(),
    }), ctx);
    if (result.pause) {
      const pauseReason = result.waitState === 'awaiting-user-presence'
        ? `awaiting user presence: ${result.resumeCondition}`
        : `acceptance no-progress budget exhausted: ${result.state.noProgressTurnCount} ${result.reason} observation(s)`;
      persist(createGoalStatusEvent(state, {
        status: 'paused', source: 'runtime',
        reason: pauseReason,
        at: nowSeconds(),
      }), ctx);
      if (ctx?.hasUI) ctx.ui.notify(result.waitState === 'awaiting-user-presence'
        ? `DevRules goal paused for deliberate human presence. Resume only after: ${result.resumeCondition}.`
        : `DevRules goal paused on the third causally unchanged turn without new current acceptance evidence. No fourth continuation was scheduled; tool calls, checkpoints, and different wording do not reset this safety budget.`, 'warning');
    }
    return result;
  };

  return {
    getState: () => goalSnapshot(state),
    reconstruct,
    persist,
    maybeQueueContinuation,
    handleAgentSettled,
    primeWorkspace,
    syncWorkspaceSignature,
    reconcileWorkspaceEvidence,
    refreshSessionGeneration,
    markLifecycleReady: () => { lifecycleReady = true; armWaitDeadline(lastContext); },
    ensureSessionClaim,
    ensureRequiredGoalTools,
    wakeWaitingGoal,
    evaluateWaitDeadline,
    armWaitDeadline,
    observeTurnEnd: (message, ctx = lastContext) => {
      pendingTurnObservation = observeTurnEnd(message, ctx);
      return pendingTurnObservation;
    },
    markToolAttempt: () => { turnAttemptedTool = true; },
    beginRun,
    settleRun,
    directiveView,
    resumeFromUser,
    updateUi,
    executeSafely: async (operation) => {
      try { return textResult(await operation()); }
      catch (error) { return textResult(error instanceof Error ? error.message : String(error), true); }
    },
    setLastContext: (ctx) => { lastContext = ctx; },
    startTurn: (value) => { turnStartedAt = value; turnId = crypto.randomUUID(); turnAttemptedTool = false; },
    getTurnStartedAt: () => turnStartedAt,
    getTurnId: () => turnId,
    toolVisibility,
  };
}

function waitTicketMatches(left, right) {
  return Boolean(left && right && JSON.stringify(left) === JSON.stringify(right));
}
