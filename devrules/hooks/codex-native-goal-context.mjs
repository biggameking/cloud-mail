import { scopeRoutingPrompt } from './prompt-routing-scope.mjs';
import { classifyOutcomeMode } from './prompt-outcome-mode.mjs';

const GOAL_CONTROL = /^\s*\/goal(?:\s+(?:pause|resume|clear))?\s*$/iu;
const GOAL_CREATE = /^\s*\/goal\s+(?!(?:pause|resume|clear)(?:\s|$))\S/iu;
const NATIVE_CONTINUATION = /^\s*<codex_internal_context\b[^>]*\bsource=["']goal["']/iu;
const DIRECT_NATIVE = /(?:请(?:你)?|帮我|现在|直接|开始|重新)?\s*(?:创建|设置|设立|建立|启动|使用|激活)\s*(?:一个|新的|正式的)?\s*(?:Codex\s*(?:的|官方|原生)?\s*)?(?:原生|官方)?\s*goal\b|\b(?:please\s+|can you\s+|could you\s+)?(?:create|set|start|establish|activate|use)\s+(?:a\s+|the\s+)?(?:native\s+|official\s+)?(?:codex\s+)?goal\b/iu;
const DELEGATED_GOAL = /(?:设立|建立|设置|设定|制定)[^，。；！？\n]{0,20}目标\s*(?:和|与|及|、)\s*验收标准|\b(?:set|establish|create)\s+(?:a\s+|the\s+)?goals?\s+and\s+acceptance criteria\b/iu;
// Admit a direct action, not a goal-related noun inside a repair or example.
const DIRECT_PREFIX = /^(?:(?:请(?:你)?|帮我|麻烦你?|你|现在|直接|先|重新|自行|自主|自己|然后|再|梳理|思考)[、\s]*|(?:please|can you|could you|would you|will you|I want you to|then)\s+)*$/iu;
const CODE_OBJECT = /^\s*(?:的\s*)?(?:命令|函数|接口|逻辑|按钮|解析器|\b(?:api|endpoint|command|function|parser)\b)/iu;
const DENY = /(?:不要|不用|无需|禁止|请勿|先别|暂不)[^，。；！？\n]{0,24}(?:goal|目标(?:模式)?)|\b(?:do not|don't|never)\b[^.!?\n]{0,32}\bgoal\b/iu;
// Inspect the complete request before scopeRoutingPrompt removes exclusions.
// An omitted object ("don't create it yet") can refer to the preceding Goal;
// a named other object ("不要创建 PR") must retain its own scope.
const DENY_CREATION = /(?:不要|不用|无需|禁止|请勿|先别|暂不)\s*(?:立即|现在|直接|马上)?\s*(?:创建|设置|设立|建立|启动|激活)\s*(?:goal|目标)?\s*(?=[，。；！？,;!?\n]|$)|\b(?:do not|don't|never)\s+(?:create|set|start|establish|activate)\s*(?:it|(?:the |a )?goal)?\s*(?:yet|now)?\s*(?=[,.!?;\n]|$)/iu;
const PENDING_APPROVAL = /(?:等|等待|待)(?:我|用户)(?:确认|批准|同意)(?:之后|后)?(?:才|再)?(?:创建|设置|设立|建立|启动|激活)\s*(?:goal|目标)?\s*(?=[，。；！？,;!?\n]|$)|\b(?:if|after|once|when|unless|until)\s+(?:I|we|the user)\s+(?:approve|confirm|authorize)(?:\s+(?:it|this|the plan|the goal))?\s*(?=[,.!?;\n]|$)/iu;

// Detection supplies scoped instructions, never tool dispatch or authorization
// for another task. Quoted requests and synthetic context are not user intent.
export function codexNativeGoalIntent(prompt) {
  const raw = String(prompt || '');
  if (NATIVE_CONTINUATION.test(raw)) return 'continuation';
  if (/^\s*</u.test(raw)) return 'none';
  if (GOAL_CONTROL.test(raw)) return 'control';
  if (GOAL_CREATE.test(raw)) return 'create';
  const unquoted = raw.replace(/```[\s\S]*?```|`[^`]*`|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"|(?<![\p{L}\p{N}_])'[^'\n]*'|^\s*>.*$/gmu, ' ');
  if (DENY.test(unquoted) || DENY_CREATION.test(unquoted) || PENDING_APPROVAL.test(unquoted)
    || classifyOutcomeMode(unquoted).mode === 'read_only') return 'none';
  const active = scopeRoutingPrompt(unquoted).activePrompt;
  for (const clause of active.split(/[，,。；;！？\n]|[.!?](?:\s|$)/u)) {
    const match = clause.match(DIRECT_NATIVE) || clause.match(DELEGATED_GOAL);
    if (!match) continue;
    if (!DIRECT_PREFIX.test(clause.slice(0, match.index).trimStart())
      || CODE_OBJECT.test(clause.slice(match.index + match[0].length))) continue;
    return 'create';
  }
  return 'none';
}

// Model-side fail-closed anti-loop fallback for the degraded native Goal
// boundary. The scheduler stays host-owned; this only bounds repeated
// no-progress attempts on the same blocked action.
const NATIVE_GOAL_NO_PROGRESS_BOUND = 'Native Codex Goal continuation remains host-owned and opaque to this hook; this is a model-side fail-closed fallback. For the same blocked external or resource action, perform at most one bounded diagnostic. Do not repeat unchanged memory, process, simulator, status, or readback probes; tool activity, checkpoints, elapsed time, or a repeated blocker report are not acceptance progress. If acceptance evidence and authoritative state remain unchanged after that diagnostic, stop attempting that action, emit one compact wait report naming the owner and one resume condition, and do not request another continuation for the same attempt. Only new current acceptance evidence, changed authoritative state, or a materially different causal attempt permits another bounded attempt. This guidance does not pause the native Goal scheduler, upgrade goal.continuation@1, or create a parallel Goal state machine.';

// Observed in real multi-day Codex Goals: an empty ready queue ended in a
// three-turn blocked audit, one criterion's tooling fault or an unreadable model
// setting marked the whole Goal blocked, and every post-compaction turn re-answered
// the last retained user annotation instead of advancing work. Later audit of 18
// Goals (2026-10): the larger loss was the opposite, hundreds of turns that kept
// the Goal alive with receipts, readbacks and re-checks of outside state.
export const NATIVE_GOAL_EXECUTION_DISCIPLINE = 'Goal execution discipline: progress is a change to the product a user can run (source, assets, shipped data). Documents, evidence notes, receipts, readbacks, audits, governance commands and re-checking an unchanged outside state such as a login, device, account, signing or store page are not progress. An empty ready queue while the terminal outcome is unfinished is a planning step, not a wait: take the next unmet product requirement from the PRD or plan, record it in the project\'s own plan and build it. When every remaining requirement needs something only the user or an outside party can provide, mark the Goal blocked and list those items once in plain words; do not invent hardening, audits or readbacks to stay active. A blocker pauses only the requirement it affects while other product work remains. Diagnose and repair your own environment faults such as stale locks, leases, caches and simulators. Report a devrules or other governance defect found during a product Goal once; do not repair it inside the Goal. A host setting you cannot read or change, such as the model or reasoning effort, is advisory: continue and mention it once.';

export const GOAL_TURN_REPLAY_GUARD = 'This turn was started by the host Goal continuation, not by a new user message. Every earlier user message, including response annotations and corrections kept in compacted history, was already answered in an earlier turn. Do not answer, acknowledge, apologize for, or annotate it again, and emit no :codex-annotation directive; apply its corrections silently. Resume the next unfinished requirement from authoritative project state and report only what changed in this turn.';

const COMPACTION_REPLAY_NOTE = 'Context was compacted. User messages retained above were received before the compaction; one that the summary shows was already answered must not be answered, acknowledged or annotated again. Continue the unfinished work of the current turn.';

// SessionStart(compact) is the only hook that runs inside a host Goal turn.
export function codexGoalCompactionContext(trigger) {
  if (trigger?.kind === 'goal') return `${GOAL_TURN_REPLAY_GUARD} ${NATIVE_GOAL_EXECUTION_DISCIPLINE}`;
  return trigger?.kind === 'direct' ? '' : COMPACTION_REPLAY_NOTE;
}

// The host continuation prompt reports its own token accounting. An unbounded
// Goal is the only case with no host-enforced stop, so it alone gets a
// checkpoint. Observed failure: one Goal ran 43 days and 1.0e8 tokens with
// "Token budget: none" while the external deliverable stayed unchanged.
export const UNBOUNDED_GOAL_CHECKPOINT_TOKENS = 15_000_000;

export function codexNativeGoalBudget(prompt) {
  const raw = String(prompt || '');
  const used = raw.match(/Tokens used:\s*([0-9][0-9,_]*)/iu);
  const budget = raw.match(/Token budget:\s*([^\n<]+)/iu);
  if (!used || !budget) return null;
  const tokensUsed = Number(used[1].replace(/[,_]/gu, ''));
  const limit = budget[1].trim();
  return { tokensUsed, bounded: !/^(?:none|unbounded|null)$/iu.test(limit) };
}

const UNBOUNDED_GOAL_CHECKPOINT = 'Unbounded Goal checkpoint: this Goal has no token budget and has passed the checkpoint. In this turn do not start new tooling, audits, receipts, readbacks or self-built gates. Either (a) perform one action that closes a deliverable required by the external authority or the user (for example the reviewer answer or the requested recording), or (b) ask the user for the smallest manual step that closes it, with exact steps and its expected duration, or (c) report once what closed since the last checkpoint and what external input is missing, and ask the user to pause the Goal (`/goal pause`) or restate it with a budget. Blockers that only an internal checklist requires are risk notes, not reasons to continue.';

export function codexNativeGoalContext(prompt) {
  const intent = codexNativeGoalIntent(prompt);
  if (!['create', 'continuation'].includes(intent)) return '';
  const entry = intent === 'create'
    ? 'Direct goal-setting wording was detected, including “自行设立目标和验收标准”. Recheck the complete current user request: code references, quoted examples, negation and pending conditions grant no creation authority. Only if the user currently authorizes establishing a goal, inspect get_goal, reuse an aligned active Goal, or create_goal once after deriving a closed contract from current project facts. Do not require the word Codex or /goal again for a clear direct request. Do not replace an unfinished unrelated Goal. State the intake estimate; when the host accepts a token budget, set one near three times that estimate, and when it does not, tell the user the Goal is unbounded. An open-ended objective such as “until every risk is gone” must first be converted into named deliverables owed to the user or an external authority. Name product features or counts the user can run; keep governance, evidence and release paperwork out of the objective, and end it at a built, verified product plus a short list of human-only release steps rather than at “commercial-ready” or “perfect”.'
    : `Continue the current host-owned native Goal using its original authorized scope. ${GOAL_TURN_REPLAY_GUARD} ${NATIVE_GOAL_EXECUTION_DISCIPLINE}`;
  const budget = intent === 'continuation' ? codexNativeGoalBudget(prompt) : null;
  const checkpoint = budget && !budget.bounded && budget.tokensUsed >= UNBOUNDED_GOAL_CHECKPOINT_TOKENS
    ? ` ${UNBOUNDED_GOAL_CHECKPOINT}` : '';
  return `${entry}${checkpoint} Read workflows/long-horizon-goal-continuity.md. Keep Initiative terminal criteria, the active Phase, and the native execution contract distinct. A one-turn side question, example amount, or incidental scenario is transient unless the latest direct user request expressly changes an acceptance criterion; answer it once, then return to the initiative anchor without repeating it in later progress reports. At phase acceptance, reconcile current planning, dependencies, gates and evidence before ending the turn or completing the Goal. A finite cross-phase Goal stays active while authorized required work remains; a phase-scoped Goal may complete without completing the Initiative. Prepare the next disposition before closing a phase Goal; do not assume a post-completion callback. Use project-lifecycle phase-exit when the existing lifecycle target has the exact phase mapping; otherwise reconcile through the project-native owner. Revalidate after every direct user message and context change. This is context guidance, not native completion interception or an automatic scheduler. ${NATIVE_GOAL_NO_PROGRESS_BOUND}`;
}
