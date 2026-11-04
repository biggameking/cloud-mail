import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function route(prompt) {
  return routeFractalContext(root, { prompt, prefix: '.', maxRoutes: 8 });
}

const explicit = route(
  'Use the Design Hub design knowledge retrieval workflow to find rights-safe mechanisms and audit source freshness.',
);
const hub = explicit.routes.find(({ id }) => id === 'design-intelligence-hub');
assert.ok(hub);
assert.ok(hub.requiredReads.includes('./rules/design-knowledge-retrieval.md'));
assert.ok(hub.requiredReads.includes('./design-hub/storage-policy.json'));
assert.equal(explicit.receipt.unresolvedDependencies.length, 0);

const highImpact = route(
  'Design a new product main interface with three structurally distinct design directions, a signature move, product specificity, and anti-references.',
);
assert.ok(highImpact.routes.some(({ id }) => id === 'design-direction-exploration'));
assert.ok(highImpact.routes.some(({ id }) => id === 'ui-design-standards'));

for (const prompt of [
  'Adjust the spacing inside the existing settings button and preserve the established design system.',
  'Add an empty state to the current page without changing its visual direction.',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => (
    id === 'design-intelligence-hub' || id === 'design-direction-exploration'
  )));
}

for (const prompt of [
  'Reproduce this screenshot pixel-perfect at the exact viewport.',
  '按给定 Figma 设计稿做高保真还原，不要开放式改版。',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-direction-exploration'));
}

console.log('design-hub knowledge routing selftest: PASS');
