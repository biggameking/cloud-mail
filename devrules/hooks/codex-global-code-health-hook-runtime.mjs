import { codexLivenessPrompt, codexLivenessStop, codexLivenessContext, codexLivenessNativeTurn, interruptCodexLiveness, resolveCodexLivenessRoot } from './codex-workflow-liveness.mjs';
import { isAdvisoryContinuation } from './workflow-liveness-core.mjs';
import {
  evaluateCodexThreadMessage,
  formatCodexIncomingTaskCommunicationContext,
  inspectCodexIncomingTaskCommunication,
  NATIVE_SUBAGENT_RETURN_CONTEXT,
  observeCodexCommunicationReadback,
  observeCodexIncomingTaskProvenance,
  observeCodexTaskCreationAuthorization,
  retireCodexTaskCommunication,
} from './codex-thread-message-guard.mjs';
import { deviceLocalStatusContext, ensureIdleResourceScheduler, reclaimReleasedTaskArtifacts } from './device-maintenance-bootstrap-core.mjs';
import { recordProjectInteraction } from './project-activity-core.mjs';
import { projectPortfolioPromptContext } from './project-portfolio-core.mjs';
import { DEFAULT_DIRECT_ROUTE_BUDGET, routeFractalContext } from './fractal-routing-runtime.mjs';
import { experienceRecallContext, experienceStop } from './experience-loop-core.mjs';
import { codexNativeGoalContext, codexGoalCompactionContext } from './codex-native-goal-context.mjs';
import { codexCurrentTurnTrigger, codexRetainedUserTurns } from './codex-continuity-recovery.mjs';
import { codexGoalFuseEvent } from './codex-goal-product-stall.mjs';
import { evaluateRecoveryTool } from './pi-gate-guard.mjs';

import { directiveRef, excerptOf, formatDirectiveLedger, loadDirectiveLedgerFile, recordDirective, settleDirectives, updateDirectiveLedgerFile } from './user-directive-ledger.mjs';

const HOST_ROW_PROMPT_RE = /^\s*<(?:codex_internal_context|hook_prompt|codex_delegation|codex_task_communication|devrules-continuation)\b/i;

// Experience-loop bookkeeping is measurement-first and never blocks the turn.
function experienceSafely(operation) {
  try { return operation(); } catch { return null; }
}

// The ledger is advisory bookkeeping: a failure must never block the host turn.
async function directiveLedgerEvent(payload, repo, operation) {
  if (!repo || !payload.session_id) return null;
  try { return await operation(); } catch { return null; }
}

async function directiveLedgerView(payload, repo) {
  return directiveLedgerEvent(payload, repo, async () => {
    const ledger = await loadDirectiveLedgerFile(repo, payload.session_id);
    const turns = await codexRetainedUserTurns(payload.transcript_path);
    const excerpts = new Map(turns.map((turn) => [directiveRef(turn.turnId), excerptOf(turn.text)]));
    return formatDirectiveLedger(ledger, { excerpts });
  }) || '';
}
import { beforeCodexVerificationTool } from './codex-verification-execution.mjs';
import {
  formatCodexDelegationContext,
  observeCodexDelegationDelivery,
  parseCodexDelegationIntent,
} from './delegated-task-intent.mjs';
import {
  buildContext,
  currentCodexTaskIdentityContext,
  delegationSessionRef,
  devrulesDir,
  durableContinuityContext,
  editedPaths,
  evaluatePreToolGate,
  gameProductionContext,
  hasRoutingSignal,
  loadPromptRoutes,
  readCwd,
  readEvent,
  readPrompt,
  readToolName,
  readToolInput,
  resolveEventRoot,
  safeString,
  workflowSessionRef,
} from './codex-global-code-health-context.mjs';

const NATIVE_GOAL_PROMPT_RE = /<codex_internal_context\b[^>]*\bsource=["']goal["']|^\s*\/goal\b/i;
const AUTHORITY_BRIEF_CONTEXT = 'Recheck standing authorization; questions/counts prove no blocker. Host limits are not missing consent; preserve safe work. Context guidance, not enforced blocking or automatic resumption.';

export async function runGlobalCodeHealthHook() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  const payload = raw ? JSON.parse(raw) : {};
  const event = readEvent(payload);
  if (event === 'Stop') retireCodexTaskCommunication(payload);
  if (event === 'SubagentStart') {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
      hookEventName: 'SubagentStart', additionalContext: NATIVE_SUBAGENT_RETURN_CONTEXT,
    } })}\n`);
    return;
  }
  if (event === 'PreToolUse') {
    let result;
    try {
      const messageGate = evaluateCodexThreadMessage(payload);
      const toolCwd = readCwd(payload);
      const toolRoot = resolveEventRoot(payload, toolCwd);
      const hit = messageGate ? null : evaluatePreToolGate(payload, toolCwd, toolRoot);
      let fuse = null;
      if (!messageGate && hit?.mode !== 'enforce' && toolRoot) {
        try { fuse = await codexGoalFuseEvent(payload, toolRoot, 'probe'); }
        catch {
          // Progress accounting cannot turn its own storage/configuration
          // failure into a safety denial. No observation or pass is invented.
          process.stderr.write('devrules Goal progress observation unavailable; recorded progress is unchanged.\n');
        }
      }
      const verification = !messageGate && hit?.mode !== 'enforce' && toolRoot
        && !fuse?.block ? await beforeCodexVerificationTool(payload, toolRoot) : null;
      result = messageGate || (hit?.mode === 'enforce' ? { decision: 'block', reason: hit.reason }
        : fuse?.block ? { decision: 'block', reason: fuse.instruction }
        : verification?.status === 'guarded' ? { hookSpecificOutput: {
          hookEventName: 'PreToolUse', permissionDecision: 'allow', updatedInput: verification.updatedInput,
        } } : {});
      if (!result.decision) {
        const native = await codexLivenessNativeTurn(payload, resolveCodexLivenessRoot(payload, toolRoot)).catch(() => ({}));
        if (native.context) result = { ...result, hookSpecificOutput: {
          ...result.hookSpecificOutput, hookEventName: 'PreToolUse', additionalContext: native.context,
        } };
      }
    } catch {
      const cwd = readCwd(payload);
      const root = resolveEventRoot(payload, cwd);
      const hit = evaluateRecoveryTool(readToolName(payload), readToolInput(payload), { cwd, repoRoot: root || '' });
      result = hit?.mode === 'enforce' ? { decision: 'block', reason: hit.reason } : {};
    }
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  const prompt = readPrompt(payload);
  if (event === 'UserPromptSubmit' && isAdvisoryContinuation(prompt)) {
    // Hook feedback keeps the exact existing contract. Do not record a human
    // directive or initialize a new workflow from its action vocabulary.
    const root = resolveEventRoot(payload, readCwd(payload));
    const liveness = await codexLivenessPrompt(payload, resolveCodexLivenessRoot(payload, root));
    const result = liveness.rejected || !liveness.context
      ? { continue: false, stopReason: 'Stale or inactive DevRules continuation; realign with the latest direct user request.' }
      : { hookSpecificOutput: { hookEventName: event, additionalContext: liveness.context } };
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  const nativeGoalContext = event === 'UserPromptSubmit' ? codexNativeGoalContext(prompt) : '';
  const incomingTaskCommunication = event === 'UserPromptSubmit'
    ? inspectCodexIncomingTaskCommunication(prompt, safeString(payload.session_id).trim())
    : null;
  if (event === 'UserPromptSubmit') {
    observeCodexIncomingTaskProvenance(payload, incomingTaskCommunication);
  }
  if (incomingTaskCommunication?.kind === 'advisory'
    || incomingTaskCommunication?.status === 'quarantined') {
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: {
      hookEventName: 'UserPromptSubmit',
      additionalContext: formatCodexIncomingTaskCommunicationContext(incomingTaskCommunication),
    } })}\n`);
    return;
  }
  if (event === 'PostToolUse') observeCodexCommunicationReadback(payload);
  const delegationIntent = event === 'UserPromptSubmit'
    ? parseCodexDelegationIntent(prompt)
    : null;
  if (event === 'UserPromptSubmit') {
    observeCodexTaskCreationAuthorization(payload, {
      explicitDelegationAuthorization: delegationIntent?.status === 'recognized'
        && delegationIntent.authorization !== 'none',
    });
  }
  const cwd = readCwd(payload);
  const root = resolveEventRoot(payload, cwd);
  const livenessRoot = resolveCodexLivenessRoot(payload, root);
  if (event === 'PostToolUse' && root) await codexGoalFuseEvent(payload, root, 'post');
  const sessionRef = workflowSessionRef(payload);
  if (event === 'Interrupt') {
    await interruptCodexLiveness(payload, livenessRoot);
    process.stdout.write('{"continue":true}\n');
    return;
  }
  const delegationDelivery = event === 'UserPromptSubmit'
    ? await observeCodexDelegationDelivery(delegationIntent, {
      repo: root || '',
      sessionRef: delegationSessionRef(payload),
    })
    : null;
  const portfolioContext = root && ['SessionStart', 'UserPromptSubmit'].includes(event)
    ? projectPortfolioPromptContext(root, event === 'UserPromptSubmit' ? prompt : '', {
      surface: 'codex',
      sessionId: workflowSessionRef(payload),
      includeRegistrationAdvisory: event === 'SessionStart',
      includeDevelopmentContext: event === 'SessionStart',
    })
    : '';
  const gameContext = await gameProductionContext(root, payload, event, prompt);
  if (event === 'Stop') {
    // No release, memory promotion or completion inference is performed here.
    // A cleanup fault leaves the registered item for existing maintenance.
    if (payload.session_id) {
      await reclaimReleasedTaskArtifacts({ taskId: payload.session_id, rulesDir: root ? devrulesDir(root) : '' });
    }
    await directiveLedgerEvent(payload, livenessRoot, () => updateDirectiveLedgerFile(livenessRoot, payload.session_id,
      (ledger) => settleDirectives(ledger, { turnId: payload.turn_id, reply: safeString(payload.last_assistant_message) })));
    const liveness = await codexLivenessStop(payload, livenessRoot);
    // Observe repairs without requesting a lesson or restarting the turn.
    root && !/fuse|unavailable|awaiting|paused|stale|duplicate/i.test(liveness?.state || '')
      ? experienceSafely(() => experienceStop({
        host: 'codex',
        sessionKey: safeString(payload.session_id).trim(),
        repoRoot: root,
        rulesDir: devrulesDir(root),
        transcriptPath: safeString(payload.transcript_path),
        assistantText: safeString(payload.last_assistant_message),
        stopHookActive: payload.stop_hook_active === true,
      }))
      : null;
    // Stop bookkeeping has no user-visible control output. Pending work, waits,
    // fuses and broken stores remain incomplete in their private owners.
    // Explicit release/action gates remain with their owners. Ending a reply
    // neither publishes anything nor proves acceptance, so it needs no receipt gate.
    process.stdout.write('{"continue":true}\n');
    return;
  }
  if (event === 'UserPromptSubmit' && prompt && payload.turn_id && !HOST_ROW_PROMPT_RE.test(prompt)
    && !delegationIntent && !incomingTaskCommunication) {
    await directiveLedgerEvent(payload, livenessRoot, () => updateDirectiveLedgerFile(livenessRoot, payload.session_id,
      (ledger) => recordDirective(ledger, { turnId: payload.turn_id, text: prompt })));
  }
  if (['UserPromptSubmit', 'PostToolUse'].includes(event) && root) {
    recordProjectInteraction(root, 'codex', { interactionKind: event === 'PostToolUse' ? 'tool' : 'prompt', sessionId: payload.session_id });
  }
  const resolvedRulesDir = devrulesDir(root);
  const promptRouting = event === 'UserPromptSubmit' && prompt && resolvedRulesDir
    ? loadPromptRoutes(resolvedRulesDir, prompt, delegationIntent, delegationDelivery)
    : { routes: [], receipt: null };
  const recallContext = event === 'UserPromptSubmit' && root && resolvedRulesDir
    ? experienceSafely(() => experienceRecallContext({
      host: 'codex',
      sessionKey: safeString(payload.session_id).trim(),
      repoRoot: root,
      rulesDir: resolvedRulesDir,
      routes: promptRouting.routes,
      query: prompt,
    })) || ''
    : '';
  if (event === 'UserPromptSubmit' && (delegationIntent || incomingTaskCommunication?.kind === 'creation')) {
    await interruptCodexLiveness(payload, livenessRoot);
  }
  const liveness = event === 'UserPromptSubmit' && !delegationIntent && !incomingTaskCommunication
    ? await codexLivenessPrompt(payload, livenessRoot, { longHorizon: promptRouting.routes.some((route) => route.id === 'long-horizon-goal-continuity' || route.id === 'product-development-lifecycle') })
    : event === 'SessionStart' ? await codexLivenessContext(payload, livenessRoot) : { context: '' };
  // The host owns its native Goal turn: only a recorded fuse or wait vetoes it;
  // an unbound or stale overlay merely omits its own context.
  if (liveness.rejected && (liveness.veto || !NATIVE_GOAL_PROMPT_RE.test(prompt))) {
    process.stdout.write(`${JSON.stringify({ continue: false, stopReason: 'Stale or inactive DevRules continuation; realign with the latest direct user request.' })}\n`);
    return;
  }
  // Ordinary conversation and a read-only classification need no repeated context.
  // Executable work retains its bounded completion context even on a route miss.
  const promptMatched = Boolean(liveness.context)
    || promptRouting.receipt?.promptIntent?.outcomeMode?.mode === 'executable'
    || Boolean(prompt && (NATIVE_GOAL_PROMPT_RE.test(prompt) || nativeGoalContext
    || hasRoutingSignal(promptRouting)
    || promptRouting.interpretation?.status === 'ambiguous'))
    || Boolean(delegationIntent)
    || incomingTaskCommunication?.kind === 'creation'
    || Boolean(portfolioContext)
    || Boolean(gameContext.receipt);
  const bootstrap = event === 'SessionStart'
    ? ensureIdleResourceScheduler({ rulesDir: resolvedRulesDir })
    : null;
  const deviceContext = event === 'SessionStart' ? deviceLocalStatusContext() : '';
  // Compaction keeps the last user message just before the summary; on a host
  // Goal turn the model would otherwise answer it again.
  const compacted = event === 'SessionStart' && safeString(payload.source).trim() === 'compact';
  const compactionContext = compacted
    ? [codexGoalCompactionContext(await codexCurrentTurnTrigger(payload.transcript_path).catch(() => ({ kind: 'unknown' }))),
      await directiveLedgerView(payload, livenessRoot)].filter(Boolean).join('\n\n')
    : '';
  let postToolRouting = null;
  if (event === 'PostToolUse' && root && resolvedRulesDir) {
    const relPaths = editedPaths(payload, cwd, root, resolvedRulesDir);
    const prefix = resolvedRulesDir === root ? '' : 'devrules';
    postToolRouting = routeFractalContext(resolvedRulesDir, {
      relPaths,
      prefix,
      maxRoutes: DEFAULT_DIRECT_ROUTE_BUDGET,
      recoveryMode: 'on-anomaly',
    });
  }
  const continuityContext = await durableContinuityContext(root, {
    includeDeployment: event === 'SessionStart',
    sessionRef,
  });

  if (event === 'PostToolUse' && root && resolvedRulesDir) {
    if (!hasRoutingSignal(postToolRouting)) return;
    process.stdout.write(`${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: event,
        additionalContext: [buildContext(root, '', postToolRouting), continuityContext].filter(Boolean).join(' '),
      },
    })}\n`);
    return;
  }

  if (event !== 'SessionStart' && event !== 'UserPromptSubmit') return;
  if (event === 'UserPromptSubmit' && !promptMatched) return;

  process.stdout.write(`${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: event,
      additionalContext: [
        compactionContext,
        event === 'SessionStart' ? currentCodexTaskIdentityContext(payload) : '',
        event === 'SessionStart' ? AUTHORITY_BRIEF_CONTEXT : '',
        portfolioContext,
        buildContext(root, prompt, promptRouting),
        recallContext,
        nativeGoalContext,
        liveness.context,
        formatCodexIncomingTaskCommunicationContext(incomingTaskCommunication),
        formatCodexDelegationContext(delegationIntent, { prompt, delivery: delegationDelivery }),
        continuityContext,
        gameContext.additionalContext,
        bootstrap?.context,
        deviceContext,
      ].filter(Boolean).join('\n\n'),
    },
  })}\n`);
}
