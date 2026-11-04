#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [recovery, lifecycle, continuation, productRouting] = await Promise.all([
  fs.readFile(path.join(root, 'workflows', 'product-direction-recovery.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows', 'product-development-lifecycle.md'), 'utf8'),
  fs.readFile(path.join(root, 'workflows', 'error-continue.md'), 'utf8'),
  fs.readFile(path.join(root, 'routing', 'domains', 'product-design.json'), 'utf8').then(JSON.parse),
]);

assert.match(recovery, /^---\n/);
assert.match(recovery, /activation:\s*conditional/);
assert.match(recovery, /enforcement:\s*advisory/);
assert.match(recovery, /not replace it with arbitrary\s+counters, timers, or retry quotas/i);
assert.match(recovery, /same\s+attempt key cannot execute twice without changed evidence/i);
assert.match(recovery, /Do not infer a loop from duration or repetition alone/i);
assert.match(
  recovery,
  /current direct instruction[\s\S]*active requirements[\s\S]*current phase outcome[\s\S]*current product\/runtime state[\s\S]*present plan/i,
);
assert.match(recovery, /retrospective project-context --repo <repo>/);
assert.match(recovery, /candidate evidence, not authority/i);
assert.match(recovery, /nearest unmet product outcome/i);
assert.match(recovery, /Work plan is stale[\s\S]*Phase goal is imprecise[\s\S]*Initiative or authorities conflict/i);
assert.match(recovery, /Do not repeat the same\s+attempt key and call it progress/i);
assert.match(recovery, /## Material Direction Rejection/);
assert.match(recovery, /invalidate the governing[\s\S]*rejects the intended value/i);
assert.match(recovery, /Mark the rejected concept and\s+its dependent plan, variants, and unaccepted outputs superseded/i);
assert.match(recovery, /new label\s+does not make them a new direction/i);
assert.match(recovery, /smallest representative proof of the rebuilt direction/i);
assert.match(recovery, /distinction is invalidation scope, not emotional wording/i);
assert.match(recovery, /There is no fixed recovery-attempt quota/i);
assert.match(
  recovery,
  /matching non-running\s+state[\s\S]*exact resume\s+condition/i,
);
assert.match(recovery, /Continue in the\s+same task by default[\s\S]*inside the current phase/i);
assert.match(recovery, /Compact in place[\s\S]*Handoff only when/i);
assert.match(recovery, /a context change never turns failed or\s+unverified evidence into a pass/i);
assert.match(recovery, /After an accepted real macro phase[\s\S]*fresh-task phase\s+handoff/i);
assert.match(recovery, /without adding a\s+human sign-off gate for evidence the Agent can reliably inspect/i);
assert.match(recovery, /Do not demand a special recovery document, matrix, or approval\s+ceremony/i);
assert.doesNotMatch(
  recovery,
  /(?:after|more than|at least)\s+\d+\s+(?:attempts?|retries|minutes?|hours?)|retry\s+\d+\s+times/iu,
);

assert.match(lifecycle, /follow\s+`product-direction-recovery\.md`/i);
assert.match(continuation, /product-direction-recovery\.md[\s\S]*snapshot only when it improves precision or continuity/i);

const route = productRouting.nodes.find(({ id }) => id === 'product-direction-recovery');
assert(route, 'product-direction-recovery route must exist');
assert.equal(route.enforcement, 'advisory');
assert.equal(route.order, 51);
assert.equal(route.routingPriority, 650);
assert(route.requires.includes('product-development-lifecycle'));
assert.equal(
  route.workflows.find(({ primary }) => primary)?.target,
  'product-direction-recovery.md',
);
assert.equal(
  route.workflows.find(({ target }) => target === 'error-continue.md')?.activation,
  'conditional',
);

const routeCases = [
  {
    prompt: '这个产品的规划已经失向，Agent 在几个旧方案之间来回摇摆。请从真实需求和当前 diff 恢复最近的未满足目标，然后继续当前任务。',
    include: ['product-direction-recovery', 'product-development-lifecycle'],
  },
  {
    prompt: 'The product plan has lost direction and keeps repeating the same unchanged attempt. Recover from the active requirements and current evidence, then continue in the same task.',
    include: ['product-direction-recovery', 'product-development-lifecycle'],
  },
  {
    prompt: '产品测试通过了，但核心需求缺口仍未满足；重新对比产品意图、阶段目标、现有证据和规划。',
    include: ['product-direction-recovery', 'product-development-lifecycle'],
  },
];

for (const fixture of routeCases) {
  const ids = routeFractalContext(root, {
    prompt: fixture.prompt,
    maxRoutes: 6,
  }).routes.map(({ id }) => id);
  for (const expected of fixture.include) {
    assert(ids.includes(expected), `${fixture.prompt} must include ${expected}; got ${ids.join(', ')}`);
  }
}

const unrelatedIds = routeFractalContext(root, {
  prompt: 'Retry the flaky unit test after its network timeout.',
  maxRoutes: 6,
}).routes.map(({ id }) => id);
assert(!unrelatedIds.includes('product-direction-recovery'));

console.log('product direction recovery selftest: PASS');
