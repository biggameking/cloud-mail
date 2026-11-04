#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ReceiptCache,
  catalogCandidates,
  compactRouteReceipt,
  latestUserText,
  loadRouteAssets,
  projectSkillCandidates,
  renderRouteContext,
} from '../integrations/deepseek-harness/package/src/adapter-core.mjs';
import { foldGoalSession, goalGuardReason } from '../integrations/deepseek-harness/package/src/goal-policy-core.mjs';
import {
  applyGoalEvent,
  createGoalCheckpointEvent,
  createGoalCreatedEvent,
  createProofObservedEvent,
  emptyGoalRuntimeState,
} from '../integrations/deepseek-harness/package/lib/goal/index.mjs';
import { activateDsh, auditDsh, planInstallDsh, uninstallDsh } from './devrules-lib/global-dsh.mjs';
import { replaceManagedDirectory } from './devrules-lib/managed-directory-install.mjs';
import { apply as applyDshAdapter } from '../integrations/deepseek-harness/package/src/index.mjs';
import { invalidateGoalEvidence } from '../integrations/deepseek-harness/package/src/goal-policy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function eventEnvelope(event, seq) { return { type: 'devrules-goal/change', seq, time: event.at, data: { event } }; }
async function waitUntil(predicate, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out waiting for observed workspace mutation');
}

async function main() {
  const index = {
    schemaVersion: 1, status: 'ready', catalogDigest: 'sha256:catalog',
    skills: [
      { name: 'agent-reach', description: 'internet', activation: 'hot', instructionPath: '/skills/agent-reach/SKILL.md', closureDigest: 'a', skillMdDigest: 'b', profiles: ['core'] },
      { name: 'novel-writing', description: 'novel', activation: 'cold', instructionPath: '/skills/novel-writing/SKILL.md', closureDigest: 'c', skillMdDigest: 'd', profiles: ['writing'] },
    ],
  };
  const candidates = catalogCandidates(index);
  assert.equal(candidates[0].invocation.modelInvocable, true);
  assert.equal(candidates[1].invocation.modelInvocable, false);
  assert.equal(candidates[1].invocation.userInvocable, true);
  assert.throws(() => catalogCandidates({ status: 'stale' }), /unavailable or incompatible/);

  const query = latestUserText([{ source: { kind: 'plugin' }, content: 'ignore' }, { source: { kind: 'user' }, content: [{ type: 'text', text: '联网调研' }] }]);
  assert.equal(query, '联网调研');
  const receipt = compactRouteReceipt(
    { routes: [{ id: 'research', reads: ['rules/research.md'] }] },
    { catalogDigest: 'sha256:catalog', selected: [{ skillId: 'agent-reach', instructionPath: '/skills/agent-reach/SKILL.md', closureDigest: 'a' }] },
    query,
  );
  assert.match(renderRouteContext(receipt), /required-read: rules\/research.md/);
  const candidateReceipt = compactRouteReceipt({}, {
    status: 'candidates', selected: [{ skillId: 'novel-writing', instructionPath: '/skills/novel-writing/SKILL.md', closureDigest: 'c' }],
  }, 'write a novel');
  assert.match(renderRouteContext(candidateReceipt), /skill-candidate: novel-writing/);
  assert.doesNotMatch(renderRouteContext(candidateReceipt), /\nskill: novel-writing/);
  assert.equal(compactRouteReceipt({}, { selected: [] }, 'hello'), null);
  const cache = new ReceiptCache(1);
  cache.set('a', 1); cache.set('b', 2);
  assert.equal(cache.get('a'), undefined);

  const project = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-project.'));
  await fs.symlink(ROOT, path.join(project, 'devrules'), process.platform === 'win32' ? 'junction' : 'dir');
  await fs.mkdir(path.join(project, '.dsh', 'skills', 'local-check'), { recursive: true });
  await fs.writeFile(path.join(project, '.dsh', 'skills', 'local-check', 'SKILL.md'), '---\nname: local-check\ndescription: Check this project.\n---\nDo it.\n');
  const fixtureSkill = path.join(project, 'fixture-agent-reach', 'SKILL.md');
  await fs.mkdir(path.dirname(fixtureSkill), { recursive: true });
  await fs.writeFile(fixtureSkill, '---\nname: agent-reach\ndescription: governed research\n---\nMUST USE when user wants to research official sources.\n');
  const fixtureSkills = ['agent-reach', 'review-fixture', 'routing-fixture', 'proof-fixture', 'web-fixture', 'goal-fixture', 'audit-fixture']
    .map((name) => ({
      name, description: `${name} description`, activation: 'hot', instructionPath: fixtureSkill,
      closureDigest: `closure-${name}`, skillMdDigest: `skill-${name}`, profiles: ['core'],
    }));
  const fakeCli = path.join(project, 'fake-devrules.mjs');
  const fakeCliSource = `#!/usr/bin/env node
const args = process.argv.slice(2).filter((value) => value !== '--json');
const index = ${JSON.stringify({ schemaVersion: 1, status: 'ready', catalogDigest: 'sha256:fixture-catalog', skills: fixtureSkills })};
let output;
if (args[0] === 'skills' && args[1] === 'dispatch' && args[2] === 'index') output = index;
else if (args[0] === 'skills' && args[1] === 'dispatch' && args[2] === 'route') output = {
  status: 'selected', catalogDigest: index.catalogDigest,
  selected: [{ skillId: 'agent-reach', instructionPath: ${JSON.stringify(fixtureSkill)}, closureDigest: 'closure-agent-reach' }],
};
else if (args[0] === 'routing' && args[1] === 'query') output = {
  schemaVersion: 1, catalogDigest: 'sha256:fixture-routing', routes: [{ id: 'research', reads: [] }], requiredReads: [],
};
else throw new Error('unsupported fixture command: ' + args.join(' '));
process.stdout.write(JSON.stringify(output));
`;
  await fs.writeFile(fakeCli, fakeCliSource, { mode: 0o700 });
  const local = await projectSkillCandidates(project);
  assert.equal(local.length, 1);
  assert.equal(local[0].invocation.modelInvocable, true);
  const loaded = await loadRouteAssets({ requiredReads: [], skills: [{ skillId: 'local-check', instructionPath: local[0].path, selection: 'selected' }] }, project);
  assert.match(loaded[0].content, /Check this project/);
  const sourceRead = await loadRouteAssets({ requiredReads: ['devrules/workflows/code-review.md'], skills: [] }, ROOT);
  assert.match(sourceRead[0].content, /Adaptive Code Review/);

  let state = emptyGoalRuntimeState();
  const created = createGoalCreatedEvent(state, { id: 'g1', objective: 'ship', acceptanceCriteria: ['tests pass'], at: 1 });
  state = applyGoalEvent(state, created);
  const session = {
    header: { cwd: project },
    events: [eventEnvelope(created, 0)],
    append(type, data) {
      this.events.push({ type, seq: this.events.length, time: data.event.at, data });
    },
  };
  const agent = { session };
  assert.match(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }), /missing current evidence/);
  const proof = createProofObservedEvent(state, { receiptId: 'r1', kind: 'test', summary: 'pass', success: true, at: 2 });
  state = applyGoalEvent(state, proof); session.events.push(eventEnvelope(proof, 1));
  const checkpoint = createGoalCheckpointEvent(state, {
    phase: 'verify', summary: 'verified', turnId: 't1',
    acceptanceEvidence: [{ criterionId: 'criterion-1', receiptId: 'r1', summary: 'pass', verifier: 'test runner' }], at: 3,
  });
  state = applyGoalEvent(state, checkpoint); session.events.push(eventEnvelope(checkpoint, 2));
  assert.equal(foldGoalSession(session).goal.id, 'g1');
  assert.equal(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }), undefined);

  const listeners = new Map();
  const disposers = [];
  let providerFactory;
  const stubContext = {
    skills: { registerProvider(factory) { providerFactory = factory; return () => {}; } },
    tools: { guard() { return () => {}; }, register() { return () => {}; } },
    goals: { get() { return undefined; } },
    on(name, listener) { listeners.set(name, listener); return () => listeners.delete(name); },
    effect(setup) { const dispose = setup(); disposers.push(dispose); return dispose; },
  };
  applyDshAdapter(stubContext, { command: fakeCli, timeoutMs: 10_000 });
  const control = { signal: new AbortController().signal, invalidate() {} };
  const provider = providerFactory(control);
  const observedCatalog = await provider.list({ cwd: project, signal: control.signal });
  assert.equal(observedCatalog.filter((entry) => entry.metadata?.activation === 'hot').length, 7);
  assert.ok(observedCatalog.some((entry) => entry.name === 'agent-reach' && entry.invocation.modelInvocable));
  const preStep = listeners.get('agent/pre-step');
  const entered = await preStep({
    agent,
    messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '请联网调研 DeepSeek Harness 官方文档' }] }],
    signal: control.signal,
  }, async () => ({ kind: 'enter', messages: [] }));
  assert.equal(entered.kind, 'enter');
  assert.match(entered.messages.at(-1).content[0].text, /skill: agent-reach/);
  assert.ok(entered.messages.some((message) => /empty ready queue while the terminal outcome is unfinished is a planning step/.test(message.content[0].text)),
    'an active devrules Goal carries the shared execution discipline on DSH');
  assert.match(entered.messages.at(-1).content[0].text, /MUST USE when user wants to/);
  assert.ok(Object.isFrozen(entered.messages.at(-1).content));
  assert.match(
    goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }) || '',
    /stale evidence/,
  );
  const refreshedProof = createProofObservedEvent(foldGoalSession(session), {
    receiptId: 'r2', kind: 'test', summary: 'pass after observer readiness', success: true, at: 4,
  });
  state = applyGoalEvent(foldGoalSession(session), refreshedProof);
  session.events.push(eventEnvelope(refreshedProof, session.events.length));
  const refreshedCheckpoint = createGoalCheckpointEvent(state, {
    phase: 'verify', summary: 'verified after observer readiness', turnId: 't2',
    acceptanceEvidence: [{ criterionId: 'criterion-1', receiptId: 'r2', summary: 'pass', verifier: 'test runner' }], at: 5,
  });
  session.events.push(eventEnvelope(refreshedCheckpoint, session.events.length));
  assert.equal(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }), undefined);
  await fs.writeFile(path.join(project, '.dsh', 'skills', 'local-check', 'external-change.txt'), 'changed outside a DSH tool\n');
  await waitUntil(() => /stale evidence/.test(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }) || ''));
  const startupState = foldGoalSession(session);
  const steadyObservedAt = Math.max(6, startupState.evidenceStaleAt + 1);
  const steadyProof = createProofObservedEvent(startupState, {
    receiptId: 'r3', kind: 'test', summary: 'pass after observer startup coverage', success: true, at: steadyObservedAt,
  });
  state = applyGoalEvent(startupState, steadyProof);
  session.events.push(eventEnvelope(steadyProof, session.events.length));
  const steadyCheckpoint = createGoalCheckpointEvent(state, {
    phase: 'verify', summary: 'verified after observer startup coverage', turnId: 't3',
    acceptanceEvidence: [{ criterionId: 'criterion-1', receiptId: 'r3', summary: 'pass', verifier: 'test runner' }],
    at: steadyObservedAt + 1,
  });
  session.events.push(eventEnvelope(steadyCheckpoint, session.events.length));
  assert.equal(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }), undefined);
  await fs.writeFile(path.join(project, '.dsh', 'skills', 'local-check', 'steady-change.txt'), 'changed after observer startup coverage\n');
  await waitUntil(() => /stale evidence/.test(goalGuardReason({ name: 'update_goal', arguments: { action: 'complete' }, agent }) || ''));
  assert.equal(invalidateGoalEvidence(agent, 'duplicate external workspace edit'), false);
  for (const dispose of disposers.reverse()) dispose();

  const dshHome = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-install.'));
  const userFile = path.join(dshHome, 'user-owned.txt');
  await fs.writeFile(userFile, 'preserve byte-for-byte\n');
  const actions = [];
  await planInstallDsh(ROOT, dshHome, actions);
  assert.equal(actions.length, 2);
  for (const action of actions) await replaceManagedDirectory(action);
  assert.ok((await auditDsh(ROOT, dshHome)).every((check) => check.ok));
  const variantRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-template-variant.'));
  const variantIntegration = path.join(variantRoot, 'integrations', 'deepseek-harness');
  await fs.mkdir(path.dirname(variantIntegration), { recursive: true });
  await fs.cp(path.join(ROOT, 'integrations', 'deepseek-harness'), variantIntegration, { recursive: true });
  const variantManifestPath = path.join(variantIntegration, 'package', 'package.json');
  const variantManifest = JSON.parse(await fs.readFile(variantManifestPath, 'utf8'));
  variantManifest.version = '0.1.0-private.rollback-fixture';
  await fs.writeFile(variantManifestPath, `${JSON.stringify(variantManifest, null, 2)}\n`);
  const update = [];
  await planInstallDsh(variantRoot, dshHome, update);
  assert.equal(update.length, 1);
  for (const action of update) await replaceManagedDirectory(action);
  assert.ok((await auditDsh(variantRoot, dshHome)).every((check) => check.ok));
  const rollback = [];
  await planInstallDsh(ROOT, dshHome, rollback);
  assert.equal(rollback.length, 1);
  for (const action of rollback) await replaceManagedDirectory(action);
  assert.ok((await auditDsh(ROOT, dshHome)).every((check) => check.ok));
  await assert.rejects(() => activateDsh(ROOT, dshHome, process.execPath), /DSH compatibility is incompatible/);
  const repeat = [];
  await planInstallDsh(ROOT, dshHome, repeat);
  assert.equal(repeat.length, 0);
  await uninstallDsh(dshHome);
  assert.equal(await fs.readFile(userFile, 'utf8'), 'preserve byte-for-byte\n');

  const baseline = JSON.parse(await fs.readFile(path.join(ROOT, 'integrations', 'deepseek-harness', 'baseline', 'observation.json'), 'utf8'));
  const preset = await fs.readFile(path.join(ROOT, 'integrations', 'deepseek-harness', 'presets', 'devrules-standard', 'agent.cordis.yml'), 'utf8');
  assert.equal(hash(preset), baseline.managedPreset.sha256);
  assert.match(preset, /id: skill-filesystem\n  name: '@deepseek-ai\/dsh-skill-filesystem'\n  disabled: true/);
  assert.equal(baseline.skills.metrics.hot.skillCount, 7);
  assert.ok(baseline.skills.metrics.hot.catalogBytes < baseline.skills.metrics.full.catalogBytes);

  for (const name of [
    'autonomy-events.mjs', 'blocker-decision.mjs', 'constraint-admission.mjs', 'orchestrator-autonomy.mjs',
    'accounting.mjs', 'continuation.mjs', 'contract.mjs', 'evidence-gate.mjs', 'index.mjs',
    'managed-run.mjs', 'orchestrator.mjs', 'product-delta.mjs', 'progress-guard.mjs', 'replay.mjs', 'state-machine.mjs', 'state-machine-support.mjs', 'event-creators.mjs',
    'strict-claims.mjs', 'tool-visibility.mjs', 'ui-acceptance.mjs', 'waiting.mjs',
  ]) {
    const source = await fs.readFile(path.join(ROOT, 'scripts', 'devrules-lib', 'goal', name), 'utf8');
    const built = await fs.readFile(path.join(ROOT, 'integrations', 'deepseek-harness', 'package', 'lib', 'goal', name), 'utf8');
    assert.equal(built, source, `generated Goal kernel drifted: ${name}`);
  }
  for (const name of [
    'contract.mjs', 'graph.mjs', 'index.mjs', 'runtime.mjs', 'runtime-support.mjs',
    'schema.mjs', 'store.mjs', 'workspace.mjs',
  ]) {
    const source = await fs.readFile(path.join(ROOT, 'scripts', 'devrules-lib', 'orchestration', name), 'utf8');
    const built = await fs.readFile(path.join(ROOT, 'integrations', 'deepseek-harness', 'package', 'lib', 'orchestration', name), 'utf8');
    assert.equal(built, source, `generated orchestration kernel drifted: ${name}`);
  }
  assert.equal(
    await fs.readFile(path.join(ROOT, 'integrations', 'deepseek-harness', 'package', 'lib', 'safe-files.mjs'), 'utf8'),
    await fs.readFile(path.join(ROOT, 'scripts', 'devrules-lib', 'safe-files.mjs'), 'utf8'),
    'generated safe-files support drifted',
  );

  await Promise.all([
    fs.rm(project, { recursive: true, force: true }),
    fs.rm(dshHome, { recursive: true, force: true }),
    fs.rm(variantRoot, { recursive: true, force: true }),
  ]);
  console.log('DeepSeek Harness integration self-test passed');
}

await main();
