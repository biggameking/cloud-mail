import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const route = (input) => routeFractalContext(root, {
  ...(typeof input === 'string' ? { prompt: input } : input),
  prefix: '.',
  maxRoutes: 12,
});

const explicit = route('Compile the selected Design Hub candidate and its pairwise decision into a project-native implementation plan with owner mappings, prerequisites, fallbacks, and generated-file governance.');
const compilation = explicit.routes.find(({ id }) => id === 'design-project-compilation');
assert.ok(compilation);
assert.ok(compilation.requiredReads.includes('./rules/design-project-compilation.md'));
assert.equal(compilation.target, './workflows/design-project-compilation.md');
assert.ok(!compilation.requiredReads.includes(compilation.target));
assert.ok(compilation.requiredReads.includes('./rules/ui-execution-contract.md'));
assert.equal(explicit.receipt.unresolvedDependencies.length, 0);

const chinese = route('把 Design Hub 已经选定的候选方向和候选决策编译成项目原生实施计划，映射组件所有者、前置条件、回退方案和生成文件规则。');
assert.ok(chinese.routes.some(({ id }) => id === 'design-project-compilation'));

const command = route({
  command: 'devrules design-hub adapter plan --repo . --input request.json --candidate-set candidates.json --decision decision.json --json',
});
assert.ok(command.routes.some(({ id }) => id === 'design-project-compilation'));

for (const relativePath of [
  'scripts/devrules-lib/design-hub/project-compilation.mjs',
  'design-hub/adapter-registry.json',
  'modules/design-project-compilation/module.json',
]) {
  const result = route({ relPaths: [relativePath] });
  assert.ok(result.routes.some(({ id }) => id === 'design-project-compilation'), relativePath);
}

for (const prompt of [
  '将当前实施计划映射到技术栈',
  'Compile the implementation plan with project-native adapters',
  'Adjust the spacing inside the existing settings button and preserve the established design system.',
  'Generate three structurally distinct design directions for a new product.',
  'Evaluate the existing candidates through an evidence-bound critic ensemble and blind A/B decision.',
  'Reproduce this approved screenshot pixel-perfect at the exact viewport.',
  'Install Motion and migrate the current project to a new animation stack.',
  'Implement the selected direction directly in production and write every generated asset now.',
]) {
  const result = route(prompt);
  assert.ok(!result.routes.some(({ id }) => id === 'design-project-compilation'), prompt);
}

console.log('design-hub adapter routing selftest: PASS');
