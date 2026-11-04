#!/usr/bin/env node
// Full command-owner source + real matcher/judgment modules. Only inventory,
// manifest, profile and registry dependencies are fixture doubles, not a full CLI acceptance.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hash = value => `sha256:${crypto.createHash('sha256').update(value).digest('hex')}`;
const descriptors = [
  ['develop-game', 'Implement one accepted game work package.'],
  ['code-reviewer', 'Review local code and diffs.'],
  ['plan-game-production', 'Plan a game production project.'],
];
async function harness(run) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skill-route-command-')));
  const write = async (relative, data) => { const p = path.join(root, relative); await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data); };
  try {
    for (const file of ['scripts/devrules-lib/skills-router.mjs', 'scripts/devrules-lib/skills-route-judgment.mjs',
      'scripts/devrules-lib/retrospective-privacy.mjs', 'hooks/skill-dispatch.mjs', 'hooks/prompt-routing-scope.mjs']) {
      await write(file, await fs.readFile(path.join(ROOT, file)));
    }
    const skills = descriptors.map(([skillId, description]) => ({ skillId, name: skillId, description,
      instructionPath: `/authority/${skillId}/SKILL.md`, trust: { status: 'review' }, activation: 'cold',
      activationPolicy: 'auto', verification: 'sealed-closure', closureDigest: hash(skillId),
      skillMdDigest: hash(skillId + 'body'), profiles: ['core'] }));
    const fixture = { manifest: { skills: skills.map(s => ({ ...s, provenance: { kind: 'fixture' } })) },
      profile: { status: 'active', activeProfiles: ['core'], activeSkills: ['code-reviewer'] },
      config: { skills: { profiles: [], required: [] } },
      index: { schemaVersion: 1, status: 'ready', catalogDigest: hash('catalog'), sealedCatalogDigest: hash('seal'),
        profileDigest: hash('profile'), activeProfiles: ['core'], skills, blocked: [], unavailable: [],
        governanceMode: 'fixture-governed', activationPolicies: { auto: 3, explicitOnly: 0 }, dormantSkillCount: 0 } };
    const save = () => write('fixture.json', JSON.stringify(fixture)); await save();
    const reader = "import fs from 'node:fs/promises';\nconst data = async () => JSON.parse(await fs.readFile(new URL('../../fixture.json', import.meta.url), 'utf8'));\n";
    await write('scripts/devrules-lib/fs-actions.mjs', 'export const normalizeRel = v => v;\n');
    await write('scripts/devrules-lib/skills-inventory.mjs', "export const resolveSkillsLocation = () => ({authorityRoot:'/fixture'}); export const normalizeSkillId = v => v; export const collectSkillsInventory = async () => ({definitions:[]});\n");
    await write('scripts/devrules-lib/skills-manifest.mjs', reader + 'export const readSkillsManifest = async () => ({manifest:(await data()).manifest});\n');
    await write('scripts/devrules-lib/skills-profiles.mjs', reader + "export const buildSkillsProfileStatus = async () => (await data()).profile; export const resolveNamedSkillProfiles = async () => ['code-reviewer'];\n");
    await write('scripts/devrules-lib/skills-registry.mjs', reader + "export const buildSkillsRegistry = async () => { const fixture = await data(); if (fixture.registryMutation) { fixture.index.skills[0].description += ' Registry-time change.'; fixture.registryMutation = false; await fs.writeFile(new URL('../../fixture.json', import.meta.url), JSON.stringify(fixture)); } return {}; }; export const recommendHostSkills = async () => [{invocation:'$host:fixture',score:1,path:'fixture-host',readOnly:true}];\n");
    await write('scripts/devrules-lib/skills-dispatch-command.mjs', reader + "export const buildSkillsDispatchIndex = async () => (await data()).index; export const commandSkillsDispatchResolve = async () => { throw new Error('fixture must not activate or resolve a new skill'); };\n");
    await write('scripts/devrules-lib/repo-config.mjs', reader + 'export const loadRepoConfig = async () => ({malformed:false,config:(await data()).config});\n');
    const api = await import(pathToFileURL(path.join(root, 'scripts/devrules-lib/skills-router.mjs')));
    await run({ root, fixture, save, api, write });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
const context = 'Accepted game package: implement combat now; code review is the subsequent step. Keep all publication permissions unchanged.';
async function planned(h) {
  return h.api.buildSkillRoute('继续推进', { repo: h.root, 'judgment-request': true, 'intent-context': context });
}
async function capture(h, request, name = 'develop-game') {
  const file = path.join(h.root, 'model-result.json');
  await fs.writeFile(file, JSON.stringify({ schemaVersion: 1, kind: 'skill_route_judgment_result',
    createdAt: request.createdAt, requestDigest: request.requestDigest,
    provider: { id: 'fixture-host', model: 'fixture-model-v1' },
    choice: name === 'unknown' ? 'unknown' : request.candidates.find(c => c.skillId === name).choice }));
  return { repo: h.root, 'intent-context': context, 'judgment-result': file };
}
test('actual route command owner prepares and consumes a result through its existing recommendations', async () => harness(async h => {
  const oldFetch = global.fetch; global.fetch = () => { throw new Error('no ambient network'); };
  try {
    const initial = await planned(h); assert.equal(initial.routeStatus, 'no-match');
    assert.equal(initial.judgment.status, 'prepared');
    assert.ok(initial.judgment.request.candidates.some(c => c.skillId === 'develop-game'), 'cold but automatic governed Skill stays discoverable');
    const options = await capture(h, initial.judgment.request);
    let emitted;
    const output = await h.api.commandSkillsRoute({ ...options, query: '继续推进', json: true }, { output: v => { emitted = v; } });
    assert.equal(output, emitted); assert.equal(output.count, 1); assert.equal(output.routeStatus, 'candidates');
    assert.equal(output.recommendations[0].skillId, 'develop-game');
    assert.equal(output.recommendations[0].resolveCommand, 'devrules skills dispatch resolve --skill develop-game --json');
    assert.equal(output.recommendations[0].provenance.kind, 'fixture');
    assert.equal(output.recommendations[0].trust.status, 'review');
    assert.equal(output.hostCapabilities[0].invocation, '$host:fixture');
    assert.equal(output.judgment.executionAuthorized, false);
  } finally { global.fetch = oldFetch; }
}));
test('no flag preserves the original response shape and ignores contextual routing hints', async () => harness(async h => {
  const old = await h.api.buildSkillRoute('继续推进', { repo: h.root });
  const contextual = await h.api.buildSkillRoute('继续推进', { repo: h.root, 'intent-context': context });
  assert.deepEqual(old, contextual);
  assert.equal(old.count, 0); assert.equal(Object.hasOwn(old, 'judgment'), false);
  const exact = await h.api.buildSkillRoute('使用 $code-reviewer', { repo: h.root });
  assert.equal(exact.routeStatus, 'selected'); assert.equal(exact.recommendations[0].skillId, 'code-reviewer');
}));
test('the command rejects stale content and profile changes, not only forged response syntax', async () => harness(async h => {
  const p = await planned(h); const options = await capture(h, p.judgment.request);
  h.fixture.index.skills[0].closureDigest = hash('new bytes'); await h.save();
  const output = await h.api.buildSkillRoute('继续推进', options);
  assert.equal(output.judgment.reason, 'source-changed'); assert.equal(output.count, 0);
}));
test('only explicit profiles narrow the candidate pool; required Skills are not a deny list', async () => harness(async h => {
  h.fixture.config.skills.required = ['code-reviewer']; await h.save();
  let p = await planned(h);
  assert.deepEqual(p.judgment.request.candidates.map(c => c.skillId), ['code-reviewer', 'develop-game', 'plan-game-production']);
  h.fixture.config.skills.required = []; await h.save();
  p = await h.api.buildSkillRoute('继续推进', { repo: h.root, profiles: 'review-only', 'judgment-request': true, 'intent-context': context });
  assert.deepEqual(p.judgment.request.candidates.map(c => c.skillId), ['code-reviewer']);
}));
test('unknown in the command does not turn a context into automatic selection', async () => harness(async h => {
  const p = await planned(h); const options = await capture(h, p.judgment.request, 'unknown');
  const output = await h.api.buildSkillRoute('继续推进', options);
  assert.equal(output.judgment.status, 'abstain'); assert.equal(output.count, 0);
}));
test('existing manifest and profile owner failures still block routing', async () => harness(async h => {
  h.fixture.manifest = null; await h.save();
  await assert.rejects(planned(h), /sealed authority manifest/);
}));

test('optional command output never echoes a recognized secret from the raw query', async () => harness(async h => {
  await assert.rejects(h.api.buildSkillRoute('检查代码，password=fixture-secret-value', {
    repo: h.root, 'judgment-request': true, 'intent-context': context,
  }), /sensitive-material/);
}));
test('optional command output does not expose a rejected sensitive Skill description through baseline recommendations', async () => harness(async h => {
  h.fixture.index.skills[1].description = 'Review code. password=fixture-secret-value'; await h.save();
  await assert.rejects(h.api.buildSkillRoute('检查代码', {
    repo: h.root, 'judgment-request': true, 'intent-context': context,
  }), /sensitive-material/);
}));

// The async host scan is unrelated to the semantic result; it must finish before
// reading the final governed catalog and publishing a newly judged receipt.
test('catalog drift during the async host inventory scan cannot publish old model advice', async () => harness(async h => {
  const p = await planned(h); const options = await capture(h, p.judgment.request);
  h.fixture.registryMutation = true; await h.save();
  const output = await h.api.buildSkillRoute('继续推进', options);
  assert.equal(output.judgment.reason, 'source-changed');
  assert.equal(output.count, 0);
}));

test('declaring a required Skill does not prohibit other optional governed Skills', async () => harness(async h => {
  h.fixture.config.skills.required = ['code-reviewer'];
  h.fixture.config.skills.optional = ['develop-game']; await h.save();
  const p = await planned(h);
  assert.ok(p.judgment.request.candidates.some(c => c.skillId === 'develop-game'));
}));
test('changed project Skill declarations invalidate earlier advice even if the eligible catalog is unchanged', async () => harness(async h => {
  const p = await planned(h); const options = await capture(h, p.judgment.request);
  h.fixture.config.skills.optional = ['develop-game']; await h.save();
  assert.equal((await h.api.buildSkillRoute('继续推进', options)).judgment.reason, 'source-changed');
}));
