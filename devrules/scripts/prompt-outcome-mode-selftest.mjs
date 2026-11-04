// Focused regression for explicit structured-prompt outcome mode.
// Run: node scripts/prompt-outcome-mode-selftest.mjs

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
  validateOutcomeSideEffects,
} from './devrules-lib/prompt-command.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXECUTABLE_TERMINALS = [
  'implemented_and_verified',
  'no_change_required_proven',
  'retained_protected_blocker_after_unaffected_work_exhausted',
];

function capture(argv) {
  let stdout = '';
  let stderr = '';
  const result = runPromptCli(argv, {
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
  });
  return { ...result, stdout, stderr };
}

function structure(input, intent, goal, { ledger = false } = {}) {
  const output = capture([
    'structure', '--repo', ROOT,
    ...(ledger ? [] : ['--no-ledger']),
    '--json', '--input', input, '--intent', intent, '--goal', goal,
  ]);
  assert.equal(output.exitCode, 0, output.stderr);
  return { output, value: JSON.parse(output.stdout) };
}

function assertExecutable(mode, { diagnose, basis } = {}) {
  assert.equal(mode.mode, 'executable');
  if (basis) assert.equal(mode.basis, basis);
  assert.deepEqual(
    mode.requiredPhases,
    diagnose ? ['diagnose', 'implement', 'verify'] : ['implement', 'verify'],
  );
  assert.deepEqual(mode.terminalEvidence, EXECUTABLE_TERMINALS);
  assert.deepEqual(validateOutcomeMode(mode), []);
}

export function runPromptOutcomeModeSelftest() {
  for (const prompt of [
    '审计 devrules 工作系统，只写审计报告，不修改代码',
    '不要修改代码，只把结论写入文档',
    'Audit devrules; only write the audit report; do not change code.',
    'Only save the findings in documentation.',
    '背景目标是驱动 Agent 自主自动推进产品开发。请审计系统，把结论纳入反思文档，先不动实际代码。',
    '这是我用来做产品开发的工作系统，经历了我大量实际开发经验的迭代，核心目标是驱动 Agent 自主自动推进产品开发。你需要整体对其做下审计，包括工作流是否顺畅、是否存在冲突、框架是否合适、是否安全等等。需要详细思考整个系统以及细节的设计，所有这些你纳入到系统内的反思/自迭代的文档中，先不动实际代码',
  ]) {
    const mode = classifyOutcomeMode(prompt, '修复代码并部署系统');
    assertExecutable(mode, { diagnose: false, basis: 'explicit_executable' });
    assert.equal(mode.writeScope, 'documents_only', prompt);
    assert.deepEqual(hintSideEffects(prompt), ['write']);
    const value = structure(prompt, '审计系统', '产出报告').value;
    assert.equal(value.outcomeMode.writeScope, 'documents_only');
    assert.ok(value.constraints.includes('Write only the requested document artifacts; do not change code, runtime rules or configuration.'));
  }
  for (const prompt of [
    '审计 devrules 工作系统，不要改代码，也不要写任何文件',
    '只写审计报告，但不要写任何文件',
    'Audit devrules; do not write any files; only write a report.',
    '只读，审计系统，只写报告',
    '示例：“只把结论写入文档”。本轮只分析，不要修改代码。',
    '不要写审计报告，只分析原因',
    '仅审查 devrules 架构是否合理',
    '先分析，等我确认后再只写审计报告，不修改代码',
    '只解释如何写审计报告，不修改代码',
    '只读冷审实现',
    '只读冷审实现正确性',
  ]) {
    const mode = classifyOutcomeMode(prompt, '写入报告并修复代码');
    assert.equal(mode.mode, 'read_only', prompt);
    assert.equal(mode.writeScope, undefined, prompt);
  }
  const repair = classifyOutcomeMode('审查 devrules 架构，然后修复代码并验证');
  assert.equal(repair.mode, 'executable');
  assert.equal(repair.writeScope, undefined);
  assert.equal(classifyOutcomeMode('只读冷审实现，然后修复代码并验证').mode, 'executable',
    'a separate explicit repair clause remains executable after a cold review topic');
  const noReportOnly = classifyOutcomeMode('不要只写审计报告，请修复代码并验证');
  assert.equal(noReportOnly.mode, 'executable');
  assert.equal(noReportOnly.writeScope, undefined);
  for (const prompt of [
    '不要修改文件A，只修改文件B',
    '不要修改文件 src/a.js，修复 src/b.js',
    'Do not modify file src/a.js; fix src/b.js.',
    '只写报告里的这个函数说明，再修复代码',
    '只写报告并修复代码',
    'Only write the report, then fix the code.',
  ]) {
    const mode = classifyOutcomeMode(prompt);
    assert.equal(mode.mode, 'executable', prompt);
    assert.equal(mode.writeScope, undefined, prompt);
  }
  assert.ok(validateOutcomeMode({ ...repair, writeScope: 'all' }).length);
  assert.ok(validateOutcomeMode({ ...classifyOutcomeMode('只读'), writeScope: 'documents_only' }).length);
  assert.equal(classifyOutcomeMode('只检查所有更新，直到形成完整报告').mode, 'read_only');
  assert.equal(classifyOutcomeMode('继续推进所有 PR，直至完整完成并统一发版').mode, 'executable');
  assert.equal(classifyOutcomeMode('不要推进或发版，只检查当前更新').mode, 'read_only');
  assert.equal(classifyOutcomeMode('检查这些更新，然后推送已验证的提交').mode, 'executable');
  assert.equal(classifyOutcomeMode('检查本地和云端变动，之后提交推送，直至完成并统一发版。必要时可以向我报告。更新目的是优化整个系统。').mode, 'executable',
    'a reporting permission must not absorb an execution verb from another sentence');
  assert.equal(classifyOutcomeMode('我可以修复这个系统吗？').mode, 'unspecified',
    'a real permission question remains non-executable');
  assert.equal(classifyOutcomeMode('你自己去仔细研究这个网站，然后针对它做这种特制的分支工作流，具体怎么交易怎么监控').mode, 'executable');
  assert.equal(classifyOutcomeMode('我想知道怎么做这个工作流').mode, 'unspecified');
  assert.equal(classifyOutcomeMode('只分析一下应该怎么做这个工作流，不要修改文件').mode, 'read_only');
  const schema = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'templates/prompt/structured-prompt.schema.json'), 'utf8'),
  );

  const issue = structure(
    '这个按钮点了没反应，你看看。',
    '恢复按钮响应',
    '点击按钮触发预期操作',
  ).value;
  assertExecutable(issue.outcomeMode, { diagnose: true, basis: 'concrete_product_issue' });
  assert.deepEqual(issue.expectedSideEffects, ['write']);

  const improvement = structure(
    '当前订阅页面太拥挤，帮我优化一下信息层级。',
    '优化当前订阅页的信息层级',
    '页面层级清晰且不拥挤',
  ).value;
  assertExecutable(improvement.outcomeMode, { diagnose: true, basis: 'explicit_executable' });
  assert.deepEqual(improvement.expectedSideEffects, ['write']);

  const direct = structure(
    '新增导出按钮。',
    '实现导出按钮',
    '用户可以导出内容',
  ).value;
  assertExecutable(direct.outcomeMode, { diagnose: false, basis: 'explicit_executable' });

  const readOnly = structure(
    '只分析当前页面为什么显得拥挤，不要修改任何代码。',
    '优化当前页面布局',
    '页面不再拥挤',
  ).value;
  assert.deepEqual(readOnly.outcomeMode, {
    mode: 'read_only',
    basis: 'explicit_read_only',
    requiredPhases: [],
    terminalEvidence: [],
  });
  assert.deepEqual(readOnly.expectedSideEffects, ['none']);

  const permission = structure(
    '可以修改这个模块吗？',
    '判断是否允许修改模块',
    '说明修改权限',
  ).value;
  assert.equal(permission.outcomeMode.mode, 'unspecified');
  assert.equal(permission.outcomeMode.basis, 'insufficient_evidence');
  assert.deepEqual(permission.expectedSideEffects, ['none']);

  const scopedNoCode = structure(
    '不要修改代码，只调整配置。',
    '调整配置',
    '配置产生预期行为',
  ).value;
  assertExecutable(scopedNoCode.outcomeMode, { diagnose: false, basis: 'explicit_executable' });
  assert.deepEqual(scopedNoCode.expectedSideEffects, ['write']);

  const conceptual = structure(
    '帮我解释 regression 是什么。',
    '解释 regression',
    '给出概念说明',
  ).value;
  assert.equal(conceptual.outcomeMode.mode, 'unspecified');
  assert.deepEqual(conceptual.expectedSideEffects, ['none']);

  for (const value of [issue, improvement, direct, readOnly, permission, scopedNoCode, conceptual]) {
    assert.deepEqual(validateSchemaValue(value, schema, schema), []);
    assert.deepEqual(validateOutcomeMode(value.outcomeMode), []);
    assert.deepEqual(
      validateOutcomeSideEffects(value.outcomeMode, value.expectedSideEffects),
      [],
    );
  }

  assert.ok(validateOutcomeMode({
    mode: 'executable',
    basis: 'concrete_product_issue',
    requiredPhases: ['diagnose'],
    terminalEvidence: ['implemented_and_verified'],
  }).length >= 2);
  assert.ok(validateOutcomeMode({
    mode: 'read_only',
    basis: 'explicit_executable',
    requiredPhases: ['implement', 'verify'],
    terminalEvidence: EXECUTABLE_TERMINALS,
  }).length >= 3);
  assert.ok(validateOutcomeMode({
    mode: 'unspecified',
    basis: 'insufficient_evidence',
    requiredPhases: [],
    terminalEvidence: [],
    localPath: '/private/device/path',
  }).some((item) => item.includes('unexpected property')));
  assert.ok(validateOutcomeSideEffects(issue.outcomeMode, ['none']).length > 0);
  assert.ok(validateOutcomeSideEffects(readOnly.outcomeMode, ['write']).length > 0);
  assert.ok(validateOutcomeSideEffects(permission.outcomeMode, ['none', 'external']).length > 0);
  assert.deepEqual(validateOutcomeMode(undefined), []);
  assert.deepEqual(validateOutcomeSideEffects(undefined, ['none']), []);

  // JSON output must remain the schema-valid prompt itself. Ledger storage is
  // device-local and may be acknowledged only without exposing its path.
  const ledgerRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-outcome-ledger-private-'));
  Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR = ledgerRoot;
  const secretMarker = 'RAW-PRIVATE-MARKER-9f7a';
  const ledgerOutput = capture([
    'structure', '--repo', ROOT, '--json',
    '--input', `当前设置页面太拥挤，帮我优化一下。${secretMarker}`,
    '--intent', '优化当前设置页面',
    '--goal', '设置页面层级清晰',
  ]);
  assert.equal(ledgerOutput.exitCode, 0, ledgerOutput.stderr);
  const structured = JSON.parse(ledgerOutput.stdout);
  assert.equal(Object.hasOwn(structured, 'ledger'), false);
  assert.ok(!ledgerOutput.stdout.includes(ledgerRoot));
  assert.ok(!ledgerOutput.stderr.includes(ledgerRoot));
  assert.equal(ledgerOutput.stderr.trim(), 'prompt ledger: record appended');
  assert.deepEqual(validateSchemaValue(structured, schema, schema), []);

  const ledgerFiles = fs.readdirSync(ledgerRoot).filter((name) => name.endsWith('.jsonl'));
  assert.equal(ledgerFiles.length, 1);
  const ledgerText = fs.readFileSync(path.join(ledgerRoot, ledgerFiles[0]), 'utf8');
  const ledgerRecord = JSON.parse(ledgerText.trim());
  assert.equal(ledgerRecord.outcomeMode.mode, 'executable');
  assert.equal(ledgerRecord.outcomeMode.basis, 'explicit_executable');
  assert.deepEqual(ledgerRecord.outcomeMode.requiredPhases, ['diagnose', 'implement', 'verify']);
  assert.ok(!ledgerText.includes(secretMarker));
  assert.equal(Object.hasOwn(ledgerRecord, 'rawInput'), false);

  const history = capture(['history', '--repo', ROOT, '--json']);
  assert.equal(history.exitCode, 0, history.stderr);
  const historyValue = JSON.parse(history.stdout);
  assert.equal(historyValue.count, 1);
  assert.equal(historyValue.records[0].outcomeMode.mode, 'executable');

  const inconsistentPath = path.join(ledgerRoot, 'inconsistent.json');
  fs.writeFileSync(inconsistentPath, JSON.stringify({
    ...structured,
    expectedSideEffects: ['none'],
  }, null, 2));
  const invalid = capture(['validate', '--repo', ROOT, inconsistentPath, '--json']);
  assert.equal(invalid.exitCode, 1);
  assert.equal(JSON.parse(invalid.stdout).valid, false);
  assert.ok(JSON.parse(invalid.stdout).errors.some((item) => item.includes('expectedSideEffects')));

  delete Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR;
  fs.rmSync(ledgerRoot, { recursive: true, force: true });

  return {
    status: 'pass',
    checks: {
      canonicalModes: 7,
      semanticRejection: 6,
      modeSideEffectConsistency: 'pass',
      jsonLedgerPathPrivacy: 'pass',
      ledgerRawInputPrivacy: 'pass',
      legacyOptionalMode: 'pass',
    },
  };
}

export default runPromptOutcomeModeSelftest;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = runPromptOutcomeModeSelftest();
    process.stdout.write(`${JSON.stringify({ selftest: 'prompt-outcome-mode', ...report }, null, 2)}\n`);
    process.stdout.write('prompt outcome-mode selftest: PASS\n');
  } catch (error) {
    process.stderr.write(`prompt outcome-mode selftest failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
