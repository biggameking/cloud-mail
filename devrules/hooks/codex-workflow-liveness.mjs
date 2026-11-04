import { stat } from 'node:fs/promises';
import { statSync } from 'node:fs';
import path from 'node:path';
import { sha } from './workflow-liveness-contract.mjs';
import {
  beginWorkflowLivenessTurn, currentWorkflowLiveness, decideWorkflowLivenessStop,
  formatWorkflowLivenessContext, isAutomaticWorkflowContinuation, takeWorkflowReceipts, workflowReceiptCommand,
  observeWorkflowLivenessProgress, workflowProgressReceiptFromText,
  releaseUnverifiedWorkflowStop, assistantReportsUnfinishedOutcome,
  ADVISORY_TURN_CONTEXT, ADVISORY_CONTINUATION_MESSAGE,
  isAdvisoryContinuation,
  classifyWorkflowLivenessSignal, withWorkflowLivenessLock, bindWorkflowLivenessHost, bindWorkflowLivenessPlan,
} from './workflow-liveness-core.mjs';
import { codexCrossPhaseIntent, codexPhaseOnlyIntent, codexHostGoalLimit, codexResumeIntent, codexAmendmentIntent, codexScopeLimitIntent, recoverCodexContinuity } from './codex-continuity-recovery.mjs';
import { inspectCodexPlan, codexPlanInstructions, codexPlanProgress } from './codex-plan-binding.mjs';
import { codexNativeGoalIntent } from './codex-native-goal-context.mjs';
import { codexGoalFuseEvent } from './codex-goal-product-stall.mjs';
import { codexGoalFuseTrigger } from './codex-continuity-recovery.mjs';

import { STATUS_OR_CONTINUE } from './workflow-liveness-contract.mjs';
const NATIVE_AUTOMATIC = /^\s*<codex_internal_context\b[^>]*\bsource=["']goal["']/iu;

// Continuation belongs to the exact host task directory, even when it is a
// container for several repositories. This is not a project/routing root.
export function resolveCodexLivenessRoot(payload, repo) {
  const value = repo || payload.cwd || payload.project_path || payload.projectPath;
  if (typeof value !== 'string' || !path.isAbsolute(value)) return null;
  const directory = path.resolve(value);
  if (directory === path.parse(directory).root) return null;
  try { return statSync(directory).isDirectory() ? directory : null; }
  catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

export function codexLivenessOptions(payload, repo) {
  if (!repo || !payload.session_id) return null;
  return { repo, sessionKey: payload.session_id, host: 'codex' };
}

function instructions(state, repo) {
  if (!state || state.status !== 'active') return '';
  if (state.stopPolicy === 'outcome-advisory') return ADVISORY_TURN_CONTEXT;
  return [formatWorkflowLivenessContext(state, { repo }),
    ...(state.crossPhase ? [codexPlanInstructions(state.codexPlan && { ...state.codexPlan, status: 'bound' })] : []),
    'The native Goal owns scheduling. Stop records acceptance privately and never sends a continuation prompt. Keep working in the current turn; Native Goal active/completed status is not terminal acceptance.',
    'Keep requested-outcome open until the whole current user-authorized outcome is accepted, not merely the current phase or a successor Goal being created. Reconcile the project-native plan, current evidence, dependencies and gates at every phase exit.',
    'Treat a one-turn side question, example amount, or incidental scenario as transient unless the latest direct user request expressly changes an acceptance criterion. Answer it once, then return to the initiative anchor. Do not repeat it in later progress reports unless fresh evidence makes it relevant to the active criterion. Before a final response, name the criterion that advanced and the next safe action; if that action needs no new authority or external state, execute it now instead of ending the turn.',
    'Keep working in this turn while an authorized safe next action remains. Do not end a response merely because one script, test, report, or phase finished. Do not create a scheduler or another task to compensate for an early final response.',
    `The reply reports status in plain language only. Only at verified completion, record two private receipts before the final answer: ${workflowReceiptCommand(state, repo, '<devrules-progress phase-id="actual-phase-id" remaining-ids="-" evidence-refs="test:actual-check" next-action-id="complete" />')} and ${workflowReceiptCommand(state, repo, '<devrules-workflow-complete evidence-refs="test:actual-check" />')}. For an actual external/protected wait, record the bound wait receipt the same way after completing unaffected work.`,
    'After explicit resume, revalidate the prior wait and current user scope; resume is not evidence that an external or protected gate has cleared. Continue immediately while safe work remains. Do not describe the next phase as started merely because its Goal exists. This hook runs only while the host is running; it is not a background daemon.',
  ].join('\n');
}

export { assistantReportsUnfinishedOutcome };

async function adoptExistingTask(payload, repo, options) {
  const recovered = await recoverCodexContinuity(payload, repo);
  if (!recovered.eligible) return { reason: recovered.reason, state: null };
  await beginWorkflowLivenessTurn({ prompt: recovered.prompt, signal: { eligible: true, reason: recovered.reason },
    criterionIds: ['requested-outcome', 'verification'], planId: 'codex-authorized-terminal-contract',
    stopPolicy: recovered.nativeGoalAuthorized ? 'strict' : 'outcome-advisory' }, options);
  await bindWorkflowLivenessPlan({ crossPhase: recovered.crossPhase }, options);
  await bindWorkflowLivenessHost({ hostTurnRef: turnRef(payload), hostStopRef: '', hostUserMessageRef: recovered.latestUserMessageRef }, options);
  return currentWorkflowLiveness(options);
}

// Native Goal turns do not emit UserPromptSubmit on the measured host. Their
// first tool (or Stop for a tool-free turn) is the observation point. A private
// ticket acknowledges an actual new native turn, never a guessed delivery.
async function observeNativeTurn(payload, repo, options, current, trigger) {
  if (trigger.kind !== 'goal' || trigger.hostLimited || !payload.turn_id) return { current, context: '' };
  const adopting = !current.state;
  if (!current.state) current = await adoptExistingTask(payload, repo, options);
  if (!current.state || current.state.stopPolicy === 'outcome-advisory') return { current, context: '' };
  if (current.state.hostTurnRef === turnRef(payload)) return { current, context: adopting ? instructions(current.state, repo) : '' };
  const recovered = await recoverCodexContinuity(payload, repo);
  if (!recovered.eligible || !recovered.nativeGoalAuthorized || recovered.requestDigest !== current.state.requestDigest) return { current, context: '' };
  if (current.state.hostUserMessageRef && recovered.latestUserMessageRef !== current.state.hostUserMessageRef) return { current, context: '' };
  if (current.state.status !== 'active') return { current, context: '' };
  const ticket = current.state.activeTicket;
  if (ticket && !ticket.consumedAt) {
    await beginWorkflowLivenessTurn({ prompt: `<devrules-continuation session="${current.state.sessionRef}" generation="${current.state.userGeneration}" ticket="${ticket.id}" />` }, options);
  }
  await bindWorkflowLivenessHost({ hostTurnRef: turnRef(payload), hostStopRef: '' }, options);
  current = await currentWorkflowLiveness(options);
  return { current, context: ADVISORY_CONTINUATION_MESSAGE + '\nEarlier answered user comments remain closed. Advance the unfinished work; do not answer them again.' };
}

async function handleNativeTurn(payload, repo) {
  const options = codexLivenessOptions(payload, repo);
  const current = await currentWorkflowLiveness(options);
  if (current.state?.stopPolicy === 'outcome-advisory') return { context: '' };
  if (current.state?.status === 'active' && current.state.hostTurnRef === turnRef(payload)) return { context: '' };
  const trigger = await codexGoalFuseTrigger(payload, repo);
  if (trigger.kind !== 'goal' || trigger.hostLimited) return { context: '' };
  const observed = await observeNativeTurn(payload, repo, options, current, trigger);
  if (observed.current.state?.hostTurnRef !== turnRef(payload)) return { context: '' };
  const fuse = await codexGoalFuseEvent(payload, repo, 'resume', { trigger });
  // Configured fuse instructions travel as developer context on the active
  // native turn. They cannot call the host Goal API or certify it as stopped.
  const fuseContext = fuse.mode === 'enforce' && fuse.state?.fuse && !fuse.state.goalStopped
    ? fuse.instruction : '';
  return { context: [observed.context, fuseContext].filter(Boolean).join('\n') };
}

async function handlePrompt(payload, repo, { longHorizon = false } = {}) {
  const options = codexLivenessOptions(payload, repo);
  if (!options) return { context: '', automatic: false };
  const prompt = String(payload.prompt || '');
  let current = await currentWorkflowLiveness(options);
  // Plain Stop feedback may be delivered as a prompt by another host version.
  // It is neither new user authority nor permission to revive a stopped task.
  if (isAdvisoryContinuation(prompt)) {
    const accepted = current.state?.status === 'active' && Boolean(current.state.activeTicket?.consumedAt);
    if (accepted) await bindWorkflowLivenessHost({ hostTurnRef: turnRef(payload), hostStopRef: '' }, options);
    return { context: accepted ? instructions(current.state, repo) : '', automatic: true, rejected: !accepted };
  }
  if (NATIVE_AUTOMATIC.test(prompt)) {
    if (codexHostGoalLimit(prompt)) {
      await beginWorkflowLivenessTurn({ prompt: '', signal: { eligible: false, reason: 'host-resource-limit' } }, options);
      return { context: '', automatic: true, rejected: true, veto: true };
    }
    // The host owns the Goal. Its synthetic turn is neither fresh user authority
    // nor permission to reset a stalled workflow or revive an interrupted one.
    // Only a recorded fuse or wait vetoes the host turn; a missing, stale or
    // completed overlay merely withholds its own context.
    if (!current.state) current = await adoptExistingTask(payload, repo, options);
    if (current.state?.status !== 'active' || !payload.turn_id) {
      return { context: '', automatic: true, rejected: true,
        veto: ['paused-fuse', 'awaiting-user', 'awaiting-external'].includes(current.state?.status) };
    }
    if (current.state.hostTurnRef !== turnRef(payload)) {
      const recovered = await recoverCodexContinuity(payload, repo);
      if (!recovered.eligible || recovered.requestDigest !== current.state.requestDigest) return { context: '', automatic: true, rejected: true };
    }
    const observed = await observeNativeTurn(payload, repo, options, current, { kind: 'goal', hostLimited: false });
    if (observed.current.state?.hostTurnRef !== turnRef(payload)) return { context: '', automatic: true, rejected: true };
    return { context: observed.context || instructions(observed.current.state, repo), automatic: true };
  }
  if (isAutomaticWorkflowContinuation(prompt)) {
    const turn = await beginWorkflowLivenessTurn({ prompt }, options);
    return { context: turn.status === 'continued' ? instructions(turn.state, repo) : '', automatic: true,
      rejected: turn.status !== 'continued' };
  }
  const classified = classifyWorkflowLivenessSignal(prompt);
  const native = codexNativeGoalIntent(prompt) === 'create';
  const statusOnly = STATUS_OR_CONTINUE.test(prompt.trim());
  const explicitResume = /^(?:请)?(?:继续|continue|keep going)|^\s*\/goal\s+resume\s*$/iu.test(prompt.trim())
    && (statusOnly || /^\s*\/goal\s+resume\s*$/iu.test(prompt));
  const resume = explicitResume && current.state && current.state.status !== 'completed'
    && current.state.remainingCriterionIds.length > 0;
  const amendment = codexAmendmentIntent(prompt);
  // Inside an active authorized contract, a side question, comment or annotation
  // is answered once and keeps the contract; "继续/推进 + direction" amends it.
  // Only a pause, a read-only/review-first limit or a different task replaces it.
  const activeStrict = current.state?.status === 'active' && current.state.stopPolicy !== 'outcome-advisory';
  const limited = codexScopeLimitIntent(prompt, classified);
  const directedResume = activeStrict && !statusOnly && !limited && codexResumeIntent(prompt);
  const sideTurn = activeStrict && !statusOnly && !amendment && !limited && !directedResume && !native
    && classified.reason !== 'explicit-terminal-executable-workflow' && !codexCrossPhaseIntent(prompt);
  const keepScope = statusOnly || sideTurn || directedResume;
  const retain = (current.state?.status === 'active' && (statusOnly || amendment)) || resume || sideTurn || directedResume;
  // A long-horizon route describes task scope; it does not mean the user
  // created a native Codex Goal. Receipt-based strict handling is reserved for
  // native Goals and an already-active strict contract.
  const strict = native || (retain && current.state?.stopPolicy !== 'outcome-advisory');
  const eligible = strict || retain || classified.eligible;
  const turn = await beginWorkflowLivenessTurn({ prompt,
    signal: { eligible, reason: eligible ? 'authorized-codex-continuity' : 'direct-user-preemption' },
    retainUnfinished: retain, resumeUnfinished: resume, preserveRequestDigest: retain && (statusOnly || sideTurn),
    reopenCriteria: retain && !statusOnly && !sideTurn, criterionIds: ['requested-outcome', 'verification'],
    planId: 'codex-authorized-terminal-contract', stopPolicy: strict ? 'strict' : 'outcome-advisory',
  }, options);
  // A phase-only narrowing always clears whole-project scope, even when it
  // supersedes the contract, so a later bare resume cannot revive it.
  const phaseOnly = codexPhaseOnlyIntent(prompt);
  if (turn.state && (phaseOnly || (strict && turn.state.status === 'active'))) await bindWorkflowLivenessPlan({
    crossPhase: !phaseOnly && (keepScope && retain ? current.state.crossPhase === true
      : (longHorizon && codexCrossPhaseIntent(prompt)) || (retain && current.state.crossPhase === true && /验收|规划|计划|amend|acceptance/iu.test(prompt))),
  }, options);
  await bindWorkflowLivenessHost({ hostTurnRef: turnRef(payload), hostStopRef: '', hostUserMessageRef: `sha256:${sha(prompt.trim())}` }, options);
  return { context: instructions((await currentWorkflowLiveness(options)).state, repo), automatic: false };
}

async function handleInterrupt(payload, repo) {
  const options = codexLivenessOptions(payload, repo);
  if (options) await beginWorkflowLivenessTurn({ prompt: '',
    signal: { eligible: false, reason: 'host-interrupt' } }, options);
}

async function handleStop(payload, repo) {
  const options = codexLivenessOptions(payload, repo);
  if (!options) return null;
  let current = await currentWorkflowLiveness(options);
  const receipts = await takeWorkflowReceipts(options);
  const trigger = await codexGoalFuseTrigger(payload, repo);
  current = (await observeNativeTurn(payload, repo, options, current, trigger)).current;
  const fuse = await codexGoalFuseEvent(payload, repo, 'stop', { trigger,
    protocolText: [receipts, payload.last_assistant_message].filter(Boolean).join('\n'),
    wait: current.state?.waitEvidence });
  if (!current.state) {
    current = await adoptExistingTask(payload, repo, options);
    if (!current.state) return { allowStop: true,
      state: current.reason === 'missing-host-identity' ? 'none' : current.reason };
  }
  if (current.state.status !== 'active') return { allowStop: true, state: current.status };
  if (!payload.turn_id || current.state.hostTurnRef !== turnRef(payload)) {
    return { allowStop: true, state: 'STALE_TURN' };
  }
  // The transcript size distinguishes identical final messages after more work.
  // Transcript text is read only for exact-session upgrade recovery, never stored.
  const transcriptSize = payload.transcript_path
    ? await stat(payload.transcript_path).then((value) => value.size).catch(() => null) : null;
  const assistantText = String(payload.last_assistant_message || '');
  const stopRef = `sha256:${sha([turnRef(payload), payload.stop_hook_active === true, assistantText, transcriptSize])}`;
  if (current.state.hostStopRef === stopRef) return { allowStop: true, state: 'DUPLICATE_STOP' };
  await bindWorkflowLivenessHost({ hostStopRef: stopRef }, options);
  if (current.state.stopPolicy === 'outcome-advisory') {
    // Ordinary task scope and completion belong to the Agent and current user.
    // Reply wording and missing private receipts cannot authorize another turn.
    await releaseUnverifiedWorkflowStop(options);
    return { allowStop: true, state: 'RELEASED_UNVERIFIED' };
  }
  // Receipts arrive through the private channel; tags still found in a reply
  // from an older instruction set are honoured but never requested.
  const protocolText = [receipts, assistantText].filter(Boolean).join('\n');
  let progress = workflowProgressReceiptFromText(protocolText);
  let validProgress = true; let binding = null; let continuationOptions = { ...options, nativeScheduling: true };
  if (current.state.crossPhase) {
    binding = await inspectCodexPlan(repo, protocolText, current.state.codexPlan);
    const verified = await codexPlanProgress(repo, binding, current.state.codexPlan, current.state, progress?.evidenceRefs);
    await bindWorkflowLivenessPlan({ plan: verified.metadata }, options);
    if (!progress && verified.advanced) progress = { phaseId: current.state.phaseId,
      remainingCriterionIds: current.state.remainingCriterionIds, nextActionId: current.state.nextActionId,
      evidenceRefs: [`artifact:${binding.progressRef}`] };
    continuationOptions = { ...continuationOptions, progressFingerprint: verified.fingerprint };
  }
  // In enforce mode only effective product bytes (or a direct turn handled by
  // the fuse) grant progress. Plan items and artifact refs remain acceptance
  // metadata, never a replenishment of automatic-run budget.
  if (fuse.mode === 'enforce' && fuse.digest) continuationOptions = {
    ...continuationOptions, progressFingerprint: `sha256:${fuse.digest}` };
  if (progress) {
    // A changed/missing plan or an unfinished native DAG cannot close the initiative.
    const terminalInvalid = current.state.crossPhase && progress.remainingCriterionIds.length === 0
      && (binding.status !== 'bound' || binding.reconciledChange || (binding.native && !binding.native.terminal));
    try {
      if (terminalInvalid) throw new Error('canonical terminal criteria remain');
      await observeWorkflowLivenessProgress(progress, continuationOptions);
    } catch { validProgress = false; }
  }
  const terminalBlocked = current.state.crossPhase && (binding.status !== 'bound' || binding.reconciledChange || (binding.native && !binding.native.terminal));
  const decisionText = validProgress ? protocolText : '';
  const decision = await decideWorkflowLivenessStop({ assistantText: terminalBlocked
    ? decisionText.replace(/<devrules-workflow-complete\b[^>]*\/>/giu, '') : decisionText }, continuationOptions);
  if (decision.state !== 'CONTINUE') return decision;
  if (fuse.state?.goalStopped) return { ...decision, allowStop: true, state: 'GOAL_STOPPED', followupMessage: '' };
  if (fuse.mode === 'enforce' && fuse.state?.fuse) return { ...decision, allowStop: true,
    state: fuse.state.fuse.attempts >= 2 ? 'FUSE_NONCOMPLIANCE' : 'GOAL_FUSE_PENDING_NATIVE', followupMessage: '' };
  return { ...decision, state: 'PENDING_NATIVE_CONTINUATION', allowStop: true, followupMessage: '' };
}

function turnRef(payload) { return payload.turn_id ? `sha256:${sha(String(payload.turn_id))}` : ''; }

async function event(payload, repo, operation) {
  const options = codexLivenessOptions(payload, repo);
  if (!options) return { context: '', allowStop: true, state: 'MISSING_IDENTITY' };
  try { return await withWorkflowLivenessLock(options, operation); }
  catch (error) {
    // A broken store cannot authorize continuation. Expose the failure instead
    // of making a best-effort launch or resetting its generation/budget.
    process.stderr.write(`devrules Codex continuation disabled: ${error.code || error.message}\n`);
    return { context: 'DevRules continuation state is unavailable; automatic continuation is disabled. Preserve the checkpoint and diagnose the local state before resuming.',
      allowStop: true, state: 'STATE_UNAVAILABLE', rejected: NATIVE_AUTOMATIC.test(String(payload.prompt || '')) || isAutomaticWorkflowContinuation(payload.prompt) || isAdvisoryContinuation(payload.prompt) };
  }
}

export const codexLivenessPrompt = (payload, repo, options) => event(payload, repo, () => handlePrompt(payload, repo, options));
export const codexLivenessStop = (payload, repo) => event(payload, repo, () => handleStop(payload, repo));
export const codexLivenessNativeTurn = (payload, repo) => event(payload, repo, () => handleNativeTurn(payload, repo));
export const interruptCodexLiveness = (payload, repo) => event(payload, repo, () => handleInterrupt(payload, repo));
export async function codexLivenessContext(payload, repo) {
  return event(payload, repo, async () => ({ context: instructions((await currentWorkflowLiveness(codexLivenessOptions(payload, repo))).state, repo) }));
}
