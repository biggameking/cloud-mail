#!/usr/bin/env node
// `skills route` must surface the Skills that the routed workflow declares as
// required. Otherwise a screenshot-reproduction request is offered only a
// metadata Skill the workflow says can never satisfy it.
import assert from 'node:assert/strict';

import { mergeWorkflowRequiredSkills } from './devrules-lib/skills-router.mjs';

async function test(name, fn) {
  try { await fn(); console.log(`ok - ${name}`); } catch (error) { console.error(`not ok - ${name}`); throw error; }
}

const indexSkills = [
  { skillId: 'ui-visual-quality', name: 'ui-visual-quality', instructionPath: '/skills/ui-visual-quality/SKILL.md', description: 'Visual quality', trust: 'trusted', activation: 'cold' },
  { skillId: 'reference-ui-reproduction', name: 'reference-ui-reproduction', instructionPath: '/skills/reference-ui-reproduction/SKILL.md', description: 'Reproduction', trust: 'trusted', activation: 'cold' },
];
const selected = [{ skillId: 'reference-ui-reproduction', name: 'reference-ui-reproduction', score: 86, reasons: ['keyword'] }];
const routes = [{ id: 'reference-ui-reproduction', target: 'workflows/reference-ui-reproduction.md', activation: { requiredSkills: ['ui-visual-quality'] } }];

await test('a workflow-required Skill is added first and names its workflow', () => {
  const merged = mergeWorkflowRequiredSkills(selected, routes, indexSkills, []);
  assert.deepEqual(merged.recommendations.map((item) => item.skillId), ['ui-visual-quality', 'reference-ui-reproduction']);
  assert.equal(merged.recommendations[0].scope, 'workflow-required');
  assert.deepEqual(merged.recommendations[0].requiredBy, ['reference-ui-reproduction']);
  assert.deepEqual(merged.workflowRequirements, [{ workflow: 'reference-ui-reproduction', skillId: 'ui-visual-quality', status: 'recommended' }]);
});

await test('an already-selected required Skill is annotated, not duplicated', () => {
  const merged = mergeWorkflowRequiredSkills(
    [{ skillId: 'ui-visual-quality', name: 'ui-visual-quality', score: 70, reasons: [] }], routes, indexSkills, []);
  assert.equal(merged.recommendations.length, 1);
  assert.deepEqual(merged.recommendations[0].requiredBy, ['reference-ui-reproduction']);
  assert.equal(merged.recommendations[0].scope, 'workflow-required');
});

await test('a required Skill outside the allowed index is reported unavailable', () => {
  const merged = mergeWorkflowRequiredSkills(selected, routes, indexSkills.slice(1), [{ skillId: 'ui-visual-quality', reason: 'sealed-content-drift' }]);
  assert.deepEqual(merged.recommendations.map((item) => item.skillId), ['reference-ui-reproduction']);
  assert.deepEqual(merged.workflowRequirements, [{ workflow: 'reference-ui-reproduction', skillId: 'ui-visual-quality', status: 'unavailable', reason: 'sealed-content-drift' }]);
});

await test('no routes leaves the selection unchanged', () => {
  const merged = mergeWorkflowRequiredSkills(selected, [], indexSkills, []);
  assert.deepEqual(merged.recommendations, selected);
  assert.deepEqual(merged.workflowRequirements, []);
});
