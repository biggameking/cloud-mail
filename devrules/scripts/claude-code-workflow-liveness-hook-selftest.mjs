#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CLAUDE_CODE_HOOK_FILES,
  CLAUDE_ROUTING_EVENTS,
  claudeManagedBindings,
  exactClaudeCodeHook,
  projectClaudeCodeHookSettings,
} from './devrules-lib/global-claude-code-hooks.mjs';
import { ADVISORY_CONTINUATION_MESSAGE, ADVISORY_TURN_CONTEXT } from '../hooks/workflow-liveness-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hook = path.join(root, 'hooks', 'claude-code-global-routing-hook.mjs');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-claude-code-liveness-'));
const home = path.join(temp, 'home');
await fs.mkdir(home, { recursive: true });
const childEnvironment = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: path.join(home, '.config'),
  XDG_STATE_HOME: path.join(home, '.local', 'state'),
  DEVRULES_TEMPLATE_ROOT: root,
};

function run(payload) {
  return JSON.parse(execFileSync(process.execPath, [hook], {
    input: JSON.stringify({ cwd: root, ...payload }),
    encoding: 'utf8',
    env: childEnvironment,
    timeout: 10_000,
  }));
}

function additionalContext(result) {
  return String(result.hookSpecificOutput?.additionalContext || '');
}

assert.deepEqual(CLAUDE_ROUTING_EVENTS.Stop, { timeout: 10 });
const routingHook = path.join(home, '.claude', 'hooks', CLAUDE_CODE_HOOK_FILES.routing);
const safeguardHook = path.join(home, '.claude', 'hooks', CLAUDE_CODE_HOOK_FILES.safeguard);
const customStop = {
  matcher: 'custom-stop',
  hooks: [{ type: 'command', command: 'custom-stop-hook', timeout: 5 }],
};
const projected = projectClaudeCodeHookSettings({ hooks: { Stop: [customStop] } }, {
  routingHook,
  safeguardHook,
});
assert.ok(projected.hooks.Stop.some((entry) => entry.matcher === 'custom-stop'));
assert.equal(claudeManagedBindings(
  projected.hooks.Stop,
  routingHook,
  CLAUDE_CODE_HOOK_FILES.routing,
).length, 1);
assert.equal(exactClaudeCodeHook(
  projected,
  'Stop',
  CLAUDE_ROUTING_EVENTS.Stop,
  routingHook,
  CLAUDE_CODE_HOOK_FILES.routing,
), true);
const projectedAgain = projectClaudeCodeHookSettings(projected, { routingHook, safeguardHook });
assert.equal(claudeManagedBindings(
  projectedAgain.hooks.Stop,
  routingHook,
  CLAUDE_CODE_HOOK_FILES.routing,
).length, 1);
assert.equal(projectedAgain.hooks.Stop.filter((entry) => entry.matcher === 'custom-stop').length, 1);

const ordinary = run({
  hook_event_name: 'UserPromptSubmit',
  session_id: 'claude-ordinary-session',
  prompt: 'Review only; do not modify or implement anything.',
});
assert.doesNotMatch(additionalContext(ordinary), /executable result/);

// Executable work receives one factual sentence pair and no receipt protocol.
const prompt = 'Implement all remaining changes and keep working until everything is fully complete.';
const started = run({
  hook_event_name: 'UserPromptSubmit',
  session_id: 'claude-sensitive-session',
  prompt,
});
assert.equal(started.hookSpecificOutput?.hookEventName, 'UserPromptSubmit');
assert.ok(additionalContext(started).includes(ADVISORY_TURN_CONTEXT));
assert.doesNotMatch(additionalContext(started), /<devrules-|remaining-ids=|HTML comment/);

// A final answer that does not say the work is open is released silently.
const released = run({
  hook_event_name: 'Stop',
  session_id: 'claude-sensitive-session',
  last_assistant_message: 'Implemented the change and verified it with the focused suite.',
});
assert.deepEqual(released, {});

// Asking the user one genuine decision after finishing unaffected work is not
// pressured to continue (audit G04: a pricing question drew repeated nudges).
for (const [index, question] of [
  'I finished the unaffected changes. Should the plan cost $9 or $19 per month?',
  '其余改动已经完成。定价用 9 元还是 19 元，请你决定？',
].entries()) {
  const askSession = `claude-ask-once-session-${index}`;
  run({ hook_event_name: 'UserPromptSubmit', session_id: askSession, prompt });
  assert.deepEqual(run({ hook_event_name: 'Stop', session_id: askSession, last_assistant_message: question }), {});
}

// An answer that admits unfinished work gets a plain nudge, bounded by the fuse.
const unfinishedSession = 'claude-unfinished-session';
run({ hook_event_name: 'UserPromptSubmit', session_id: unfinishedSession, prompt });
const notification = run({
  hook_event_name: 'UserPromptSubmit',
  session_id: unfinishedSession,
  prompt: '<task-notification>\n<status>failed</status>\n</task-notification>',
});
assert.deepEqual(notification, {}, 'host notifications neither route nor preempt the workflow');
const first = run({
  hook_event_name: 'Stop',
  session_id: unfinishedSession,
  last_assistant_message: 'The migration is not yet complete; the adapter still needs to be updated.',
});
assert.deepEqual(first, {}, 'ordinary reply text does not schedule another turn');
const second = run({
  hook_event_name: 'Stop',
  session_id: unfinishedSession,
  stop_hook_active: true,
  last_assistant_message: '还没有完成，仍需继续修复适配器。',
});
assert.deepEqual(second, {});
const fused = run({
  hook_event_name: 'Stop',
  session_id: unfinishedSession,
  stop_hook_active: true,
  last_assistant_message: 'The adapter is still not fixed.',
});
assert.deepEqual(fused, {});

// A later user message that is not executable supersedes the workflow.
const preemptSession = 'claude-preempt-session';
run({
  hook_event_name: 'UserPromptSubmit',
  session_id: preemptSession,
  prompt: 'Refactor all remaining modules and continue until verification is complete.',
});
run({
  hook_event_name: 'UserPromptSubmit',
  session_id: preemptSession,
  prompt: 'Only analyze the current state; do not change or implement anything.',
});
const preempted = run({
  hook_event_name: 'Stop',
  session_id: preemptSession,
  last_assistant_message: 'The refactor is not yet complete.',
});
assert.deepEqual(preempted, {});

// A bare continue request resumes an unfinished contract instead of replacing
// it, and points a new session at recorded project progress.
const resumeSession = 'claude-resume-session';
run({
  hook_event_name: 'UserPromptSubmit',
  session_id: resumeSession,
  prompt: 'Refactor all remaining modules and continue until verification is complete.',
});
const resumed = run({ hook_event_name: 'UserPromptSubmit', session_id: resumeSession, prompt: '继续' });
assert.match(additionalContext(resumed), /devrules lifecycle overview --repo /);
const afterResume = run({
  hook_event_name: 'Stop',
  session_id: resumeSession,
  last_assistant_message: 'The refactor is not yet complete.',
});
assert.deepEqual(afterResume, {}, 'explicit resume permits work but does not enable Stop enforcement');
const freshResume = run({ hook_event_name: 'UserPromptSubmit', session_id: 'claude-fresh-resume-session', prompt: 'continue' });
assert.match(additionalContext(freshResume), /Active Snapshot/);

// A write that matches no file route emits nothing.
const quietEdit = run({
  hook_event_name: 'PostToolUse',
  session_id: 'claude-edit-session',
  tool_name: 'Write',
  tool_input: { file_path: path.join(root, 'tmp-unrouted-note.txt') },
});
assert.deepEqual(quietEdit, {});

// A write outside the repository (a temp script) picks up no repository
// route, while the same kind of file inside the repository still routes.
const pythonEdit = (sessionId, filePath) => run({
  hook_event_name: 'PostToolUse', session_id: sessionId, tool_name: 'Write', tool_input: { file_path: filePath },
});
assert.match(additionalContext(pythonEdit('claude-inside-py-session', path.join(root, 'scripts', 'scratch-task.py'))),
  /code-health-change/);
assert.deepEqual(pythonEdit('claude-outside-py-session', path.join(temp, 'scratch-task.py')), {});

// A matched file route is surfaced once per session, not after every edit.
const routedEdit = (sessionId) => run({
  hook_event_name: 'PostToolUse',
  session_id: sessionId,
  tool_name: 'Edit',
  tool_input: { file_path: path.join(root, 'hooks', 'claude-code-global-routing-hook.mjs') },
});
assert.match(additionalContext(routedEdit('claude-route-session')), /devrules file routes matched/);
assert.deepEqual(routedEdit('claude-route-session'), {});
assert.match(additionalContext(routedEdit('claude-other-session')), /devrules file routes matched/);

const stateRoot = path.join(home, '.local', 'share', 'devrules', 'workflow-liveness-v2');
const stateFiles = [];
async function collect(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(target);
    else stateFiles.push(await fs.readFile(target, 'utf8'));
  }
}
await collect(stateRoot);
const persisted = stateFiles.join('\n');
for (const sensitive of [
  prompt,
  'claude-sensitive-session',
  unfinishedSession,
  preemptSession,
]) {
  assert.equal(persisted.includes(sensitive), false, `private state leaked ${sensitive}`);
}

const source = await fs.readFile(hook, 'utf8');
for (const event of ['SessionStart', 'UserPromptSubmit', 'PostToolUse', 'Stop']) {
  assert.match(source, new RegExp(`event === '${event}'`));
}
assert.match(source, /last_assistant_message/);
assert.match(source, /hookSpecificOutput/);
assert.match(source, /additionalContext/);
assert.match(source, /beginWorkflowLivenessTurn/);
assert.match(source, /classifyWorkflowLivenessSignal/);
assert.doesNotMatch(source, /process\.exit\(1\)/);
assert.doesNotMatch(source, /decision:\s*['"]block['"]/);

// Directive ledger on Claude Code: recorded at the prompt, settled at Stop,
// listed as handled after compaction, closed by a hidden receipt.
run({ hook_event_name: 'UserPromptSubmit', session_id: 'ledger-session', prompt: '这种卡住的情况你应该自动处理，并把规则补上' });
run({ hook_event_name: 'Stop', session_id: 'ledger-session', last_assistant_message: '已自动恢复，规则补丁还在验证。' });
const compacted = additionalContext(run({ hook_event_name: 'SessionStart', session_id: 'ledger-session', source: 'compact' }));
assert.match(compacted, /Context was compacted\. User message ledger[\s\S]*instruction\): already answered/);
assert.doesNotMatch(compacted, /devrules-directive-closed|<!--/, 'the ledger asks the Agent for no visible marker');
run({ hook_event_name: 'UserPromptSubmit', session_id: 'ledger-session', prompt: '这个问题现在解决了吗？' });
run({ hook_event_name: 'Stop', session_id: 'ledger-session', last_assistant_message: '已解决，规则补丁验证通过。' });
assert.match(additionalContext(run({ hook_event_name: 'SessionStart', session_id: 'ledger-session', source: 'compact' })), /question\): handled and closed/, 'a question closes with its answer');
assert.doesNotMatch(additionalContext(run({ hook_event_name: 'SessionStart', session_id: 'ledger-session', source: 'startup' })), /User message ledger/);

await fs.rm(temp, { recursive: true, force: true });
console.log('claude-code-workflow-liveness-hook-selftest: PASS');
