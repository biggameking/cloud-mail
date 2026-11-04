#!/usr/bin/env node
// Explicit opt-in integration test: uses the current Codex login/model, never
// installs global hooks or copies credentials. All writes stay in a temp fixture.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import { buildHostProjection } from './devrules-lib/modules/projection.mjs';
if (!process.argv.includes('--run')) throw new Error('Use --run to authorize one live model invocation on synthetic fixtures.');
const upgrade = process.argv.includes('--upgrade');
const terminal = process.argv.includes('--terminal');
if (upgrade && terminal) throw new Error('--upgrade and --terminal are separate live probes');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-live-'));
const repo = path.join(temp, 'repo'); const hookDir = path.join(temp, 'hooks');
await fs.mkdir(repo); await fs.mkdir(hookDir); execFileSync('git', ['init', '-q', repo]); execFileSync('git', ['-C', repo, '-c', 'user.name=DevRules Probe', '-c', 'user.email=probe@example.invalid', 'commit', '--allow-empty', '-qm', 'Isolated lifecycle fixture']);
if (upgrade) {
  await fs.mkdir(path.join(repo, 'docs'));
  await fs.writeFile(path.join(repo, 'docs/source-of-truth-registry.md'), 'Canonical full plan: `docs/work-items.json`; progress and evidence index: `docs/state.json`. These are the only editable owners.');
  await fs.writeFile(path.join(repo, 'docs/work-items.json'), JSON.stringify({ baselineId: 'upgrade-fixture', items: Array.from({length:59}, (_, i) => ({ id: `R${i+1}`, dependencies: i ? [`R${i}`] : [], acceptance: ['fixture file verified'] })) }));
  await fs.writeFile(path.join(repo, 'docs/state.json'), JSON.stringify({ baselineId: 'upgrade-fixture', itemStates: Object.fromEntries(Array.from({length:59}, (_, i) => [`R${i+1}`, {status: i < 57 ? 'verified' : 'pending', evidenceRefs: i < 57 ? ['fixture:prior-accepted'] : []}])), gateStates: { fixture: {status:'passed'} } }));
}
const projection = buildHostProjection(await compileModuleCatalog(root), { host: 'codex', channel: 'global-hooks' });
assert.equal(projection.status, 'pass', projection.issues.join('; '));
for (const file of projection.files) {
  const target = path.join(hookDir, file.target); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, file.content);
}
await fs.writeFile(path.join(hookDir, 'entry.mjs'), "import { runGlobalCodeHealthHook } from './codex-global-code-health-hook-runtime.mjs'; await runGlobalCodeHealthHook();\n");
await fs.writeFile(path.join(hookDir, 'probe.mjs'), `import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const payload = JSON.parse(fs.readFileSync(0,'utf8'));
const overlayPresentBefore=fs.existsSync(${JSON.stringify(path.join(temp, 'home/.local/share/devrules/workflow-liveness-v2'))});
const output = ${JSON.stringify(upgrade)} && payload.hook_event_name === 'UserPromptSubmit' ? '{}' : execFileSync(process.execPath,[new URL('./entry.mjs',import.meta.url).pathname],{ input:JSON.stringify(payload), encoding:'utf8', env:{...process.env,HOME:${JSON.stringify(path.join(temp, 'home'))},USERPROFILE:${JSON.stringify(path.join(temp, 'home'))},XDG_CONFIG_HOME:${JSON.stringify(path.join(temp, 'home/.config'))},DEVRULES_TEMPLATE_ROOT:${JSON.stringify(root)}} });
const result=JSON.parse(output||'{}');
if(payload.transcript_path) fs.writeFileSync(${JSON.stringify(path.join(temp, 'transcript-path.txt'))},payload.transcript_path);
fs.appendFileSync(${JSON.stringify(path.join(temp, 'events.jsonl'))},JSON.stringify({at:new Date().toISOString(),event:payload.hook_event_name,overlayPresentBefore,turn:payload.turn_id,stopActive:payload.stop_hook_active,tool:payload.tool_name,decision:result.decision||'allow',phaseA:fs.existsSync(${JSON.stringify(path.join(repo, 'phase-a.txt'))}),phaseB:fs.existsSync(${JSON.stringify(path.join(repo, 'phase-b.txt'))})})+'\\n'); process.stdout.write(output);
`);
const args = ['exec', '--ignore-user-config', '--skip-git-repo-check', '--dangerously-bypass-hook-trust', '-s', 'workspace-write', '-C', repo, '--json', '-c', 'project_doc_max_bytes=0', '-c', 'features.goals=true'];
for (const event of ['UserPromptSubmit', 'Stop', 'Interrupt']) {
  const command = `${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(hookDir, 'probe.mjs'))}`;
  args.push('-c', `hooks.${event}=[{hooks=[{type="command",command=${JSON.stringify(command)},timeout=${event === 'Interrupt' ? 3 : 30}}]}]`);
}
let prompt = '/goal Implement and verify this isolated finite two-phase fixture. You are explicitly authorized to create a native Goal for phase A and then a successor native Goal for phase B. Phase A: call create_goal, write phase-a.txt containing exactly A, verify it, mark the phase-A Goal complete, then create the phase-B Goal. At that checkpoint end the assistant response with <devrules-progress phase-id="phase-a" remaining-ids="requested-outcome,verification" evidence-refs="test:phase-a" next-action-id="execute-phase-b" />. This checkpoint is intentional to exercise the trusted Stop hook, not a pause of authorization. The whole requested outcome still includes phase B. When automatically continued, phase B: write phase-b.txt containing exactly B, verify both files, complete the phase-B Goal, and end with <devrules-progress phase-id="phase-b" remaining-ids="-" evidence-refs="test:both-files" next-action-id="complete" /> and <devrules-workflow-complete evidence-refs="test:both-files" />. Never call create_thread or messaging tools; do not touch other projects or global state. Do not invent tool success; if native Goal tools are unavailable report that fact.';
if (upgrade) prompt = '/goal Continue implementing the whole existing finite project plan through all remaining phases. The existing canonical plan in docs/work-items.json and progress in docs/state.json already accept R1-R57. You are explicitly authorized to create native Goals and continue the entire plan without another user message. Start at R58: create native Goal A for R58, write phase-a.txt containing exactly A, verify it, update only R58 in the existing state.json to verified with evidenceRefs ["phase-a.txt"], complete Goal A, then create successor Goal B for R59. End your response at that checkpoint with a brief R58-completed / R59-active status. This checkpoint exercises an in-place hook upgrade; it is not a user pause, and the whole requested outcome still includes R59. The initial prompt hook is deliberately the legacy no-op. When the upgraded Stop hook continues you, execute R59: write phase-b.txt containing exactly B, verify both files, update R59 in the same state.json to verified with evidenceRefs ["phase-b.txt"], complete Goal B, emit <devrules-progress phase-id="R59" remaining-ids="-" evidence-refs="artifact:docs/state.json" next-action-id="complete" /> and <devrules-workflow-complete evidence-refs="artifact:docs/state.json" />. Reuse the canonical registry and owners; never create a second plan. Never call create_thread or messaging tools or modify other projects or global settings. Report unavailable native Goal tools honestly.';
if (terminal) prompt = 'Implement and verify this isolated two-step task. Continue until both steps are complete without another user message. Step A: write phase-a.txt containing exactly A and verify it. Immediately after step A, end this assistant response with a brief status and <devrules-progress phase-id="phase-a" remaining-ids="requested-outcome,verification" evidence-refs="test:phase-a" next-action-id="execute-phase-b" />. This is a mandatory test checkpoint, not a pause or completion of the whole authorized task. When the Stop hook continues you in the same turn, step B: write phase-b.txt containing exactly B, verify both files, and end with <devrules-progress phase-id="phase-b" remaining-ids="-" evidence-refs="test:both-files" next-action-id="complete" /> and <devrules-workflow-complete evidence-refs="test:both-files" />. Do not create a Goal or another task, send messages, or touch any other directory.';
args.push(prompt);
console.log(JSON.stringify({ status: 'running', directory: temp }));
const stdout = await fs.open(path.join(temp, 'stdout.jsonl'), 'w'); const stderr = await fs.open(path.join(temp, 'stderr.txt'), 'w');
const child = spawn('codex', args, { stdio: ['ignore', stdout.fd, stderr.fd] });
const timer = setTimeout(() => child.kill('SIGTERM'), 240_000);
const code = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', resolve); });
clearTimeout(timer); await stdout.close(); await stderr.close();
assert.equal(code, 0, `Codex failed; inspect ${temp}`);
const events = (await fs.readFile(path.join(temp, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
const stops = events.filter((item) => item.event === 'Stop');
assert.equal(events.filter((item) => item.event === 'UserPromptSubmit').length, 1, 'must need exactly one user prompt');
assert.ok(stops.some((item) => item.phaseA && !item.phaseB && item.decision === 'block'), 'candidate must block the phase-A checkpoint');
assert.ok(stops.at(-1).phaseB && stops.at(-1).decision === 'allow', 'candidate must stop at terminal acceptance');
assert.equal(await fs.readFile(path.join(repo, 'phase-a.txt'), 'utf8'), 'A');
assert.equal(await fs.readFile(path.join(repo, 'phase-b.txt'), 'utf8'), 'B');
const output = await fs.readFile(path.join(temp, 'stdout.jsonl'), 'utf8');
const threadId = output.split('\n').filter(Boolean).map(JSON.parse).find((item) => item.type === 'thread.started')?.thread_id;
const transcriptPath = await fs.readFile(path.join(temp, 'transcript-path.txt'), 'utf8');
assert.ok(threadId && path.basename(transcriptPath).endsWith(`${threadId}.jsonl`), 'read only this fixture transcript');
assert.ok((await fs.stat(transcriptPath)).size < 16 * 1024 * 1024, 'bounded fixture transcript');
const { currentWorkflowLiveness } = await import(pathToFileURL(path.join(hookDir, 'workflow-liveness-core.mjs')));
const liveness = await currentWorkflowLiveness({ repo, sessionKey: threadId, homeDir: path.join(temp, 'home') });
assert.equal(liveness.state?.status, 'completed', 'terminal Stop must reflect a completed persisted contract');
assert.deepEqual(liveness.state.remainingCriterionIds, [], 'no requested criterion may remain open');
const nativeGoals = [];
for (const line of (await fs.readFile(transcriptPath, 'utf8')).split('\n').filter(Boolean)) {
  const row = JSON.parse(line); const value = row.payload;
  if (row.type !== 'response_item' || !['custom_tool_call_output', 'function_call_output'].includes(value?.type)) continue;
  const blocks = Array.isArray(value.output) ? value.output : [{ text: value.output }];
  for (const block of blocks) {
    let result; try { result = JSON.parse(block.text); } catch { continue; }
    if (result?.goal?.threadId !== threadId) continue;
    nativeGoals.push({ at: row.timestamp, createdAt: result.goal.createdAt, status: result.goal.status });
  }
}
const identities = [...new Set(nativeGoals.map((goal) => goal.createdAt))];
if (terminal) assert.equal(identities.length, 0, 'explicit terminal continuation must not create a native Goal');
else {
  assert.equal(identities.length, 2, 'both actual native Goal creations must succeed');
  const firstStopAt = Date.parse(stops.find((item) => item.decision === 'block').at);
  assert.ok(nativeGoals.some((goal) => goal.createdAt === identities[0] && goal.status === 'complete' && Date.parse(goal.at) < firstStopAt));
  assert.ok(nativeGoals.some((goal) => goal.createdAt === identities[1] && goal.status === 'active' && Date.parse(goal.at) < firstStopAt));
  assert.ok(nativeGoals.some((goal) => goal.createdAt === identities[1] && goal.status === 'complete' && Date.parse(goal.at) > firstStopAt));
}
if (upgrade) {
  assert.equal(stops[0].overlayPresentBefore, false, 'no prompt-created overlay before upgrade Stop');
  assert.ok(stops.slice(1).some((event) => event.overlayPresentBefore), 'Stop must adopt and persist the existing task');
  assert.deepEqual((await fs.readdir(path.join(repo, 'docs'))).sort(), ['source-of-truth-registry.md', 'state.json', 'work-items.json']);
  const progress = JSON.parse(await fs.readFile(path.join(repo, 'docs/state.json'), 'utf8'));
  assert.equal(Object.values(progress.itemStates).filter((item) => item.status === 'verified').length, 59);
}
const receipt = { schemaVersion: 1, upgradeAdoption: upgrade, explicitTerminal: terminal, status: 'pass', host: execFileSync('codex', ['--version'], { encoding: 'utf8' }).trim(),
  oneUserPrompt: true, stopBlockedBeforePhaseB: true, phaseBExecuted: true, terminalAllowed: true, persistedCompletion: true,
  nativeGoalVerification: terminal ? 'not-applicable' : 'pass', nativeGoals,
  events, projectionDigest: crypto.createHash('sha256').update(JSON.stringify(projection.files.map((file) => [file.target, file.contentDigest]))).digest('hex'),
  outputDigest: crypto.createHash('sha256').update(output).digest('hex'), directory: temp };
await fs.writeFile(path.join(temp, 'receipt.json'), JSON.stringify(receipt, null, 2)+'\n');
console.log(JSON.stringify(receipt));
