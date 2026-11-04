#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGoalRoundControl } from '../hooks/pi-goal-round-control.mjs';
import { goalFixture } from './watcher-goal-test-support.mjs';
const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const digest = (value) => JSON.stringify(value);


test('round guard rejects user/session/claim changes before starting a tool', async () => {
  const state = { version: 1 }; let session = true; let allowed = true; let writes = 0;
  const guard = createGoalRoundControl({ getState: () => state, digest, sessionCurrent: () => session,
    beforeEffect: async () => { if (!allowed) throw new Error('claim withdrawn'); } });
  const tool = guard.wrapTool({ execute: async () => { writes++; } });
  state.version++; await assert.rejects(tool.execute(), /state changed/); state.version--;
  session = false; await assert.rejects(tool.execute(), /session changed/); session = true;
  allowed = false; await assert.rejects(tool.execute(), /claim withdrawn/); allowed = true;
  await tool.execute(); assert.equal(writes, 1);
});

test('late cancelled effects drain before quiescence is reported', async () => {
  const c = new AbortController(); let release; let entered;
  const ready = new Promise((r) => { entered = r; }); const wait = new Promise((r) => { release = r; });
  const guard = createGoalRoundControl({ getState: () => ({}), digest, signal: c.signal });
  const work = guard.wrapTool({ execute: async () => { entered(); await wait; return 'effect-finished'; } }).execute();
  work.catch(() => {}); await ready; c.abort(); let drained = false;
  const draining = guard.drain().then(() => { drained = true; });
  await sleep(5); assert.equal(drained, false); release();
  await assert.rejects(work); await draining; assert.equal(drained, true);
});

test('lease loss during an async pre-effect check rejects without a side effect', async () => {
  const state = { version: 1 }; let writes = 0;
  const guard = createGoalRoundControl({ getState: () => state, digest,
    beforeEffect: async () => { await sleep(1); state.version++; } });
  await assert.rejects(guard.wrapTool({ execute: async () => { writes++; } }).execute(), /state changed/);
  assert.equal(writes, 0);
});

// Load the actual bridge in a temporary module projection. Only model/DAG
// transport and candidate-event production are replaced by deterministic
// fixtures. Its guard, observer, child-process Git checks/apply and readback
// execute unchanged. These tests make no real provider/SDK-runtime claim.
async function bridgeFixture(t) {
  const f = await goalFixture(t); const projection = path.join(f.temp, 'projection');
  await fs.mkdir(path.join(projection, 'goal'), { recursive: true });
  await fs.mkdir(path.join(projection, 'orchestration'));
  for (const name of ['pi-goal-orchestration-controller.mjs', 'pi-goal-round-control.mjs']) await fs.copyFile(path.join(sourceRoot, 'hooks', name), path.join(projection, name));
  const key = `watcher-round-fixture-${f.temp}`;
  const fixture = { runRound: null, invokeFreshRole: null, candidate: null, gate: { ok: false }, observations: [] };
  globalThis[key] = fixture; t.after(() => { delete globalThis[key]; });
  const retrieve = `const fixture = globalThis[${JSON.stringify(key)}];`;
  await fs.writeFile(path.join(projection, 'goal/orchestrator.mjs'), `${retrieve}\nexport const createGoalOrchestrator = (options) => ({ runRound: (input) => fixture.runRound(options, input) });\n`);
  await fs.writeFile(path.join(projection, 'goal/index.mjs'), `${retrieve}
export const STRICT_GATE_ACTOR_ID = 'devrules-goal-gate-v2';
export const compileUiAcceptanceMatrix = () => { throw new Error('no fixture UI runtime'); };
export const createGoalEditedEvent = () => { throw new Error('not used'); };
export const createStrictClaimsRegisteredEvent = () => { throw new Error('not used'); };
export const evaluateGoalCompletion = () => fixture.gate;
export const evaluateVerifiedUiAcceptanceEvidence = () => { throw new Error('no fixture UI runtime'); };
export const createStrictCandidatePromotedEvent = (_state, event) => ({ kind: 'promotion', promotion: event.promotion });
`);
  await fs.writeFile(path.join(projection, 'orchestration/index.mjs'), `import crypto from 'node:crypto';
export const orchestrationDigest = (value) => 'sha256:' + crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const createGitWorktreeAdapter = () => ({});
`);
  await fs.writeFile(path.join(projection, 'pi-declarative-orchestration-controller.mjs'), `import path from 'node:path';
export const PI_ORCHESTRATION_SCOPED_TOOLS = { read: 'read', write: 'write' };
export async function scopedPath(root, relative, allowed) {
  if (!allowed.includes(relative)) throw new Error('not in fixture allowed paths');
  return { root, relative, absolute: path.join(root, relative) };
}
export const scopedToolDefinitions = () => new Map();
`);
  const git = (...args) => { const r = spawnSync('git', ['-C', f.root, ...args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  git('init', '-q'); git('config', 'user.name', 'Watcher Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  git('add', '.'); git('commit', '-qm', 'fixture base'); const revision = git('rev-parse', 'HEAD').trim();
  await fs.writeFile(f.filename, 'accepted\n'); const patch = git('diff', '--binary'); git('restore', 'source.txt');
  fixture.candidate = { patch, patchDigest: 'sha256:' + 'a'.repeat(64), baseRevision: revision, changedPaths: ['source.txt'] };
  const persisted = [];
  const controller = { ...f.controller, persist: (event) => {
    persisted.push(event);
    if (event.kind === 'candidate') f.state.strict.pendingCandidate = { identity: 'candidate-fixture', patchDigest: fixture.candidate.patchDigest, changedPaths: ['source.txt'] };
    if (event.kind === 'promotion') f.state.strict.pendingCandidate = null;
    f.state.goal.updatedAt++;
    fixture.onPersist?.(event);
  }, syncWorkspaceSignature: async () => ({ ready: true }) };
  const orch = { runtime: { store: {} }, invokeFreshRole: (...args) => fixture.invokeFreshRole(...args) };
  fixture.runRound = async () => ({ round: { status: 'candidate-accepted', roundId: 'round-fixture' }, events: [{ kind: 'candidate' }], candidatePatch: fixture.candidate });
  const { createPiGoalOrchestrationBridge } = await import(pathToFileURL(path.join(projection, 'pi-goal-orchestration-controller.mjs')).href);
  const bridge = createPiGoalOrchestrationBridge({}, { goalController: controller, orchestrationController: orch, workspaceAdapter: {} });
  return { ...f, bridge, fixture, persisted, git, run: (control = {}) => bridge.runRound({ allowed_paths: ['source.txt'] }, f.ctx, control) };
}

test('actual candidate promoter applies and reads back only an accepted patch', async (t) => {
  const f = await bridgeFixture(t); const result = await f.run();
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'accepted\n');
  assert.match(result.promotion.repositoryDigest, /^sha256:/); assert.equal(f.persisted.at(-1).kind, 'promotion');
});

test('pause/cancel after candidate acceptance prevents Git promotion and promotion receipt', async (t) => {
  const f = await bridgeFixture(t); const c = new AbortController();
  f.fixture.onPersist = () => c.abort(new Error('pause'));
  await assert.rejects(f.run({ signal: c.signal }), /pause/);
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
  assert.equal(f.persisted.some((event) => event.kind === 'promotion'), false);
});

test('native state mutation during a role blocks every late event and promotion', async (t) => {
  const f = await bridgeFixture(t); f.fixture.runRound = async () => { f.state.goal.objective = 'new user direction'; return { events: [{ kind: 'candidate' }], round: null }; };
  await assert.rejects(f.run(), /state changed/); assert.deepEqual(f.persisted, []);
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
});

test('stale Git revision cannot promote an accepted patch', async (t) => {
  const f = await bridgeFixture(t); f.fixture.candidate.baseRevision = 'f'.repeat(40);
  await assert.rejects(f.run(), /base revision is stale/);
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
});

test('actual static observer gives the evaluator bounded file content, not digest-only evidence', async (t) => {
  const f = await bridgeFixture(t); let readback;
  f.fixture.invokeFreshRole = async (_ctx, input) => {
    const tools = input.toolDefinitions({ contextId: 'independent-context' });
    readback = await tools[0].execute('call', { criterion_id: 'criterion-1', path: 'source.txt' });
    return { actorId: 'independent', contextId: 'independent-context', output: {} };
  };
  f.fixture.runRound = async (options) => {
    await options.invokeRole({ role: 'evaluator', node: { allowedPaths: ['source.txt'] }, workspace: { path: f.root },
      signal: new AbortController().signal, payload: { claims: [{ criterionId: 'criterion-1' }] } });
    return { events: [], round: null };
  };
  await f.run(); assert.equal(readback.isError, undefined);
  assert.equal(readback.details.content, 'pending'); assert.match(readback.details.contentDigest, /^sha256:/);
});

test('reconfiguration and replacement rounds cannot race draining model transport', async (t) => {
  const f = await bridgeFixture(t); let release; let entered;
  const ready = new Promise((r) => { entered = r; }); const done = new Promise((r) => { release = r; });
  f.fixture.invokeFreshRole = async () => { entered(); await done; return { output: {} }; };
  f.fixture.runRound = async (options) => {
    options.invokeRole({ role: 'manager', node: { requiredTools: [] }, workspace: { path: f.root },
      signal: new AbortController().signal, payload: {} }).catch(() => {});
    await ready; throw new Error('transport deadline');
  };
  const first = f.run(); first.catch(() => {}); await ready; await sleep(5);
  assert.throws(() => f.bridge.configureAcceptance({}, f.ctx), /active Goal round/);
  await assert.rejects(f.run(), /active or draining/);
  release(); await assert.rejects(first, /transport deadline/);
});


test('repository context change before promotion cannot retarget the accepted patch', async (t) => {
  const f = await bridgeFixture(t);
  f.fixture.onPersist = () => { f.ctx.cwd = f.temp; };
  await assert.rejects(f.run(), /repository identity changed/);
  assert.equal(await fs.readFile(f.filename, 'utf8'), 'pending');
  assert.equal(f.persisted.some((event) => event.kind === 'promotion'), false);
});
