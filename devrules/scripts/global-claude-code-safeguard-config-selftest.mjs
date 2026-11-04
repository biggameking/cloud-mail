#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  CLAUDE_CODE_HOOK_FILES,
  CLAUDE_ROUTING_EVENTS,
  CLAUDE_SAFEGUARD_EVENTS,
  exactClaudeCodeHook,
  projectClaudeCodeHookSettings,
} from './devrules-lib/global-claude-code-hooks.mjs';

function main() {
  const paths = {
    routingHook: '/home/fixture/.claude/hooks/devrules-claude-code-hook.mjs',
    safeguardHook: '/home/fixture/.claude/hooks/devrules-claude-code-safeguard-hook.mjs',
  };
  const human = { type: 'command', command: 'echo', args: ['human'], timeout: 5 };
  const settings = projectClaudeCodeHookSettings({
    theme: 'dark',
    hooks: { PostToolUse: [{ matcher: 'Bash', hooks: [human] }] },
  }, paths);
  assert.equal(settings.theme, 'dark');
  assert(settings.hooks.PostToolUse.some((group) => group.hooks?.some((hook) => hook.command === 'echo')));
  for (const [event, meta] of Object.entries(CLAUDE_ROUTING_EVENTS)) {
    assert.equal(exactClaudeCodeHook(settings, event, meta, paths.routingHook, CLAUDE_CODE_HOOK_FILES.routing), true);
  }
  for (const [event, meta] of Object.entries(CLAUDE_SAFEGUARD_EVENTS)) {
    assert.equal(exactClaudeCodeHook(settings, event, meta, paths.safeguardHook, CLAUDE_CODE_HOOK_FILES.safeguard), true);
  }
  assert.equal(settings.hooks.PostToolUse.length, 3, 'human, routing, and safeguard groups must coexist');
  const repeated = projectClaudeCodeHookSettings(settings, paths);
  assert.deepEqual(repeated, settings, 'projection must be idempotent');
  console.log('Global Claude Code Safeguard config selftest passed');
}

main();
