// prompt-middle-layer self-test: routing signal regression, schema validation,
// deterministic product-issue outcome classification, and the
// `devrules prompt structure|validate` CLI.
// Run: node scripts/prompt-middle-layer-selftest.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateSchemaValue } from './devrules-lib/schema-validate.mjs';
import {
  classifyOutcomeMode,
  hintSideEffects,
  runPromptCli,
  validateOutcomeMode,
} from './devrules-lib/prompt-command.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function capture(output) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => { stdout += t; }, stderr: (t) => { stderr += t; } };
  const result = runPromptCli(output, io);
  return { ...result, stdout, stderr };
}

function structure({ input, intent, goal }) {
  const output = capture([
    'structure', '--repo', ROOT, '--no-ledger', '--json',
    '--input', input, '--intent', intent, '--goal', goal,
  ]);
  assert.equal(output.exitCode, 0, output.stderr);
  return JSON.parse(output.stdout);
}

function assertExecutable(value, message, { diagnose = true } = {}) {
  assert.equal(value.outcomeMode.mode, 'executable', `${message}: mode`);
  assert.ok(value.expectedSideEffects.includes('write'), `${message}: write side effect`);
  assert.ok(value.outcomeMode.requiredPhases.includes('implement'), `${message}: implement phase`);
  assert.ok(value.outcomeMode.requiredPhases.includes('verify'), `${message}: verify phase`);
  if (diagnose) assert.ok(value.outcomeMode.requiredPhases.includes('diagnose'), `${message}: diagnose phase`);
  assert.deepEqual(value.outcomeMode.terminalEvidence, [
    'implemented_and_verified',
    'no_change_required_proven',
    'retained_protected_blocker_after_unaffected_work_exhausted',
  ], `${message}: terminal evidence`);
}

function assertReadOnly(value, message) {
  assert.equal(value.outcomeMode.mode, 'read_only', `${message}: mode`);
  assert.equal(value.outcomeMode.basis, 'explicit_read_only', `${message}: basis`);
  assert.deepEqual(value.outcomeMode.requiredPhases, [], `${message}: phases`);
  assert.deepEqual(value.outcomeMode.terminalEvidence, [], `${message}: terminal evidence`);
  assert.ok(!value.expectedSideEffects.includes('write'), `${message}: no write side effect`);
}

function loadNode() {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'routing/domains/core-engineering.json'), 'utf8'));
  const node = (catalog.nodes || []).find((entry) => entry.id === 'prompt-middle-layer');
  assert.ok(node, 'prompt-middle-layer node must exist in core-engineering.json');
  return node;
}

function hit(node, text) {
  return node.promptPatterns.some((re) => {
    try { return new RegExp(re).test(text); } catch { return false; }
  });
}

export function runPromptMiddleLayerSelftest() {
  // 1. routing signal regression
  const node = loadNode();
  const positive = [
    '同时把订阅页重构好，也要加试用引导，但是不能动支付接口',
    '非常复杂的需求：要跨平台、多端一致、还要兼容旧数据',
    '就是那个……然后呢我想做提醒功能，反正……',
    '那个方案我忘了细节，反正你看看先',
    '记不清上次说的具体要做什么了',
    'multiple constraints and long voice note transcript',
  ];
  const negative = [
    '把 utils.ts 里的 parse 函数重构一下',
    '阅读 README 并总结',
    '1. 加接口 2. 写测试 3. 验证',
    '用 git status 看看当前状态',
    '帮我 review 这个 PR',
    '在现有基础上加一个按钮',
  ];
  for (const text of positive) assert.ok(hit(node, text), `positive signal must hit: ${text}`);
  for (const text of negative) assert.ok(!hit(node, text), `negative signal must release: ${text}`);

  // 2. schema and outcome-mode semantic validation
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'templates/prompt/structured-prompt.schema.json'), 'utf8'));
  const validDoc = {
    schemaVersion: 1,
    modality: 'voice',
    source: 'reconstructed',
    intent: '给订阅页加试用倒计时',
    goals: ['倒计时展示'],
    constraints: ['不能动支付接口'],
    inputs: [],
    routeHints: { domain: 'core-engineering', leafCandidates: [] },
    outcomeMode: {
      mode: 'executable',
      basis: 'explicit_executable',
      requiredPhases: ['implement', 'verify'],
      terminalEvidence: [
        'implemented_and_verified',
        'no_change_required_proven',
        'retained_protected_blocker_after_unaffected_work_exhausted',
      ],
    },
    expectedSideEffects: ['write'],
    voiceFidelity: { reconstructed: ['加倒计时'], verbatim: [], lowConfidence: [] },
  };
  assert.equal(validateSchemaValue(validDoc, schema, schema).length, 0, 'valid voice doc must pass schema');
  assert.deepEqual(validateOutcomeMode(validDoc.outcomeMode), [], 'valid outcome mode must pass semantic validation');
  const badNoIntent = { ...validDoc, intent: '' };
  assert.ok(validateSchemaValue(badNoIntent, schema, schema).length > 0, 'empty intent must fail schema');
  const badModal = { ...validDoc, modality: 'chat' };
  assert.ok(validateSchemaValue(badModal, schema, schema).length > 0, 'unknown modality must fail schema');
  const badExecutable = {
    mode: 'executable',
    basis: 'concrete_product_issue',
    requiredPhases: ['implement'],
    terminalEvidence: [],
  };
  assert.ok(validateOutcomeMode(badExecutable).length >= 4, 'incomplete executable mode must fail semantic validation');
  const badReadOnly = {
    mode: 'read_only',
    basis: 'explicit_read_only',
    requiredPhases: ['implement'],
    terminalEvidence: ['implemented_and_verified'],
  };
  assert.ok(validateOutcomeMode(badReadOnly).length >= 2, 'read-only mode cannot carry executable phases or evidence');
  assert.deepEqual(validateOutcomeMode(undefined), [], 'legacy documents may omit outcomeMode');

  // 3. CLI structure (voice normalization + draft)
  const voiceOut = capture([
    'structure', '--repo', ROOT,
    '--input', '就是那个然后呢我想加一个倒计时，反正不能动支付接口',
    '--voice', '--intent', '加倒计时', '--goal', '展示倒计时',
  ]);
  assert.equal(voiceOut.exitCode, 0, voiceOut.stderr);
  assert.ok(voiceOut.stdout.includes('加一个倒计时'), 'voice output preserves intent clause');
  assert.ok(voiceOut.stdout.includes('mode   : executable'), 'human output prints outcome mode');

  const readOnlyAuditOut = capture([
    'structure', '--repo', ROOT, '--no-ledger', '--json',
    '--input', '审计现有整个系统和 GitHub Actions 激活逻辑，设计优化方案，暂不修改代码',
    '--intent', '审计能力激活逻辑', '--goal', '给出有证据的优化方案',
  ]);
  assert.equal(readOnlyAuditOut.exitCode, 0, readOnlyAuditOut.stderr);
  const readOnlyAudit = JSON.parse(readOnlyAuditOut.stdout);
  assert.equal(readOnlyAudit.routeHints.domain, 'devrules-system');
  assertReadOnly(readOnlyAudit, 'explicit read-only audit');
  assert.ok(readOnlyAudit.constraints.includes('暂不修改代码'));

  const implementationOut = capture([
    'structure', '--repo', ROOT, '--no-ledger', '--json',
    '--input', '新增本地验证脚本，但不要创建 GitHub Actions',
    '--intent', '实现本地验证', '--goal', '本地验证通过',
  ]);
  assert.equal(implementationOut.exitCode, 0, implementationOut.stderr);
  const implementation = JSON.parse(implementationOut.stdout);
  assert.equal(implementation.routeHints.domain, 'core-engineering', 'an excluded GitHub Actions mention must not override the current local script task');
  assertExecutable(implementation, 'explicit implementation', { diagnose: false });
  assert.equal(implementation.outcomeMode.basis, 'explicit_executable');

  // 4. Product-issue intent bridge: phase verbs do not suppress execution.
  const productIssueCases = [
    {
      input: '保存配置后偶尔丢失刚才的修改，你检查一下这个问题并处理好。',
      intent: '解决配置保存丢失问题',
      goal: '保存后的修改稳定保留',
    },
    {
      input: '这个登录回归你分析一下。',
      intent: '解决登录回归',
      goal: '登录恢复正常',
    },
    {
      input: '这个按钮点了没反应，你看看。',
      intent: '恢复按钮点击响应',
      goal: '点击按钮触发预期操作',
    },
    {
      input: 'Look into this sync regression and get it working again.',
      intent: 'Restore sync behavior',
      goal: 'Sync works reliably',
    },
    {
      input: '这个启动现象你先定位一下。',
      intent: '修复启动崩溃',
      goal: '应用可以正常启动',
    },
    {
      input: '帮我分析下这个 bug。',
      intent: '修复当前 bug',
      goal: '原失败行为恢复正常',
    },
    {
      input: '这个问题你能查一下吗？',
      intent: '解决当前产品问题',
      goal: '问题对应的失败行为恢复正常',
    },
    {
      input: '为什么这个按钮没反应？你帮我看下。',
      intent: '恢复按钮响应',
      goal: '按钮触发预期操作',
    },
  ];
  for (const testCase of productIssueCases) {
    const value = structure(testCase);
    assertExecutable(value, `product issue must be executable: ${testCase.input}`);
    assert.equal(value.routeHints.domain, 'core-engineering', `product issue must route to engineering: ${testCase.input}`);
  }

  // 5. Concrete quality improvements are executable, advice-only wording is not.
  const improvementCases = [
    {
      input: '这个页面布局太拥挤了，请优化一下。',
      intent: '优化当前页面布局',
      goal: '页面信息层级清晰且不过度拥挤',
    },
    {
      input: '首页体验不好，你看下并处理好。',
      intent: '改进首页使用体验',
      goal: '首页符合现有移动端产品要求',
    },
    {
      input: '这个界面不符合正常手机应用布局，你看看。',
      intent: '修正当前移动端界面布局',
      goal: '界面符合正常手机应用结构',
    },
    {
      input: 'The dashboard is too cluttered. Improve it.',
      intent: 'Improve the dashboard layout',
      goal: 'The dashboard is clear and usable',
    },
    {
      input: '这个页面很奇怪，你看看。',
      intent: '改善当前页面呈现',
      goal: '页面符合既定移动端设计要求',
    },
    {
      input: '按已确认方案修改页面布局。',
      intent: '实施已确认的页面布局方案',
      goal: '页面布局按既定方案落地',
      diagnose: false,
    },
  ];
  for (const testCase of improvementCases) {
    const value = structure(testCase);
    assertExecutable(
      value,
      `product improvement must be executable: ${testCase.input}`,
      { diagnose: testCase.diagnose !== false },
    );
  }

  const adviceOnlyCases = [
    {
      input: '请给出页面优化建议和方案。',
      intent: '给出页面优化建议',
      goal: '形成可评估的建议清单',
    },
    {
      input: '分析这个页面布局，整理改进方案。',
      intent: '分析页面布局并整理改进方案',
      goal: '形成改进方案',
    },
    {
      input: 'Provide recommendations for improving the dashboard.',
      intent: 'Provide dashboard improvement recommendations',
      goal: 'Produce a recommendation list',
    },
    {
      input: '分析并给出修复建议。',
      intent: '给出修复建议',
      goal: '形成建议清单',
    },
    {
      input: '建议修改页面布局。',
      intent: '建议如何修改页面布局',
      goal: '形成页面修改建议',
    },
  ];
  for (const testCase of adviceOnlyCases) {
    const value = structure(testCase);
    assertReadOnly(value, `advice-only request: ${testCase.input}`);
  }

  const scopedConstraintCases = [
    {
      input: '修复登录问题，但不要修改支付接口。',
      intent: '修复登录问题并保持支付接口不变',
      goal: '登录恢复正常',
    },
    {
      input: '处理这个按钮没反应的问题，不能动支付模块。',
      intent: '恢复按钮响应并保持支付模块不变',
      goal: '按钮恢复预期交互',
    },
    {
      input: 'Fix the sync regression, but do not edit the auth module.',
      intent: 'Fix sync without changing auth',
      goal: 'Sync works and auth is unchanged',
    },
    {
      input: '这不是只读任务，修复同步问题。',
      intent: '修复同步问题',
      goal: '同步恢复正常',
    },
    {
      input: 'This is not a read-only task; fix the sync regression.',
      intent: 'Fix the sync regression',
      goal: 'Sync works again',
    },
  ];
  for (const testCase of scopedConstraintCases) {
    const value = structure(testCase);
    assertExecutable(value, `scoped no-edit boundary must preserve other writes: ${testCase.input}`);
  }

  // 6. Explicit whole-task read-only language is authoritative even if supplied semantics drift.
  const explicitReadOnlyCases = [
    {
      input: '只分析这个登录 bug，不要修改任何代码。',
      intent: '分析登录 bug',
      goal: '给出有证据的原因',
    },
    {
      input: '只分析这个登录 bug，不要修改任何代码。',
      intent: '修复登录 bug',
      goal: '登录恢复正常',
    },
    {
      input: 'Review this regression only; do not edit or implement a fix.',
      intent: 'Repair the regression',
      goal: 'Regression is fixed',
    },
    {
      input: '检查代码里有没有 bug，先给我审查结果。',
      intent: '审查是否存在 bug',
      goal: '列出发现的问题',
    },
    {
      input: '先不要改，分析这个登录 bug。',
      intent: '修复登录 bug',
      goal: '登录恢复正常',
    },
    {
      input: '只分析并说明这个问题，不实施修复。',
      intent: '修复保存问题',
      goal: '保存恢复正常',
    },
    {
      input: '分析页面体验并给出优化建议，不要修改代码。',
      intent: '优化页面体验',
      goal: '页面体验得到改善',
    },
  ];
  for (const testCase of explicitReadOnlyCases) {
    assertReadOnly(structure(testCase), `read-only request: ${testCase.input}`);
  }

  assert.deepEqual(
    hintSideEffects('分析一下这个崩溃，不要修改代码。', '修复启动崩溃\n应用恢复正常'),
    ['none'],
    'raw explicit no-edit boundary overrides inferred semantic repair intent',
  );
  assert.equal(
    classifyOutcomeMode('分析一下这个崩溃，不要修改代码。', '修复启动崩溃').mode,
    'read_only',
    'raw read-only boundary also controls outcome mode',
  );
  assert.deepEqual(
    hintSideEffects('这个崩溃你先定位一下。', '修复启动崩溃\n应用恢复正常'),
    ['write'],
    'semantic outcome refines an investigative first phase',
  );
  assert.equal(
    classifyOutcomeMode('帮我解释一下 regression 是什么。', '解释 regression\n给出概念说明').mode,
    'unspecified',
    'conceptual questions remain unspecified',
  );
  assert.deepEqual(
    hintSideEffects('帮我解释一下 regression 是什么。', '解释 regression\n给出概念说明'),
    ['none'],
    'conceptual questions do not become edits',
  );
  assert.deepEqual(
    hintSideEffects('这个理论有什么问题，你分析一下。', '分析理论\n给出解释'),
    ['none'],
    'non-product conceptual analysis does not become an edit',
  );
  assert.ok(
    hintSideEffects('修复登录问题，但不要修改支付接口。', '修复登录问题').includes('write'),
    'a named no-edit boundary must not suppress the rest of an executable task',
  );
  assert.ok(
    hintSideEffects('This is not a read-only task; fix the sync regression.').includes('write'),
    'negated read-only wording must not become a read-only override',
  );

  assert.deepEqual(
    hintSideEffects('修复登录问题。', '修复登录问题'),
    ['write'],
    'mentioning a login defect must not invent an external-account side effect',
  );
  assert.deepEqual(
    hintSideEffects('Fix the auth module.', 'Fix auth'),
    ['write'],
    'mentioning an auth module must not invent an external-account side effect',
  );
  assert.deepEqual(
    hintSideEffects('使用浏览器登录开发者后台。', '登录开发者后台'),
    ['external'],
    'an actual browser login operation remains external without inventing a repository write',
  );
  assert.deepEqual(
    hintSideEffects('解释浏览器渲染原理。', '解释浏览器渲染原理'),
    ['none'],
    'a conceptual browser mention must not invent an external-operation side effect',
  );
  assert.deepEqual(
    hintSideEffects('修复浏览器兼容性问题。', '修复浏览器兼容性问题'),
    ['write'],
    'a browser compatibility defect is repository work, not an external browser operation by itself',
  );
  assert.equal(
    classifyOutcomeMode('使用浏览器登录开发者后台。', '登录开发者后台').mode,
    'unspecified',
    'the word 开发 in 开发者 must not be mistaken for a development action',
  );

  // 7. Governing prose keeps outcome mode, side effects, execution depth, and completion distinct.
  const alwaysReadme = fs.readFileSync(path.join(ROOT, 'always-readme.md'), 'utf8');
  const promptRule = fs.readFileSync(path.join(ROOT, 'rules/prompt-middle-layer.md'), 'utf8');
  const promptTemplate = fs.readFileSync(path.join(ROOT, 'templates/prompt/structured-prompt.md'), 'utf8');
  const promptWorkflow = fs.readFileSync(path.join(ROOT, 'workflows/prompt-structuring.md'), 'utf8');
  const codeChange = fs.readFileSync(path.join(ROOT, 'workflows/code-change.md'), 'utf8');
  assert.match(alwaysReadme, /Requested resolution means diagnosis, implementation and verification unless\s+explicitly read-only/);
  assert.match(promptRule, /defaults to `diagnosis \+ implementation \+ verification` unless the user\s+explicitly limits the whole task/);
  assert.match(promptRule, /do not by themselves downgrade a concrete repair outcome to a\s+read-only answer/);
  assert.match(promptRule, /Product-Issue Intent Bridge/);
  assert.match(promptRule, /explicit no-edit\s+boundary/);
  assert.match(promptRule, /`outcomeMode`/);
  assert.match(promptRule, /`expectedSideEffects` remains a scope hint/);
  assert.match(promptTemplate, /## Outcome Mode/i);
  assert.match(promptWorkflow, /outcomeMode/);
  assert.match(promptWorkflow, /must not infer read-only/);
  assert.match(codeChange, /Efficiency Limits Breadth, Not Required Depth/);
  assert.match(codeChange, /Optimize time to first concrete action and evidence, not time to final response/);
  assert.match(codeChange, /Executable Terminal Gate/);
  assert.match(codeChange, /hypothesis, explanation, plan, review comment, likely root cause/);

  // 8. CLI validate round-trip and semantic rejection.
  const spPath = path.join(ROOT, '.selftest-out/structured-prompt.json');
  fs.mkdirSync(path.dirname(spPath), { recursive: true });
  fs.writeFileSync(spPath, JSON.stringify(validDoc, null, 2));
  const validateOut = capture(['validate', '--repo', ROOT, spPath]);
  assert.equal(validateOut.exitCode, 0, validateOut.stderr);

  const invalidPath = path.join(ROOT, '.selftest-out/invalid-outcome-mode.json');
  fs.writeFileSync(invalidPath, JSON.stringify({ ...validDoc, outcomeMode: badExecutable }, null, 2));
  const invalidOut = capture(['validate', '--repo', ROOT, invalidPath, '--json']);
  assert.equal(invalidOut.exitCode, 1, 'semantic inconsistency must fail validate command');
  assert.ok(JSON.parse(invalidOut.stdout).errors.some((item) => item.includes('outcomeMode')));

  // 9. ledger round-trip (isolated temp ledger)
  const tmpLedger = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-pml-ledger-'));
  Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR = tmpLedger;
  const ledOut = capture([
    'structure', '--repo', ROOT,
    '--input', '同时重构A也要加B但不能动C',
    '--intent', '重构A', '--goal', 'B完成',
  ]);
  assert.equal(ledOut.exitCode, 0, ledOut.stderr);
  const ledFiles = fs.readdirSync(tmpLedger).filter((name) => name.endsWith('.jsonl'));
  assert.ok(ledFiles.length >= 1, 'structure must write a ledger record');
  const histOut = capture(['history', '--repo', ROOT, '--json']);
  const hist = JSON.parse(histOut.stdout);
  assert.ok(hist.count >= 1 && hist.records[0].recordId, 'history must return ledger records');
  assert.equal(hist.records[0].intent, '重构A', 'history record carries intent');
  assert.equal(hist.records[0].outcomeMode.mode, 'executable', 'history records bounded outcome mode');
  assert.equal(Object.hasOwn(hist.records[0], 'rawInput'), false, 'ledger never stores raw input');
  delete Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR;
  fs.rmSync(tmpLedger, { recursive: true, force: true });

  return {
    status: 'pass',
    checks: {
      routingSignalsPositive: positive.length,
      routingSignalsNegative: negative.length,
      schema: 'legacy optional + valid shape + semantic consistency',
      cliStructure: voiceOut.exitCode,
      productIssueExecutable: productIssueCases.length,
      productImprovementExecutable: improvementCases.length,
      adviceOnlyReadOnly: adviceOnlyCases.length,
      scopedNoEditPreservesExecution: scopedConstraintCases.length,
      explicitReadOnly: explicitReadOnlyCases.length,
      governingProse: 'outcome mode + side-effect boundary + required depth + terminal gate',
      cliValidate: validateOut.exitCode,
      semanticReject: invalidOut.exitCode,
      ledger: 'structure writes + history reads bounded outcome mode',
    },
  };
}

export default runPromptMiddleLayerSelftest;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = runPromptMiddleLayerSelftest();
    process.stdout.write(JSON.stringify({ selftest: 'prompt-middle-layer', status: report.status, checks: report.checks }, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(`prompt-middle-layer selftest failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
