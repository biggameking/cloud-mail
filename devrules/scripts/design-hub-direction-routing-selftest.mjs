import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = (prompt) => routeFractalContext(root, { prompt, prefix: '.', maxRoutes: 8 });

const highImpact = route(
  'Design a new product main interface with three structurally distinct design directions, one signature move per direction, product specificity, and explicit anti-references.',
);
const direction = highImpact.routes.find(({ id }) => id === 'design-direction-exploration');
assert.ok(direction);
assert.ok(highImpact.routes.some(({ id }) => id === 'ui-design-standards'));
assert.ok(direction.requiredReads.includes('./rules/design-direction-synthesis.md'));
assert.equal(direction.target, './workflows/design-direction-synthesis.md');
assert.ok(!direction.requiredReads.includes(direction.target), 'the route target is executed separately from prerequisite reads');
assert.equal(highImpact.receipt.unresolvedDependencies.length, 0);

const explicit = route(
  'Use the Design Intelligence Hub Phase 3 direction candidate compiler and validate its same-content structural-diversity contract.',
);
assert.ok(explicit.routes.some(({ id }) => id === 'design-intelligence-hub'));

for (const prompt of [
  'Adjust spacing in the existing settings button without changing the accepted visual direction.',
  'Add one current-design empty state and preserve every existing component owner.',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-direction-exploration'));
}

for (const prompt of [
  'Reproduce this screenshot pixel-perfect at the exact viewport.',
  '按给定 Figma 设计稿做高保真复刻，不要探索新的设计方向。',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-direction-exploration'));
}

console.log('design-hub direction routing selftest: PASS');
