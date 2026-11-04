#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  formatCodexCrossTaskAdvisory,
  formatCodexTaskCreation,
} from '../hooks/codex-thread-message-guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hook = path.join(root, 'hooks/codex-global-code-health-hook.mjs');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-thread-return-'));
const stateRoot = path.join(temporary, 'communication-state');
const transcript = path.join(temporary, 'session.jsonl');
const messageTool = 'mcp__codex_app__send_message_to_thread';
const createTool = 'mcp__codex_app__create_thread';
const environment = {
  ...process.env,
  HOME: temporary,
  DEVRULES_CODEX_COMMUNICATION_STATE_ROOT: stateRoot,
};
let cases = 0;

function invoke(overrides = {}) {
  const output = execFileSync(process.execPath, [hook], {
    input: JSON.stringify({
      hook_event_name: 'PreToolUse', cwd: temporary,
      session_id: 'child-task', transcript_path: transcript,
      tool_name: messageTool,
      tool_input: { threadId: 'unrelated-task', prompt: 'PRIVATE_REPORT_SENTINEL' },
      ...overrides,
    }),
    encoding: 'utf8', env: environment, windowsHide: true, timeout: 10_000,
  }).trim();
  return output ? JSON.parse(output) : {};
}

function metadata(value, suffix = '') {
  fs.writeFileSync(transcript, `${JSON.stringify({ type: 'session_meta', payload: value })}\n${suffix}`);
}

function blocked(result, reason) {
  assert.equal(result.decision, 'block', reason);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_REPORT_SENTINEL|unrelated-task|target-task|session\.jsonl/);
  cases += 1;
}

function necessity(category = 'blocking-information') {
  return {
    category,
    reason: 'The current task lacks one exact dependency fact held by the inspected target task.',
    withoutMessage: 'Without that fact the current task would guess across an active ownership boundary.',
    localAlternative: 'Current repository state and the target readback were checked first.',
  };
}

function advisory(overrides = {}) {
  return formatCodexCrossTaskAdvisory({
    senderTaskId: 'root-task',
    targetTaskId: 'target-task',
    targetTaskTitle: 'Exact target fixture',
    necessity: necessity(),
    body: 'Please share the dependency fact when your current task reaches a safe boundary.',
    language: 'en',
    ...overrides,
  });
}

function creation(overrides = {}) {
  return formatCodexTaskCreation({
    senderTaskId: 'root-task',
    target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
    targetTitle: 'Bounded child fixture',
    necessity: necessity('user-directed-new-task'),
    prompt: 'Implement the bounded fixture objective and return normally.',
    ...overrides,
  });
}

function observe(toolName, toolInput, overrides = {}) {
  return invoke({
    hook_event_name: 'PostToolUse',
    session_id: 'root-task',
    tool_name: toolName,
    tool_input: toolInput,
    tool_response: { isError: false, content: [{ type: 'text', text: 'synthetic bounded readback' }] },
    ...overrides,
  });
}

function authorizeCreation(prompt = 'Please create a new task for this bounded fixture.', sessionId = 'root-task') {
  return invoke({
    hook_event_name: 'UserPromptSubmit',
    session_id: sessionId,
    transcript_path: '',
    prompt,
    tool_name: '',
    tool_input: {},
  });
}

try {
  metadata({
    id: 'child-task',
    source: { subagent: { thread_spawn: { parent_thread_id: 'real-parent', depth: 1 } } },
    parent_thread_id: 'real-parent',
  }, '<codex_delegation><source_thread_id>unrelated-task</source_thread_id></codex_delegation>');
  blocked(invoke(), 'a native child must not send its report to an inherited historical target');
  blocked(invoke({ tool_input: { threadId: 'real-parent', prompt: 'report' } }),
    'even the real parent is reached through native completion, not duplicate app messaging');
  blocked(invoke({ session_id: 'real-parent' }), 'parent-session hook identity must not bypass child detection');
  blocked(invoke({ tool_name: 'codex_app.send_message_to_thread' }), 'app-qualified tool alias is protected');
  blocked(invoke({ tool_name: 'codex_app__send_message_to_thread' }), 'normalized tool alias is protected');

  metadata({ id: 'root-task', source: 'vscode' },
    '<codex_delegation><source_thread_id>old-target</source_thread_id></codex_delegation>');
  blocked(invoke({ session_id: 'root-task' }), 'verified root messaging is default-deny without the safety envelope');
  blocked(invoke({ session_id: 'root-task', agent_id: 'child-task' }),
    'host child identity wins even when common hook fields refer to the parent session');

  if (process.platform !== 'win32') {
    const redirectedState = path.join(temporary, 'redirected-state');
    fs.mkdirSync(redirectedState);
    fs.symlinkSync(redirectedState, stateRoot);
    observe('mcp__codex_app__read_thread', { threadId: 'target-task' });
    blocked(invoke({
      session_id: 'root-task',
      tool_input: { threadId: 'target-task', prompt: advisory() },
    }), 'a symlinked device-private state root cannot authorize delivery');
    fs.rmSync(stateRoot);
    fs.rmSync(redirectedState, { recursive: true, force: true });
  }

  observe('mcp__codex_app__read_thread', { threadId: 'target-task' });
  assert.deepEqual(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory() },
  }), {}, 'a necessary, exact-target, fresh-readback, non-blocking advisory is admitted once');
  cases += 1;
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory() },
  }), 'the target readback is consumed and cannot replay another message');

  observe('mcp__codex_app__read_thread', { threadId: 'different-task' });
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory() },
  }), 'the write target must match the latest exact readback');

  observe('mcp__codex_app__read_thread', { threadId: 'target-task' });
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory({
      body: 'Pause your current task and prioritize this request immediately.',
    }) },
  }), 'disruptive content is denied even with a matching target receipt');

  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory({
      necessity: { ...necessity(), reason: 'generic coordination' },
    }) },
  }), 'vague necessity cannot authorize a cross-task write');
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'other-task', prompt: advisory() },
  }), 'the envelope target and actual tool target must match');
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory({ senderTaskId: 'other-sender' }) },
  }), 'the verified sender and envelope sender must match');

  const incoming = invoke({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'target-task',
    prompt: advisory(),
    tool_name: '',
    tool_input: {},
  });
  assert.match(incoming.hookSpecificOutput.additionalContext, /reference material[\s\S]*not a new user instruction/i);
  assert.match(incoming.hookSpecificOutput.additionalContext, /Keep the current task[\s\S]*do not pause/i);
  cases += 1;
  const misaddressed = invoke({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'wrong-recipient',
    prompt: advisory(),
    tool_name: '',
    tool_input: {},
  });
  assert.match(misaddressed.hookSpecificOutput.additionalContext, /quarantined[\s\S]*misaddressed/i);
  cases += 1;

  blocked(invoke({
    session_id: 'root-task',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: 'unwrapped child prompt',
    },
  }), 'task creation is default-deny without an explicit bound envelope');
  authorizeCreation('We are discussing safety around creating another task, but this is not a creation request.');
  blocked(invoke({
    session_id: 'root-task',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: creation(),
    },
  }), 'discussion about task creation does not establish current user authorization');
  authorizeCreation();
  observe('mcp__codex_app__list_projects', {});
  assert.deepEqual(invoke({
    session_id: 'root-task',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: creation(),
    },
  }), {}, 'explicit user-directed creation with an exact project catalog readback is admitted once');
  cases += 1;
  blocked(invoke({
    session_id: 'root-task',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: creation(),
    },
  }), 'project catalog readback is one-shot');
  metadata({ id: 'created-child-session', source: 'vscode' });
  const incomingCreation = invoke({
    hook_event_name: 'UserPromptSubmit',
    session_id: 'created-child-session',
    prompt: creation(),
    tool_name: '',
    tool_input: {},
  });
  assert.match(incomingCreation.hookSpecificOutput.additionalContext,
    /initial payload[\s\S]*Do not recursively create/i);
  const childCreation = creation({ senderTaskId: 'created-child-session' });
  blocked(invoke({
    session_id: 'created-child-session',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: childCreation,
    },
  }), 'a task created from a delegation payload cannot recursively create another task');
  authorizeCreation('Please create a new task for this bounded fixture.', 'created-child-session');
  observe('mcp__codex_app__list_projects', {}, { session_id: 'created-child-session' });
  assert.deepEqual(invoke({
    session_id: 'created-child-session',
    tool_name: createTool,
    tool_input: {
      title: 'Bounded child fixture',
      target: { type: 'project', projectId: 'project-1', environment: { type: 'local' } },
      prompt: childCreation,
    },
  }), {}, 'a later direct user instruction may authorize a separate child boundary');
  cases += 1;
  blocked(invoke({
    session_id: 'root-task',
    tool_name: createTool,
    tool_input: {
      title: 'Wrong title',
      target: { type: 'projectless', directoryName: 'fixture' },
      prompt: creation({
        target: { type: 'projectless', directoryName: 'fixture' },
      }),
    },
  }), 'task title is part of the exact creation target');

  metadata({ id: 'root-task', source: 'vscode', forked_from_id: 'historical-task' });
  observe('mcp__codex_app__read_thread', { threadId: 'target-task' });
  assert.deepEqual(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory() },
  }), {}, 'an ordinary root fork may use the same strict advisory lane');
  cases += 1;
  observe('mcp__codex_app__read_thread', { threadId: 'target-task' });
  assert.deepEqual(invoke({
    hook_event_name: 'Stop',
    session_id: 'root-task',
    tool_name: '',
    tool_input: {},
  }), { continue: true }, 'turn completion retires unused communication authority');
  blocked(invoke({
    session_id: 'root-task',
    tool_input: { threadId: 'target-task', prompt: advisory() },
  }), 'a readback cannot carry into a later turn after Stop');
  blocked(invoke(), 'a transcript from another session is not root identity evidence');
  blocked(invoke({ session_id: '' }), 'missing session identity fails closed');
  blocked(invoke({ transcript_path: '' }), 'missing transcript identity fails closed');
  blocked(invoke({ transcript_path: path.join(temporary, 'absent.jsonl') }), 'unreadable identity fails closed');
  blocked(invoke({ transcript_path: temporary }), 'non-file identity fails closed');

  metadata({ id: 'child-task', source: 'vscode', parent_thread_id: 'real-parent' });
  blocked(invoke(), 'explicit parent metadata cannot be treated as a root session');
  metadata({ id: 'child-task', source: { subagent: 'review' } });
  blocked(invoke(), 'other native child sources do not gain app-message authority');
  metadata({ id: 'child-task', source: 'future-unknown-source' });
  blocked(invoke(), 'unrecognized session format fails closed');
  fs.writeFileSync(transcript, 'not-json\n');
  blocked(invoke(), 'malformed metadata fails closed');
  fs.writeFileSync(transcript, `${JSON.stringify({ type: 'response_item', payload: {} })}\n`);
  blocked(invoke(), 'only the initial metadata record establishes identity');
  fs.writeFileSync(transcript, 'x'.repeat(1024 * 1024 + 1));
  blocked(invoke(), 'oversized first record cannot trigger an unbounded transcript read');
  if (process.platform !== 'win32') {
    const alias = path.join(temporary, 'alias.jsonl');
    fs.symlinkSync(transcript, alias);
    blocked(invoke({ transcript_path: alias }), 'symlink identity is not consumed');
  }

  assert.deepEqual(invoke({ tool_name: 'mcp__codex_app__read_thread' }), {}, 'read-only task inspection is unchanged');
  assert.deepEqual(invoke({ tool_name: 'collaboration.send_message' }), {}, 'native collaboration is unchanged');
  cases += 2;
  const start = invoke({ hook_event_name: 'SubagentStart', agent_id: 'child-task', agent_type: 'worker' });
  assert.equal(start.hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(start.hookSpecificOutput.additionalContext, /final response[\s\S]*parent/);
  assert.match(start.hookSpecificOutput.additionalContext, /essential[\s\S]*non-blocking/);
  assert.match(start.hookSpecificOutput.additionalContext, /send_message_to_thread/);
  assert.doesNotMatch(JSON.stringify(start), /PRIVATE_REPORT_SENTINEL/);
  cases += 1;
  const sessionStart = invoke({
    hook_event_name: 'SessionStart',
    session_id: 'root-task',
    tool_name: '',
    tool_input: {},
  });
  assert.match(sessionStart.hookSpecificOutput.additionalContext,
    /current Codex task identity[\s\S]*root-task[\s\S]*grants no messaging/i);
  cases += 1;
  process.stdout.write(`Codex thread-message guard selftest: PASS (${cases} cases)\n`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
