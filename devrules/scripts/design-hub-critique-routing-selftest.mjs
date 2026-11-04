import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = (input) => routeFractalContext(root, {
  ...(typeof input === 'string' ? { prompt: input } : input),
  prefix: '.',
  maxRoutes: 10,
});

const explicit = route('Evaluate the current Design Hub direction candidate set with byte-verified evidence-bound critics, then create a blind A/B pairwise board supporting tie and reject-both.');
const review = explicit.routes.find(({ id }) => id === 'design-candidate-evaluation');
assert.ok(review);
assert.ok(review.requiredReads.includes('./rules/design-critique-pairwise.md'));
assert.equal(review.target, './workflows/design-critique-pairwise.md');
assert.ok(!review.requiredReads.includes(review.target), 'workflow target executes separately from prerequisite reads');
assert.ok(explicit.routes.some(({ id }) => id === 'ui-design-standards'));
assert.equal(explicit.receipt.unresolvedDependencies.length, 0);

const command = route({
  command: 'devrules design-hub-review evidence verify --evidence evidence.json --evidence-root private/design-hub/evidence --json',
});
assert.ok(command.routes.some(({ id }) => id === 'design-candidate-evaluation'));

const acceptancePrompt = route('Run the exact Design Hub Phase 4 acceptance validation for the current candidate set, including runtime evidence, private zero-write pilots and the final acceptance receipt.');
assert.ok(acceptancePrompt.routes.some(({ id }) => id === 'design-candidate-evaluation'));
const acceptancePath = route({
  relPaths: ['scripts/design-hub-phase4-acceptance.mjs'],
});
assert.ok(acceptancePath.routes.some(({ id }) => id === 'design-candidate-evaluation'));
const acceptanceCommand = route({
  command: 'node scripts/design-hub-phase4-acceptance.mjs plan --repo . --expected-main 1111111111111111111111111111111111111111 --expected-head 2222222222222222222222222222222222222222 --mobile-repo ../mobile --tool-repo ../tool --json',
});
assert.ok(acceptanceCommand.routes.some(({ id }) => id === 'design-candidate-evaluation'));
const windowsAcceptanceCommand = route({
  command: 'node scripts\\design-hub-phase4-acceptance.mjs plan --repo . --expected-main 1111111111111111111111111111111111111111 --expected-head 2222222222222222222222222222222222222222 --mobile-repo ..\\mobile --tool-repo ..\\tool --json',
});
assert.ok(windowsAcceptanceCommand.routes.some(({ id }) => id === 'design-candidate-evaluation'));

for (const prompt of [
  '完成这个数据库模块的本地验证',
  'Continue cloud development and defer local validation',
  'Compare candidate A and candidate B for database repair',
  'Run Phase 4 acceptance for the backend candidate set',
  'Adjust the spacing inside the existing settings button and preserve the established design system.',
  'Generate three structurally distinct directions for a new product before any candidate exists.',
  'Reproduce this screenshot pixel-perfect at the exact viewport.',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-candidate-evaluation'), prompt);
}
console.log('design-hub critique routing selftest: PASS');
