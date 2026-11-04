#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const domain = JSON.parse(fs.readFileSync(path.join(root, 'routing/domains/product-design.json'), 'utf8'));
const routeNode = domain.nodes.find(({ id }) => id === 'design-reconstruct-image-style');
assert(routeNode, 'missing design-reconstruct-image-style route');

assert.deepEqual(routeNode.activationContract.requiredSkills.map(({ id }) => id), [
  'visual-style-reconstruction',
]);
assert.deepEqual(routeNode.activationContract.requiredActions.map(({ id }) => id), [
  'content-identity-style-separation',
  'attach-reviewed-design-pack',
  'compile-separate-target-adapters',
]);
assert.deepEqual(routeNode.activationContract.requiredEvidence.map(({ id }) => id), [
  'multi-image-consensus-or-provisional-status',
  'fresh-image-ui-game-art-round-trip',
]);

const readTargets = routeNode.read.map(({ target }) => target);
assert(readTargets.includes('devrules/design-hub/evaluation/image-style-cases/README.md'));
assert(readTargets.includes('devrules/design-hub/evaluation/ui-reconstruction-cases/README.md'));
assert(routeNode.run.some((command) => command.includes('design-image-style-evaluation.mjs')));
assert(routeNode.run.some((command) => command.includes('design-ui-reconstruction-evaluation.mjs')));

for (const prompt of [
  '请分析这组参考图，反推出提示词和可复用风格并命名保存。',
  '把产品截图的 UI 视觉风格逆向出来并用于新的 App 页面。',
  '提取这批游戏美术参考的风格，反推提示词并形成生产资产规范。',
  'Reverse-engineer this image directory into a named reusable visual Style DNA.',
]) {
  const routed = routeFractalContext(root, { prompt, maxRoutes: 8 });
  assert(
    routed.routes.some(({ id }) => id === 'design-reconstruct-image-style'),
    `${prompt}: ${routed.routes.map(({ id }) => id).join(', ')}`,
  );
}

const exactUiOnly = routeFractalContext(root, {
  prompt: '根据这张截图高保真复刻这个 UI，保留现有内容和交互。',
  maxRoutes: 8,
});
assert(!exactUiOnly.routes.some(({ id }) => id === 'design-reconstruct-image-style'));

const workflow = fs.readFileSync(path.join(root, 'workflows/design-reconstruct-image-style.md'), 'utf8');
for (const phrase of [
  'visual-style-reconstruction',
  'whole-image semantic profile',
  'production-game-art',
  'design-ui-reconstruction-evaluation.mjs',
  'ui-fidelity-engineering',
  'Keep failed iterations as diagnostics',
]) {
  assert(workflow.includes(phrase), phrase);
}

const research = JSON.parse(fs.readFileSync(
  path.join(root, 'design-hub/evaluation/image-style-cases/paper-cut-atlas/research/community-study.json'),
  'utf8',
));
assert.equal(research.rights.thirdPartyBytesIncluded, false);
const systems = new Set(research.openSourceSystems.map(({ name }) => name));
for (const system of [
  'freestylefly/awesome-gpt-image-2',
  'abi/screenshot-to-code',
  'macchant/imex',
  'tnbao91/ai_asset',
]) {
  assert(systems.has(system), system);
}

process.stdout.write('[visual-style-reconstruction-selftest] OK — dedicated Skill activation, macro/pixel Style DNA, image/UI/game-art adapters, dual real-artifact evaluators, routes, negative scope, and research boundaries passed\n');
