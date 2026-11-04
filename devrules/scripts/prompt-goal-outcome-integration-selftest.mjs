#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPromptCli } from './devrules-lib/prompt-command.mjs';
import { validateSchemaValue } from './devrules-lib/schema-validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMA = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'templates/prompt/structured-prompt.schema.json'), 'utf8'),
);

function invoke(argv) {
  let stdout = '';
  let stderr = '';
  const result = runPromptCli(argv, {
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
  });
  return { ...result, stdout, stderr };
}

function aligned(overrides = {}) {
  const args = [
    'structure',
    '--repo', ROOT,
    '--input', overrides.input || '当前订阅页太拥挤，按已确认布局优化视觉层级，但不要修改支付接口。',
    '--intent', overrides.intent || '在保留已确认布局和支付接口的前提下优化当前订阅页视觉层级',
    '--goal', overrides.goal || '订阅页层级清晰且交互保持正常',
    '--align',
    '--outcome-source', overrides.outcomeSource || 'explicit',
    '--success', overrides.success || '页面不再拥挤，布局结构和支付接口保持不变',
    '--solution', overrides.solution || '调整间距、字号和视觉分组',
    '--lock', overrides.lock || '保留已确认布局结构',
    '--lock', overrides.secondLock || '保持支付接口不变',
    '--allow-change', overrides.allowChange || '允许调整订阅页视觉样式和间距',
    '--non-goal', overrides.nonGoal || '不重构支付流程',
    '--no-ledger',
    '--json',
  ];
  if (overrides.expectedGoalAnchor) {
    args.push('--expect-goal-anchor', overrides.expectedGoalAnchor);
  }
  const result = invoke(args);
  return {
    ...result,
    value: result.stdout.trim() ? JSON.parse(result.stdout) : null,
  };
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-prompt-goal-outcome-'));
const previousLedger = Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR;

try {
  const base = aligned();
  assert.equal(base.exitCode, 0, base.stderr);
  assert.equal(base.value.outcomeMode.mode, 'executable');
  assert.ok(base.value.outcomeMode.requiredPhases.includes('implement'));
  assert.ok(base.value.outcomeMode.requiredPhases.includes('verify'));
  assert.ok(base.value.expectedSideEffects.includes('write'));
  assert.match(base.value.goalAlignment.goalAnchorId, /^ga-[a-f0-9]{24}$/);
  assert.match(base.value.goalAlignment.interpretationId, /^gi-[a-f0-9]{24}$/);
  assert.deepEqual(validateSchemaValue(base.value, SCHEMA, SCHEMA), []);

  const solutionChanged = aligned({
    solution: '优先调整留白和信息密度，保留其他实现自由',
  });
  assert.equal(solutionChanged.exitCode, 0, solutionChanged.stderr);
  assert.equal(
    solutionChanged.value.goalAlignment.goalAnchorId,
    base.value.goalAlignment.goalAnchorId,
    'an advisory solution change must not change the protected goal',
  );
  assert.notEqual(
    solutionChanged.value.goalAlignment.interpretationId,
    base.value.goalAlignment.interpretationId,
    'an advisory solution change must remain visible in interpretation identity',
  );

  const lockChanged = aligned({ lock: '允许重新设计布局结构' });
  assert.equal(lockChanged.exitCode, 0, lockChanged.stderr);
  assert.notEqual(
    lockChanged.value.goalAlignment.goalAnchorId,
    base.value.goalAlignment.goalAnchorId,
    'a changed protected boundary must change the goal anchor',
  );

  const file = path.join(temp, 'aligned.json');
  fs.writeFileSync(file, JSON.stringify(base.value, null, 2));
  const accepted = invoke([
    'validate', file,
    '--repo', ROOT,
    '--expect-goal-anchor', base.value.goalAlignment.goalAnchorId,
    '--json',
  ]);
  assert.equal(accepted.exitCode, 0, accepted.stderr);
  const acceptedValue = JSON.parse(accepted.stdout);
  assert.equal(acceptedValue.valid, true);
  assert.equal(acceptedValue.goalAnchorId, base.value.goalAlignment.goalAnchorId);
  assert.equal(acceptedValue.outcomeMode, 'executable');

  const drifted = invoke([
    'validate', file,
    '--repo', ROOT,
    '--expect-goal-anchor', 'ga-000000000000000000000000',
    '--json',
  ]);
  assert.equal(drifted.exitCode, 1);
  assert.match(JSON.parse(drifted.stdout).errors.join('\n'), /protected goal drift/);

  const inconsistent = {
    ...base.value,
    expectedSideEffects: ['none'],
  };
  const inconsistentFile = path.join(temp, 'inconsistent.json');
  fs.writeFileSync(inconsistentFile, JSON.stringify(inconsistent, null, 2));
  const rejected = invoke(['validate', inconsistentFile, '--repo', ROOT, '--json']);
  assert.equal(rejected.exitCode, 1);
  assert.match(JSON.parse(rejected.stdout).errors.join('\n'), /executable outcome requires write/);

  const readOnly = invoke([
    'structure',
    '--repo', ROOT,
    '--input', '只分析当前订阅页为什么显得拥挤，不要修改任何文件。',
    '--intent', '分析当前订阅页拥挤原因',
    '--goal', '给出有证据的分析结论',
    '--align',
    '--outcome-source', 'explicit',
    '--success', '明确造成拥挤的现有布局因素',
    '--lock', '不修改任何文件',
    '--non-goal', '不实施页面改动',
    '--no-ledger',
    '--json',
  ]);
  assert.equal(readOnly.exitCode, 0, readOnly.stderr);
  const readOnlyValue = JSON.parse(readOnly.stdout);
  assert.equal(readOnlyValue.outcomeMode.mode, 'read_only');
  assert.deepEqual(readOnlyValue.expectedSideEffects, ['none']);
  assert.ok(readOnlyValue.goalAlignment);

  const permission = invoke([
    'structure',
    '--repo', ROOT,
    '--input', '可以修改这个模块吗？',
    '--intent', '判断当前模块是否允许修改',
    '--goal', '说明现有修改权限边界',
    '--no-ledger',
    '--json',
  ]);
  assert.equal(permission.exitCode, 0, permission.stderr);
  const permissionValue = JSON.parse(permission.stdout);
  assert.equal(permissionValue.outcomeMode.mode, 'unspecified');
  assert.deepEqual(permissionValue.expectedSideEffects, ['none']);

  Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR = path.join(temp, 'ledger');
  const rawMarker = 'RAW-INTEGRATION-PRIVATE-MARKER';
  const ledgerRun = invoke([
    'structure',
    '--repo', ROOT,
    '--input', `当前页面太拥挤，帮我优化一下。${rawMarker}`,
    '--intent', '优化当前页面层级',
    '--goal', '页面层级清晰',
    '--align',
    '--outcome-source', 'explicit',
    '--success', '页面不再拥挤',
    '--allow-change', '允许调整视觉层级',
    '--non-goal', '不重构其他页面',
    '--json',
  ]);
  assert.equal(ledgerRun.exitCode, 0, ledgerRun.stderr);
  const ledgerValue = JSON.parse(ledgerRun.stdout);
  assert.equal(Object.hasOwn(ledgerValue, 'ledger'), false);
  assert.match(ledgerRun.stderr, /prompt ledger: record appended/);
  assert.ok(!ledgerRun.stderr.includes(Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR));

  const ledgerFiles = fs.readdirSync(Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR);
  assert.equal(ledgerFiles.length, 1);
  const ledgerText = fs.readFileSync(
    path.join(Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR, ledgerFiles[0]),
    'utf8',
  );
  const record = JSON.parse(ledgerText.trim());
  assert.equal(record.outcomeMode.mode, 'executable');
  assert.equal(record.goalAlignment.goalAnchorId, ledgerValue.goalAlignment.goalAnchorId);
  assert.equal(Object.hasOwn(record.goalAlignment, 'lockedConstraints'), false);
  assert.equal(ledgerText.includes(rawMarker), false);

  const rule = fs.readFileSync(path.join(ROOT, 'rules/prompt-middle-layer.md'), 'utf8');
  const workflow = fs.readFileSync(path.join(ROOT, 'workflows/prompt-structuring.md'), 'utf8');
  const template = fs.readFileSync(path.join(ROOT, 'templates/prompt/structured-prompt.md'), 'utf8');
  assert.match(rule, /Product-Issue Intent Bridge/);
  assert.match(rule, /Goal-Alignment Spine/);
  assert.match(rule, /expectedSideEffects.*scope hint/s);
  assert.match(workflow, /Consume `outcomeMode`/);
  assert.match(workflow, /goalAnchorId/);
  assert.match(template, /Relationship Between The Three Contracts/);

  console.log('prompt goal-outcome integration selftest: PASS');
} finally {
  if (previousLedger === undefined) delete Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR;
  else Reflect.get(process, 'env').DEVRULES_PROMPT_LEDGER_DIR = previousLedger;
  fs.rmSync(temp, { recursive: true, force: true });
}
