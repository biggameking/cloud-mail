#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  evaluateClaudePostToolUse,
  evaluateClaudePreToolUse,
  mergeClaudeHookContext,
} from '../hooks/claude-code-safeguard-adapter.mjs';

const stage = () => ({ stage: 'implementation', surfaceClasses: [] });
const normalize = (tool, input) => ({ schemaVersion: 1, kind: tool, command: input.command || '', paths: [input.file_path, input.path].filter(Boolean), effectClass: 'read', authorityBoundary: 'routine', credentialUse: false, recoverability: 'recoverable', pathScope: 'repo', outsideRepo: false, host: { tool } });

function main() {
  const readBlock = evaluateClaudePreToolUse({
    hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/repo/.env.local' }, cwd: '/repo',
  }, { normalizeAction: normalize, deriveStage: stage, evaluateAction: () => ({ decision: 'allow' }) });
  assert.equal(readBlock.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(JSON.stringify(readBlock).includes('.env.local'), false);

  const grepBlock = evaluateClaudePreToolUse({
    hook_event_name: 'PreToolUse', tool_name: 'Grep', tool_input: { pattern: 'EXAMPLE_TOKEN', path: '/repo', output_mode: 'content' }, cwd: '/repo',
  }, { normalizeAction: normalize, deriveStage: stage, evaluateAction: () => ({ decision: 'allow' }) });
  assert.equal(grepBlock, null, 'a search word is not evidence that source content contains a credential');
  assert.equal(evaluateClaudePreToolUse({ tool_name: 'Grep', tool_input: {
    pattern: 'x', path: '/repo/.env.local', output_mode: 'content',
  } })?.hookSpecificOutput.permissionDecision, 'deny', 'actual credential stores remain protected');

  const shellBlock = evaluateClaudePreToolUse({
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'printenv EXAMPLE_TOKEN' }, cwd: '/repo',
  }, {
    normalizeAction: normalize, deriveStage: stage,
    evaluateAction: () => ({ decision: 'block', receipt: { receiptId: 'sha256:safe' } }),
  });
  assert.equal(shellBlock.hookSpecificOutput.permissionDecision, 'deny');

  const safe = evaluateClaudePreToolUse({
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status --short' }, cwd: '/repo',
  }, { normalizeAction: normalize, deriveStage: stage, evaluateAction: () => ({ decision: 'allow' }) });
  assert.equal(safe, null);

  const synthetic = 'synthetic-credential-material';
  const post = evaluateClaudePostToolUse({
    hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'fixture' },
    tool_response: { stdout: `Authorization: Bearer ${synthetic}`, stderr: '', interrupted: false, isImage: false }, cwd: '/repo',
  }, {
    normalizeAction: normalize, deriveStage: stage,
    evaluateAction: () => ({ taint: 'none' }),
    inspectOutput: () => ({ status: 'quarantined', receipt: { receiptId: 'sha256:post-safe' } }),
  });
  assert.equal(post.hookSpecificOutput.updatedToolOutput.stdout.includes(synthetic), false);
  assert.equal(post.hookSpecificOutput.updatedToolOutput.stderr, '');
  assert.equal(post.hookSpecificOutput.updatedToolOutput.interrupted, false);
  assert.equal(JSON.stringify(post).includes(synthetic), false);

  const malformed = evaluateClaudePostToolUse({
    hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'fixture' },
  });
  assert.equal(malformed.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(malformed.hookSpecificOutput.updatedToolOutput, /quarantined/);
  assert.match(malformed.hookSpecificOutput.additionalContext, /malformed PostToolUse event/);

  // The real scanner inspects each string leaf of structured host output;
  // JSON encoding would otherwise hide line-anchored assignments (audit G02).
  const assignment = `${['APP', 'API', 'KEY'].join('_')}=${'q'.repeat(6)}${'7'.repeat(10)}`;
  const providerKey = `sk-ant-${'a'.repeat(12)}${'4'.repeat(12)}`;
  const realPost = (toolName, toolResponse) => evaluateClaudePostToolUse({
    hook_event_name: 'PostToolUse', tool_name: toolName, tool_input: { file_path: '/repo/fixture.env', command: 'fixture' },
    tool_response: toolResponse, cwd: '/repo',
  }, { normalizeAction: normalize, deriveStage: stage, evaluateAction: () => ({ taint: 'none' }) });
  const bashLeak = realPost('Bash', { stdout: `ok\n${assignment}\n`, stderr: '', interrupted: false, isImage: false });
  assert.equal(JSON.stringify(bashLeak).includes(assignment), false);
  assert.match(bashLeak.hookSpecificOutput.additionalContext, /requested replacement[\s\S]*treat it as exposed/);
  const readLeak = realPost('Read', { type: 'text', file: { filePath: '/repo/fixture.env', content: `a=1\n${assignment}\n`, numLines: 2, startLine: 1, totalLines: 2 } });
  assert.equal(readLeak.hookSpecificOutput.updatedToolOutput.type, 'text', 'the Read discriminator survives');
  assert.equal(readLeak.hookSpecificOutput.updatedToolOutput.file.filePath, '/repo/fixture.env');
  assert.equal(JSON.stringify(readLeak).includes(assignment), false);
  assert.equal(JSON.stringify(realPost('Bash', { stdout: `token: ${providerKey}\n`, stderr: '' })).includes(providerKey), false);
  assert.equal(realPost('Bash', { stdout: 'all good\n', stderr: '', interrupted: false, isImage: false }), null);

  const merged = mergeClaudeHookContext(post, 'routing-context');
  assert.match(merged.hookSpecificOutput.additionalContext, /routing-context/);
  assert.equal(merged.hookSpecificOutput.updatedToolOutput.stdout.includes(synthetic), false);

  console.log('Claude Code Safeguard adapter selftest passed');
}

main();
