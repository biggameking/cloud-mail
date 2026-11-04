#!/usr/bin/env node
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { routeSkillDispatch, renderSkillDispatchContext } from '../hooks/skill-dispatch.mjs';
import { resolveSkillRouteJudgment, loadSkillRouteJudgmentOptions,
  projectSkillRouteJudgmentResult } from './devrules-lib/skills-route-judgment.mjs';

const NOW = new Date('2026-09-20T10:00:00.000Z');
const hash = s => `sha256:${crypto.createHash('sha256').update(s).digest('hex')}`;
const context = '项目 A：系统规划已接受；现在实现一个战斗工作包，之后再做代码审阅。不要发布，不要重建规划。';
function skill(skillId, description, extra = {}) {
  return { skillId, name: skillId, description, instructionPath: `/private/skills/${skillId}/SKILL.md`,
    trust: { status: 'review' }, activation: 'cold', activationPolicy: 'auto', verification: 'sealed-closure',
    closureDigest: hash(skillId), skillMdDigest: hash(skillId + ':body'), profiles: ['game-production'], ...extra };
}
function fixture() {
  return { schemaVersion: 1, status: 'ready', catalogDigest: hash('catalog'), sealedCatalogDigest: hash('sealed'),
    profileDigest: hash('profile'), activeProfiles: ['core'], blocked: [], unavailable: [], skills: [
      skill('plan-game-production', 'Plan a complete stage-gated game production project.'),
      skill('develop-game', 'Implement one accepted game work package.'),
      skill('code-reviewer', 'Review local code and diffs.'),
      skill('explicit-tool', 'Only use with explicit invocation.', { activationPolicy: 'explicit-only' }),
    ] };
}
function prepare(index = fixture(), query = '继续推进', extra = {}) {
  return resolveSkillRouteJudgment(index, query, routeSkillDispatch(index, query),
    { request: true, intentContext: context, projectRoot: 'project:A', ...extra }, NOW);
}
function answer(request, skillId = 'develop-game', provider = { id: 'fixture', model: 'fixture-v1' }) {
  return { schemaVersion: 1, kind: 'skill_route_judgment_result', createdAt: request.createdAt,
    requestDigest: request.requestDigest, provider,
    choice: skillId === 'unknown' ? 'unknown' : request.candidates.find(c => c.skillId === skillId).choice };
}
function consume(index, request, result = answer(request), options = {}) {
  const query = options.query || '继续推进';
  return resolveSkillRouteJudgment(index, query, routeSkillDispatch(index, query),
    { intentContext: context, projectRoot: 'project:A', ...options, request: false, result }, options.now || NOW);
}

test('continuation uses the full task context and includes zero-lexical-match eligible Skills', () => {
  const index = fixture(); const before = JSON.stringify(index);
  assert.equal(routeSkillDispatch(index, '继续推进'), null);
  const p = prepare(index);
  assert.equal(p.judgment.status, 'prepared');
  assert.equal(p.receipt, null);
  const r = p.judgment.request;
  assert.deepEqual(r.candidates.map(s => s.skillId), ['code-reviewer', 'develop-game', 'plan-game-production']);
  assert.deepEqual(JSON.parse(r.task.state), { currentRequest: '继续推进', taskContext: context });
  assert.equal(JSON.stringify(r).includes('/private/'), false);
  assert.equal(JSON.stringify(r).includes('instructionPath'), false);
  assert.equal(JSON.stringify(r).includes('provider'), false);
  assert.equal(JSON.stringify(index), before);
});
test('a legal choice becomes a candidate in the existing receipt, never selected authority', () => {
  const index = fixture(); const r = prepare(index).judgment.request;
  const output = consume(index, r);
  assert.equal(output.judgment.status, 'candidate');
  assert.equal(output.receipt.status, 'candidates');
  assert.equal(output.receipt.selected[0].skillId, 'develop-game');
  assert.equal(output.receipt.selected[0].trust.status, 'review');
  assert.equal(output.receipt.selected[0].verification, 'sealed-closure');
  assert.equal(output.judgment.executionAuthorized, false);
  assert.equal(output.judgment.reviewRequired, true);
  assert.equal(Object.hasOwn(output.receipt.selected[0], 'confidence'), false);
  assert.match(renderSkillDispatchContext(output.receipt), /CANDIDATE develop-game/);
  assert.match(renderSkillDispatchContext(output.receipt), /not selected instructions/);
});
test('changing declared provider does not change domain choice or grant model control', () => {
  const index = fixture(); const r = prepare(index).judgment.request;
  const a = consume(index, r, answer(r, 'develop-game', { id: 'typesafe', model: 'jev-test-fixture' }));
  const b = consume(index, r, answer(r, 'develop-game', { id: 'local-structured', model: 'independent-fixture-v2' }));
  assert.deepEqual(a.receipt, b.receipt);
  assert.notDeepEqual(a.judgment.provider, b.judgment.provider);
  assert.equal(Object.hasOwn(a.receipt, 'primaryModel'), false);
});
test('without explicit opt-in the exact baseline reference and output remain unchanged', async () => {
  const index = fixture(); const baseline = routeSkillDispatch(index, '规划游戏制作');
  assert.equal(await loadSkillRouteJudgmentOptions({ 'intent-context': context }), null);
  const output = resolveSkillRouteJudgment(index, '规划游戏制作', baseline, null, NOW);
  assert.equal(output.receipt, baseline); assert.equal(output.judgment, null);
});
test('explicit current invocation wins over a conflicting context and forged advice', () => {
  const index = fixture(); const query = '使用 $code-reviewer';
  const baseline = routeSkillDispatch(index, query);
  const p = prepare(index, query);
  assert.equal(p.judgment.reason, 'explicit-choice-preserved');
  assert.equal(p.judgment.request, undefined);
  const o = resolveSkillRouteJudgment(index, query, baseline, { result: { choice: 'forged' }, intentContext: context }, NOW);
  assert.equal(o.receipt, baseline); assert.equal(o.judgment.reason, 'explicit-choice-preserved');
});
test('current named exclusions and negative route hints remain deterministic exclusions', () => {
  const index = fixture();
  const request = prepare(index, '继续推进，不要使用 develop-game').judgment.request;
  assert.ok(!request.candidates.some(s => s.skillId === 'develop-game'));
  const planning = prepare(index, '规划完整游戏制作方案').judgment.request;
  assert.ok(!planning.candidates.some(s => s.skillId === 'develop-game'));
});
test('blocked, unavailable, unverified and explicit-only candidates do not reach the model', () => {
  const index = fixture(); index.blocked.push('plan-game-production');
  index.unavailable.push({ skillId: 'code-reviewer', reason: 'changed' });
  index.skills.push(skill('unverified', 'Another candidate.', { verification: 'sealed-metadata-closure-on-resolve' }));
  const p = prepare(index);
  assert.deepEqual(p.judgment.request.candidates.map(c => c.skillId), ['develop-game']);
});
test('description-level explicit-only restriction holds even without an activation flag', () => {
  const index = fixture(); index.skills.at(-1).activationPolicy = 'auto';
  assert.ok(!prepare(index).judgment.request.candidates.some(c => c.skillId === 'explicit-tool'));
});
test('malformed route patterns cannot gain admission through a zero lexical score', () => {
  const index = fixture(); index.skills[1].route = { negative: ['['] };
  assert.ok(!prepare(index).judgment.request.candidates.some(c => c.skillId === 'develop-game'));
});
test('explicit project allowlist narrows candidates; empty allowlist admits none', () => {
  const index = fixture();
  assert.deepEqual(prepare(index, '继续推进', { allowedSkills: ['develop-game'] }).judgment.request.candidates.map(c => c.skillId), ['develop-game']);
  assert.equal(prepare(index, '继续推进', { allowedSkills: [] }).judgment.reason, 'no-eligible-candidates');
});
test('a bare continuation without context remains unresolved; exclusions alone do not revive work', () => {
  assert.equal(prepare(fixture(), '继续推进', { intentContext: '' }).judgment.reason, 'task-context-required');
  assert.equal(prepare(fixture(), '不要执行任何工作').judgment.reason, 'no-active-request');
});
test('unknown retains the original ambiguity instead of selecting the first candidate', () => {
  const index = fixture(); const query = '检查代码改动并规划游戏制作';
  const p = prepare(index, query); const baseline = p.receipt;
  const output = resolveSkillRouteJudgment(index, query, baseline,
    { intentContext: context, projectRoot: 'project:A', result: answer(p.judgment.request, 'unknown') }, NOW);
  assert.equal(output.receipt, baseline); assert.equal(output.judgment.status, 'abstain');
});
test('candidate capacity and total input limits never silently truncate', () => {
  const index = fixture(); index.skills = Array.from({ length: 32 }, (_, i) => skill(`skill-${i}`, 'A bounded description.'));
  assert.equal(prepare(index).judgment.reason, 'narrow-profile-required');
  index.skills = Array.from({ length: 20 }, (_, i) => skill(`skill-${i}`, '长'.repeat(500)));
  assert.equal(prepare(index).judgment.reason, 'request-too-large');
  assert.equal(prepare(fixture(), '继续推进', { intentContext: 'x'.repeat(4097) }).judgment.reason, 'invalid-context');
});
test('known secret or absolute-path material is not exported in model-facing context', () => {
  for (const value of [`Bearer ${'a'.repeat(30)}`, '/Users/example/private-project', '\ud800']) {
    const p = prepare(fixture(), '继续推进', { intentContext: value });
    assert.equal(p.judgment.status, 'unavailable'); assert.equal(p.judgment.request, undefined);
    assert.ok(!JSON.stringify(p).includes(value));
  }
});
test('all material source identities invalidate previous advice without changing the baseline', () => {
  const changes = [
    i => { i.catalogDigest = hash('new-catalog'); }, i => { i.sealedCatalogDigest = hash('new-seal'); },
    i => { i.profileDigest = hash('new-profile'); }, i => { i.skills[1].closureDigest = hash('new-content'); },
    i => { i.skills[1].instructionPath = '/other/location/SKILL.md'; },
    i => { i.skills[1].description += ' New contract.'; },
    i => { i.skills[1].trust.status = 'blocked'; },
    i => { i.skills[1].activationPolicy = 'explicit-only'; },
    i => { i.skills.push(skill('new-skill', 'A new source.')); },
    i => { i.unavailable.push({ skillId: 'develop-game', reason: 'sealed-content-drift' }); },
  ];
  for (const mutate of changes) {
    const index = fixture(); const request = prepare(index).judgment.request; mutate(index);
    const result = consume(index, request);
    assert.equal(result.receipt, null); assert.equal(result.judgment.status, 'unavailable');
  }
});
test('query, context, project and project allowlist are independently bound', () => {
  const index = fixture(); const request = prepare(index).judgment.request;
  for (const options of [{ query: '继续推进。不要发布' }, { intentContext: context + 'Changed.' },
    { projectRoot: 'project:B' }, { allowedSkills: ['develop-game'] }]) {
    const output = consume(index, request, answer(request), options);
    assert.equal(output.judgment.reason, 'source-changed');
  }
});
test('future and expired results, including the exact expiry, cannot be consumed', () => {
  const index = fixture(); const r = prepare(index).judgment.request;
  for (const delta of [-1, 120000, 999999]) {
    const output = consume(index, r, answer(r), { now: new Date(NOW.getTime() + delta) });
    assert.equal(output.judgment.reason, 'expired-result'); assert.equal(output.receipt, null);
  }
  assert.equal(consume(index, r, answer(r), { now: new Date(NOW.getTime() + 119999) }).judgment.status, 'candidate');
});
test('malformed or foreign advice is rejected without echoing payloads', () => {
  const index = fixture(); const r = prepare(index).judgment.request;
  const mutations = [
    v => { v.choice = 'execute'; }, v => { v.requestDigest = [v.requestDigest]; },
    v => { v.requestDigest = hash('other'); }, v => { v.command = 'do-not-run'; },
    v => { v.provider = { id: 'host', model: 'x', approved: true }; },
    v => { v.provider.model = `Bearer ${'a'.repeat(30)}`; },
    v => { v.createdAt = 1000; }, v => { v.schemaVersion = 2; },
    v => { v.kind = 'model_execution_approval'; },
  ];
  for (const mutate of mutations) {
    const v = answer(r); mutate(v); const o = consume(index, r, v);
    assert.equal(o.judgment.status, 'unavailable'); assert.equal(o.receipt, null);
    assert.equal(JSON.stringify(o).includes('do-not-run'), false);
  }
});
test('preparation does not accept an unbound or duplicate index', () => {
  for (const mutate of [i => { i.profileDigest = 'sha256:invalid'; }, i => { i.skills.push(i.skills[0]); },
    i => { i.skills[1].closureDigest = ''; }]) {
    const i = fixture(); mutate(i); assert.equal(prepare(i).judgment.status, 'unavailable');
  }
});
test('bounded result-file loading reads JSON only and preserves flag-off behavior', async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skill-judgment-')));
  try {
    const r = prepare().judgment.request; const p = path.join(root, 'result.json');
    await fs.writeFile(p, JSON.stringify(answer(r)));
    const loaded = await loadSkillRouteJudgmentOptions({ 'judgment-result': p, 'intent-context': context });
    assert.equal(loaded.result.choice, answer(r).choice);
    for (const opts of [{ 'judgment-request': true, 'judgment-result': p }, { 'judgment-request': 'true' },
      { 'judgment-result': true }]) await assert.rejects(loadSkillRouteJudgmentOptions(opts));
    for (const content of ['{', 'x'.repeat(4097), Buffer.from([0xff])]) {
      await fs.writeFile(p, content); await assert.rejects(loadSkillRouteJudgmentOptions({ 'judgment-result': p }));
    }
    await fs.writeFile(p, '{}'); const link = path.join(root, 'link'); await fs.symlink(p, link);
    for (const file of [link, root, path.join(root, 'missing')]) {
      await assert.rejects(loadSkillRouteJudgmentOptions({ 'judgment-result': file }), /invalid-skill-judgment-result-file/);
    }
    assert.equal(await loadSkillRouteJudgmentOptions({}), null);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
test('domain projection refuses a foreign neutral result and never copies probabilities or approval', () => {
  const request = prepare().judgment.request;
  const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  const choice = request.candidates[1].choice;
  const result = { kind: 'choice_decision_candidate', outputAuthority: 'candidate-only', adoption: 'not-adopted',
    decisionContextDigest: hash(JSON.stringify(canonical({ schemaVersion: 1, task: request.task }))),
    providerId: 'fixture', requestedModel: 'fixture-v1', observedModel: 'fixture-v1', status: 'candidate',
    answers: { next_skill: { choice, probabilities: null, confidence: null } } };
  const advice = projectSkillRouteJudgmentResult(request, result);
  assert.equal(advice.choice, choice); assert.equal(Object.hasOwn(advice, 'confidence'), false);
  assert.throws(() => projectSkillRouteJudgmentResult(request, { ...result, decisionContextDigest: hash('wrong') }));
  assert.throws(() => projectSkillRouteJudgmentResult(request, { ...result, observedModel: null }));
  assert.equal(projectSkillRouteJudgmentResult(request, { ...result, status: 'unavailable' }), null);
});

test('an explicitly requested unavailable Skill is not silently substituted using background context', () => {
  const index = fixture(); index.skills = index.skills.filter(s => s.skillId !== 'develop-game');
  index.unavailable.push({ skillId: 'develop-game', reason: 'sealed-content-drift' });
  const p = prepare(index, '使用 $develop-game');
  assert.equal(p.judgment.reason, 'explicit-unavailable-preserved');
  assert.equal(p.judgment.request, undefined);
  const negated = prepare(index, '继续推进，不要使用 $develop-game');
  assert.equal(negated.judgment.status, 'prepared');
});
test('blocked named Skills stay blocked even though the remaining catalog is usable', () => {
  const index = fixture(); index.skills = index.skills.filter(s => s.skillId !== 'develop-game');
  index.blocked = ['develop-game'];
  const p = prepare(index, '继续使用 develop-game');
  assert.equal(p.judgment.reason, 'explicit-unavailable-preserved');
  assert.equal(p.judgment.request, undefined);
});

test('a named pipe cannot stall the bounded result-file reader', { skip: process.platform === 'win32' }, async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const execute = promisify(execFile);
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'skill-judgment-fifo-')));
  try {
    const fifo = path.join(root, 'result.json');
    await execute('mkfifo', [fifo]);
    const source = new URL('./devrules-lib/skills-route-judgment.mjs', import.meta.url).href;
    const program = `import assert from 'node:assert/strict'; import { loadSkillRouteJudgmentOptions } from ${JSON.stringify(source)}; await assert.rejects(loadSkillRouteJudgmentOptions({'judgment-result':${JSON.stringify(fifo)}}), /invalid-skill-judgment-result-file/);`;
    await execute(process.execPath, ['--input-type=module', '-e', program], { timeout: 2000 });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('the existing spaced Skill-name alias remains excluded in the optional lane', () => {
  const p = prepare(fixture(), '继续推进，不要使用 develop game');
  assert.equal(p.judgment.status, 'prepared');
  assert.ok(!p.judgment.request.candidates.some(c => c.skillId === 'develop-game'));
});
test('an unavailable spaced-name invocation is not replaced using background context', () => {
  const index = fixture(); index.skills = index.skills.filter(s => s.skillId !== 'develop-game');
  index.unavailable.push({ skillId: 'develop-game', reason: 'sealed-content-drift' });
  assert.equal(prepare(index, '使用 develop game').judgment.reason, 'explicit-unavailable-preserved');
});
test('recognized secret assignments never enter a prepared request', () => {
  for (const value of ['password=fixture-secret-value', 'cookie=fixture-session-value', 'api_key=fixture-key-value']) {
    const p = prepare(fixture(), '继续推进', { intentContext: value });
    assert.equal(p.judgment.reason, 'sensitive-material');
    assert.equal(p.judgment.request, undefined);
  }
});
test('rendering a model-suggested candidate does not label unmeasured model confidence', () => {
  const index = fixture(); const request = prepare(index).judgment.request;
  const output = consume(index, request);
  const rendered = renderSkillDispatchContext(output.receipt);
  assert.doesNotMatch(rendered, /low-confidence candidates/);
  assert.match(rendered, /not model confidence/);
});
