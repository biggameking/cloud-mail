import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import path from 'node:path';
import { reclaimReleasedTaskArtifacts } from './device-maintenance-bootstrap-core.mjs';

import { goalEventsFromBranch, replayGoalEvents } from './goal/index.mjs';
import {
  ADVISORY_TURN_CONTEXT,
  beginWorkflowLivenessTurn,
  classifyWorkflowLivenessSignal,
  currentWorkflowLiveness,
  decideAdvisoryWorkflowStop,
  isAdvisoryContinuation,
  observeWorkflowLivenessProgress,
  resolveWorkflowResume,
} from './workflow-liveness-core.mjs';
import { sha } from './workflow-liveness-contract.mjs';

type WorkflowDescriptor = { planId: string; routeIds: string[]; criterionIds: string[] };
type RoutingService = {
  continuationContext(prompt?: string): string;
  workflowDescriptor(): WorkflowDescriptor;
};
type Options = {
  routing: RoutingService;
  state?: { dataRoot?: string; homeDir?: string };
};

function stateOptions(options: Options, repo: string, ctx: any) {
  return {
    dataRoot: options.state?.dataRoot,
    homeDir: options.state?.homeDir,
    repo,
    sessionKey: sessionKey(ctx),
    host: 'pi',
  };
}

function sessionKey(ctx: any): string {
  return String(ctx.sessionManager.getSessionId?.() || 'pi-session');
}

async function repoRoot(pi: ExtensionAPI, cwd: string): Promise<string> {
  try {
    const result = await pi.exec('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { cwd, timeout: 5000 });
    if (result.code === 0 && result.stdout.trim()) return path.resolve(result.stdout.trim());
  } catch {
    // A non-Git workspace may still use the bounded current directory identity.
  }
  return path.resolve(cwd);
}

function durableGoalActive(ctx: any): boolean {
  try {
    const replayed = replayGoalEvents(goalEventsFromBranch(ctx.sessionManager.getBranch()));
    return replayed.state.goal?.status === 'active';
  } catch {
    return false;
  }
}

function assistantText(message: any): string {
  if (typeof message?.content === 'string') return message.content;
  if (!Array.isArray(message?.content)) return '';
  return message.content
    .filter((item: any) => item?.type === 'text')
    .map((item: any) => item.text || '')
    .join('\n');
}

export default function registerPiWorkflowLiveness(pi: ExtensionAPI, options: Options) {
  let lastContext: any = null;
  let lastAssistantText = '';
  let assistantSequence = 0;
  let handledSequence = -1;
  const observations = new Set<string>();
  let resultsSinceContinuation = 0;

  pi.on('session_start', async (_event, ctx) => {
    lastContext = ctx;
    const repo = await repoRoot(pi, ctx.cwd);
    const activeGoal = durableGoalActive(ctx);
    const current = await currentWorkflowLiveness({
      ...stateOptions(options, repo, ctx),
    }).catch(() => ({ state: null }));
    if (activeGoal && current.state?.status === 'active') {
      await beginWorkflowLivenessTurn({ prompt: '/devrules-goal', nativeGoalActive: true }, {
        ...stateOptions(options, repo, ctx),
      }).catch(() => {});
    }
  });

  pi.on('before_agent_start', async (event, ctx) => {
    lastContext = ctx;
    lastAssistantText = '';
    const prompt = String(event.prompt || '');
    // The extension's own follow-up nudge is not fresh user authority.
    if (isAdvisoryContinuation(prompt)) return;
    observations.clear();
    resultsSinceContinuation = 0;
    handledSequence = -1;
    const repo = await repoRoot(pi, ctx.cwd);
    const activeGoal = durableGoalActive(ctx);
    const descriptor = options.routing.workflowDescriptor();
    const signal = classifyWorkflowLivenessSignal(prompt);
    const resume = await resolveWorkflowResume(prompt, stateOptions(options, repo, ctx), { repoRoot: repo })
      .catch(() => ({ requested: false, unfinished: false, turn: {}, context: '' }));
    // 短确认/追问（"好了"/"为什么报错"）是对当前任务的反馈，不是新任务：
    // 保持当前工作流 active，避免同一任务被反复重启、外层 ticket 抖动。
    const activeBefore = (await currentWorkflowLiveness({
      ...stateOptions(options, repo, ctx),
    }).catch(() => ({ state: null }))).state?.status === 'active';
    const shortFollowup = activeBefore && signal.reason === 'ordinary-bounded-turn'
      && prompt.trim().length > 0 && prompt.trim().length <= 40
      && !/\b(?:fix|implement|develop|install|deploy|build|create|write)\b/i.test(prompt)
      && !/(?:修复|开发|实现|安装|部署|搭建|编写|新建|创建)/i.test(prompt);
    const result = await beginWorkflowLivenessTurn({
      prompt,
      nativeGoalActive: activeGoal,
      signal: shortFollowup ? { eligible: true, automatic: false, reason: 'short-followup-on-active-workflow' } : signal,
      retainUnfinished: shortFollowup ? true : undefined,
      ...descriptor,
      stopPolicy: 'outcome-advisory',
      ...resume.turn,
    }, {
      ...stateOptions(options, repo, ctx),
    }).catch(() => null);
    if (!result?.state || result.state.status !== 'active' || activeGoal) {
      if (result?.status === 'stale-continuation') {
        // 过期的自动接续文本已作为用户消息进入上下文，会误导模型继续旧任务。
        // 注入中和说明，让模型以用户最新消息为准。
        return { systemPrompt: `${event.systemPrompt}\n\n[devrules] A stale workflow-continuation marker was detected and ignored: the tracked task is no longer active (it was superseded by newer user messages or completed). Do NOT resume that old task. Treat the user's most recent message as the current task.` };
      }
      return resume.context ? { systemPrompt: `${event.systemPrompt}\n\n${resume.context}` } : undefined;
    }
    const routingContext = options.routing.continuationContext(prompt) || '';
    const context = [resume.context, routingContext, ADVISORY_TURN_CONTEXT].filter(Boolean).join('\n\n');
    return { systemPrompt: `${event.systemPrompt}\n\n${context}` };
  });

  pi.on('turn_end', async (event) => {
    lastAssistantText = assistantText((event as any).message);
    assistantSequence++;
  });

  pi.on('tool_result', async (event) => {
    // Observe actual inputs/results, never call IDs or claims in a reply. Only
    // digests survive; repeated identical checks cannot refresh the fuse.
    observations.add(sha([event.toolName, event.input, event.content, event.isError]));
    resultsSinceContinuation++;
  });

  pi.on('agent_settled', async (_event, ctx) => {
    const taskId = ctx.sessionManager.getSessionId?.();
    if (taskId) {
      await reclaimReleasedTaskArtifacts({ taskId });
    }
  });

  pi.on('agent_before_settle', async (event, ctx) => {
    if (event.outcome !== 'completed' || event.continue || handledSequence === assistantSequence) return;
    handledSequence = assistantSequence;
    lastContext = ctx;
    const repo = await repoRoot(pi, ctx.cwd);
    const stateOpts = stateOptions(options, repo, ctx);
    const current = await currentWorkflowLiveness(stateOpts).catch(() => null);
    if (current?.state?.status !== 'active') return;
    if (observations.size) await observeWorkflowLivenessProgress({
      phaseId: current.state.phaseId,
      remainingCriterionIds: current.state.remainingCriterionIds,
      nextActionId: current.state.nextActionId,
      evidenceRefs: ['host:pi-tool-results'],
    }, { ...stateOpts, progressFingerprint: `sha256:${sha([...observations].sort())}` }).catch(() => null);
    const decision = await decideAdvisoryWorkflowStop({
      assistantText: lastAssistantText,
      nativeGoalActive: durableGoalActive(ctx),
      noAction: Boolean(current.state.activeTicket?.consumedAt) && resultsSinceContinuation === 0
        && /^(?:收到|好的|明白|了解|ok|okay|understood|sure)?[。.!！\s]*$/iu.test(lastAssistantText),
    }, {
      ...stateOpts,
      hiddenContinuation: true,
    }).catch(() => null);
    if (!decision || decision.state !== 'CONTINUE') return;
    resultsSinceContinuation = 0;
    // Pi commits this hidden custom entry and ensures the next provider request
    // in the same owned run. It creates no user prompt, idle wakeup or scheduler.
    return { continue: true, entries: [{
      type: 'custom_message' as const, customType: 'devrules-workflow-continuation',
      content: decision.followupMessage, display: false,
      details: { kind: 'workflow-continuation', ticket: decision.ticket?.id },
    }] };
  });

  return {
    status() {
      if (!lastContext) return { status: 'not-started' };
      return {
        status: durableGoalActive(lastContext)
          ? 'durable-goal-precedence'
          : 'ordinary-workflow-eligible',
      };
    },
  };
}
