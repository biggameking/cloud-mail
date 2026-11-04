#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  CONDUCTOR_TIERS,
  EXECUTOR_RESULT_SCHEMA,
  buildExecArgs,
  buildExecutorPrompt,
  dispatchPackage,
  followUpRun,
  listRuns,
  markAccepted,
  parseExecEvents,
  runProgress,
  selectTier,
  threadStatus,
} from './devrules-lib/codex-conductor.mjs';

assert.deepEqual(selectTier(), { tier: 'routine', model: 'gpt-6.1-sol', effort: 'medium' });
assert.deepEqual(selectTier({ tier: 'hard' }), { tier: 'hard', model: 'gpt-6-luna', effort: 'max' });
assert.equal(selectTier({ tier: 'routine', effort: 'high' }).effort, 'high');
assert.throws(() => selectTier({ tier: 'max' }), /unknown tier/);
assert.equal(Object.isFrozen(CONDUCTOR_TIERS.routine), true);
assert.throws(() => buildExecutorPrompt('  '), /empty/);
const prompt = buildExecutorPrompt('## Goal\nAdd the import button.');
assert.match(prompt, /Do not commit, push/);
assert.match(prompt, /do not create, continue or update any Goal/);
assert.match(prompt, /# Work package\n\n## Goal\nAdd the import button\./);
const args = buildExecArgs({ cwd: '/r', model: 'm', effort: 'medium', schemaPath: '/s.json', lastMessagePath: '/o.json', prompt: 'p' });
assert.deepEqual(args.slice(0, 2), ['exec', '--json']);
assert.ok(args.includes('model_reasoning_effort="medium"') && args.includes('approval_policy="never"'));
assert.equal(args.at(-1), 'p', 'the prompt is passed as an argument, never through stdin');
// Structured outputs require every property to be listed as required.
for (const schema of [EXECUTOR_RESULT_SCHEMA, EXECUTOR_RESULT_SCHEMA.properties.acceptance.items]) {
  assert.deepEqual([...schema.required].sort(), Object.keys(schema.properties).sort());
  assert.equal(schema.additionalProperties, false);
}
assert.deepEqual(parseExecEvents([
  '{"type":"thread.started","thread_id":"01a0ffdd-9cb7-7800-ba48-710e76790d8d"}',
  'not json',
  '{"type":"item.completed","item":{"type":"command_execution","command":"npm test","exit_code":1}}',
  '{"type":"turn.completed","usage":{"input_tokens":5}}',
].join('\n')), {
  threadId: '01a0ffdd-9cb7-7800-ba48-710e76790d8d',
  commands: [{ command: 'npm test', exitCode: 1 }],
  usage: { input_tokens: 5 },
  messages: [],
});

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-conductor-'));
try {
  // A fake codex that behaves like `codex exec --json`: it edits the -C
  // directory, writes the -o result and prints events. It also commits when
  // asked, to prove the conductor observes commits the executor should not make.
  const fake = path.join(temp, 'codex');
  await fs.writeFile(fake, `#!/usr/bin/env node
const fs = require('node:fs'); const path = require('node:path'); const { execFileSync } = require('node:child_process');
const a = process.argv.slice(2);
const val = (flag) => a[a.indexOf(flag) + 1];
const resume = a[1] === 'resume';
const cwd = resume ? process.cwd() : val('-C');
const prompt = a.at(-1);
fs.writeFileSync(path.join(process.env.FAKE_LOG), JSON.stringify(a) + '\\n', { flag: 'a' });
fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
fs.writeFileSync(path.join(cwd, 'src', resume ? 'fix.js' : 'feature.js'), 'export const x = 1;\\n');
fs.mkdirSync(path.join(cwd, 'docs'), { recursive: true });
fs.writeFileSync(path.join(cwd, 'docs', 'note.md'), 'note\\n');
if (prompt.includes('COMMIT')) execFileSync('git', ['-C', cwd, 'commit', '-qam', 'x', '--allow-empty']);
fs.writeFileSync(val('-o'), JSON.stringify({ status: 'done', summary: 'ok', changed_files: ['src/feature.js', 'src/ghost.js'], acceptance: [{ command: 'node -e 1', exit_code: 0, note: '' }], blocked_by: [], follow_ups: [] }));
console.log(JSON.stringify({ type: 'thread.started', thread_id: '01a0ffdd-9cb7-7800-ba48-710e76790d8d' }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'command_execution', command: 'node -e 1', exit_code: 0 } }));
console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } }));
`, { mode: 0o755 });
  const repo = path.join(temp, 'repo');
  await fs.mkdir(repo);
  const git = (...gitArgs) => execFileSync('git', ['-C', repo, ...gitArgs], { encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 's@example.invalid'); git('config', 'user.name', 's');
  await fs.writeFile(path.join(repo, 'README.md'), 'r\n');
  git('add', '-A'); git('commit', '-qm', 'init');
  const env = { ...process.env, DEVRULES_CODEX_BIN: fake, DEVRULES_CONDUCTOR_HOME: path.join(temp, 'home'), FAKE_LOG: path.join(temp, 'calls.log') };

  await fs.writeFile(path.join(repo, 'local-notes.js'), 'dirty before the run\n');
  const primary = await dispatchPackage({ repo, packageText: '## Goal\nAdd feature.', label: 'Add feature!', env });
  assert.equal(primary.status, 'finished');
  assert.equal(primary.lane.mode, 'primary');
  assert.equal(primary.threadId, '01a0ffdd-9cb7-7800-ba48-710e76790d8d');
  assert.equal(primary.observed.productChanged, true);
  assert.equal(primary.observed.executorCommitted, false);
  assert.deepEqual(primary.observed.files.map((entry) => `${entry.kind}:${entry.file}${entry.preexisting ? ':pre' : ''}`),
    ['paperwork:docs/note.md', 'product:local-notes.js:pre', 'product:src/feature.js'], 'files dirty before the run are marked preexisting');
  assert.deepEqual(primary.claimMismatch, ['src/ghost.js'], 'a claimed file that did not change is surfaced');
  assert.match(primary.runId, /-add-feature-[0-9a-f]{6}$/);
  const firstCall = JSON.parse((await fs.readFile(env.FAKE_LOG, 'utf8')).trim().split('\n')[0]);
  assert.equal(firstCall[firstCall.indexOf('-m') + 1], 'gpt-6.1-sol');
  assert.equal(firstCall[firstCall.indexOf('-C') + 1], await fs.realpath(repo));

  git('checkout', '-q', '--', '.'); git('clean', '-qfd');
  const isolated = await dispatchPackage({ repo, packageText: 'Hard one. COMMIT', label: 'hard', tier: 'hard', isolate: true, env });
  assert.equal(isolated.lane.mode, 'isolated');
  assert.equal(isolated.lane.branch, `codex/${isolated.runId}`);
  assert.equal(isolated.model, 'gpt-6-luna');
  assert.equal(isolated.observed.executorCommitted, true, 'a commit made despite the preamble is observed');
  assert.equal(git('status', '--porcelain'), '', 'the primary checkout stays untouched by an isolated lane');
  assert.ok(git('worktree', 'list').includes(isolated.lane.cwd));

  const followed = await followUpRun({ runId: isolated.runId, message: 'Acceptance failed: fix it.', env });
  assert.equal(followed.attempts.length, 2);
  assert.ok(followed.observed.files.some((entry) => entry.file === 'src/fix.js'));
  const resumeCall = JSON.parse((await fs.readFile(env.FAKE_LOG, 'utf8')).trim().split('\n').at(-1));
  assert.deepEqual(resumeCall.slice(0, 2), ['exec', 'resume']);
  assert.ok(resumeCall.includes('01a0ffdd-9cb7-7800-ba48-710e76790d8d'));

  const progress = await runProgress({ runId: isolated.runId, env });
  assert.equal(progress.commandCount, 1, 'progress reads the streamed event log');
  assert.ok(progress.changedFiles.some((entry) => entry.file === 'src/fix.js'));
  const accepted = await markAccepted({ runId: isolated.runId, note: 'ran node -e 1', env });
  assert.equal(accepted.acceptedBy.note, 'ran node -e 1');
  const runs = await listRuns({ repo, env });
  assert.equal(runs.length, 2);
  assert.equal(runs.find((run) => run.runId === isolated.runId).accepted, true);
  await assert.rejects(followUpRun({ runId: '../../etc', message: 'x', env }), /invalid run id/);
  git('worktree', 'remove', '--force', isolated.lane.cwd);

  // status: Goal row from the host database and the latest message mid-turn.
  const codexHome = path.join(temp, 'codex-home');
  const thread = '01a02f87-abf6-7763-a4db-9713b06b92c3';
  await fs.mkdir(path.join(codexHome, 'sessions', '2026', '10', '03'), { recursive: true });
  execFileSync('sqlite3', [path.join(codexHome, 'goals_1.sqlite'),
    'create table thread_goals (thread_id text, status text, tokens_used integer, time_used_seconds integer, updated_at_ms integer, objective text);'
    + `insert into thread_goals values ('${thread}', 'active', 261000000, 1700000, 1790990366000, 'Close StoryLex audit items');`]);
  const rows = [
    { timestamp: '2026-10-03T01:00:00Z', type: 'event_msg', payload: { type: 'task_started' } },
    { timestamp: '2026-10-03T01:10:00Z', type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'previous turn done' } },
    { timestamp: '2026-10-03T02:00:00Z', type: 'event_msg', payload: { type: 'task_started' } },
    { timestamp: '2026-10-03T02:05:00Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Re-checking CloudKit status.' }] } },
  ];
  await fs.writeFile(path.join(codexHome, 'sessions', '2026', '10', '03', `rollout-2026-10-03T01-00-00-${thread}.jsonl`),
    `${rows.map((row) => JSON.stringify(row)).join('\n')}\n`);
  const status = await threadStatus({ threadId: thread, env: { ...env, CODEX_HOME: codexHome } });
  assert.equal(status.goal.status, 'active');
  assert.equal(status.goal.tokensUsed, 261000000);
  assert.deepEqual([status.currentTurn.startedAt, status.currentTurn.finished], ['2026-10-03T02:00:00Z', false]);
  assert.equal(status.latest.message, 'Re-checking CloudKit status.', 'a mid-turn assistant message is reported');
  await assert.rejects(threadStatus({ threadId: "x' or 1=1 --", env }), /invalid thread id/);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

process.stdout.write('codex conductor selftest: PASS\n');
