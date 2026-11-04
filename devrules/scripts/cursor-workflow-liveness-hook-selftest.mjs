#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADVISORY_CONTINUATION_MESSAGE, ADVISORY_TURN_CONTEXT, currentWorkflowLiveness } from '../hooks/workflow-liveness-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hook = path.join(root, 'hooks', 'cursor-global-routing-hook.mjs');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-cursor-liveness-'));
const home = path.join(temp, 'home');
await fs.mkdir(home, { recursive: true });
const childEnvironment = { ...process.env, HOME: home, USERPROFILE: home, CURSOR_PROJECT_DIR: root };
const routingReads = path.join(temp, 'routing-reads.log');
const routingProbe = path.join(temp, 'routing-probe.cjs');
await fs.writeFile(routingReads, '');
await fs.writeFile(routingProbe, `
const fs = require('node:fs');
const path = require('node:path');
const originalRead = fs.readFileSync;
fs.readFileSync = function (file, ...args) {
  const target = path.resolve(String(file));
  if (target.startsWith(${JSON.stringify(path.join(root, 'routing') + path.sep)})
      || target === ${JSON.stringify(path.join(root, 'hooks', 'hooks.json'))}) {
    fs.appendFileSync(${JSON.stringify(routingReads)}, 'read\\n');
  }
  return originalRead.call(this, file, ...args);
};
require('node:module').syncBuiltinESMExports();
`);
const stateOptions = { repo: root, homeDir: home, sessionKey: 'cursor-sensitive-session' };

function run(payload, { trackRouting = false } = {}) {
  const args = trackRouting ? ['--require', routingProbe, hook] : [hook];
  return JSON.parse(execFileSync(process.execPath, args, {
    input: JSON.stringify({ cwd: root, ...payload }),
    encoding: 'utf8',
    env: childEnvironment,
    timeout: 10_000,
  }));
}

const prompt = '继续推进所有 PR，直至完整完成并统一发版';
const started = run({
  hook_event_name: 'beforeSubmitPrompt',
  conversation_id: 'cursor-sensitive-session',
  prompt,
}, { trackRouting: true });
assert.equal(started.continue, true);
assert.ok(started.additional_context.includes(ADVISORY_TURN_CONTEXT));
assert.doesNotMatch(started.additional_context, /<devrules-|remaining-ids=/);
assert.match(await fs.readFile(routingReads, 'utf8'), /read/, 'direct user prompts still route');
await fs.writeFile(routingReads, '');

// A final answer that does not report open work is released silently.
run({
  hook_event_name: 'afterAgentResponse',
  conversation_id: 'cursor-sensitive-session',
  text: 'All PRs are merged and the release is published.',
});
const completed = run({ hook_event_name: 'stop', conversation_id: 'cursor-sensitive-session' });
assert.deepEqual(completed, {});
assert.equal((await currentWorkflowLiveness(stateOptions)).state.status, 'released-unverified');

// Open work produces one plain follow-up; the follow-up itself is not rerouted.
run({ hook_event_name: 'beforeSubmitPrompt', conversation_id: 'cursor-open-session', prompt });
run({
  hook_event_name: 'afterAgentResponse',
  conversation_id: 'cursor-open-session',
  text: '发版仍未完成，还需要继续修复两个 PR。',
});
const first = run({ hook_event_name: 'stop', conversation_id: 'cursor-open-session' });
assert.deepEqual(first, {}, 'reply wording cannot schedule another turn');
const openState = (await currentWorkflowLiveness({ ...stateOptions, sessionKey: 'cursor-open-session' })).state;
assert.equal(openState.status, 'released-unverified');

const replacementPrompt = '重构全部模块，直到验证完成';
run({
  hook_event_name: 'beforeSubmitPrompt',
  conversation_id: 'cursor-preempt-session',
  prompt: replacementPrompt,
});
run({
  hook_event_name: 'beforeSubmitPrompt',
  conversation_id: 'cursor-preempt-session',
  prompt: '只分析当前状态，不要修改',
});
run({ hook_event_name: 'afterAgentResponse', conversation_id: 'cursor-preempt-session', text: '重构尚未完成。' });
const preempted = run({ hook_event_name: 'stop', conversation_id: 'cursor-preempt-session' });
assert.equal(preempted.followup_message, undefined);

// A bare continue resumes the unfinished contract instead of replacing it,
// the same decision Claude Code makes, and points at recorded progress.
const resumeOptions = { ...stateOptions, sessionKey: 'cursor-resume-session' };
run({ hook_event_name: 'beforeSubmitPrompt', conversation_id: 'cursor-resume-session', prompt: replacementPrompt });
const beforeResume = (await currentWorkflowLiveness(resumeOptions)).state;
const resumed = run({ hook_event_name: 'beforeSubmitPrompt', conversation_id: 'cursor-resume-session', prompt: '继续' });
assert.match(resumed.additional_context || '', /devrules lifecycle overview --repo /);
const afterResume = (await currentWorkflowLiveness(resumeOptions)).state;
assert.equal(afterResume.status, 'active');
assert.equal(afterResume.requestDigest, beforeResume.requestDigest, 'continue keeps the unfinished contract');
run({ hook_event_name: 'afterAgentResponse', conversation_id: 'cursor-resume-session', text: '重构尚未完成。' });
assert.equal(run({ hook_event_name: 'stop', conversation_id: 'cursor-resume-session' }).followup_message, undefined);
const freshResume = run({ hook_event_name: 'beforeSubmitPrompt', conversation_id: 'cursor-fresh-resume-session', prompt: 'continue' });
assert.match(freshResume.additional_context || '', /Active Snapshot/);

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
assert.equal(persisted.includes(prompt), false);
assert.equal(persisted.includes('cursor-sensitive-session'), false);
const hookState = path.join(home, '.cursor', 'log', 'devrules-hook-state');
const hookStateText = (await fs.readdir(hookState).catch(() => [])).join('\n');
assert.equal(hookStateText.includes('发版'), false, 'outcome flags never store response text');

const source = await fs.readFile(hook, 'utf8');
for (const event of ['sessionStart', 'beforeSubmitPrompt', 'postToolUse', 'afterAgentResponse', 'stop']) {
  assert.match(source, new RegExp(`event === '${event}'`));
}
assert.match(source, /followup_message/);
assert.match(source, /classifyWorkflowLivenessSignal/);
assert.doesNotMatch(source, /process\.exit\(1\)/);

await fs.rm(temp, { recursive: true, force: true });
console.log('cursor-workflow-liveness-hook-selftest: PASS');
