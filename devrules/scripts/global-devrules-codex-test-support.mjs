import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import { activeWorkflowSessionContext, initializeWorkflowSession, observeWorkflowSession, workflowSessionStatus } from '../hooks/workflow-session-core.mjs';
import { listSessions } from '../hooks/workflow-session-store.mjs';

const CODEX_EVENTS = {
  SessionStart: { matcher: 'startup|resume|compact', additionalContextLimit: 20_000 },
  UserPromptSubmit: { additionalContextLimit: 20_000 },
  PreToolUse: { matcher: 'Read|read_file|view|Write|Edit|apply_patch|Bash|Shell|exec_command|send_message_to_thread|create_thread', timeout: 10 },
  SubagentStart: { timeout: 10, additionalContextLimit: 2_000 },
  PostToolUse: { matcher: 'Write|Edit|apply_patch|read_thread|list_projects', timeout: 10 },
  Stop: { timeout: 30 },
  Interrupt: { timeout: 3 },
};
export async function verifyInstalledCodexEntry({ codexHome }) {
  const installedAgents = await fs.readFile(path.join(codexHome, 'AGENTS.md'), 'utf8');
  assert.match(installedAgents, /Keep this line\./);
  assert.match(installedAgents, /bounded read-only snapshot/, 'global Agent context must keep SessionStart read-only by default');
  assert.match(installedAgents, /explicit user or\s+device-local opt-in[\s\S]*ensure-agent --apply --json/, 'global Agent context may document the explicit repair command');
  assert.match(installedAgents, /Released-template automation has independent authority[\s\S]*template auto-update ensure-agent --apply --json/, 'template update scheduler must require an independent explicit opt-in');
  assert.match(installedAgents, /SessionStart never\s+installs or runs it/, 'SessionStart must not activate template updates');
  assert.doesNotMatch(installedAgents, /automatically run[\s\S]{0,120}ensure-agent --apply/, 'global Agent context must not authorize automatic SessionStart repair');
  assert.match(installedAgents, /devrules is the authoritative shared engineering context/);
  assert.match(
    installedAgents,
    /browser-execution-lane\.md[\s\S]*ChatGPT web[\s\S]*Chrome[\s\S]*Codex login[\s\S]*devspace-chatgpt-profiles\.json/,
    'installed global Codex guidance must select Chrome for all ChatGPT web work by the current Codex login pairing',
  );
  assert.match(installedAgents, /Other browser tasks[\s\S]*in-app-first[\s\S]*exact-profile[\s\S]*fallback/,
    'the ChatGPT exception must preserve the ordinary browser lane and exact-profile fallback');
  assert.match(installedAgents, /host declares full\/unrestricted\/dangerous\/danger-full-access[\s\S]*no-prompt mode[\s\S]*routine[\s\S]*permissions[\s\S]*as granted/,
    'global Agent context must treat unrestricted host mode as in-scope execution authorization');
  assert.match(installedAgents, /agent-access-mode-authorization\.md[\s\S]*does not[\s\S]*broaden task scope/,
    'global entry must preserve business-risk and scope boundaries');
  assert.match(installedAgents, /devrules location source/,
    'shared-template maintenance must resolve the mutable source clone');
  assert.match(installedAgents, /never edit or switch branches inside an\s+immutable `releases\/v<version>` runtime/,
    'the global entry must protect immutable installed releases from branch checkout');
  assert.match(installedAgents, /production-ready[\s\S]*product-development-lifecycle[\s\S]*multiple context windows[\s\S]*bounded feature/,
    'global guidance must preserve the long-product lifecycle trigger and bounded-task escape');
  assert.match(installedAgents, /terminal outcome[\s\S]*material breadth[\s\S]*long-horizon-goal-continuity[\s\S]*research[\s\S]*migration[\s\S]*creative[\s\S]*criterion-linked active phase/,
    'global guidance must route generic long-horizon work and preserve its initiative anchor');
  assert.match(installedAgents, /long\s+task alone\s+does\s+not authorize creating a native persistent Goal/,
    'generic long-horizon routing must not infer native Goal authority');
  assert.match(installedAgents, /explicitly invokes `\/goal <objective>`[\s\S]*official Codex Goal[\s\S]*long-horizon-goal-continuity[\s\S]*exact Codex session/,
    'explicit native Goal use must activate the exact-session devrules continuity overlay');
  assert.match(installedAgents, /自行设立目标和验收标准/,
    'direct delegated goal-setting wording must remain explicit native Goal authority');
  assert.match(installedAgents, /native Goal as the persistence\/scheduling carrier[\s\S]*devrules workflow session[\s\S]*never create a second Goal state machine/,
    'Codex Goal bridging must retain one native lifecycle and one devrules policy overlay');
  assert.match(installedAgents, /continuation and proof-gate enforcement remain degraded[\s\S]*capability evidence proves them/,
    'global guidance must not overclaim native Goal enforcement');
  assert.match(installedAgents, /direct user message invalidates pending automatic continuation[\s\S]*Never replay a prior final answer for a different prompt/,
    'global guidance must bind automatic continuation and the final answer to the newest direct user turn');
  assert.match(installedAgents, /host\/model\/reasoning-effort change[\s\S]*continuity discontinuity[\s\S]*source when exposed[\s\S]*otherwise `unknown`/,
    'global guidance must surface model and execution-generation changes without inventing their source');
  assert.match(installedAgents, /native Goal without explicit user-creation provenance[\s\S]*legacy\/inferred[\s\S]*stop its automatic work/,
    'global guidance must not grandfather inferred native Goals into user authority');
  assert.match(installedAgents, /starting revision and dirty-path snapshot[\s\S]*task-owned change surface[\s\S]*Preserve pre-existing user and other-task bytes/,
    'global guidance must preserve a recoverable mutation ledger across long work');
  assert.match(
    installedAgents,
    /valid `<codex_delegation>`[\s\S]*codex_app__list_projects[\s\S]*codex_app__create_thread[\s\S]*clientThreadId[\s\S]*codex_app__navigate_to_codex_page/,
    'global Codex guidance must specify the create-ready-enter host sequence',
  );
  assert.match(
    installedAgents,
    /continue the next phase in the source task[\s\S]*retry an\s+ambiguous creation[\s\S]*copy-paste/,
    'global Codex guidance must fail closed without source-task continuation or manual copy-paste',
  );
  assert.match(
    installedAgents,
    /at most one authorized envelope per session[\s\S]*unchanged source\/input is a duplicate[\s\S]*changed source\/input is a conflict[\s\S]*missing session identity or transition state is blocked/,
    'global Codex guidance must make delegation replay and conflict handling fail closed',
  );
  assert.match(installedAgents, /commit and push shared-template feature or compatible fix work[\s\S]*only that task's owned commit[\s\S]*excluded parallel[\s\S]*checkpoint[\s\S]*final[\s\S]*accumulated[\s\S]*release audit/,
    'parallel commit/push must checkpoint the owned task and reserve accumulated release for the final converging task');
  assert.match(installedAgents, /devices periodically poll the authoritative remote[\s\S]*release tags/,
    'other devices must converge through scheduled cloud release polling');
  assert.match(installedAgents, /activation installs every applicable default-enabled skill[\s\S]*global-skills\/manifest\.json[\s\S]*enabledSince/,
    'released-template activation must provision every manifest-declared default skill by version');
  assert.match(installedAgents, /Rules\/workflows activate through the routing[\s\S]*global hook adapters refresh with the runtime/,
    'released routing and hook assets must not require a second manual enable step');
  assert.match(installedAgents, /request to `收尾` authorizes the[\s\S]*one independently reversible commit per feature[\s\S]*excluded paths or hunks[\s\S]*completed checkpoint[\s\S]*final task[\s\S]*annotated tag[\s\S]*convergence of this device and registered[\s\S]*projects/,
    'the finalization shorthand must close each parallel task and reserve cumulative release closure for the final converging task');
  assert.doesNotMatch(installedAgents, /Treat roughly 50-line functions/, 'global entry adapters must not copy devrules rule bodies');
  const installedCodexHooks = JSON.parse(await fs.readFile(path.join(codexHome, 'hooks.json'), 'utf8'));
  for (const [event, meta] of Object.entries(CODEX_EVENTS)) {
    const groups = (installedCodexHooks.hooks[event] || []).filter((group) => (
      (group.hooks || []).some(({ command }) => String(command || '').includes('devrules-global-code-health-hook.mjs'))
    ));
    assert.equal(groups.length, 1, `Codex ${event} must contain exactly one devrules hook group`);
    assert.equal(groups[0].matcher, meta.matcher, `Codex ${event} matcher must match the runtime contract`);
    assert.equal(groups[0].hooks[0].timeout, meta.timeout, `Codex ${event} timeout must match the runtime contract`);
    assert.equal(
      groups[0].hooks[0].additionalContextLimit,
      meta.additionalContextLimit,
      `Codex ${event} additional-context budget must match the runtime contract`,
    );
  }
  const installedCodexStopHooks = (installedCodexHooks.hooks.Stop || []).flatMap(({ hooks }) => hooks || [])
    .filter(({ command }) => String(command || '').includes('devrules-global-code-health-hook.mjs'));
  assert.equal(
    installedCodexStopHooks.length,
    1,
    'Codex Stop must contain exactly one devrules completion gate hook',
  );
  assert.equal(installedCodexStopHooks[0].timeout, 30, 'Codex Stop gate must use a bounded timeout');
  assert.match(installedAgents, /devrules session snapshot --repo \. --json[\s\S]*manual global project portfolio owns maintenance scope/,
    'global guidance must route the bounded SessionStart snapshot through the manual project authority');
  assert.doesNotMatch(installedAgents, /At SessionStart run `devrules skills consistency --json`/,
    'global guidance must not expand the bounded SessionStart snapshot into repeated standalone checks');
  assert.match(installedAgents, /do not replace it with the disk-walking `devrules idle status`/,
    'global guidance must distinguish scheduler health from the expensive idle resource walk');
  assert.match(installedAgents, /activity\s+observation and repository discovery are[\s\S]*disabled by default/,
    'global guidance must keep legacy automatic project observation opt-in');
  assert.match(installedAgents, /devrules projects claim[\s\S]*never guess\s+an\s+ambiguous claim/,
    'global guidance must claim exact repositories without guessing project identity');
  assert.match(installedAgents,
    /pending-decision[\s\S]*operator-proxy\/DRO[\s\S]*Never ask,[\s\S]*originating business task/,
    'cross-cutting project governance must route to the dedicated queue instead of inline confirmation');
  assert.match(installedAgents, /cross-device development[\s\S]*append-only global migration history/,
    'global guidance must close captured device transfers into durable history');
}

export async function verifyInstalledCodexRuntime({ tempRoot, codexHome, environment, TEMPLATE_ROOT }) {
  const codexHookPath = path.join(codexHome, 'hooks', 'devrules-global-code-health-hook.mjs');
  const childTranscript = path.join(tempRoot, 'child-session.jsonl');
  await fs.writeFile(childTranscript, `${JSON.stringify({ type: 'session_meta', payload: {
    id: 'child-session', source: { subagent: { thread_spawn: { parent_thread_id: 'actual-parent' } } },
  } })}\n`);
  const messageTool = 'mcp__codex_app__send_message_to_thread';
  assert.ok(new RegExp(CODEX_EVENTS.PreToolUse.matcher).test(messageTool));
  assert.ok(new RegExp(CODEX_EVENTS.PreToolUse.matcher).test('mcp__codex_app__create_thread'));
  assert.ok(new RegExp(CODEX_EVENTS.PostToolUse.matcher).test('mcp__codex_app__read_thread'));
  assert.ok(new RegExp(CODEX_EVENTS.PostToolUse.matcher).test('mcp__codex_app__list_projects'));
  const childMessageGate = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: tempRoot,
      session_id: 'child-session', transcript_path: childTranscript, tool_name: messageTool,
      tool_input: { threadId: 'unrelated-task', prompt: 'synthetic report' } }),
    encoding: 'utf8', env: environment, windowsHide: true, timeout: 10_000,
  }));
  assert.equal(childMessageGate.decision, 'block', 'installed hook must block child app messaging before delivery');
  for (const toolName of ['Read', 'read_file', 'view']) {
    assert.ok(new RegExp(CODEX_EVENTS.PreToolUse.matcher).test(toolName));
    const readGate = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: tempRoot,
        tool_name: toolName, tool_input: { path: path.join(tempRoot, '.env.local') } }),
      encoding: 'utf8', env: environment, windowsHide: true, timeout: 10_000,
    }));
    assert.equal(readGate.decision, 'block', `${toolName} must preserve the sensitive-file gate`);
  }
  const installedGateRegistry = path.join(codexHome, 'hooks', 'gate-registry.json');
  const originalGateRegistry = await fs.readFile(installedGateRegistry);
  try {
    await fs.writeFile(installedGateRegistry, '{invalid registry fixture');
    const unavailableGate = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: tempRoot,
        tool_name: 'exec_command', tool_input: { cmd: 'pwd' } }),
      encoding: 'utf8', env: environment, windowsHide: true, timeout: 10_000,
    }));
    assert.notEqual(unavailableGate.decision, 'block', 'an unreadable registry preserves ordinary diagnosis');
    const protectedGate = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
      input: JSON.stringify({ hook_event_name: 'PreToolUse', cwd: tempRoot,
        tool_name: 'exec_command', tool_input: { cmd: 'rm -rf /' } }),
      encoding: 'utf8', env: environment, windowsHide: true, timeout: 10_000,
    }));
    assert.equal(protectedGate.decision, 'block', 'an unreadable registry does not permit a protected action');
  } finally {
    await fs.writeFile(installedGateRegistry, originalGateRegistry);
  }
  const autoRepo = path.join(tempRoot, 'auto-session-repo');
  await fs.mkdir(path.join(autoRepo, '.git'), { recursive: true });
  await fs.symlink(TEMPLATE_ROOT, path.join(autoRepo, 'devrules'), process.platform === 'win32' ? 'junction' : 'dir');
  const sessionStartOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'SessionStart', cwd: autoRepo, session_id: 'ordinary-business-session',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.doesNotMatch(sessionStartOutput.hookSpecificOutput.additionalContext,
    /请询问用户|请先完成设备注册|devrules projects (?:add|claim|device-bind)/i,
    'SessionStart must not inject portfolio confirmation requests into an ordinary task');
  const autonomyRepo = path.join(tempRoot, 'autonomy-context-repo');
  await fs.mkdir(path.join(autonomyRepo, '.git'), { recursive: true });
  await fs.symlink(TEMPLATE_ROOT, path.join(autonomyRepo, 'devrules'), process.platform === 'win32' ? 'junction' : 'dir');
  const boundedImplementation = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'bounded-implementation', prompt: '修复登录错误，但不要提交审核' }),
    encoding: 'utf8', env: environment,
  }));
  assert.match(boundedImplementation.hookSpecificOutput.additionalContext,
    /Keep working while a safe in-scope action remains/,
    'Codex executable work receives compact outcome guidance without creating another scheduler');
  const advisoryClassification = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'advisory-classification', prompt: '请直接优化并验证路由' }),
    encoding: 'utf8', env: environment,
  }));
  assert.match(advisoryClassification.hookSpecificOutput.additionalContext,
    /candidate implementation intent; confirm the raw request before editing/,
    'lexical classification cannot grant permission to edit');
  assert.match(advisoryClassification.hookSpecificOutput.additionalContext,
    /preserve read-only and deferred subtasks/,
    'classification cannot replace the requested analysis with a shallow answer');
  const unknownIntent = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'unknown-intent', prompt: '就按上面讨论的方案落地' }),
    encoding: 'utf8', env: environment,
  }) || '{}');
  assert.equal(unknownIntent.hookSpecificOutput, undefined,
    'an unclassified prompt adds no formal fallback context');
  const readOnlyImplementation = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'bounded-read-only', prompt: '只分析登录错误，不要修改代码' }),
    encoding: 'utf8', env: environment,
  }) || '{}');
  assert.doesNotMatch(readOnlyImplementation.hookSpecificOutput?.additionalContext || '',
    /If you could proceed after a generic continue reply/,
    'read-only work must not acquire an implementation continuation instruction');
  const nativeGoalImplementation = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'native-goal-implementation', prompt: '/goal 修复这个小错误' }),
    encoding: 'utf8', env: environment,
  }));
  assert.doesNotMatch(nativeGoalImplementation.hookSpecificOutput?.additionalContext || '',
    /If you could proceed after a generic continue reply/,
    'native Goal requests retain their existing continuation owner');
  const delegatedGoal = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
      session_id: 'delegated-native-goal', prompt: '请自行设立目标和验收标准。' }),
    encoding: 'utf8', env: environment,
  }));
  assert.match(delegatedGoal.hookSpecificOutput?.additionalContext || '', /get_goal.*create_goal/,
    'installed Codex hook must preserve direct goal-setting authority');
  assert.match(delegatedGoal.hookSpecificOutput?.additionalContext || '', /phase acceptance.*reconcile/i);
  const nonGoalRequests = [
    '修复自动设置目标和验收标准的逻辑。',
    'Please implement the create goal API endpoint.',
    "'请自行设立目标和验收标准' 这句话触发错了，请修复。",
    '请自行设立目标和验收标准，等我确认后再创建。',
    'Please set a goal and acceptance criteria if I approve the plan.',
    '请设置 goal，但暂时不要创建。',
  ];
  for (const [index, prompt] of nonGoalRequests.entries()) {
    const raw = execFileSync(process.execPath, [codexHookPath], {
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: autonomyRepo,
        session_id: `non-goal-request-${index}`, prompt }),
      encoding: 'utf8', env: environment,
    });
    const output = raw.trim() ? JSON.parse(raw) : {};
    assert.doesNotMatch(output.hookSpecificOutput?.additionalContext || '',
      /Direct goal-setting wording was detected|The direct user request explicitly asks to establish a goal/,
      `installed hook must not inject a Goal creation request for: ${prompt}`);
  }
  execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'selftest-session', turn_id: 'selftest-turn',
      prompt: '修改共享 devrules 模板并完成发版',
    })}\n`,
    encoding: 'utf8', env: environment,
  });
  assert.equal(
    (await listSessions({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') })).length,
    0,
    'matched Codex prompts must not create bookkeeping sessions',
  );
  execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ hook_event_name: 'PostToolUse', cwd: autoRepo,
      session_id: 'selftest-session', tool_name: 'Edit',
      tool_input: { file_path: path.join(autoRepo, 'src', 'view.tsx') } })}\n`,
    encoding: 'utf8', env: environment,
  });
  assert.equal((await listSessions({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') })).length, 0,
    'path routing must not create or extend bookkeeping sessions');
  const delegationOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'selftest-session', turn_id: 'delegated-turn',
      prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>用户已明确授权创建新的宏观阶段任务并开始实现 PLAN-013A。</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const delegationContext = delegationOutput.hookSpecificOutput.additionalContext;
  assert.match(delegationContext, /create one fresh task and enter it/);
  assert.match(delegationContext, /list_projects[\s\S]*create_thread[\s\S]*clientThreadId[\s\S]*real `threadId`[\s\S]*codex_app__navigate_to_codex_page/);
  assert.match(delegationContext, /SANITIZED INITIAL PROMPT/);
  assert.match(delegationContext, /PLAN-013A|宏观阶段任务/);
  assert.doesNotMatch(delegationContext, /<\/?codex_delegation|<\/?source_thread_id|<\/?input>/i, 'installed hook must not forward the delegation wrapper');
  const delegationSession = await activeWorkflowSessionContext({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') });
  assert.equal(delegationSession.status, 'none', 'delegation uses its own authorization receipt, not a workflow session');
  const duplicateDelegationOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'selftest-session', turn_id: 'delegated-duplicate-turn',
      prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>用户已明确授权创建新的宏观阶段任务并开始实现 PLAN-013A。</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const duplicateDelegationContext = duplicateDelegationOutput.hookSpecificOutput.additionalContext;
  assert.match(duplicateDelegationContext, /same source\/input receipt/);
  assert.match(duplicateDelegationContext, /Do not create or enter a task/);
  assert.doesNotMatch(duplicateDelegationContext, /Machine transition receipt|SANITIZED INITIAL PROMPT/);
  assert.equal(
    (await activeWorkflowSessionContext({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') })).context,
    delegationSession.context,
    'a replayed delegation must not replace or extend the active workflow session',
  );
  const conflictDelegationOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'selftest-session', turn_id: 'delegated-conflict-turn',
      prompt: '<codex_delegation><source_thread_id>another-source-task</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation for PLAN-099.</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const conflictDelegationContext = conflictDelegationOutput.hookSpecificOutput.additionalContext;
  assert.match(conflictDelegationContext, /different source or input/);
  assert.doesNotMatch(conflictDelegationContext, /Machine transition receipt|SANITIZED INITIAL PROMPT/);
  assert.equal(
    (await activeWorkflowSessionContext({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') })).context,
    delegationSession.context,
    'a conflicting delegation must not replace the first transition plan',
  );
  const missingSessionOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, turn_id: 'turn-only-delegated',
      prompt: '<codex_delegation><source_thread_id>turn-only-source</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation.</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const missingSessionContext = missingSessionOutput.hookSpecificOutput.additionalContext;
  assert.match(missingSessionContext, /valid session identity/);
  assert.doesNotMatch(missingSessionContext, /Machine transition receipt|SANITIZED INITIAL PROMPT/);
  const richRepo = path.join(tempRoot, 'rich-session-repo');
  await fs.mkdir(path.join(richRepo, '.git'), { recursive: true });
  await fs.symlink(TEMPLATE_ROOT, path.join(richRepo, 'devrules'), process.platform === 'win32' ? 'junction' : 'dir');
  const richDelegationOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: richRepo, session_id: 'rich-delegated-session', turn_id: 'rich-delegated-turn',
      prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation for the entire product across multiple modules over multiple weeks.</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.match(richDelegationOutput.hookSpecificOutput.additionalContext, /Continuity classification: long-horizon/);
  const richDelegationSession = await activeWorkflowSessionContext({ repo: richRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') });
  assert.equal(richDelegationSession.status, 'none');
  assert.doesNotMatch(richDelegationSession.context, /long-horizon-goal-continuity|product-development-lifecycle/);
  const invalidDelegationOutput = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'invalid-delegated-session', turn_id: 'invalid-delegated-turn',
      prompt: '<codex_delegation><source_thread_id>bad id</source_thread_id><input>The user explicitly authorized creating a new task and starting implementation.</input></codex_delegation>',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const invalidDelegationContext = invalidDelegationOutput.hookSpecificOutput.additionalContext;
  assert.match(invalidDelegationContext, /envelope is invalid/);
  assert.doesNotMatch(invalidDelegationContext, /Machine transition receipt|codex_app__create_thread/);
  execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'UserPromptSubmit', cwd: autoRepo, session_id: 'selftest-session', turn_id: 'selftest-turn-2',
      prompt: '开发一个新的 SaaS 网站和前端页面',
    })}\n`,
    encoding: 'utf8', env: environment,
  });
  assert.equal(
    (await listSessions({ repo: autoRepo, dataRoot: path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions') })).length,
    0,
    'later prompts must not accumulate workflow records',
  );

  const stopRepo = path.join(tempRoot, 'stop-gate-repo');
  const stopDataRoot = path.join(tempRoot, '.local', 'share', 'devrules', 'workflow-sessions');
  await fs.mkdir(path.join(stopRepo, '.git'), { recursive: true });
  const stopPlan = buildWorkflowActivationPlan([{
    id: 'stop-fixture', domain: 'core-engineering', target: 'workflows/code-change.md',
    requiredReads: [], conditionalRoutes: [], skipPolicy: { allowedReasons: [] },
    governance: {
      enforcement: 'gate', governs: 'release', sideEffects: 'external',
      completionGateMode: 'enforced', completionEvidence: 'machine-observable',
    },
    activationContract: { schemaVersion: 1, requiredEvidence: [{
      id: 'user-authority',
      description: 'Exact current-task authority for the protected external boundary.',
      requiredAt: 'before_completion',
      proofKinds: ['host-event'],
    }] },
  }], {
    routingReceipt: { assessment: { status: 'direct', reason: 'fixture', advisory: true } },
    hostProfile: workflowHostProfile('codex'),
  });
  const stopSession = await initializeWorkflowSession(stopPlan, {
    repo: stopRepo, dataRoot: stopDataRoot, sessionRef: 'codex-stop-selftest', apply: true,
  });
  execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ hook_event_name: 'PostToolUse', cwd: stopRepo,
      session_id: 'stop-selftest', tool_name: 'Edit',
      tool_input: { file_path: path.join(stopRepo, 'src', 'view.tsx') } })}\n`,
    encoding: 'utf8', env: environment,
  });
  assert.deepEqual((await workflowSessionStatus({ repo: stopRepo, dataRoot: stopDataRoot, sessionId: stopSession.session.sessionId })).session,
    stopSession.session, 'path hooks must preserve explicitly owned records without adding obligations');
  const sameTaskContext = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ hook_event_name: 'SessionStart', cwd: stopRepo, session_id: 'stop-selftest' })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.doesNotMatch(sameTaskContext.hookSpecificOutput.additionalContext, /devrules-workflow-session|record-command=/,
    'even exact legacy records must not inject bookkeeping into hook context');
  const staleContinuity = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'SessionStart', cwd: stopRepo, session_id: 'different-business-session',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.doesNotMatch(staleContinuity.hookSpecificOutput.additionalContext, /devrules-workflow-session/,
    'a foreign workflow session must not be injected into the current task');
  const unboundContinuity = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ hook_event_name: 'SessionStart', cwd: stopRepo })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.doesNotMatch(unboundContinuity.hookSpecificOutput.additionalContext, /devrules-workflow-session/,
    'a SessionStart event without exact task/session identity must not scan and inject stale sessions');
  await fs.mkdir(path.join(stopRepo, '.github', 'workflows'), { recursive: true });
  await fs.writeFile(path.join(stopRepo, '.github', 'workflows', 'existing.yml'), 'name: Existing user CI\n');
  const unboundStop = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ hook_event_name: 'Stop', cwd: stopRepo })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.equal(unboundStop.continue, true,
    'a Stop event without exact task/session identity must not scan and block on stale sessions');
  const foreignStop = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'Stop', cwd: stopRepo, session_id: 'different-business-session',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.equal(foreignStop.continue, true,
    'cross-task obligations must not trigger the current Stop gate');
  const runStop = (extra = {}) => JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'Stop', cwd: stopRepo, session_id: 'stop-selftest', ...extra,
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  const firstStop = runStop();
  assert.equal(firstStop.decision, undefined,
    'ending a reply is not the protected high-risk action and needs no record gate');
  assert.equal(firstStop.continue, true);
  assert.equal(runStop().continue, true, 'the same missing set must not continue the Codex turn twice');
  assert.equal(runStop({ stop_hook_active: true }).continue, true, 'the loop guard must allow the continuation attempt to settle');
  for (const obligation of stopPlan.obligations) {
    await observeWorkflowSession({
      obligationId: obligation.obligationId,
      status: 'satisfied',
      proofKind: obligation.id === 'verified' ? 'test-receipt' : obligation.proofKinds[0],
      reference: `receipt:${obligation.routeId}.${obligation.id}`,
    }, { repo: stopRepo, dataRoot: stopDataRoot, sessionId: stopSession.session.sessionId, apply: true });
  }
  assert.equal(runStop().continue, true, 'satisfied workflow evidence must allow Codex to end');
  assert.equal((await activeWorkflowSessionContext({ repo: stopRepo, dataRoot: stopDataRoot, sessionId: stopSession.session.sessionId })).status, 'active',
    'a final reply must not certify or close the explicit workflow session');

  const advisoryRepo = path.join(tempRoot, 'advisory-stop-repo');
  await fs.mkdir(path.join(advisoryRepo, '.git'), { recursive: true });
  const advisoryPlan = buildWorkflowActivationPlan([{
    id: 'advisory-fixture', domain: 'core-engineering', target: 'workflows/code-change.md',
    requiredReads: [], conditionalRoutes: [], skipPolicy: { allowedReasons: [] },
    activationContract: { schemaVersion: 1, requiredEvidence: [{ id: 'verified', requiredAt: 'before_completion' }] },
  }], {
    routingReceipt: { assessment: { status: 'direct', reason: 'fixture', advisory: true } },
    hostProfile: workflowHostProfile('codex'),
  });
  await initializeWorkflowSession(advisoryPlan, {
    repo: advisoryRepo, dataRoot: stopDataRoot, sessionRef: 'codex-advisory-selftest', apply: true,
  });
  const advisoryStop = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      hook_event_name: 'Stop', cwd: advisoryRepo, session_id: 'advisory-selftest',
    })}\n`,
    encoding: 'utf8', env: environment,
  }));
  assert.equal(advisoryStop.continue, true, 'ordinary advisory obligations must not interrupt Codex completion');
  assert.equal((await activeWorkflowSessionContext({ repo: advisoryRepo, dataRoot: stopDataRoot, sessionRef: 'codex-advisory-selftest' })).status, 'active',
    'an ordinary Stop is independent of explicit workflow record closure');
}
