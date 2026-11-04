#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2] ? path.resolve(process.argv[2]) : root;
const fromTarget = (name) => import(pathToFileURL(path.join(target, name)));
const { routeFractalContext, formatRoutingAdvisory } = await fromTarget('hooks/fractal-routing-runtime.mjs');
const { buildContext } = await fromTarget('hooks/codex-global-code-health-context.mjs');
const { classifyOutcomeMode, hintSideEffects, runPromptCli } = await fromTarget('scripts/devrules-lib/prompt-command.mjs');
const { scopeRoutingPrompt } = await fromTarget('hooks/prompt-routing-scope.mjs');
const { routeSkillDispatch, skillQueryDigest } = await fromTarget('hooks/skill-dispatch.mjs');
const { buildWorkflowActivationPlan, validateWorkflowActivationPlan, mergeWorkflowActivationPlans } = await fromTarget('hooks/workflow-activation-core.mjs');

const cases = [
  ['新增本地验证脚本，但不要创建 GitHub Actions', 'executable', ['before-edit-route'], ['design-candidate-evaluation', 'capability-activation-governance']],
  ['添加数据库只读副本', 'executable', ['before-edit-route'], []],
  ['Add a read-only API endpoint', 'executable', ['before-edit-route'], []],
  ['把导出失败修好，只分析日志是没用的', 'executable', [], []],
  ['分析这个模块之后实现缓存功能', 'executable', ['before-edit-route'], []],
  ['不需要改页面布局，只调整缓存配置', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['你看看同步逻辑，这个功能老是丢数据，能不能完善一下', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['详细梳理 devrules 所有路由，找出缺陷并完善，验证准确性', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['之前我被路由到了 UI 页面布局设计，这次完善数据库配置', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['Implement a routing test, example: "redesign this UI page"', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['完善路由代码，测试输入是「新增页面按钮」', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['帮我设计一套数据库索引方案', 'read_only', [], ['ui-design-standards', 'before-edit-route']],
  ['设计一套权限系统并实现', 'executable', ['before-edit-route', 'security-privacy-review'], ['ui-design-standards']],
  ['只分析当前同步问题，不修改代码', 'read_only', [], ['before-edit-route']],
  ['请深入规划如何调整 devrules 代码修改规则，暂不修改。', 'read_only', [], ['before-edit-route']],
  ['请审查当前未提交的代码改动，重点看看有没有容易遗漏的行为和错误路径问题。', 'read_only', ['code-review'], ['before-edit-route']],
  ['分析目前路由体系的问题，给出详细报告', 'read_only', [], ['before-edit-route', 'ui-design-standards']],
  ['解释一下 UI 设计是什么', 'unspecified', [], ['before-edit-route', 'ui-design-standards']],
  ['解释这个示例："fix the database"', 'unspecified', [], ['before-edit-route']],
  ['帮我重新设计这个登录页面', 'executable', ['ui-design-standards'], []],
  ['只分析设置页通知开关的交互和信息层级，不要修改代码', 'read_only', ['ui-design-standards'], ['before-edit-route']],
  ['不要只分析，修复同步功能', 'executable', ['before-edit-route'], []],
  ['不要跳过页面布局设计，完善这个登录页面', 'executable', ['ui-design-standards'], []],
  ['不要修改代码，只调整配置', 'executable', ['before-edit-route'], []],
  ['不需要重新设计页面而是修复数据库配置', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ["Don't redesign the UI page but fix the database config", 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['页面按钮没反应，你看看', 'executable', ['ui-design-standards'], []],
  ['Review and fix my current staged code changes before handoff.', 'executable', ['code-review'], ['before-edit-route']],
  ['只分析日志，然后修复数据库缓存配置', 'executable', ['before-edit-route'], []],
  ['页面只分析交互问题，数据库要修复同步错误', 'executable', ['before-edit-route'], []],
  ['修复数据库同步错误，页面只分析交互问题', 'executable', ['before-edit-route'], []],
  ['页面只读审查，数据库要修复同步错误', 'executable', ['before-edit-route'], []],
  ['先只分析页面，等我确认后再修改页面；直接修复数据库缓存配置', 'executable', ['before-edit-route'], []],
  ['先只分析数据库报错原因，等我确认后再修复', 'read_only', [], ['before-edit-route']],
  ['不要修改数据库，除非我确认；先分析问题', 'read_only', [], ['before-edit-route']],
  ['先分析，确认原因后直接修复数据库配置', 'executable', ['before-edit-route'], []],
  ['不是让你只分析，直接修复数据库配置', 'executable', ['before-edit-route'], []],
  ['页面布局不用改，只修复数据库配置', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['Do not redesign the UI. Fix database config.', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['Fix the database config. Do not redesign the UI.', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['UI redesign is out of scope; fix the database config', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['Explain how to implement database caching', 'read_only', [], ['before-edit-route']],
  ['如果我要修改页面布局，你会怎么做？先给我方案', 'read_only', [], ['before-edit-route']],
  ['这个提交是修复了数据库吗？', 'read_only', [], ['before-edit-route']],
  ['Review the implementation of the database cache', 'read_only', [], ['before-edit-route']],
  ['只读模式：分析数据库修复方案', 'read_only', [], ['before-edit-route']],
  ['先分析数据库，等我确认后再修复；页面也只分析，不改动', 'read_only', [], ['before-edit-route']],
  ['先只分析数据库问题；当前数据库修复需要等我确认', 'read_only', [], ['before-edit-route']],
  ['修复数据库需要等我确认', 'read_only', [], ['before-edit-route']],
  ['修复数据库缓存之后我确认验收结果', 'executable', ['before-edit-route'], []],
  ['页面布局不用改而是修复数据库配置', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['UI redesign is out of scope but fix database config', 'executable', ['before-edit-route'], ['ui-design-standards']],
  ['下一步修复数据库配置', 'executable', ['before-edit-route'], []],
  ['先分析\n后续再修复数据库', 'read_only', [], ['before-edit-route']],
  ['先分析，下一步再修复数据库', 'read_only', [], ['before-edit-route']],
];

const failureMessages = [];
let checked = 0;
function check(label, fn) {
  checked += 1;
  try { fn(); } catch (error) { failureMessages.push(`${label}: ${error.message}`); }
}
for (const [prompt, mode, include, exclude] of cases) {
  check(prompt, () => {
    const result = routeFractalContext(target, { prompt, recoveryMode: 'always' });
    assert.equal(classifyOutcomeMode(prompt).mode, mode);
    const ids = result.routes.map(({ id }) => id);
    for (const id of include) assert.ok(ids.includes(id), `missing ${id}: ${ids}`);
    for (const id of exclude) assert.ok(!ids.includes(id), `unexpected ${id}: ${ids}`);
    assert.equal(result.receipt.promptIntent.outcomeMode.mode, mode);
    assert.equal(result.receipt.promptIntent.reasoningEffort, 'host-owned');
  });
}

// Variation is part of this parser boundary. Each variant keeps a real cache
// repair and changes only the irrelevant UI exclusion and punctuation.
for (const exclusion of ['不要设计页面', '无需修改页面布局', '不需要重新设计页面', '这次不要美化界面', '暂不调整页面样式']) {
  for (const separator of ['，', ', ', '；', '; ', '\n']) {
    check(`${exclusion}${separator}`, () => {
      const result = routeFractalContext(target, { prompt: `${exclusion}${separator}完善数据库缓存配置`, recoveryMode: 'always' });
      assert.ok(result.routes.some(({ id }) => id === 'before-edit-route'));
      assert.ok(!result.routes.some(({ domain }) => domain === 'product-design'));
      assert.ok(!result.receipt.recovery.suggestedRoutes.some(({ id }) => id === 'ui-design-standards'));
    });
  }
}

for (const prompt of [
  '完成这个数据库模块的本地验证',
  'Continue cloud development and defer local validation',
  'Compare candidate A and candidate B for database repair',
  '检查研究资料的来源新鲜度',
  'Check source freshness for the financial dataset',
  '将当前实施计划映射到技术栈',
  'Compile the implementation plan with project-native adapters',
]) check(`Unrelated design false friend: ${prompt}`, () => {
  const result = routeFractalContext(target, { prompt });
  assert.ok(!result.routes.some(({ domain }) => domain === 'product-design'), result.routes.map(({ id }) => id).join(','));
});
for (const [open, close] of [['"', '"'], ["'", "'"], ['`', '`'], ['“', '”'], ['「', '」'], ['『', '』']]) {
  check(`Quoted examples use matching delimiters: ${open}${close}`, () => {
    const prompt = `Implement a routing test. Example: ${open}redesign the UI page${close}`;
    const result = routeFractalContext(target, { prompt });
    assert.ok(result.routes.some(({ id }) => id === 'before-edit-route'));
    assert.ok(!result.routes.some(({ domain }) => domain === 'product-design'));
  });
}
for (const prompt of ['修复 webhook 签名校验', '不需要改页面布局，只调整缓存配置', '新增本地验证脚本，但不要创建 GitHub Actions']) {
  check(`Prompt hints use canonical routing: ${prompt}`, () => {
    let output = '';
    const result = runPromptCli(['structure', '--repo', target, '--no-ledger', '--json', '--input', prompt, '--intent', prompt, '--goal', '完成当前请求'], { stdout: (value) => { output += value; } });
    assert.equal(result.exitCode, 0);
    const hints = JSON.parse(output).routeHints;
    assert.equal(hints.domain, 'core-engineering');
    assert.ok(hints.leafCandidates.includes('before-edit-route'));
  });
}
for (const [raw, semantic, expectedDomain, forbidden] of [
  ['不要改页面布局，只修复数据库配置', '重新设计 UI 页面布局并实现', 'core-engineering', 'ui-design-standards'],
  ['解释数据库索引是什么', '实现数据库索引', 'unclassified', 'before-edit-route'],
  ['只分析数据库配置，暂不修改', '修复数据库缓存', 'unclassified', 'before-edit-route'],
  ['不要重新设计页面；继续刚才的任务', '重新设计 UI 页面布局并实现', 'unclassified', 'ui-design-standards'],
]) check(`Raw scope outranks supplied paraphrase: ${raw}`, () => {
  let output = '';
  const result = runPromptCli(['structure', '--repo', target, '--no-ledger', '--json', '--input', raw, '--intent', semantic, '--goal', semantic], { stdout: (value) => { output += value; } });
  assert.equal(result.exitCode, 0);
  const hints = JSON.parse(output).routeHints;
  assert.equal(hints.domain, expectedDomain);
  assert.ok(!hints.leafCandidates.includes(forbidden));
});
check('Sentence scoping keeps filenames, versions, URLs and exact offsets', () => {
  const active = 'Fix src/cache.test.mjs using v1.2.3 and https://example.test/a.b.';
  const prompt = `Do not redesign the UI. ${active}`;
  const scoped = scopeRoutingPrompt(prompt);
  assert.equal(scoped.activePrompt.length, prompt.length);
  assert.ok(scoped.activePrompt.endsWith(active));
  assert.ok(!scoped.activePrompt.includes('redesign'));
  assert.ok(scoped.excluded.every(({ start, end }) => scoped.activePrompt.slice(start, end).trim() === ''));
});
check('Polite wrappers do not revive explicitly excluded work', () => {
  for (const prompt of [
    '请帮我不要自行设立目标和验收标准，只解释这份设计。',
    '麻烦看下，不要自行设立目标和验收标准，只解释这份设计。',
    'Could you help: do not create a goal and acceptance criteria; only explain the design.',
    'Could you help: 不要自行设立目标和验收标准，只解释这份设计。',
  ]) {
    const scoped = scopeRoutingPrompt(prompt);
    assert.ok(!/设立目标|create a goal/iu.test(scoped.activePrompt), prompt);
    assert.ok(scoped.excluded.length > 0, prompt);
  }
});
const { classifyWorkRulesOfficeIntent } = await fromTarget('scripts/devrules-lib/workrules/office-intent.mjs');
check('Office composition cannot revive excluded work', () => {
  assert.equal(classifyWorkRulesOfficeIntent('不要准备会议纪要和行动项，只修复数据库脚本').matched, false);
  assert.equal(classifyWorkRulesOfficeIntent('准备会议纪要和行动项').family, 'meeting-actions');
});
check('Quoted operations cannot create side-effect hints', () => {
  assert.deepEqual(hintSideEffects('完善路由测试，示例："搜索 GitHub 并部署到外部平台"'), ['write']);
  assert.deepEqual(hintSideEffects('请搜索 GitHub 并部署到外部平台'), ['network', 'external']);
});
check('Office artifact nouns do not imply external delivery', () => {
  for (const prompt of ['Draft an email about our roadmap', 'Prepare a calendar report', 'Draft the project schedule']) {
    assert.equal(classifyWorkRulesOfficeIntent(prompt).externalEffectRequested, false, prompt);
  }
  for (const prompt of ['Email Alice the roadmap', 'Schedule a meeting with Alice', 'Draft the announcement, then send it to the team', '请发送会议纪要']) {
    assert.equal(classifyWorkRulesOfficeIntent(prompt).externalEffectRequested, true, prompt);
  }
});

const index = {
  schemaVersion: 1, status: 'ready', catalogDigest: 'test:catalog', profileDigest: 'test:profile',
  skills: [{ skillId: 'ui-visual-quality', name: 'ui-visual-quality', description: 'Design product interfaces.',
    instructionPath: '/fixture/ui-visual-quality/SKILL.md', trust: { status: 'trusted' }, activation: 'hot' }],
};
for (const query of [
  '不要使用 ui-visual-quality，完善数据库配置',
  "Don't use ui-visual-quality; implement the database cache",
  '不要设计网站页面，只完善数据库配置',
  '之前我被路由到了 ui-visual-quality，这次完善数据库配置',
  '完善路由代码，测试输入是「使用 ui-visual-quality 设计网站页面」',
]) check(`Skill exclusion: ${query}`, () => assert.equal(routeSkillDispatch(index, query), null));
check('Metadata overlap never becomes high confidence', () => {
  const lexical = { ...index, skills: [{ ...index.skills[0], skillId: 'custom-specialist', name: 'custom-specialist', description: 'Cache database routing models context quality algorithms' }] };
  const result = routeSkillDispatch(lexical, 'Review cache database routing models context quality algorithms');
  assert.equal(result?.status, 'candidates');
});
check('Skill exact name is bounded', () => {
  const explicit = { ...index, skills: index.skills.map((skill) => ({ ...skill, activationPolicy: 'explicit-only' })) };
  assert.equal(routeSkillDispatch(explicit, 'inspect my-ui-visual-quality-helper'), null);
  assert.equal(routeSkillDispatch(explicit, '请使用 $ui-visual-quality')?.status, 'selected');
});
check('Skill receipt binds original query', () => {
  const query = '不要改变数据库配置；使用 ui-visual-quality 设计网站页面';
  const receipt = routeSkillDispatch(index, query);
  assert.equal(receipt?.status, 'selected');
  assert.equal(receipt.queryDigest, skillQueryDigest(query));
});

check('Scope does not suppress real path or event evidence', () => {
  const result = routeFractalContext(target, { prompt: '不要设计页面', relPaths: ['src/LoginPage.tsx'], events: ['before_edit'] });
  assert.ok(result.routes.some(({ id }) => id === 'ui-design-standards'));
  assert.ok(result.routes.some(({ id }) => id === 'before-edit-route'));
});
check('Protected gates retain raw evidence', () => {
  const prompt = '不要变更生产环境数据库 schema';
  const result = routeFractalContext(target, { prompt, events: ['released_state_or_contract_change'] });
  assert.ok(result.routes.some(({ id }) => id === 'production-change-governance'));
  assert.ok(result.routes.some(({ invocationPolicy }) => invocationPolicy === 'explicit_protected'));
});
check('Outcome survives compact workflow identity and detects tampering', () => {
  const route = routeFractalContext(target, { prompt: '完善数据库同步功能' });
  const plan = buildWorkflowActivationPlan(route.routes, { routingReceipt: route.receipt });
  assert.deepEqual(validateWorkflowActivationPlan(plan), []);
  assert.equal(plan.routing.promptIntent.outcomeMode.mode, 'executable');
  assert.ok(plan.obligations.some(({ id }) => id === 'closest-change-proof'));
  const toolRoute = routeFractalContext(target, { relPaths: ['src/sync.ts'], events: ['before_edit'] });
  const toolPlan = buildWorkflowActivationPlan(toolRoute.routes, { routingReceipt: toolRoute.receipt });
  const merged = mergeWorkflowActivationPlans([plan, toolPlan]);
  assert.deepEqual(validateWorkflowActivationPlan(merged), []);
  assert.equal(merged.routing.promptIntent.outcomeMode.mode, 'executable');
  const tampered = structuredClone(plan);
  tampered.routing.promptIntent.outcomeMode.mode = 'read_only';
  assert.ok(validateWorkflowActivationPlan(tampered).length > 0);
});
check('Unknown and read-only routing never imply shallow completion', () => {
  for (const prompt of ['详细分析路由，给出报告', '这个判断靠谱吗']) {
    const route = routeFractalContext(target, { prompt });
    assert.match(formatRoutingAdvisory(route.receipt), /does not mean shallow analysis/);
    assert.match(buildContext(target, prompt, route), /no route means normal work/);
  }
});
check('Completion and dictated-name checks reach prompts regardless of classifier result', () => {
  for (const prompt of ['就按上面讨论的方案落地', 'JF 模型是什么？']) {
    const route = routeFractalContext(target, { prompt });
    assert.equal(route.receipt.promptIntent.outcomeMode.mode, 'unspecified');
    const context = buildContext(target, prompt, route);
    assert.match(context, /Finish and verify requested action/);
    assert.match(context, /Check unclear dictated names against context or ask; never invent a model/);
  }
});
check('Classifier output cannot authorize edits or a short answer', () => {
  const prompt = '怎么样优化路由？';
  const route = routeFractalContext(target, { prompt });
  const candidateReceipt = structuredClone(route.receipt);
  candidateReceipt.promptIntent.outcomeMode.mode = 'executable';
  candidateReceipt.promptIntent.semanticValidation = 'agent-required';
  assert.match(formatRoutingAdvisory(candidateReceipt), /candidate implementation intent; confirm the raw request before editing/);
  assert.match(buildContext(target, prompt, route), /no route means normal work/);
  assert.equal(route.receipt.promptIntent.reasoningEffort, 'host-owned');
});
check('Receipts do not retain raw clauses', () => {
  const marker = 'RAW-PRIVATE-ROUTING-6fd4';
  const route = routeFractalContext(target, { prompt: `不要设计页面 ${marker}，完善数据库配置` });
  assert.ok(!JSON.stringify(route.receipt).includes(marker));
});

const report = { status: failureMessages.length ? 'fail' : 'pass', checked, failed: failureMessages.length, failures: failureMessages };
console.log(JSON.stringify(report, null, 2));
process.exitCode = failureMessages.length ? 1 : 0;
