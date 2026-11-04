#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await fs.readFile(path.join(root, 'workflows', 'long-horizon-goal-continuity.md'), 'utf8');
const authorityRule = await fs.readFile(path.join(root, 'rules', 'goal-first-autonomous-continuation', 'blocking-authority.md'), 'utf8');
const continuationRule = await fs.readFile(path.join(root, 'rules', 'goal-first-autonomous-continuation', 'continuation-exhaustion.md'), 'utf8');
const domain = JSON.parse(await fs.readFile(path.join(root, 'routing', 'domains', 'long-horizon-coordination.json'), 'utf8'));
const longHorizonNode = domain.nodes.find(({ id }) => id === 'long-horizon-goal-continuity');
const taskTransitionNode = domain.nodes.find(({ id }) => id === 'codex-task-transition');

assert.match(workflow, /ordinary long task does not itself authorize a native persistent Goal/i);
assert.match(workflow, /broad direction is initiative intent, not yet an executable Goal contract/i);
assert.match(workflow, /Agent owns a bounded read-only intent and\s+project discovery pass[\s\S]*drafts one executable Goal proposal/i);
assert.match(workflow, /one user confirmation before calling a\s+native Goal creation control[\s\S]*Goal-initiated material mutation[\s\S]*automatic continuation/i);
assert.match(workflow, /under-specified macro direction, not to an ordinary clear,\s*bounded request/i);
assert.match(workflow, /confirmed[\s\S]*autonomously execute its admitted criteria without asking for each\s+routine tranche/i);
assert.match(workflow, /cannot pause or cancel a different\s+task's Goal[\s\S]*no surrogate handoff, archive, advisory cross-task message/i);
assert.match(workflow, /applicability gate is conjunctive/i);
assert.match(workflow, /phase label is a planning aid, not a task-creation trigger/i);
assert.match(workflow, /explicit child-task creation alone/i);
assert.match(workflow, /objective digest[\s\S]*Phase ID[\s\S]*criterion ID[\s\S]*planned action[\s\S]*scope delta/i);
assert.match(workflow, /checkpoint without a current alignment receipt does not reset a\s+stall guard/i);
assert.match(workflow, /direct user message supersedes a pending automatic continuation ticket/i);
assert.match(workflow, /replaying a prior final answer for a different prompt is a\s+failed turn/i);
assert.match(workflow, /model, reasoning-effort, or execution-generation[\s\S]*continuity discontinuity/i);
assert.match(workflow, /creation provenance cannot show an explicit\s+user request is a legacy\/inferred Goal/i);
assert.match(workflow, /closed execution\s+contract[\s\S]*falsifiable stopping claim[\s\S]*must not change/i);
assert.match(workflow, /replacement Goal for the same initiative does not erase its predecessor/i);
assert.match(workflow, /Codex Native Goal Bridge[\s\S]*native Goal remains the host-owned persistence[\s\S]*exact-session devrules workflow session/i);
assert.match(workflow, /do not create a parallel devrules Goal state machine/i);
assert.match(workflow, /goal\.continuation@1[\s\S]*goal\.proof-gate@1[\s\S]*remain[\s\S]*degraded/i);
assert.match(workflow, /Role-labeled `user` messages[\s\S]*execution context, not direct-user authority/i);
assert.match(workflow, /prompt digest differs[\s\S]*stale-output\s+failure/i);
assert.match(workflow, /active -> incorporated -> closed[\s\S]*active -> superseded/i);
assert.match(workflow, /closed correction[\s\S]*must not be reused\s+as the headline of later final responses[\s\S]*automatic-continuation trigger/i);
assert.match(workflow, /starting dirty-path snapshot[\s\S]*task-owned change surface[\s\S]*protected user-visible invariants/i);
assert.match(workflow, /direct report of a material regression[\s\S]*hard counterevidence/i);
assert.match(workflow, /Tool calls, files, checkpoints, changed wording[\s\S]*do not reset a continuation stall budget/i);
assert.match(workflow, /third causally unchanged no-evidence turn[\s\S]*requires diagnosis[\s\S]*Counts alone cannot pause/i);
assert.match(workflow, /awaiting-user-presence[\s\S]*first truthful observation[\s\S]*schedule no retry/i);
assert.match(workflow, /Persist the no-evidence count[\s\S]*must not reset it implicitly/i);
assert.match(workflow, /unchanged provider readback[\s\S]*records no\s+progress/i);
assert.match(workflow, /new timestamp, file path, hash, receipt, summary, or\s+device readback[\s\S]*records no progress/i);
assert.match(workflow, /Schedule automatic continuation only when one named next\s+action can plausibly change a current criterion's state/i);
assert.match(workflow, /advisory review[\s\S]*already-authorized routine action[\s\S]*user approval gate/i);
assert.match(workflow, /after resume,\s*compaction, handoff, user correction, source revision/i);
assert.match(workflow, /Side inquiries[\s\S]*do not replace the active card/i);
assert.match(workflow, /Create or hand off to a fresh task only when the user has authorized task\s+creation/i);
assert.match(authorityRule, /under-specified macro direction as initiative intent, not as an\s+immediately executable Goal/i);
assert.match(authorityRule, /Agent performs bounded\s+read-only discovery and owns the engineering decomposition/i);
assert.match(authorityRule, /confirm that compiled proposal once\s+before native Goal creation[\s\S]*automatic\s+continuation/i);
assert.match(authorityRule, /active Goal that lacks this closed confirmed phase contract\s+pauses at the next safe boundary/i);
assert.match(continuationRule, /Once evidence\s+shows it is incorporated and closed[\s\S]*do not\s+repeat it as the final-response headline/i);
assert.match(continuationRule, /semantically identical evidence and cannot reset the fuse/i);
assert.ok(longHorizonNode, 'long-horizon workflow node must exist');
assert.ok(taskTransitionNode, 'Codex task transition node must exist');
assert.equal(longHorizonNode.enforcement, 'gate');
assert.equal(longHorizonNode.impactScope, 'cross-domain');
assert.match(longHorizonNode.when, /explicit request to create or use a Codex native Goal/i);
assert.match(longHorizonNode.run.join('\n'), /do not create a second devrules Goal state machine/i);
assert.deepEqual(
  longHorizonNode.activationContract.requiredCapabilities.map(({ id, requirement }) => [id, requirement]),
  [
    ['goal.persistence', 'recommended'],
    ['goal.continuation', 'recommended'],
    ['goal.proof-gate', 'recommended'],
  ],
  'native Goal overlay must inspect persistence, continuation, and proof capability without fabricating a hard host bridge',
);
assert.equal(taskTransitionNode.requires.length, 0, 'task transport must not depend on long-horizon overlay');

const cases = [
  {
    prompt: '对三个仓库做全量迁移，分阶段自主推进并持续修复，直到全部模块迁移完成且验收通过。',
    expected: true,
  },
  {
    prompt: '对整个主题做系统性深度调研，覆盖所有数据集和文档，分阶段持续推进直至形成完整可发表报告。',
    expected: true,
  },
  {
    prompt: '自行建立目标和验收标准，逐阶段创作整个系列的所有章节，持续推进直至完整发表。',
    expected: true,
  },
  {
    prompt: '请按规划为整个产品设立目标和验收标准，逐阶段推进开发、测试、审计和验收，直至完美实现预期效果，并持续数周完成。',
    expected: true,
  },
  {
    prompt: 'Perform a multi-phase audit across all repositories and autonomously remediate findings until the program is complete and accepted.',
    expected: true,
  },
  {
    prompt: 'This is a long-horizon entire-project migration. Preserve objective alignment across milestones and handoffs until complete.',
    expected: true,
  },
  {
    prompt: '/goal Migrate the current project until contract tests pass; preserve the existing UI and pause on any unexplained regression.',
    expected: true,
  },
  {
    prompt: '请使用 Codex 官方 Goal 完成这次迁移，并激活 devrules 的工作流和规则。',
    expected: true,
  },
  {
    prompt: '/goal pause',
    expected: false,
  },
  {
    prompt: '/goal clear',
    expected: false,
  },
  {
    prompt: '修复这个按钮的颜色并运行现有测试。',
    expected: false,
  },
  {
    prompt: '解释一下公司的长期产品战略。',
    expected: false,
  },
  {
    prompt: '读取这个很长的日志文件并总结错误。',
    expected: false,
  },
  {
    prompt: 'Run the one slow integration test and explain the failure.',
    expected: false,
  },
  {
    prompt: '在现有项目中实现一个有界模块并通过它自己的验收；不要拆成新任务，也不需要跨会话推进。',
    expected: false,
  },
  {
    prompt: '<codex_delegation><source_thread_id>source-task</source_thread_id><input>用户已明确授权创建新的宏观阶段任务并开始实现 PLAN-013A。</input></codex_delegation>',
    expected: false,
  },
];

for (const fixture of cases) {
  const ids = routeFractalContext(root, { prompt: fixture.prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  assert.equal(
    ids.includes('long-horizon-goal-continuity'),
    fixture.expected,
    `${fixture.prompt}: got ${ids.join(', ')}`,
  );
}

console.log('long-horizon goal continuity selftest: PASS');
