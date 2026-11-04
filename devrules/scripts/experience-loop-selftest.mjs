#!/usr/bin/env node
// Experience loop (docs/experience-loop.md): repair-episode capture at Stop and
// failure-root-cause read-back, across the Claude Code, Codex and Cursor
// adapters, with optional shadow and active modes, plus the metrics command.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  RECALL_MAX_BYTES,
  commandEvent,
  experienceLoopMode,
  experienceStop,
  loadExperienceSession,
  saveExperienceSession,
  foldExperienceEvents,
  parseLessonEntries,
  recallProjectExperience,
  shellExitCode,
  transcriptEvents,
  writeEvent,
} from '../hooks/experience-loop-core.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
import { experienceLoopMetrics } from './devrules-lib/experience-loop-metrics.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-experience-loop-'));
const workspace = path.join(temp, 'workspace');
const project = path.join(workspace, 'proj');
const rulesDir = path.join(project, 'devrules');

// --- core: command identity, exploration and write detection -------------
assert.equal(commandEvent('npm test 2>&1 | tail -20', false).key, commandEvent('cd /tmp/x && npm test', true).key,
  'output filters, redirections and a leading cd do not change the repaired command');
assert.equal(commandEvent('grep -n foo src/a.js', false).key, '', 'an exploratory non-zero exit is not a failure');
assert.equal(commandEvent('git diff --quiet', false).key, '');
assert.equal(commandEvent('cat devrules/memory/lessons.md', true).experienceWrite, false, 'reading lessons is not writing one');
assert.equal(commandEvent("cat >> devrules/memory/lessons.md <<'EOF'", true).experienceWrite, true);
assert.equal(commandEvent('devrules debug capture --repo . --input case.json --apply', true).experienceWrite, true);
assert.equal(writeEvent('devrules/memory/lessons.md').experienceWrite, true);
assert.equal(writeEvent('devrules/debug/cases/DBG-20260930-ABC.json').experienceWrite, true);
assert.equal(writeEvent('devrules/memory/lessons.md.bak').experienceWrite, false);
assert.equal(writeEvent('src/lessons.ts').experienceWrite, false);
assert.equal(shellExitCode('{"exitCode":1,"stdout":""}'), 1);
assert.equal(shellExitCode({ exit_code: 0 }), 0);
assert.equal(shellExitCode('no status here'), null);

const folded = foldExperienceEvents({ failed: [], repaired: [], experienceWrites: 0 }, [
  commandEvent('npm test', false), commandEvent('npm run lint', true), commandEvent('npm test | tail -5', true),
]);
assert.equal(folded.repaired.length, 1, 'fail then pass of the same command is one repair');
assert.equal(foldExperienceEvents({ failed: [], repaired: [], experienceWrites: 0 }, [
  commandEvent('npm test', true), commandEvent('npm test', false),
]).repaired.length, 0, 'pass then fail is not a repair');

// --- core: host transcripts ---------------------------------------------
const jsonl = (records) => `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
const claudeUse = (id, name, input) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const claudeResult = (id, isError = false) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: isError ? 'Exit code 1' : 'ok' }] } });
const claudeText = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const claudeRepair = [
  claudeUse('t1', 'Bash', { command: 'npm test 2>&1 | tail -20' }), claudeResult('t1', true),
  claudeUse('t2', 'Edit', { file_path: path.join(project, 'src', 'export.js') }), claudeResult('t2'),
  claudeUse('t3', 'Bash', { command: 'npm test' }), claudeResult('t3'),
  claudeText('Fixed: the export stream now handles EPIPE and the tests pass.'),
];
const claudeParsed = transcriptEvents('claude-code', jsonl(claudeRepair));
assert.equal(foldExperienceEvents({ failed: [], repaired: [], experienceWrites: 0 }, claudeParsed.events).repaired.length, 1);
assert.match(claudeParsed.lastAssistantText, /EPIPE/);

const codexCall = (id, name, input, custom = true) => ({ type: 'response_item', payload: custom
  ? { type: 'custom_tool_call', call_id: id, name, input }
  : { type: 'function_call', call_id: id, name, arguments: input } });
const codexOutput = (id, text, custom = true) => ({ type: 'response_item', payload: custom
  ? { type: 'custom_tool_call_output', call_id: id, output: [{ type: 'input_text', text: 'Script completed' }, { type: 'input_text', text }] }
  : { type: 'function_call_output', call_id: id, output: text } });
const codexExec = (cmd) => `text(await tools.exec_command({cmd:${JSON.stringify(cmd)},max_output_tokens:6000}));`;
const codexRepair = [
  codexCall('c1', 'exec', codexExec('npm test')), codexOutput('c1', '{"chunk_id":"a","exit_code":1,"output":"1 failing"}'),
  codexCall('c2', 'apply_patch', '*** Begin Patch\n*** Update File: src/export.js\n@@\n-a\n+b\n*** End Patch'), codexOutput('c2', 'Success. Updated the following files'),
  codexCall('c3', 'exec_command', JSON.stringify({ cmd: 'npm test' }), false), codexOutput('c3', 'Exit code: 0\nWall time: 1s', false),
  { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Tests pass now.' }] } },
];
const codexParsed = transcriptEvents('codex', jsonl(codexRepair));
assert.equal(foldExperienceEvents({ failed: [], repaired: [], experienceWrites: 0 }, codexParsed.events).repaired.length, 1,
  'Codex exec/exec_command outputs pair each command with its exit code');
const ambiguous = transcriptEvents('codex', jsonl([
  codexCall('m1', 'exec', `${codexExec('npm test')}${codexExec('npm run lint')}`), codexOutput('m1', '{"exit_code":1}'),
]));
assert.equal(ambiguous.events.length, 0, 'an exec call whose exit codes cannot be paired is ignored');
const codexLesson = transcriptEvents('codex', jsonl([
  codexCall('p1', 'apply_patch', '*** Begin Patch\n*** Update File: devrules/memory/lessons.md\n@@\n+## x\n*** End Patch'), codexOutput('p1', 'Success.'),
]));
assert.equal(codexLesson.events.some((event) => event.experienceWrite), true);

// --- core: mode selection ------------------------------------------------
const configHome = path.join(temp, 'config');
assert.equal(experienceLoopMode({ XDG_CONFIG_HOME: configHome }), 'off', 'ordinary tasks must not scan transcripts or write passive records by default');
assert.equal(experienceLoopMode({ XDG_CONFIG_HOME: configHome, DEVRULES_EXPERIENCE_LOOP: 'active' }), 'active');
await fs.mkdir(path.join(configHome, 'devrules'), { recursive: true });
await fs.writeFile(path.join(configHome, 'devrules', 'runtime.json'), JSON.stringify({ experienceLoop: { mode: 'off' } }));
assert.equal(experienceLoopMode({ XDG_CONFIG_HOME: configHome }), 'off');
assert.equal(experienceLoopMode({ XDG_CONFIG_HOME: configHome, DEVRULES_EXPERIENCE_LOOP: 'bogus' }), 'off');

// --- fixture project: a devrules instance with lessons and a Debug index --
await fs.mkdir(path.join(rulesDir, 'memory'), { recursive: true });
await fs.mkdir(path.join(rulesDir, 'debug', 'cases'), { recursive: true });
await fs.mkdir(path.join(project, 'src'), { recursive: true });
execFileSync('git', ['init', '-q', project]);
for (const entry of await fs.readdir(root)) {
  if (['.git', 'memory', 'debug', 'node_modules', '.claude'].includes(entry)) continue;
  await fs.symlink(path.join(root, entry), path.join(rulesDir, entry));
}
const filler = 'Unrelated detail about the build cache and code signing identities. '.repeat(12);
await fs.writeFile(path.join(rulesDir, 'memory', 'lessons.md'), `# Lessons

## 2026-09-20 - EPIPE when piping export output to head

- Symptom: the export command crashed with EPIPE when its output was piped to head.
- Root cause: the export stream kept writing after stdout closed. ${filler}
- Fix: stop the export stream on the stdout error event before writing more.

## [2026-09-18] Keychain prompts loop during signing

- Root cause: an unbounded signing retry.
- Fix: preflight the identity once.

## 2026-09-10 - Stale export snapshot after pipe restart

- Root cause: the pipe restart reused the previous export snapshot. ${filler}
- Better next time: invalidate the export snapshot when the pipe restarts.

## 2026-09-01 - Export pipe backpressure ignored

- Root cause: export ignored pipe backpressure. ${filler}
- Fix: await drain on the export pipe.

## 2026-08-30 - Export head of pipe misses EPIPE handler

- Root cause: the export pipe had no EPIPE handler. ${filler}
- Fix: register the handler.
`);
await fs.writeFile(path.join(rulesDir, 'debug', 'index.json'), JSON.stringify({
  schemaVersion: 1,
  caseCount: 1,
  cases: [{
    id: 'DBG-20260919-EPIPE00001', title: 'Export stream closes early under pipe', signature: 'epipe-export-stream',
    symptom: 'export exits with EPIPE when piped', betterFirstCheck: 'check the stdout error handler first',
    tags: ['export', 'pipe'], stack: ['node'], updatedAt: '2026-09-19T00:00:00.000Z',
  }],
}));
await fs.writeFile(path.join(rulesDir, 'debug', 'cases', 'DBG-20260919-EPIPE00001.json'), '{}');

assert.equal(parseLessonEntries(await fs.readFile(path.join(rulesDir, 'memory', 'lessons.md'), 'utf8'))[1].title,
  'Keychain prompts loop during signing', 'bracketed and dashed dated headings both parse');
const failurePrompt = 'The export command fails with EPIPE when piping output to head; find the root cause and fix it.';
const recall = recallProjectExperience(rulesDir, failurePrompt);
assert.equal(recall.entries.length, 3, 'at most three entries are read back');
assert.ok(recall.candidateCount > 3);
assert.ok(Buffer.byteLength(recall.text) <= RECALL_MAX_BYTES, `recall stays within ${RECALL_MAX_BYTES} bytes`);
assert.equal(recall.entries[0].ref, 'EPIPE when piping export output to head', 'the most relevant lesson ranks first');
assert.ok(!recall.text.includes('Keychain'), 'an unrelated lesson is not read back');
assert.deepEqual(recallProjectExperience(rulesDir, 'Keychain signing prompts loop again').entries.map((entry) => entry.ref),
  ['Keychain prompts loop during signing']);
assert.equal(recallProjectExperience(rulesDir, 'The layout grid overflows on mobile').entries.length, 0,
  'no relevant entry means no injection');

// --- host adapters, executed from their projected install sets ----------
const hooksDir = path.join(temp, 'hooks');
for (const host of ['claude-code', 'codex', 'cursor']) {
  const projection = buildHostProjection(await compileModuleCatalog(root), { host, channel: 'global-hooks' });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  assert.ok(projection.files.some((file) => file.target === 'experience-loop-core.mjs'), `${host} installs the experience loop`);
  for (const file of projection.files) {
    const target = path.join(hooksDir, file.target);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content);
  }
}
for (const entry of ['claude-code-global-routing-hook.mjs', 'cursor-global-routing-hook.mjs']) {
  await fs.copyFile(path.join(root, 'hooks', entry), path.join(hooksDir, entry));
}
const codexEntry = path.join(hooksDir, 'codex-entry.mjs');
await fs.writeFile(codexEntry, "import { runGlobalCodeHealthHook } from './codex-global-code-health-hook-runtime.mjs'; await runGlobalCodeHealthHook();\n");

const home = path.join(temp, 'home');
const stateHome = path.join(home, '.local', 'state');
const baseEnv = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  XDG_CONFIG_HOME: path.join(home, '.config'),
  XDG_STATE_HOME: stateHome,
  DEVRULES_TEMPLATE_ROOT: root,
  DEVRULES_EXPERIENCE_LOOP: '',
};
const metricsFile = path.join(stateHome, 'devrules', 'experience-loop', 'metrics.jsonl');
const metrics = async () => (await fs.readFile(metricsFile, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line));

function runHook(file, payload, mode) {
  const out = execFileSync(process.execPath, [file], {
    input: JSON.stringify({ cwd: project, ...payload }),
    env: { ...baseEnv, DEVRULES_EXPERIENCE_LOOP: mode },
    encoding: 'utf8',
    timeout: 20_000,
  }).trim();
  return out ? JSON.parse(out.split('\n').at(-1)) : {};
}
const claude = (payload, mode = 'active') => runHook(path.join(hooksDir, 'claude-code-global-routing-hook.mjs'), payload, mode);
const codex = (payload, mode = 'active') => runHook(codexEntry, { turn_id: `${payload.session_id}-turn`, ...payload }, mode);
const cursor = (payload, mode = 'active') => runHook(path.join(hooksDir, 'cursor-global-routing-hook.mjs'), { workspace_roots: [project], ...payload }, mode);
const writeTranscript = async (name, records, sessionId = '') => {
  const file = path.join(temp, `${name}.jsonl`);
  // Codex rollouts carry identity rows; with them and no bound continuation
  // workflow liveness reports a recovery reason (for example
  // latest-user-does-not-authorize-continuation), which is not a wait.
  const meta = sessionId ? [
    { type: 'session_meta', payload: { id: sessionId, session_id: sessionId, cwd: project } },
    { type: 'turn_context', payload: { turn_id: `${sessionId}-turn`, cwd: project } },
  ] : [];
  await fs.writeFile(file, jsonl([...meta, ...records]));
  return file;
};
const appendTranscript = (file, records) => fs.appendFile(file, jsonl(records));
const context = (result) => String(result.hookSpecificOutput?.additionalContext || result.additional_context || '');

// Claude Code read-back: active injects, shadow only measures.
const activePrompt = claude({ hook_event_name: 'UserPromptSubmit', session_id: 'cc-recall', prompt: failurePrompt });
assert.match(context(activePrompt), /devrules experience recall/);
assert.match(context(activePrompt), /EPIPE when piping export output to head/);
assert.ok(Buffer.byteLength(context(activePrompt).slice(context(activePrompt).indexOf('devrules experience recall'))) >= 100);
const shadowPrompt = claude({ hook_event_name: 'UserPromptSubmit', session_id: 'cc-recall-shadow', prompt: failurePrompt }, 'shadow');
assert.doesNotMatch(context(shadowPrompt), /experience recall/, 'shadow mode never changes Agent context');
assert.doesNotMatch(context(claude({ hook_event_name: 'UserPromptSubmit', session_id: 'cc-off', prompt: failurePrompt }, 'off')), /experience recall/);
const recallMetrics = (await metrics()).filter((record) => record.kind === 'recall');
assert.deepEqual(recallMetrics.map((record) => [record.mode, record.entryCount]), [['active', 3], ['shadow', 3]],
  'both enabled modes measure; off records nothing');
assert.ok(!JSON.stringify(await metrics()).includes('EPIPE'), 'metrics never store prompts or lesson text');
// A later reply naming the recalled lesson is counted as a citation.
const citeTranscript = await writeTranscript('cc-recall', [claudeText('Per the lesson "EPIPE when piping export output to head", I stopped the stream.')]);
claude({ hook_event_name: 'Stop', session_id: 'cc-recall', transcript_path: citeTranscript });
assert.equal((await metrics()).filter((record) => record.kind === 'recall-cited' && record.injected).length, 1);

// Claude Code capture: prompt once after a repair, then record the outcome.
const ccTranscript = await writeTranscript('cc-repair', claudeRepair);
const ccStop = claude({ hook_event_name: 'Stop', session_id: 'cc-repair', transcript_path: ccTranscript });
assert.deepEqual(ccStop, {}, 'a repair episode never requires a lesson to end the turn');
await appendTranscript(ccTranscript, [
  claudeUse('t4', 'Edit', { file_path: path.join(rulesDir, 'memory', 'lessons.md') }), claudeResult('t4'),
  claudeText('Added the lesson.'),
]);
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-repair', transcript_path: ccTranscript, stop_hook_active: true }), {});
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-repair', transcript_path: ccTranscript }), {}, 'never asked twice');
assert.equal((await metrics()).filter((record) => record.kind === 'capture-outcome' && record.outcome === 'captured').length, 0);

const declineTranscript = await writeTranscript('cc-decline', claudeRepair);
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-decline', transcript_path: declineTranscript }), {});
await appendTranscript(declineTranscript, [claudeText('Done.\n\nlesson: none — a typo, nothing reusable.')]);
claude({ hook_event_name: 'Stop', session_id: 'cc-decline', transcript_path: declineTranscript, stop_hook_active: true });
assert.equal((await metrics()).filter((record) => record.kind === 'capture-outcome' && record.outcome === 'declined').length, 0);

const writtenTranscript = await writeTranscript('cc-written', [
  ...claudeRepair.slice(0, 2),
  claudeUse('w1', 'Bash', { command: `cat >> ${path.join(rulesDir, 'memory', 'lessons.md')} <<'EOF'` }), claudeResult('w1'),
  ...claudeRepair.slice(2),
]);
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-written', transcript_path: writtenTranscript }), {},
  'a session that already wrote a lesson is not asked');
const exploreTranscript = await writeTranscript('cc-explore', [
  claudeUse('e1', 'Bash', { command: 'grep -rn needle src' }), claudeResult('e1', true),
  claudeUse('e2', 'Bash', { command: 'grep -rn needle src' }), claudeResult('e2'),
]);
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-explore', transcript_path: exploreTranscript }), {},
  'an exploratory command changing result is not a repair');
const shadowTranscript = await writeTranscript('cc-shadow', claudeRepair);
assert.deepEqual(claude({ hook_event_name: 'Stop', session_id: 'cc-shadow', transcript_path: shadowTranscript }, 'shadow'), {},
  'shadow mode never continues the turn');
assert.ok(!(await metrics()).some((record) => /^capture-(prompt|outcome)$/.test(record.kind)), 'retired questions must generate no new records');

// Codex: prompt read-back and Stop capture through the same core.
assert.match(context(codex({ hook_event_name: 'UserPromptSubmit', session_id: 'cx-recall', prompt: failurePrompt })), /EPIPE when piping export output to head/);
const cxTranscript = await writeTranscript('cx-repair', codexRepair, 'cx-repair');
const cxStop = codex({ hook_event_name: 'Stop', session_id: 'cx-repair', transcript_path: cxTranscript, last_assistant_message: 'Tests pass now.' });
assert.notEqual(cxStop.decision, 'block', 'lesson capture is never a completion gate');
assert.notEqual(codex({ hook_event_name: 'Stop', session_id: 'cx-repair', transcript_path: cxTranscript, stop_hook_active: true, last_assistant_message: 'lesson: none - trivial.' }).decision, 'block');
assert.notEqual(codex({ hook_event_name: 'Stop', session_id: 'cx-shadow', transcript_path: await writeTranscript('cx-shadow', codexRepair, 'cx-shadow') }, 'shadow').decision, 'block');

// Cursor: per-tool recording; a failed command triggers failure read-back.
const shell = (command, exitCode) => ({ hook_event_name: 'postToolUse', conversation_id: 'cu-repair', tool_name: 'Shell', tool_input: { command }, tool_output: JSON.stringify({ exitCode, stdout: '' }) });
assert.match(context(cursor(shell('node scripts/export.mjs --pipe', 1))), /experience recall[\s\S]*DBG-20260919-EPIPE00001] Export stream closes early under pipe/);
cursor({ hook_event_name: 'postToolUseFailure', conversation_id: 'cu-repair', tool_name: 'Shell', tool_input: { command: 'npm test' }, error_message: 'exit 1', failure_type: 'error' });
cursor(shell('npm test', 0));
const cuStop = cursor({ hook_event_name: 'stop', conversation_id: 'cu-repair', status: 'completed', loop_count: 0 });
assert.equal(cuStop.followup_message, undefined, 'Cursor never requires lesson work');
cursor({ hook_event_name: 'afterAgentResponse', conversation_id: 'cu-repair', text: 'lesson: none — config typo.' });
assert.deepEqual(cursor({ hook_event_name: 'stop', conversation_id: 'cu-repair', status: 'completed', loop_count: 1 }), {});
assert.equal((await metrics()).filter((record) => record.host === 'cursor' && record.kind === 'capture-outcome' && record.outcome === 'declined').length, 0);

// --- metrics command -----------------------------------------------------
const report = await experienceLoopMetrics({ root: workspace, sinceDays: 7, now: new Date('2026-09-25T00:00:00Z'), env: baseEnv });
assert.equal(report.projects.adopted, 1);
assert.equal(report.projects.withLessons, 1);
assert.equal(report.projects.lessonTotal, 5);
assert.equal(report.projects.newLessons, 2, 'lessons dated inside the window are new');
assert.equal(report.projects.newDebugCases, 1);
const liveReport = await experienceLoopMetrics({ root: workspace, env: baseEnv });
assert.equal(liveReport.loop.capture.promptsEmitted, 0, 'experience measurement cannot require another turn');
assert.equal(liveReport.loop.capture.promptsShadow, 0, 'retired questions have no hypothetical new prompts');
assert.equal(liveReport.loop.capture.captured, 0, 'no capture question was emitted');
assert.ok(liveReport.loop.recall.injectedSessions >= 3);
assert.equal(liveReport.loop.recall.citedSessions, 1);
assert.ok(liveReport.loop.recall.citationRate > 0);

const legacyEnv = { ...baseEnv, DEVRULES_EXPERIENCE_LOOP: 'active' };
const legacyState = loadExperienceSession('codex', 'legacy-question', project, legacyEnv);
legacyState.prompt = { writesAtPrompt: 0, emitted: true, outcome: null };
saveExperienceSession('codex', 'legacy-question', legacyState, legacyEnv);
experienceStop({ host: 'codex', sessionKey: 'legacy-question', repoRoot: project, rulesDir, assistantText: 'Finished.', env: legacyEnv });
assert.equal(loadExperienceSession('codex', 'legacy-question', project, legacyEnv).prompt, undefined);
assert.ok(!(await metrics()).some((record) => /^capture-(prompt|outcome)$/.test(record.kind)), 'legacy questions cannot classify new replies as unanswered');

await fs.rm(temp, { recursive: true, force: true });
console.log('experience-loop-selftest: pass');
