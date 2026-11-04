#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  NATIVE_GOAL_EXECUTION_DISCIPLINE, UNBOUNDED_GOAL_CHECKPOINT_TOKENS, codexNativeGoalBudget, codexNativeGoalContext, codexNativeGoalIntent,
} from '../hooks/codex-native-goal-context.mjs';
import { GOAL_EXECUTION_DISCIPLINE } from '../scripts/devrules-lib/goal/continuation.mjs';

assert.equal(NATIVE_GOAL_EXECUTION_DISCIPLINE, GOAL_EXECUTION_DISCIPLINE, 'host-native and devrules-owned Goals share one execution discipline');

const requests = [
  '请自行设立目标和验收标准。',
  '请先设定目标和验收标准，再继续开发。',
  '我们进入下一阶段开发。请你自行梳理、思考、设立目标和验收标准，推进开发。',
  '根据项目实际情况和后续规划，自主建立目标与验收标准然后执行。',
  'Please set a goal and acceptance criteria for the migration, then implement it.',
  'Can you set a goal and acceptance criteria for this migration?',
  '请设置 Codex 的 goal。',
  '请先修复解析器，然后创建 goal。',
  '请设置 goal，但不要创建 PR。',
  '请自行设立目标和验收标准；部署前再等我确认。',
  'Please create a goal now. Ask me before deploying.',
  '/goal Verify the current migration contract without editing code.',
];
const nonRequests = [
  '完成这个很长的开发任务。',
  '不用设立目标和验收标准，按现有计划开发。',
  '无需建立目标和验收标准，直接修复这个 bug。',
  '我之前说请自行设立目标和验收标准，现在请修复这句话的路由。',
  '请编写会议文档，包含产品目标和验收标准。',
  '不要自行设立目标和验收标准，只解释这份设计。',
  '请自行设立目标和验收标准，但不要进入 goal 模式。',
  '请先思考如何自行设立目标和验收标准，不要立即实施。',
  '解释为什么自行设立目标和验收标准没有进入 Goal 模式。',
  '如果用户说请自行设立目标和验收标准，你会怎么做？',
  '我每次说“请自行设立目标和验收标准”，现在却不触发，请修复路由。',
  'Example: "Please set a goal and acceptance criteria". Explain this example.',
  '```text\n请自行设立目标和验收标准\n```\n只审查这段提示词。',
  '> 请自行设立目标和验收标准\n请解释这个例子。',
  '<codex_delegation>请自行设立目标和验收标准</codex_delegation>',
  '修复自动设置目标和验收标准的逻辑。',
  '请修复 create goal 命令的解析错误。',
  'Please implement the create goal API endpoint.',
  '请审查以下需求，并修复路由：用户请求设立目标和验收标准。',
  "'请自行设立目标和验收标准' 这句话触发错了，请修复。",
  "Example: 'Please set a goal and acceptance criteria'. Fix the parser.",
  '‘请自行设立目标和验收标准’ 这句话触发错了，请修复。',
  '请实现创建 goal 的接口。',
  'Create goal API endpoint tests.',
  '设置目标和验收标准的按钮坏了，请修复。',
  '请设置 goal，但暂时不要创建。',
  '请自行设立目标和验收标准，等我确认后再创建。',
  '请自行设立目标和验收标准，确认之前不要创建。',
  '等我确认后再创建 goal。',
  'Please set a goal and acceptance criteria if I approve the plan.',
  'After I approve the plan, create a goal.',
  "Please create a goal, but don't create it yet.",
];
for (const prompt of requests) {
  assert.equal(codexNativeGoalIntent(prompt), 'create', prompt);
  assert.match(codexNativeGoalContext(prompt), /get_goal.*create_goal/);
}
for (const prompt of nonRequests) {
  assert.equal(codexNativeGoalIntent(prompt), 'none', prompt);
  assert.equal(codexNativeGoalContext(prompt), '', prompt);
}
for (const prompt of ['/goal', '/goal pause', '/goal resume', '/goal clear']) {
  assert.equal(codexNativeGoalIntent(prompt), 'control');
  assert.equal(codexNativeGoalContext(prompt), '');
}
const continuation = '<codex_internal_context source="goal">Continue the active goal.</codex_internal_context>';
assert.equal(codexNativeGoalIntent(continuation), 'continuation');
assert.doesNotMatch(codexNativeGoalContext(continuation), /create_goal/);
assert.match(codexNativeGoalContext(continuation), /before ending the turn or completing the Goal/);
assert.match(codexNativeGoalContext(continuation), /one-turn side question[\s\S]*return to the initiative anchor without repeating it/);
assert.match(codexNativeGoalContext(continuation), /not native completion interception or an automatic scheduler/);
assert.match(codexNativeGoalContext(requests[0]), /complete current user request/);
assert.match(codexNativeGoalContext(requests[0]), /intake estimate[\s\S]*token budget/);
const hostContinuation = (used, budget) => `<codex_internal_context source="goal">\nBudget:\n- Tokens used: ${used}\n- Token budget: ${budget}\n</codex_internal_context>`;
assert.deepEqual(codexNativeGoalBudget(hostContinuation(5903671, 'none')), { tokensUsed: 5903671, bounded: false });
assert.equal(codexNativeGoalBudget(continuation), null, 'a prompt without host accounting has no budget reading');
assert.doesNotMatch(codexNativeGoalContext(hostContinuation(5903671, 'none')), /Unbounded Goal checkpoint/);
assert.match(codexNativeGoalContext(hostContinuation(UNBOUNDED_GOAL_CHECKPOINT_TOKENS, 'none')), /Unbounded Goal checkpoint[\s\S]*\/goal pause/);
assert.match(codexNativeGoalContext(hostContinuation('85,170,589', 'none')), /Unbounded Goal checkpoint/);
assert.doesNotMatch(codexNativeGoalContext(hostContinuation(85170589, '90000000')), /Unbounded Goal checkpoint/, 'a host-enforced budget needs no model-side checkpoint');
console.log(`Codex native Goal context selftest: PASS (${requests.length + nonRequests.length + 12} intent cases)`);
