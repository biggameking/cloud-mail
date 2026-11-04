import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, matchSignals } from '../hooks/fractal-routing-support.mjs';
import { scopeRoutingPrompt } from '../hooks/prompt-routing-scope.mjs';
import { collectHookTargets } from '../hooks/cursor-routing-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const prose = (s) => s.replace(/\s+/g, ' ');
const args = process.argv.slice(2);
assert(args.length === 0 || args.length === 1 && args[0] === '--scoped-signals-only', 'unknown selftest option');
const fragment = readJson(path.join(root, 'hooks/hooks.local.json')).hooks
  .find(({ id }) => id === 'delivery-validation-lanes');
assert(fragment);
const scopedCases = [
  ['这是云开发，应该云端提 PR，需要本地配合通过 DevSpace，完成后保持工作区清理。', true],
  ['Cloud development with DevSpace assistance: keep the repository workspace clean and deliver a PR.', true],
  ['devrules apply 最新版，共享源 dirty 和未发布的问题要自动处理。', true],
  ['不要使用云开发或 DevSpace 来创建 PR。只修本地函数。', false],
  ['Do not use cloud development with DevSpace or create PRs. Fix the local function.', false],
  ['错误信息“cloud development with DevSpace PR workspace”。修复普通参数解析。', false],
  ['上次被误路由到云开发 DevSpace PR 工作区。现在只解释字符串解析。', false],
  ['Fix spacing in the existing settings button.', false],
  ['本地清理普通项目工作区。', false],
  ['不要修改产品页面，但是请用云开发和 DevSpace 完成 devrules 仓库 PR。', true],
];
for (const [prompt, expected] of scopedCases) {
  const hits = matchSignals(fragment, { prompt, relPaths: [], command: '' });
  assert.equal(hits.includes('prompt'), expected, JSON.stringify({ prompt, hits }));
  if (expected && prompt.includes('DevSpace')) {
    const targets = collectHookTargets(fragment, {
      prefix: '.', context: { text: scopeRoutingPrompt(prompt).activePrompt },
    });
    assert.equal(targets.primaryTarget, './workflows/delivery-validation-lanes.md');
    for (const target of [
      './workflows/devspace-chatgpt-mcp-setup.md',
      './workflows/cloud-github-development.md',
      './rules/git-topology-minimization.md',
    ]) assert(targets.conditionalRoutes.includes(target), target);
  }
}
assert.deepEqual(fragment.requires, [], 'read-only lane analysis must not acquire a universal local Git preflight');
assert.equal(fragment.impactScope, 'cross-domain');
assert(fragment.impactRationale);
assert.equal(fragment.side_effects, 'none');

if (args[0] === '--scoped-signals-only') {
  console.log(`delivery scoped signals: PASS (${scopedCases.length} cases); full catalog, budget and workflow contracts NOT exercised`);
} else {
  const { routeFractalContext } = await import('../hooks/fractal-routing-runtime.mjs');
  const route = (input, maxRoutes = 10) => routeFractalContext(root, {
    ...(typeof input === 'string' ? { prompt: input } : input), prefix: '.', maxRoutes,
  });
  const cloud = route('Local device validation is deferred, but continue cloud development through a stacked Draft while preserving final acceptance and merge gates.');
  const matched = cloud.routes.find(({ id }) => id === 'delivery-validation-lanes');
  assert(matched);
  assert(matched.requiredReads.includes('./rules/delivery-validation-lanes.md'));
  assert.equal(matched.target, './workflows/delivery-validation-lanes.md');
  assert(!matched.requiredReads.includes(matched.target));
  assert(route('本地真机验收暂时无法执行，但不能阻塞云端开发；请建立验收通道并让依赖阶段使用堆叠 Draft 继续。')
    .routes.some(({ id }) => id === 'delivery-validation-lanes'));

  // Test system maintenance, not a newly invented request to repair a product
  // or write to App Store. Four is the production direct-route budget.
  const maintenance = route('完善 devrules 工作流：保持项目工作区干净，完成后合并清理分支，apply 最新版后自动适配框架；这是云开发，导向云端提 PR，需要本地配合的通过 DevSpace 操作。', 4);
  const ids = maintenance.routes.map(({ id }) => id);
  assert(ids.includes('delivery-validation-lanes'), JSON.stringify(ids));
  assert(ids.includes('cloud-github-development'), JSON.stringify(ids));
  const delivery = maintenance.routes.find(({ id }) => id === 'delivery-validation-lanes');
  for (const target of ['./workflows/devspace-chatgpt-mcp-setup.md', './rules/git-topology-minimization.md']) {
    assert(delivery.conditionalRoutes.includes(target), JSON.stringify(delivery));
  }
  for (const input of [
    { command: 'node scripts/delivery-validation-lanes.mjs evaluate --input validation-lanes.json --json' },
    { relPaths: ['delivery/changes/example/validation-lanes.json'] },
  ]) assert(route(input).routes.some(({ id }) => id === 'delivery-validation-lanes'));
  for (const prompt of ['Fix spacing in the existing settings button.', 'Run the exact screenshot reproduction workflow.', 'Add one backend endpoint and unit test.']) {
    assert(!route(prompt).routes.some(({ id }) => id === 'delivery-validation-lanes'), prompt);
  }

  const workflow = prose(read('workflows/delivery-validation-lanes.md'));
  const rule = prose(read('rules/delivery-validation-lanes.md'));
  const source = prose(read('workflows/shared-source-safety.md'));
  const topology = prose(read('rules/git-topology-minimization.md'));
  assert.match(rule, /Cross-repository authority scoping[\s\S]*source-contract/);
  assert.match(workflow, /cloud-primary[\s\S]*DevSpace[\s\S]*local-assist/);
  for (const state of ['discovery-unavailable', 'connection-failed', 'path-blocked', 'verified-ready']) {
    assert(workflow.includes(state), state);
  }
  assert.match(workflow, /Anti-deadlock continuation[\s\S]*next independent/);
  assert.match(workflow, /git-topology-minimization\.md[\s\S]*Task-owned Closeout/);
  assert.match(source, /Consumer-triggered Maintenance[\s\S]*continuation[\s\S]*routing-only/);
  assert.match(source, /safe inspection, checkpointing and task-owned repair remain allowed/);
  assert.match(topology, /Cloud PR Delivery Lane[\s\S]*unprotected/);
  for (const term of ['squash', 'active', 'non-force', 'unique', 'read back']) assert(topology.includes(term), term);
  // Verify the row itself; the header is before the row, not after it.
  const cloudWorkflow = read('workflows/cloud-github-development.md');
  const unavailableRow = cloudWorkflow.split('\n').find((line) => line.startsWith('| `down`, `unverified`, or `blocked` |'));
  assert(unavailableRow);
  assert.match(unavailableRow, /May continue when it does not depend on the endpoint/);
  console.log('delivery validation lanes routing selftest: PASS (full catalog and contracts)');
}
