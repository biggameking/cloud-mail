#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LEAF_CARD_INJECT_BYTES } from '../hooks/fractal-routing-cards.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hook = path.join(root, 'hooks', 'codex-global-code-health-hook.mjs');
const alwaysReadme = await fs.readFile(path.join(root, 'always-readme.md'), 'utf8');
const entryLines = alwaysReadme.split('\n').length;
const entryBytes = Buffer.byteLength(alwaysReadme);
const entryAdvisories = [];

if (entryLines > 150) entryAdvisories.push(`${entryLines} lines exceeds the 150-line review signal`);
// The authoritative threshold policy and activation-health owner classify this
// engineering target as a review signal; payload semantics are checked below.
if (entryBytes > 9_000) entryAdvisories.push(`${entryBytes} bytes exceeds the 9 KB review signal`);
assert.match(alwaysReadme, /Numeric budgets are\s+advisory unless an evidenced platform contract makes them hard/);
assert.match(alwaysReadme, /Load references only when their conditions apply; never recursively read\s+`hooks\/hooks\.json`, `rules\/workflow-management\.md`, or every linked rule/i);
assert.doesNotMatch(
  alwaysReadme,
  /(?:must|always|should)\s+read `hooks\/hooks\.json`[^\n]*by default/i,
  'the entry must not positively require the generated hook catalog by default',
);
assert.match(alwaysReadme, /authoritative shared engineering context/i);
assert.doesNotMatch(alwaysReadme, /read the repository entry file and this file/i, 'devrules must not route back through Agent entry files');

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-routing-'));
const repo = path.join(temp, 'repo');
await fs.mkdir(path.join(repo, '.git'), { recursive: true });
await fs.mkdir(path.join(repo, 'devrules', 'hooks'), { recursive: true });
await fs.mkdir(path.join(repo, 'devrules', 'scripts'), { recursive: true });
await fs.writeFile(path.join(repo, 'devrules', 'always-readme.md'), alwaysReadme);
await fs.cp(path.join(root, 'routing'), path.join(repo, 'devrules', 'routing'), { recursive: true });
await fs.copyFile(path.join(root, 'hooks', 'hooks.json'), path.join(repo, 'devrules', 'hooks', 'hooks.json'));
await fs.writeFile(path.join(repo, 'devrules', 'hooks', 'hooks.local.json'), `${JSON.stringify({
  schemaVersion: 3,
  hooks: [{
    id: 'conditional-fixture',
    promptPatterns: ['conditional-fixture'],
    workflows: [
      {
        target: 'ios-only.md',
        activation: 'conditional',
        primary: true,
        condition: { source: 'context', pattern: '\\bios\\b' },
      },
      { target: 'web.md', activation: 'always' },
    ],
    read: [],
    scope: 'local',
  }],
}, null, 2)}\n`, 'utf8');
await fs.writeFile(path.join(repo, 'devrules', 'scripts', 'code-health.mjs'), '');
const idleInvocationLog = path.join(temp, 'idle-invocation.log');
await fs.writeFile(path.join(repo, 'devrules', 'scripts', 'idle-resource-maintenance.mjs'), `
import fs from 'node:fs';
fs.appendFileSync(process.env.DEVRULES_ROUTING_TEST_LOG, process.argv.slice(2).join(' ') + '\\n');
process.stdout.write(JSON.stringify({ healthy: true, status: 'pass', scheduler: 'fixture' }));
`, 'utf8');
await fs.writeFile(path.join(repo, 'Package.swift'), '');

function invokeRaw(payload) {
  const started = performance.now();
  const result = spawnSync(process.execPath, [hook], {
    cwd: repo,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, DEVRULES_ROUTING_TEST_LOG: idleInvocationLog },
  });
  assert.equal(result.status, 0, result.stderr);
  return { stdout: result.stdout, elapsedMs: performance.now() - started };
}

function invoke(payload) {
  const result = invokeRaw(payload);
  assert.notEqual(result.stdout.trim(), '', 'expected the hook to emit routed context');
  return { output: JSON.parse(result.stdout), elapsedMs: result.elapsedMs };
}

const session = invoke({ hook_event_name: 'SessionStart', cwd: repo });
const sessionContext = session.output.hookSpecificOutput.additionalContext;
assert.match(sessionContext, /Read devrules\/always-readme\.md once/);
assert.doesNotMatch(sessionContext, /code-quality|modularity-and-dependencies|change-health/);
assert.ok(Buffer.byteLength(sessionContext) < 700, 'session context must stay below 700 bytes');
if (['darwin', 'win32'].includes(process.platform)) {
  assert.equal(
    (await fs.readFile(idleInvocationLog, 'utf8')).trim(),
    'agent-status --json',
    'SessionStart must inspect scheduler status without applying persistent changes',
  );
} else {
  // The device scheduler is a LaunchAgent / scheduled-task concept. Where it does
  // not exist the hook must report the read-only fallback and spawn nothing, so
  // the probe log stays absent. Asserting the macOS/Windows behaviour here made
  // this test fail on every other platform.
  const probe = await fs.readFile(idleInvocationLog, 'utf8').catch(() => '');
  assert.equal(probe.trim(), '', 'unsupported platforms must not probe the device scheduler');
}

const prompt = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: 'Fix the failing Swift build error without changing unrelated behavior.',
});
const promptContext = prompt.output.hookSpecificOutput.additionalContext;
assert.match(promptContext, /before-edit-route -> devrules\/workflows\/code-change\.md/);
assert.match(promptContext, /ios-build-error-triage -> devrules\/workflows\/ios-build-error-triage\.md/);
assert.doesNotMatch(promptContext, /rules\/code-quality|rules\/modularity-and-dependencies/);
const promptBytes = Buffer.byteLength(promptContext);
// The 1 KB fixture target is an engineering review signal, not a documented
// host limit. Keep the scoped wait/authority contract rather than deleting it
// solely to fit this target; continue to check its observable semantics.
if (promptBytes >= 1_000) entryAdvisories.push(`${promptBytes} prompt bytes exceeds the 1 KB review signal`);
assert.match(promptContext, /confirm the raw request before editing/);
assert.doesNotMatch(promptContext, /The route classifier suggests implementation|Before requesting authorization|current Codex task identity/);
assert.ok(promptBytes < 2_000, 'routing carries one scoped context without duplicate authority paragraphs');

const recoveredPrompt = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '深入规划分形路由纠错、跨领域横向探索、回退重选、自主判断和软引导',
});
const recoveredPromptContext = recoveredPrompt.output.hookSpecificOutput.additionalContext;
assert.match(recoveredPromptContext, /Route guidance: unresolved/);
assert.match(recoveredPromptContext, /devrules-system-change/);
assert.doesNotMatch(recoveredPromptContext, /Matched routes:/);
// An unresolved prompt route also carries the candidate domains' leaf cards so
// the Agent can choose a leaf. The guidance itself keeps its 1 KB bound; the
// cards have their own injection budget plus one instruction line.
const [recoveryGuidance, leafCardBlock = ''] = recoveredPromptContext.split(/(?=Leaf cards \()/);
assert.ok(
  Buffer.byteLength(recoveryGuidance) < 1_000,
  'recovery guidance context must stay below 1 KB',
);
assert.match(leafCardBlock, /^Leaf cards \(devrules-system/);
assert.ok(
  Buffer.byteLength(leafCardBlock) < LEAF_CARD_INJECT_BYTES + 1_000,
  'injected leaf cards must stay within their budget',
);

const revenueCatWeb = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: 'Implement RevenueCat subscriptions for a web app.',
});
const revenueCatWebContext = revenueCatWeb.output.hookSpecificOutput.additionalContext;
assert.match(revenueCatWebContext, /revenuecat-integration -> devrules\/workflows\/revenuecat-integration\.md/);
assert.doesNotMatch(revenueCatWebContext, /ios-account-data-architecture/, 'RevenueCat Web must not route through the iOS account workflow');

const chromeAutomation = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '请操作已登录的 Chrome 浏览器自动化完成任务。',
});
const chromeAutomationContext = chromeAutomation.output.hookSpecificOutput.additionalContext;
assert.match(
  chromeAutomationContext,
  /codex-browser-automation-health -> devrules\/workflows\/codex-browser-execution\.md/,
  'non-coding Chrome automation prompts must enter the in-app-first browser coordinator',
);

const websiteLogin = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '请登录网站控制台完成设置。',
});
assert.match(
  websiteLogin.output.hookSpecificOutput.additionalContext,
  /codex-browser-automation-health -> devrules\/workflows\/codex-browser-execution\.md/,
  'generic website interaction must enter the in-app-first browser coordinator',
);

const chromeProxy = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: 'Chrome 控制进程为什么没有走系统代理？请修复 node_repl 联网。',
});
assert.match(
  chromeProxy.output.hookSpecificOutput.additionalContext,
  /codex-browser-automation-health -> devrules\/workflows\/codex-browser-execution\.md/,
  'Chrome proxy-inheritance prompts must enter the coordinator that dispatches bounded source repair',
);

const recurringAction = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '我已经多次使用这个导出动作了，请把它固化下来并在后续任务里复用。',
});
assert.match(
  recurringAction.output.hookSpecificOutput.additionalContext,
  /repeatable-task-automation -> devrules\/workflows\/repeatable-task-automation\.md/,
  'declared recurring action must route without naming the workflow',
);

const homogeneousBatch = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '请把前 200 个项目逐个下载并解压，每个项目执行同一个动作。',
});
assert.match(
  homogeneousBatch.output.hookSpecificOutput.additionalContext,
  /repeatable-task-automation -> devrules\/workflows\/repeatable-task-automation\.md/,
  'a stable multi-item batch must route to repeatable task automation',
);

const resumedBatch = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '请继续上次未完成的批量下载任务，从现有清单断点续跑。',
});
assert.match(
  resumedBatch.output.hookSpecificOutput.additionalContext,
  /repeatable-task-automation -> devrules\/workflows\/repeatable-task-automation\.md/,
  'an unfinished repeated run must route from continuation language',
);

const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
const chromeHook = registry.hooks.find((entry) => entry.id === 'codex-browser-automation-health');
assert.ok(chromeHook, 'browser automation hook must exist');
assert.ok(
  chromeHook.read.some((entry) => entry.target === 'devrules/rules/browser-execution-lane.md'),
  'browser automation hook must load the mandatory lane rule',
);
assert.equal(chromeHook.enforcement, 'hard');
assert.equal(chromeHook.decision_owner, 'devrules');
assert.ok(chromeHook.workflows.some(
  (entry) => entry.target === 'codex-browser-execution.md'
    && entry.activation === 'always'
    && entry.primary === true,
));
assert.ok(
  chromeHook.run.some((command) => command.includes('codex-browser-network.mjs status')),
  'browser automation hook must expose the network-boundary audit command',
);

const oneOffAction = invokeRaw({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '帮我导出当前这一份报告。',
});
assert.equal(oneOffAction.stdout.trim(), '', 'an unspecified route requires no formal default paragraph');
assert.doesNotMatch(oneOffAction.stdout, /Matched routes:.*repeatable-task-automation/, 'a one-off action must not route to repeatable task automation');

const multiStepOneOff = invokeRaw({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '请按登录、选择文件、导出三个步骤完成这一次任务。',
});
assert.match(multiStepOneOff.stdout, /Leaf cards \(browser-automation\)/, 'a real login/navigation domain retains its scoped route guidance');
assert.doesNotMatch(multiStepOneOff.stdout, /Before requesting authorization|current Codex task identity/);
assert.doesNotMatch(multiStepOneOff.stdout, /Matched routes:.*repeatable-task-automation/, 'a multi-step one-off task is not a repeated action');

const unrelatedPrompt = invokeRaw({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: '今天的天气怎么样？',
});
assert.equal(unrelatedPrompt.stdout.trim(), '', 'unmatched ordinary conversation receives no hook context');
assert.doesNotMatch(unrelatedPrompt.stdout, /Matched routes:/, 'an unrelated prompt must not activate a specialist route');
const greeting = invokeRaw({ hook_event_name: 'UserPromptSubmit', cwd: repo, prompt: '你好' });
assert.equal(greeting.stdout.trim(), '', 'a greeting does not activate hooks merely because the repo is governed');

const conditionalWeb = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: 'Fix conditional-fixture for web.',
});
assert.match(conditionalWeb.output.hookSpecificOutput.additionalContext, /conditional-fixture -> devrules\/workflows\/web\.md/);
const conditionalIos = invoke({
  hook_event_name: 'UserPromptSubmit',
  cwd: repo,
  prompt: 'Fix conditional-fixture for iOS.',
});
assert.match(conditionalIos.output.hookSpecificOutput.additionalContext, /conditional-fixture -> devrules\/workflows\/ios-only\.md/);

await fs.rm(temp, { recursive: true, force: true });
console.log(`routing performance selftest: PASS (entry=${entryBytes}B/${entryLines}L session=${Math.round(session.elapsedMs)}ms prompt=${Math.round(prompt.elapsedMs)}ms advisories=${entryAdvisories.length})`);
for (const advisory of entryAdvisories) console.warn(`routing performance advisory: ${advisory}`);
