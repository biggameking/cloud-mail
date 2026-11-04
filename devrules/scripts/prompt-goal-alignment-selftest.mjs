#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runPromptCli } from './devrules-lib/prompt-command.mjs';
import {
  createGoalAlignment,
  validateStructuredPromptValue,
} from './devrules-lib/prompt-goal-alignment.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(SCRIPT_DIR, '..');
const SCHEMA = JSON.parse(
  fs.readFileSync(path.join(REPO, 'templates/prompt/structured-prompt.schema.json'), 'utf8'),
);
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-goal-alignment-'));
const processEnv = Reflect.get(process, 'env');
const previousLedger = processEnv.DEVRULES_PROMPT_LEDGER_DIR;
processEnv.DEVRULES_PROMPT_LEDGER_DIR = path.join(TEMP, 'ledger');

function invoke(argv) {
  let stdout = '';
  let stderr = '';
  const result = runPromptCli(argv, {
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
  });
  return { ...result, stdout, stderr };
}

function structured(overrides = {}) {
  const raw = overrides.raw || '在已确认布局上提高视觉质量，不要重新设计页面。';
  const args = [
    'structure',
    '--repo', REPO,
    '--input', raw,
    '--intent', overrides.intent || '在保留已确认产品结构的前提下提高页面视觉完成度',
    '--goal', overrides.goal || '交付一版可审查的视觉优化',
    '--align',
    '--outcome-source', overrides.outcomeSource || 'explicit',
    '--success', overrides.success || '页面保持原有布局和交互结构，并且视觉细节明显更精致',
    '--solution', overrides.solution || '优化材质、字体、间距和动效细节',
    '--lock', overrides.lock || '保留已确认的布局和交互结构',
    '--allow-change', overrides.allowChange || '允许调整材质、字体、色彩、阴影和细节动效',
    '--non-goal', overrides.nonGoal || '不重新设计导航和页面结构',
    '--no-ledger',
    '--json',
  ];
  if (overrides.outcomeSourceRef) {
    args.push('--outcome-source-ref', overrides.outcomeSourceRef);
  }
  for (const assumption of overrides.assumptions || []) {
    args.push('--assumption', JSON.stringify(assumption));
  }
  if (overrides.question) args.push('--question', overrides.question);
  if (overrides.expectedGoalAnchor) {
    args.push('--expect-goal-anchor', overrides.expectedGoalAnchor);
  }
  const result = invoke(args);
  return {
    ...result,
    value: result.stdout.trim() ? JSON.parse(result.stdout) : null,
  };
}

function assumption(overrides = {}) {
  return {
    item: '现有设计稿代表当前有效基线',
    source: 'inferred',
    confidence: 'medium',
    impactIfWrong: 'high',
    validationMode: 'repository_evidence',
    validationPlan: '读取当前项目中已确认的设计材料和最近决策记录',
    defaultDecision: 'proceed',
    evidenceRefs: ['decision:design-baseline'],
    ...overrides,
  };
}

try {
  {
    const legacy = invoke([
      'structure',
      '--repo', REPO,
      '--input', '修正文案',
      '--intent', '修正指定文案',
      '--goal', '页面显示新文案',
      '--no-ledger',
      '--json',
    ]);
    assert.equal(legacy.exitCode, 0, legacy.stderr);
    const value = JSON.parse(legacy.stdout);
    assert.equal(Object.hasOwn(value, 'goalAlignment'), false);
    assert.deepEqual(value.acceptance, []);
    assert.equal(validateStructuredPromptValue(value, SCHEMA).valid, true);
  }

  {
    const readOnly = invoke([
      'structure',
      '--repo', REPO,
      '--input', '只读检查当前布局，不要修改任何文件。',
      '--intent', '检查当前布局',
      '--goal', '给出检查结论',
      '--no-ledger',
      '--json',
    ]);
    assert.equal(readOnly.exitCode, 0, readOnly.stderr);
    assert.deepEqual(JSON.parse(readOnly.stdout).expectedSideEffects, ['none']);
  }

  const base = structured({ assumptions: [assumption()] });
  assert.equal(base.exitCode, 0, base.stderr);
  assert.match(base.value.goalAlignment.goalAnchorId, /^ga-[a-f0-9]{24}$/);
  assert.match(base.value.goalAlignment.interpretationId, /^gi-[a-f0-9]{24}$/);
  assert.equal(base.value.goalAlignment.solutionPreferences[0].strength, 'suggested');
  assert.equal(base.value.goalAlignment.lockedConstraints[0].source, 'explicit');
  assert.equal(base.value.acceptance.length, 1);
  assert.ok(base.value.expectedSideEffects.includes('write'));
  assert.equal(validateStructuredPromptValue(base.value, SCHEMA).valid, true);

  {
    const first = createGoalAlignment({
      intent: '保持目标',
      goals: ['交付 A', '交付 B'],
      acceptance: ['用户看到 A', '用户看到 B'],
      solutionPreferences: ['路径 B', '路径 A'],
      lockedConstraints: ['锁定 B', '锁定 A'],
      allowedChanges: ['允许 B', '允许 A'],
      nonGoals: ['不做 B', '不做 A'],
      assumptions: [],
    });
    const second = createGoalAlignment({
      intent: '保持目标',
      goals: ['交付 B', '交付 A'],
      acceptance: ['用户看到 B', '用户看到 A'],
      solutionPreferences: ['路径 A', '路径 B'],
      lockedConstraints: ['锁定 A', '锁定 B'],
      allowedChanges: ['允许 A', '允许 B'],
      nonGoals: ['不做 A', '不做 B'],
      assumptions: [],
    });
    assert.equal(first.goalAnchorId, second.goalAnchorId);
    assert.equal(first.interpretationId, second.interpretationId);
  }

  {
    const composed = createGoalAlignment({
      intent: '交付 Café 页面',
      goals: ['完成视觉优化'],
      acceptance: ['用户看到 Café 标题'],
      lockedConstraints: ['保留导航'],
    });
    const decomposed = createGoalAlignment({
      intent: '交付 Cafe\u0301 页面',
      goals: ['完成视觉优化'],
      acceptance: ['用户看到 Cafe\u0301 标题'],
      lockedConstraints: ['保留导航'],
    });
    assert.equal(composed.goalAnchorId, decomposed.goalAnchorId);
    assert.equal(composed.interpretationId, decomposed.interpretationId);
  }

  {
    const missingAcceptance = invoke([
      'structure',
      '--repo', REPO,
      '--input', '复杂任务',
      '--intent', '完成复杂任务',
      '--goal', '交付结果',
      '--align',
      '--outcome-source', 'explicit',
      '--no-ledger',
      '--json',
    ]);
    assert.equal(missingAcceptance.exitCode, 2);
    assert.match(missingAcceptance.stderr, /missing semantic acceptance/);
  }

  {
    const missingOutcomeSource = invoke([
      'structure',
      '--repo', REPO,
      '--input', '复杂任务',
      '--intent', '完成复杂任务',
      '--goal', '交付结果',
      '--align',
      '--success', '用户获得正确结果',
      '--no-ledger',
      '--json',
    ]);
    assert.equal(missingOutcomeSource.exitCode, 2);
    assert.match(missingOutcomeSource.stderr, /missing semantic outcomeSource/);
  }

  {
    const changedSolution = structured({
      solution: '先只调整排版密度，再处理材质',
      assumptions: [assumption()],
    });
    assert.equal(changedSolution.exitCode, 0, changedSolution.stderr);
    assert.equal(
      changedSolution.value.goalAlignment.goalAnchorId,
      base.value.goalAlignment.goalAnchorId,
    );
    assert.notEqual(
      changedSolution.value.goalAlignment.interpretationId,
      base.value.goalAlignment.interpretationId,
    );
  }

  {
    const changedAssumption = structured({
      assumptions: [assumption({
        confidence: 'high',
        evidenceRefs: ['decision:design-baseline'],
      })],
    });
    assert.equal(changedAssumption.exitCode, 0, changedAssumption.stderr);
    assert.equal(
      changedAssumption.value.goalAlignment.goalAnchorId,
      base.value.goalAlignment.goalAnchorId,
    );
    assert.notEqual(
      changedAssumption.value.goalAlignment.interpretationId,
      base.value.goalAlignment.interpretationId,
    );
  }

  {
    const sourceA = createGoalAlignment({
      intent: '保持目标',
      goals: ['交付结果'],
      acceptance: ['用户可观察结果'],
      lockedConstraints: [{
        item: '保留已批准布局',
        source: 'repository',
        sourceRef: 'docs/design/decision-a.md',
      }],
    });
    const sourceB = createGoalAlignment({
      intent: '保持目标',
      goals: ['交付结果'],
      acceptance: ['用户可观察结果'],
      lockedConstraints: [{
        item: '保留已批准布局',
        source: 'conversation',
        sourceRef: 'conversation:latest-layout-lock',
      }],
    });
    assert.equal(
      sourceA.goalAnchorId,
      sourceB.goalAnchorId,
      'provenance movement must not masquerade as a changed user goal',
    );
    assert.notEqual(
      sourceA.interpretationId,
      sourceB.interpretationId,
      'provenance movement must remain visible in the interpretation identity',
    );
  }

  {
    const explicitOutcome = structured({
      outcomeSource: 'explicit',
      assumptions: [assumption()],
    });
    const repositoryOutcome = structured({
      outcomeSource: 'repository',
      outcomeSourceRef: 'docs/product-truth.md#current-outcome',
      assumptions: [assumption()],
    });
    assert.equal(explicitOutcome.exitCode, 0, explicitOutcome.stderr);
    assert.equal(repositoryOutcome.exitCode, 0, repositoryOutcome.stderr);
    assert.equal(
      explicitOutcome.value.goalAlignment.goalAnchorId,
      repositoryOutcome.value.goalAlignment.goalAnchorId,
    );
    assert.notEqual(
      explicitOutcome.value.goalAlignment.interpretationId,
      repositoryOutcome.value.goalAlignment.interpretationId,
    );

    const missingOutcomeRef = structured({
      outcomeSource: 'repository',
      assumptions: [assumption()],
    });
    assert.equal(missingOutcomeRef.exitCode, 1);
    assert.match(missingOutcomeRef.stderr, /sourceRef is required for source repository/);

    const inferredOutcome = structured({
      outcomeSource: 'inferred',
      assumptions: [assumption()],
    });
    assert.equal(inferredOutcome.exitCode, 1);
    assert.match(inferredOutcome.stderr, /cannot turn an inferred item into a protected boundary/);
  }

  for (const [field, value] of [
    ['intent', '重新设计整个产品页面'],
    ['success', '页面采用全新的导航和布局'],
    ['lock', '只保留品牌名称'],
    ['allowChange', '允许改变全部产品结构'],
    ['nonGoal', '不调整字体和材质'],
  ]) {
    const changed = structured({ [field]: value, assumptions: [assumption()] });
    assert.equal(changed.exitCode, 0, `${field}: ${changed.stderr}`);
    assert.notEqual(
      changed.value.goalAlignment.goalAnchorId,
      base.value.goalAlignment.goalAnchorId,
      `${field} must change protected goal anchor`,
    );
  }

  {
    const requiredA = structured({
      solution: JSON.stringify({
        item: '使用 Godot',
        source: 'explicit',
        strength: 'required',
      }),
      assumptions: [assumption()],
    });
    const requiredB = structured({
      solution: JSON.stringify({
        item: '使用原生 SwiftUI',
        source: 'explicit',
        strength: 'required',
      }),
      assumptions: [assumption()],
    });
    assert.equal(requiredA.exitCode, 0, requiredA.stderr);
    assert.equal(requiredB.exitCode, 0, requiredB.stderr);
    assert.notEqual(
      requiredA.value.goalAlignment.goalAnchorId,
      requiredB.value.goalAlignment.goalAnchorId,
    );
  }

  {
    const reversible = structured({
      assumptions: [assumption({
        confidence: 'high',
        impactIfWrong: 'low',
        validationMode: 'not_required',
        validationPlan: '可逆的局部顺序选择，不影响目标或受保护边界',
        defaultDecision: 'proceed',
      })],
    });
    assert.equal(reversible.exitCode, 0, reversible.stderr);
  }

  {
    const unresolvedButBounded = structured({
      assumptions: [assumption({
        validationMode: 'repository_evidence',
        validationPlan: '先读取当前项目决定，再进入依赖该假设的实现',
        defaultDecision: 'defer',
        evidenceRefs: [],
      })],
    });
    assert.equal(unresolvedButBounded.exitCode, 0, unresolvedButBounded.stderr);

    const silentProceed = structured({
      assumptions: [assumption({
        validationMode: 'repository_evidence',
        validationPlan: '稍后读取当前项目决定',
        defaultDecision: 'proceed',
        evidenceRefs: [],
      })],
    });
    assert.equal(silentProceed.exitCode, 1);
    assert.match(silentProceed.stderr, /only after validation evidence is recorded/);
  }

  {
    const invalid = structured({
      assumptions: [assumption({
        validationMode: 'not_required',
        validationPlan: '不验证',
      })],
    });
    assert.equal(invalid.exitCode, 1);
    assert.match(invalid.stderr, /high-impact assumption requires validation/);
  }

  {
    const invalid = structured({
      assumptions: [assumption({
        validationMode: 'user_decision',
        validationPlan: '由用户确认当前基线',
        defaultDecision: 'proceed',
      })],
    });
    assert.equal(invalid.exitCode, 1);
    assert.match(invalid.stderr, /user_decision validation requires defaultDecision ask/);

    const valid = structured({
      assumptions: [assumption({
        validationMode: 'user_decision',
        validationPlan: '由用户确认当前基线',
        defaultDecision: 'ask',
      })],
      question: '当前附件中的布局是否仍是必须保留的有效基线？',
    });
    assert.equal(valid.exitCode, 0, valid.stderr);
  }

  {
    const conflict = structured({
      lock: '页面结构',
      allowChange: '页面结构',
      assumptions: [assumption()],
    });
    assert.equal(conflict.exitCode, 1);
    assert.match(conflict.stderr, /appears in both locked constraint and allowed change/);
  }

  {
    const inferredLock = structured({
      lock: JSON.stringify({
        item: '必须继续使用当前布局',
        source: 'inferred',
      }),
      assumptions: [assumption()],
    });
    assert.equal(inferredLock.exitCode, 1);
    assert.match(inferredLock.stderr, /cannot turn an inferred item into a protected boundary/);
  }

  {
    const missingSourceRef = structured({
      lock: JSON.stringify({
        item: '保留项目已批准架构',
        source: 'repository',
      }),
      assumptions: [assumption()],
    });
    assert.equal(missingSourceRef.exitCode, 1);
    assert.match(missingSourceRef.stderr, /sourceRef is required for source repository/);
  }

  {
    const unknownField = structured({
      lock: JSON.stringify({
        item: '保留项目已批准架构',
        source: 'repository',
        sourceRef: 'docs/architecture.md',
        typoField: true,
      }),
      assumptions: [assumption()],
    });
    assert.equal(unknownField.exitCode, 1);
    assert.match(unknownField.stderr, /contains unknown field\(s\): typoField/);
  }

  {
    const file = path.join(TEMP, 'anchored.json');
    fs.writeFileSync(file, JSON.stringify(base.value, null, 2));
    const accepted = invoke([
      'validate', file,
      '--repo', REPO,
      '--expect-goal-anchor', base.value.goalAlignment.goalAnchorId,
      '--json',
    ]);
    assert.equal(accepted.exitCode, 0, accepted.stderr);
    assert.equal(JSON.parse(accepted.stdout).valid, true);

    const drifted = invoke([
      'validate', file,
      '--repo', REPO,
      '--expect-goal-anchor', 'ga-000000000000000000000000',
      '--json',
    ]);
    assert.equal(drifted.exitCode, 1);
    const result = JSON.parse(drifted.stdout);
    assert.equal(result.valid, false);
    assert.match(result.errors.join('\n'), /protected goal drift/);

    const malformedExpectation = invoke([
      'validate', file,
      '--repo', REPO,
      '--expect-goal-anchor', 'not-an-anchor',
      '--json',
    ]);
    assert.equal(malformedExpectation.exitCode, 1);
    assert.match(
      JSON.parse(malformedExpectation.stdout).errors.join('\n'),
      /expected goal anchor must match/,
    );
  }

  {
    const rawMarker = 'RAW-VOICE-SECRET-MARKER';
    const result = invoke([
      'structure',
      '--repo', REPO,
      '--input', `嗯，就是那个 ${rawMarker}，把页面精致一点，但不要改布局。`,
      '--voice',
      '--intent', '在保留布局的前提下提高页面完成度',
      '--goal', '交付一版视觉优化',
      '--align',
      '--outcome-source', 'explicit',
      '--success', '布局不变且视觉质量提升',
      '--lock', '保留布局',
      '--allow-change', '允许调整视觉细节',
      '--non-goal', '不重新设计页面结构',
      '--json',
    ]);
    assert.equal(result.exitCode, 0, result.stderr);
    const value = JSON.parse(result.stdout);
    assert.equal(Object.hasOwn(value, 'ledger'), false);
    assert.ok(value.voiceFidelity);
    assert.match(result.stderr, /prompt ledger: record appended/);

    const ledgerFiles = fs.readdirSync(processEnv.DEVRULES_PROMPT_LEDGER_DIR);
    assert.equal(ledgerFiles.length, 1);
    const ledgerText = fs.readFileSync(
      path.join(processEnv.DEVRULES_PROMPT_LEDGER_DIR, ledgerFiles[0]),
      'utf8',
    );
    const record = JSON.parse(ledgerText.trim());
    assert.equal(record.goalAlignment.goalAnchorId, value.goalAlignment.goalAnchorId);
    assert.equal(record.goalAlignment.lockedConstraintCount, 1);
    assert.equal(Object.hasOwn(record.goalAlignment, 'lockedConstraints'), false);
    assert.equal(ledgerText.includes(rawMarker), false);

    const file = path.join(TEMP, 'json-output.json');
    fs.writeFileSync(file, result.stdout);
    const validation = invoke(['validate', file, '--repo', REPO, '--json']);
    assert.equal(validation.exitCode, 0, validation.stderr);
    assert.equal(JSON.parse(validation.stdout).valid, true);
  }

  console.log('prompt goal-alignment selftest: PASS');
} finally {
  if (previousLedger === undefined) delete processEnv.DEVRULES_PROMPT_LEDGER_DIR;
  else processEnv.DEVRULES_PROMPT_LEDGER_DIR = previousLedger;
  fs.rmSync(TEMP, { recursive: true, force: true });
}
