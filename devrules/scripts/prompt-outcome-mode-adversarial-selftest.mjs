// Adversarial boundary matrix for prompt outcome-mode classification.
// Run: node scripts/prompt-outcome-mode-adversarial-selftest.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EXECUTABLE_TERMINAL_EVIDENCE,
  classifyOutcomeMode,
  hintSideEffects,
  validateOutcomeMode,
} from './devrules-lib/prompt-outcome-mode.mjs';

const CASES = [
  ['issue-button', '这个按钮没反应，你看看。', '修复按钮响应', 'executable', ['write']],
  ['issue-layout', '这个页面太拥挤了，你看看。', '优化页面布局', 'executable', ['write']],
  ['new-feature', '新增导出按钮。', '实现导出按钮', 'executable', ['write']],
  ['confirmed-plan', '按已确认方案修改页面布局。', '实施页面布局', 'executable', ['write']],
  ['scoped-no-edit', '修复登录问题，但不要修改支付接口。', '修复登录问题', 'executable', ['write']],
  ['global-no-code-config', '不要修改代码，只调整配置。', '调整配置', 'executable', ['write']],
  ['global-no-code-docs', '不要改代码，更新说明文档。', '更新说明文档', 'executable', ['write']],
  ['not-read-only', '这不是只读任务，修复同步问题。', '修复同步问题', 'executable', ['write']],
  ['do-not-only-analyze', '不要只分析，直接修复这个问题。', '修复当前问题', 'executable', ['write']],
  ['dont-just-analyze', "Don't just analyze it; fix the regression.", 'Fix regression', 'executable', ['write']],
  ['advice-then-execute', '请给出建议，然后直接实施。', '实施改进', 'executable', ['write']],
  ['analyze-then-fix', '先分析再直接修复。', '分析并修复', 'executable', ['write']],
  ['conditional-fix', '检查是否有 bug，发现后直接修复。', '检查并修复', 'executable', ['write']],
  ['imperative-improve', 'Improve the dashboard now.', 'Improve dashboard', 'executable', ['write']],
  ['apply-advice', '应用已确认建议。', '应用建议', 'executable', ['write']],
  ['can-you-improve', 'Can you improve the dashboard?', 'Improve dashboard', 'executable', ['write']],
  ['analysis-only', '只分析这个 bug，不要修改代码。', '分析 bug', 'read_only', ['none']],
  ['review-only', 'Review this regression only; do not edit.', 'Review regression', 'read_only', ['none']],
  ['advice-plan', '请给出页面优化建议和方案。', '给出建议', 'read_only', ['none']],
  ['how-cn', '这个页面怎么优化比较好？', '给出建议', 'read_only', ['none']],
  ['how-en', 'How would you improve the dashboard?', 'Provide advice', 'read_only', ['none']],
  ['suggest-how', 'Can you suggest how to improve the dashboard?', 'Provide suggestions', 'read_only', ['none']],
  ['deferred-fix', '先分析，后续再修复。', '先分析问题', 'read_only', ['none']],
  ['confirmation-gate', '先给方案，我确认后再修改。', '给出方案', 'read_only', ['none']],
  ['pr-review', '帮我 review 这个 PR。', 'Review PR', 'read_only', ['none']],
  ['hypothetical-review', '检查代码里有没有 bug，先给我审查结果。', '审查代码', 'read_only', ['none']],
  ['repair-plan', '制定修复方案。', '制定修复方案', 'read_only', ['none']],
  ['design-plan', '设计页面优化方案。', '设计优化方案', 'read_only', ['none']],
  ['audit-plan', '全量审计代码，发现 bug 请规划修复。', '审计并规划修复', 'read_only', ['none']],
  ['should-we', 'Should we improve the dashboard?', 'Evaluate whether to improve', 'read_only', ['none']],
  ['what-change', 'What would you change in this layout?', 'Provide layout advice', 'read_only', ['none']],
  ['permission-cn', '可以修改这个模块吗？', '判断是否允许修改模块', 'unspecified', ['none']],
  ['permission-en', 'Can I edit this module?', 'Determine whether editing is allowed', 'unspecified', ['none']],
  ['permission-en-allowed', 'Are we allowed to refactor this component?', 'Determine permission', 'unspecified', ['none']],
  ['concept-regression', '帮我解释 regression 是什么。', '解释概念', 'unspecified', ['none']],
  ['concept-browser', '解释浏览器渲染原理。', '解释原理', 'unspecified', ['none']],
  ['external-login', '使用浏览器登录开发者后台。', '登录后台', 'unspecified', ['external']],
  ['feature-opinion', '这个功能怎么样？', '评价功能', 'unspecified', ['none']],
  ['general-look', '帮我看看这个仓库。', '查看仓库', 'unspecified', ['none']],
  ['auth-code-not-external', 'Fix the auth module.', 'Fix auth', 'executable', ['write']],
  ['browser-compat-not-external', '修复浏览器兼容性问题。', '修复浏览器兼容性问题', 'executable', ['write']],
];

export function runPromptOutcomeModeAdversarialSelftest() {
  for (const [id, raw, semantic, expectedMode, expectedEffects] of CASES) {
    const outcome = classifyOutcomeMode(raw, semantic);
    const effects = hintSideEffects(raw, semantic);
    assert.equal(outcome.mode, expectedMode, `${id}: outcome mode`);
    assert.deepEqual(effects, expectedEffects, `${id}: side effects`);
    assert.deepEqual(validateOutcomeMode(outcome), [], `${id}: semantic validation`);
    if (expectedMode === 'executable') {
      assert.ok(outcome.requiredPhases.includes('implement'), `${id}: implement phase`);
      assert.ok(outcome.requiredPhases.includes('verify'), `${id}: verify phase`);
      assert.deepEqual(outcome.terminalEvidence, EXECUTABLE_TERMINAL_EVIDENCE, `${id}: terminal evidence`);
    } else {
      assert.deepEqual(outcome.requiredPhases, [], `${id}: no executable phases`);
      assert.deepEqual(outcome.terminalEvidence, [], `${id}: no executable terminal evidence`);
    }
  }
  return { status: 'pass', cases: CASES.length };
}

export default runPromptOutcomeModeAdversarialSelftest;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = runPromptOutcomeModeAdversarialSelftest();
    process.stdout.write(`prompt outcome-mode adversarial selftest: PASS (${result.cases} cases)\n`);
  } catch (error) {
    process.stderr.write(`prompt outcome-mode adversarial selftest failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
