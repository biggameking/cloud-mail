#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { routeDisabledByFacts } from '../hooks/fractal-routing-support.mjs';
import { routeSkillDispatch } from '../hooks/skill-dispatch.mjs';
import { parseRoutingArgs, executeRoutingQuery } from './devrules-lib/routing-command.mjs';
import { scoreSkillForQuery, recommendHostSkills } from './devrules-lib/skills-registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let checked = 0;
async function check(name, fn) {
  checked += 1;
  try { await fn(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}
const query = (prompt, flags = []) => executeRoutingQuery(parseRoutingArgs([
  '--repo', root, '--prompt', prompt, ...flags,
])).result;
const officeId = 'workrules-office-task';
const officePrompts = ['准备会议纪要和行动项', '整理会议纪要和行动项并输出办公文档'];

function withCatalogFixture(fn) {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'routing-composition-'));
  try {
    fs.cpSync(path.join(root, 'routing'), path.join(fixture, 'routing'), { recursive: true });
    fs.mkdirSync(path.join(fixture, 'hooks'));
    fs.copyFileSync(path.join(root, 'hooks/hooks.json'), path.join(fixture, 'hooks/hooks.json'));
    return fn(fixture);
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
}

for (const prompt of officePrompts) {
  await check(`Office rejection survives composition: ${prompt}`, () => {
    const result = query(prompt, ['--reject', officeId, '--recover']);
    assert.ok(!result.routes.some(({ id }) => id === officeId));
    assert.ok(!result.receipt.selectedNodes.some(({ id }) => id === officeId));
    assert.ok(!result.receipt.recovery.suggestedRoutes.some(({ id }) => id === officeId));
    assert.equal(result.workrules.routeDisposition, 'agent-rejected');
    assert.ok(query(prompt).routes.some(({ id }) => id === officeId), 'rejection stays query-local');
  });
  await check(`Office metadata agrees across selection paths: ${prompt}`, () => {
    const route = query(prompt).routes.find(({ id }) => id === officeId);
    assert.equal(route.compositionRole, 'primary');
    assert.equal(route.officeFamily, 'meeting-actions');
    assert.equal(route.primaryOwner, 'workrules');
  });
  for (const fact of ['workrules.enabled', 'route.workrules-office-task.enabled', 'project.modules.workrules']) {
    for (const value of ['false', 'disabled']) {
      await check(`Disabled office remains absent: ${fact}=${value}; ${prompt}`, () => {
        const result = query(prompt, ['--fact', `${fact}=${value}`, '--recover']);
        assert.ok(!result.routes.some(({ id }) => id === officeId));
        assert.ok(!result.receipt.selectedNodes.some(({ id }) => id === officeId));
        assert.ok(!result.receipt.recovery.suggestedRoutes.some(({ id }) => id === officeId));
        assert.equal(result.workrules.workrulesEnabled, false);
        const direct = routeFractalContext(root, { prompt, facts: { [fact]: value }, recoveryMode: 'always' });
        assert.ok(!direct.routes.some(({ id }) => id === officeId));
        assert.ok(!direct.receipt.recovery.suggestedRoutes.some(({ id }) => id === officeId));
      });
    }
  }
}

await check('Rejected dependencies remain unresolved instead of reactivating', () => {
  const result = routeFractalContext(root, {
    prompt: 'Evaluate Design Hub candidate A and candidate B using local validation',
    rejectedRoutes: ['ui-design-standards'], recoveryMode: 'always',
  });
  assert.ok(!result.routes.some(({ id }) => id === 'ui-design-standards'));
  assert.ok(result.receipt.unresolvedDependencies.some(({ id, reason }) =>
    id === 'ui-design-standards' && reason === 'rejected-dependency'));
  assert.equal(result.receipt.assessment.status, 'uncertain');
  assert.equal(result.receipt.assessment.reason, 'unresolved-dependency');
});
await check('Office budget counts direct routes rather than dependencies', () => {
  const result = query('Evaluate Design Hub candidate A and candidate B with local validation; 准备会议纪要和行动项', ['--max-routes', '3']);
  assert.ok(result.routes.some(({ id }) => id === officeId));
  assert.equal(result.routes.filter(({ dependency }) => !dependency).length, 3);
  assert.ok(result.routes.some(({ id, dependency }) => id === 'ui-design-standards' && dependency));
});
for (const [event, id] of [['before_edit', 'before-edit-route'], ['workrules_office_task', officeId]]) {
  await check(`Exact event survives domain pruning: ${event}`, () => {
    const result = routeFractalContext(root, { events: [event] });
    assert.ok(result.routes.some((route) => route.id === id));
    assert.ok(result.receipt.selectedNodes.find((route) => route.id === id).via.includes('event'));
  });
}
await check('Event routing still obeys project disable and query rejection', () => {
  for (const options of [{ facts: { 'workrules.enabled': false } }, { rejectedRoutes: [officeId] }]) {
    const result = routeFractalContext(root, { events: ['workrules_office_task'], recoveryMode: 'always', ...options });
    assert.ok(!result.routes.some(({ id }) => id === officeId));
  }
  assert.equal(routeFractalContext(root, { events: ['unknown_test_event'] }).routes.length, 0);
});
await check('Multiple exact events load their owning domains', () => {
  const result = routeFractalContext(root, { events: ['before_edit', 'workrules_office_task'] });
  for (const id of ['before-edit-route', officeId]) assert.ok(result.routes.some((route) => route.id === id));
  assert.equal(result.receipt.mode, 'fractal');
  assert.equal(result.receipt.loadedDomains.length, 2);
});
await check('Unavailable event metadata uses an explicit compatibility fallback', () => withCatalogFixture((fixture) => {
  fs.rmSync(path.join(fixture, 'routing/recovery-index.json'));
  const result = routeFractalContext(fixture, { events: ['before_edit'] });
  assert.equal(result.receipt.mode, 'legacy');
  assert.equal(result.receipt.reason, 'event-index-unavailable');
  assert.ok(result.routes.some(({ id }) => id === 'before-edit-route'));
}));
await check('Disabled required routes stay unresolved through cross-domain loading', () => withCatalogFixture((fixture) => {
  fs.writeFileSync(path.join(fixture, 'hooks/hooks.local.json'), JSON.stringify({ schemaVersion: 3, hooks: [{
    id: 'fixture-parent', domain: 'local', event: 'fixture_parent',
    requires: [{ id: officeId, domain: 'content-localization' }],
    workflows: [{ target: 'fixture-parent.md', activation: 'always', primary: true }],
  }] }));
  const result = routeFractalContext(fixture, { events: ['fixture_parent'], facts: { 'workrules.enabled': false } });
  assert.ok(result.routes.some(({ id }) => id === 'fixture-parent'));
  assert.ok(!result.routes.some(({ id }) => id === officeId));
  assert.ok(result.receipt.unresolvedDependencies.some(({ id, reason }) => id === officeId && reason === 'disabled-dependency'));
  assert.equal(result.receipt.assessment.reason, 'unresolved-dependency');
}));
await check('Local target overrides inherit optional-route availability', () => withCatalogFixture((fixture) => {
  fs.writeFileSync(path.join(fixture, 'hooks/hooks.local.json'), JSON.stringify({ schemaVersion: 3, hooks: [{
    id: officeId, event: 'workrules_office_task',
    workflows: [{ target: 'local-office.md', activation: 'always', primary: true }],
  }] }));
  assert.ok(!routeFractalContext(fixture, { events: ['workrules_office_task'], facts: { 'workrules.enabled': false } })
    .routes.some(({ id }) => id === officeId));
}));
await check('Optional settings cannot turn off protected obligations', () => {
  for (const invocation_policy of ['core_invariant', 'explicit_protected']) {
    assert.equal(routeDisabledByFacts({ invocation_policy, disabledByFacts: ['fixture.enabled'] }, { 'fixture.enabled': false }), false);
  }
  for (const value of [true, 'true', 'unknown', null]) {
    assert.equal(routeDisabledByFacts({ disabledByFacts: ['fixture.enabled'] }, { 'fixture.enabled': value }), false);
  }
});
await check('Unrelated legacy queries with facts do not load an office manifest', () => withCatalogFixture((fixture) => {
  fs.rmSync(path.join(fixture, 'routing'), { recursive: true });
  const result = executeRoutingQuery(parseRoutingArgs([
    '--repo', fixture, '--prompt', 'Explain database indexes', '--fact', 'fixture.input=true',
  ])).result;
  assert.equal(result.receipt.mode, 'legacy');
  assert.ok(!result.routes.some(({ id }) => id === officeId));
}));
await check('Legacy local target overrides preserve disable settings', () => withCatalogFixture((fixture) => {
  fs.rmSync(path.join(fixture, 'routing/recovery-index.json'));
  fs.writeFileSync(path.join(fixture, 'hooks/hooks.local.json'), JSON.stringify({ schemaVersion: 3, hooks: [{
    id: officeId, event: 'workrules_office_task',
    workflows: [{ target: 'local-office.md', activation: 'always', primary: true }],
  }] }));
  const result = routeFractalContext(fixture, { events: ['workrules_office_task'], facts: { 'workrules.enabled': false } });
  assert.equal(result.receipt.mode, 'legacy');
  assert.ok(!result.routes.some(({ id }) => id === officeId));
}));

const skill = {
  skillId: 'host:ui-visual-quality', name: 'ui-visual-quality', qualifiedName: 'host:ui-visual-quality',
  invocation: '$host:ui-visual-quality', description: 'Design UI interfaces and visual layout.',
  keywords: ['design', 'UI', 'layout'], categories: ['design'], surface: 'codex-host', surfaces: ['codex'], namespace: 'host',
};
for (const prompt of [
  '不要修改 UI 页面布局，只修复数据库配置',
  'Fix database config. Do not redesign UI layout.',
  '修改路由测试，示例："UI layout design"',
]) await check(`Host recommendations use the shared task scope: ${prompt}`, async () => {
  assert.equal(scoreSkillForQuery(skill, prompt).score, 0);
  assert.deepEqual(await recommendHostSkills(prompt, { registry: { hostCapabilities: [skill] } }), []);
});
const explicit = { ...skill, description: 'Use only when the user invokes this skill. Design UI layout.' };
for (const prompt of ['不要使用 $host:ui-visual-quality，只修复数据库配置', '检查 $host:ui-visual-quality-helper 的配置']) {
  await check(`Explicit host invocation is scoped and bounded: ${prompt}`, () => {
    assert.equal(scoreSkillForQuery(explicit, prompt).score, 0);
  });
}
await check('Positive host invocation and ordinary design remain discoverable', () => {
  assert.ok(scoreSkillForQuery(skill, 'Design UI layout').score > 0);
  assert.ok(scoreSkillForQuery(explicit, '请使用 $host:ui-visual-quality 设计页面').score > 0);
});

const index = { schemaVersion: 1, status: 'ready', skills: [{
  skillId: 'ui-visual-quality', name: 'ui-visual-quality', description: 'Design UI interfaces.',
  instructionPath: '/fixture/SKILL.md', activation: 'hot', activationPolicy: 'explicit-only', trust: { status: 'trusted' },
}] };
for (const prompt of ['检查 src/ui-visual-quality.mjs', '检查 my.ui-visual-quality 配置', '使用 $another:ui-visual-quality']) {
  await check(`A filename or different namespace is not a skill invocation: ${prompt}`, () => {
    assert.equal(routeSkillDispatch(index, prompt), null);
  });
}
await check('Sentence punctuation and Markdown preserve exact skill names', () => {
  assert.equal(routeSkillDispatch(index, 'Use $ui-visual-quality.')?.status, 'selected');
  assert.equal(routeSkillDispatch(index, '请使用 `$ui-visual-quality`')?.status, 'selected');
});

console.log(JSON.stringify({ status: failures.length ? 'fail' : 'pass', checked, failed: failures.length, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
