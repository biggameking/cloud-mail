import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { formatRoutingAdvisory } from '../hooks/fractal-routing-format.mjs';
import { renderRoutingContext } from '../hooks/pi-routing-extension-support.mjs';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import {
  activeWorkflowSessionContext,
} from '../hooks/workflow-session-core.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const route = input => routeFractalContext(root, { ...input, prefix: '.', maxRoutes: 6 });
const documentAudit = route({ prompt: '审计 devrules 工作系统，只写审计报告，不修改代码' });
for (const rendered of [
  formatRoutingAdvisory(documentAudit.receipt),
  renderRoutingContext({ ...documentAudit.receipt, routes: documentAudit.routes }),
]) {
  assert.match(rendered, /only requested document artifacts/);
  assert.match(rendered, /do not change code, runtime rules or configuration/);
}
for (const input of [
  { prompt: '审核整个 devrules 系统，检查流程冲突与重复步骤' },
  { prompt: '审计 devrules 工作系统，只写审计报告，不修改代码' },
  { prompt: '仅审查 devrules 架构是否合理' },
  { prompt: '整体审计这个开发系统，只写报告，不修改代码' },
  { prompt: '对这个开发系统进行整体审计，只写报告，不修改代码' },
  { prompt: '审计 devrules 工作系统，不要改代码，也不要写任何文件' },
  { prompt: '审查 devrules 架构，然后修复代码并验证' },
  { prompt: '执行 devrules 系统架构审查与整理：梳理目录职责，验证分层按需路由和文档执行一致性，消除重复冲突，修复并测试，保留授权边界。' },
  { prompt: '整理 devrules 的工作区目录，合并重叠模块。' },
  { prompt: 'Review the devrules repository layout and architecture.' },
  { prompt: '调用智能中枢反思整个系统的重复流程并优化工作流' },
  { prompt: 'Review devrules workflow ownership with the intelligence kernel.' },
  { command: 'devrules intelligence assess --repo . --proposal request.json --json' },
  { relPaths: ['scripts/devrules-lib/intelligence-kernel/decision-engine.mjs'] },
]) {
  const result = route(input);
  const selected = result.routes.find(x => x.id === 'devrules-system-change');
  assert.equal(selected?.target, './workflows/devrules-intelligence-kernel.md', JSON.stringify(input));
  const plan = buildWorkflowActivationPlan(result.routes, { routingReceipt: result.receipt, hostProfile: workflowHostProfile('codex') });
  assert.ok(plan.obligations.some(x => x.kind === 'read' && x.target.endsWith('/workflows/devrules-intelligence-kernel.md')));
}
for (const prompt of [
  '修正发布后效果观察的边界，审核整个 devrules 系统，暂不发版',
  '先审核 devrules，发布之后再比较，本轮不发新版本',
  '检查 devrules 发布准备，暂不发布',
  'Audit devrules release readiness, but do not publish.',
  '等你把这些东西全部处理完之后，我们再去考虑统一发布发新版本的问题。',
  '先审核整个 devrules 系统，不要发版。',
  '先审核 devrules，暂不 发版。',
]) assert.ok(!route({ prompt }).routes.some(x => x.id === 'release-readiness'), prompt);
for (const prompt of ['给 devrules 统一发版并推送版本标签', 'Publish the accepted devrules release.', '先修复，之后立即统一发版。', '先审核 devrules，再发布。']) {
  assert.ok(route({ prompt }).routes.some(x => x.id === 'release-readiness'), prompt);
}
for (const prompt of ['整体审计这个商城业务系统，只写报告，不修改代码', '整体审计商城的开发系统，只写报告，不修改代码', '优化示例应用首页按钮间距，保留现有设计', '实现电商应用的智能中枢推荐功能', '整理电商项目的目录结构，继续使用 devrules 提供的既有开发流程', 'Refactor the application directory layout.']) {
  assert.ok(!route({ prompt }).routes.some(x => x.id === 'devrules-system-change'), prompt);
}

const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-system-audit-'));
const fixtureRepo = path.join(tempHome, 'repo');
const dataRoot = path.join(tempHome, '.local', 'share', 'devrules', 'workflow-sessions');
const hook = fileURLToPath(new URL('../hooks/codex-global-code-health-hook.mjs', import.meta.url));
const sessionId = 'system-audit-e2e';
const sessionRef = `codex-${sessionId}`;

function runCodexHook(payload) {
  const result = spawnSync(process.execPath, [hook], {
    input: `${JSON.stringify({ turn_id: 'system-audit-turn', ...payload })}\n`,
    encoding: 'utf8',
    env: { ...process.env, HOME: tempHome, USERPROFILE: tempHome },
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim() ? JSON.parse(result.stdout) : {};
}

try {
  await fs.mkdir(path.join(fixtureRepo, '.git'), { recursive: true });
  await fs.mkdir(path.join(fixtureRepo, 'devrules'), { recursive: true });
  await fs.copyFile(path.join(root, 'always-readme.md'), path.join(fixtureRepo, 'devrules', 'always-readme.md'));
  await fs.cp(path.join(root, 'routing'), path.join(fixtureRepo, 'devrules', 'routing'), { recursive: true });
  const exactPrompt = '用智能中枢审视整个DRO系统，逐个检查各个模块和工作流是否能主动调起并整体优化';
  const promptOutput = runCodexHook({
    hook_event_name: 'UserPromptSubmit', cwd: fixtureRepo, session_id: sessionId, prompt: exactPrompt,
  });
  const promptContext = promptOutput.hookSpecificOutput?.additionalContext || '';
  assert.match(promptContext, /full-repository-audit ->/);
  assert.match(promptContext, /devrules-system-change ->/);
  assert.doesNotMatch(promptContext, /record-command=|devrules-workflow-session/);

  const active = await activeWorkflowSessionContext({
    repo: fixtureRepo, dataRoot, sessionRef, requireExactSession: true,
  });
  assert.equal(active.status, 'none', 'routing does not create workflow records');
  const pathOutput = runCodexHook({
    hook_event_name: 'PostToolUse', cwd: fixtureRepo, session_id: sessionId,
    tool_name: 'apply_patch',
    tool_input: { patch: '*** Begin Patch\n*** Update File: devrules/routing/root.json\n@@\n-old\n+new\n*** End Patch' },
  });
  const pathContext = pathOutput.hookSpecificOutput?.additionalContext || '';
  assert.match(pathContext, /git-multi-device-sync ->/);
  assert.doesNotMatch(pathContext, /record-command=|devrules-workflow-session/);
  const blockedStop = runCodexHook({
    hook_event_name: 'Stop', cwd: fixtureRepo, session_id: sessionId,
  });
  assert.equal(blockedStop.decision, undefined, 'missing workflow records cannot block a final reply');
  assert.equal(blockedStop.continue, true);

  assert.equal(runCodexHook({
    hook_event_name: 'Stop', cwd: fixtureRepo, session_id: sessionId,
    last_assistant_message: 'Completed the requested audit with recorded proof.',
  }).continue, true);
  assert.equal((await activeWorkflowSessionContext({
    repo: fixtureRepo, dataRoot, sessionRef, requireExactSession: true,
  })).status, 'none', 'Stop does not create an evidence session');
} finally {
  await fs.rm(tempHome, { recursive: true, force: true });
}
console.log('system audit routing selftest: PASS');
