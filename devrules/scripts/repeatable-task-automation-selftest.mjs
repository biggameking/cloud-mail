#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { generateTextVariants } from './devrules-lib/generative-test-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();
const read = (relativePath) => fs.readFile(path.join(root, relativePath), 'utf8');

const [
  workflow,
  operationRule,
  recipeTemplate,
  alwaysReadme,
  routingDomainText,
  workflowManagement,
  hooksText,
  templateReadme,
  stateTemplateText,
  browserFix,
  browserOwnership,
  browserLane,
  browserExecution,
  continuation,
] = await Promise.all([
  read('workflows/repeatable-task-automation.md'),
  read('rules/repeatable-operation-contract.md'),
  read('templates/devrules/repeatable-operation.template.md'),
  read('always-readme.md'),
  read('routing/domains/repeatable-automation.json'),
  read('rules/workflow-management.md'),
  read('hooks/hooks.json'),
  read('templates/devrules/README.md'),
  read('templates/devrules/repeatable-task-run.template.json'),
  read('workflows/codex-browser-automation-fix.md'),
  read('rules/browser-automation-page-ownership.md'),
  read('rules/browser-execution-lane.md'),
  read('workflows/codex-browser-execution.md'),
  read('workflows/error-continue.md'),
]);

assert.match(workflow, /ownership: shared/);
assert.match(workflow, /activation: conditional/);
assert.match(workflow, /enforcement: advisory/);
assert.match(workflow, /decision_owner: project/);
assert.match(workflow, /## Operating Modes/);
assert.match(workflow, /`recipe-only`/);
assert.match(workflow, /`direct-run`/);
assert.match(workflow, /`resumable-batch`/);
assert.match(workflow, /## Silent Activation/);
assert.match(workflow, /two or more enumerated items/i);
assert.match(workflow, /Do not announce the internal routing decision/i);
assert.match(workflow, /artifactReady[\s\S]*is not\s+completion/i);
assert.match(workflow, /## Capability Binding/);
assert.match(workflow, /already-available local, repository, or host\s+capability set/i);
assert.match(workflow, /paid or remote API only when the consuming project deliberately\s+selects it/i);
assert.match(workflow, /browser lane is selected[\s\S]*apply[\s\S]*browser-execution-lane\.md/i);
assert.match(workflow, /one canonical run manifest only in `resumable-batch`/i);
assert.match(workflow, /Supporting workflows return evidence and never invoke this coordinator/i);
assert.match(workflow, /Do not wait for user\s+acknowledgement merely because the contract is new/i);
assert.match(workflow, /bounded read-only reviewer Agent/i);
assert.match(workflow, /Record `delegatedReview` or `agentReviewed`/i);
assert.match(workflow, /Ask once only when scaling reaches a retained Production/i);
assert.match(workflow, /do not poll or repeat the question/i);
assert.match(workflow, /## Verification-First Browser Batches/);
assert.match(workflow, /preflight the bounded shard read-only before entering mutable fields/i);
assert.match(workflow, /one item-scoped user-presence queue/i);
assert.match(workflow, /continue unaffected eligible items/i);
assert.match(workflow, /process short-lived verified states\s+before they expire/i);
assert.match(workflow, /ambiguous final action[\s\S]*never replay authority/i);
assert.match(workflow, /Do not add a universal\s+`PAUSED_NEEDS_USER` branch/i);
assert.doesNotMatch(workflow, /ExampleBrowserAgent|ExampleAutomationSuite|ExampleGrowthTool/i);

assert.match(operationRule, /ownership: shared/);
assert.match(operationRule, /enforcement: advisory/);
assert.match(operationRule, /## Capability-Neutral Binding/);
assert.match(operationRule, /## Coherent Interaction Profiles/);
assert.match(operationRule, /observe -> decide -> act -> verify/);
assert.match(operationRule, /paid or remote API is an optional project-selected binding/i);
assert.match(operationRule, /Do not make a generic\s+`PAUSED_NEEDS_USER` state/i);
assert.doesNotMatch(operationRule, /ExampleBrowserAgent|ExampleAutomationSuite|ExampleGrowthTool/i);

assert.match(recipeTemplate, /ownership: seed/);
assert.match(recipeTemplate, /interactionProfile:/);
assert.match(recipeTemplate, /preset: steady/);
assert.match(recipeTemplate, /capabilities:/);
assert.match(recipeTemplate, /surface-observe/);
assert.match(recipeTemplate, /correctionStyle: occasional-before-submit/);
assert.match(recipeTemplate, /reconcileAfterInterruption/);
assert.doesNotMatch(recipeTemplate, /ExampleBrowserAgent|ExampleAutomationSuite|ExampleGrowthTool/i);

assert.doesNotMatch(alwaysReadme, /repeatable-task-automation\.md/i, 'a domain-local leaf must stay out of L0');
const routingDomain = JSON.parse(routingDomainText);
assert(routingDomain.nodes.some((node) => node.id === 'repeatable-task-automation'));
assert.doesNotMatch(
  workflowManagement,
  /`repeatable-task-automation\.md`/,
  'domain-local leaf names must not be duplicated in the governance document',
);
assert.match(templateReadme, /`repeatable-task-run\.template\.json`/);
assert.match(templateReadme, /`repeatable-operation\.template\.md`/);
assert.match(alwaysReadme, /browser-execution-lane\.md[\s\S]*in-app first/i);

assert.match(browserLane, /enforcement: hard/);
assert.match(alwaysReadme, /browser-execution-lane\.md`\s+\(ChatGPT:\s+paired Chrome;/i);
assert.match(browserLane, /All ChatGPT web work uses Chrome[\s\S]*downloading their artifacts/i);
assert.match(browserLane, /current \*\*Codex login identity\*\*[\s\S]*devspace-chatgpt-profiles\.json/i);
assert.match(browserLane, /Do not open an in-app ChatGPT page or require an in-app probe/i);
assert.match(browserLane, /## Intent-Led Target Binding/);
assert.match(browserLane, /missing caller identity[\s\S]*separately from extension installation/i);
assert.match(browserLane, /Native application UI control[\s\S]*not an extension\s+identity substitute/i);
assert.match(browserLane, /Ask once for an exact `@browser` or `@tab` binding only when/i);
assert.match(browserLane, /## Mandatory Order For Other Sites[\s\S]*Start with the Desktop in-app browser/i);
assert.match(browserLane, /Outside the direct ChatGPT web route[\s\S]*external Chrome is allowed only/i);
assert.match(browserLane, /exact Chrome profile named by/i);
assert.match(browserLane, /Never select a generic\/default, first-listed, most-recent, or ambient Chrome\s+profile/i);
assert.match(browserLane, /does not make browser storage[\s\S]*approved durable secret stores/i);
assert.match(browserExecution, /## In-App Browser First/);
assert.match(browserExecution, /## Automatic Binding And Minimal Interruption/);
assert.match(browserExecution, /Reuse a healthy authorized binding[\s\S]*without asking the user/i);
assert.match(browserExecution, /missing caller-identity binding[\s\S]*single exact/i);
assert.match(browserExecution, /## Exact-Profile Chrome Fallback/);
assert.match(browserFix, /## Missing Caller-Identity Binding/);
assert.match(browserFix, /Browser request-header policy requires caller identity/);
assert.match(browserFix, /caller-identity/);
assert.match(browserFix, /does not by itself bind the current task/i);
assert.match(browserOwnership, /Apply `browser-execution-lane\.md` first/i);

const hooks = JSON.parse(hooksText);
const browserHook = hooks.hooks.find((entry) => entry.id === 'codex-browser-automation-health');
assert.ok(browserHook, 'browser execution hook must exist');
assert.equal(browserHook.enforcement, 'hard');
assert.equal(browserHook.decision_owner, 'devrules');
assert.ok(browserHook.read.some((entry) => entry.target === 'devrules/rules/browser-execution-lane.md'));
assert.ok(browserHook.workflows.some(
  (entry) => entry.target === 'codex-browser-execution.md'
    && entry.activation === 'always'
    && entry.primary === true,
));
assert.ok(browserHook.workflows.some(
  (entry) => entry.target === 'codex-browser-automation-fix.md'
    && entry.activation === 'conditional'
    && entry.primary !== true,
));

const hook = hooks.hooks.find((entry) => entry.id === 'repeatable-task-automation');
assert.ok(hook, 'repeatable-task-automation hook must exist');
assert.equal(hook.activation, 'conditional');
assert.equal(hook.enforcement, 'advisory');
assert.equal(hook.decision_owner, 'project');
assert.ok(hook.promptPatterns.length >= 12, 'repeatable routing needs recurrence, operation-profile, dynamic-input, batch, and resume matchers');
assert.ok(hook.read.some(
  (entry) => entry.target === 'devrules/rules/repeatable-operation-contract.md'
    && entry.activation === 'always',
));
assert.ok(hook.read.some(
  (entry) => entry.target === 'devrules/templates/devrules/repeatable-operation.template.md'
    && entry.activation === 'always',
));
assert.ok(hook.read.some(
  (entry) => entry.target === 'devrules/templates/devrules/repeatable-task-run.template.json'
    && entry.activation === 'conditional',
));
const primary = hook.workflows.filter((entry) => entry.primary === true);
assert.equal(primary.length, 1, 'repeatable hook must have exactly one primary workflow');
assert.equal(primary[0].target, 'repeatable-task-automation.md');
assert.equal(primary[0].activation, 'always');

const repeatablePrompts = [
  '请把前 200 个项目逐个下载并解压，每个项目执行同一个动作。',
  '每次内容不同，但要复用同一个人工发布流程并从断点继续。',
  'Capture a repeatable human interaction workflow with resumable interruptions.',
];
for (const [index, basePrompt] of repeatablePrompts.entries()) {
  for (const prompt of generateTextVariants(basePrompt, { seed: `${seed}:repeatable:${index}`, count: 3 })) {
    const ids = routeFractalContext(root, { prompt, maxRoutes: 4 }).routes.map(({ id }) => id);
    assert(ids.includes(hook.id), `generated repeatable operation must route (seed=${seed}): ${prompt}; got ${ids.join(', ')}`);
  }
}

const stateTemplate = JSON.parse(stateTemplateText);
assert.equal(stateTemplate.schemaVersion, 1);
assert.equal(stateTemplate.recordType, 'repeatable-task-run');
assert.equal(stateTemplate.workflow.id, 'repeatable-task-automation');
assert.equal(stateTemplate.workflow.contractVersion, 3);
assert(stateTemplate.stateModel.executionLane.includes('host-capability'));
assert(stateTemplate.stateModel.executionLane.includes('local-script'));
assert(stateTemplate.stateModel.executionLane.includes('official-api'));
assert(stateTemplate.stateModel.executionLane.includes('browser-automation'));
for (const status of ['agentReviewed', 'delegatedReview', 'reused', 'authorityRequired', 'approved']) {
  assert(stateTemplate.stateModel.reviewDecision.includes(status), `missing review decision ${status}`);
}
assert(stateTemplate.stateModel.run.includes('reviewing'));
assert(stateTemplate.stateModel.run.includes('awaitingAuthority'));
assert(!stateTemplate.stateModel.run.includes('awaitingApproval'));
for (const status of ['artifactReady', 'completed', 'skippedExisting', 'retryableFailed', 'waitingAuthority', 'quarantined']) {
  assert(stateTemplate.stateModel.item.includes(status), `missing item status ${status}`);
}
assert(!stateTemplate.stateModel.item.includes('waitingUser'));
for (const field of ['status', 'reviewer', 'criteria', 'evidence', 'authorityBoundary', 'decidedAt', 'scopeFingerprint', 'unblockingCondition']) {
  assert(Object.hasOwn(stateTemplate.pilot.reviewDecision, field), `missing pilot.reviewDecision.${field}`);
}
for (const field of [
  'id',
  'version',
  'fingerprint',
  'status',
  'executionLane',
  'recipeRef',
  'capabilities',
  'interactionProfile',
  'steps',
  'artifactContract',
  'idempotency',
  'failurePolicy',
]) {
  assert(Object.hasOwn(stateTemplate.actionContract, field), `missing actionContract.${field}`);
}
assert.equal(stateTemplate.actionContract.interactionProfile.preset, 'steady');
assert(stateTemplate.actionContract.capabilities.required.includes('surface-observe'));
for (const field of ['observe', 'decide', 'action', 'successPredicate', 'sideEffects', 'checkpoint']) {
  assert(Object.hasOwn(stateTemplate.actionContract.steps[0], field), `missing actionContract.steps[0].${field}`);
}
for (const field of ['manifestCountMatches', 'uniqueItemIds', 'terminalSuccessMatchesPlan', 'artifactsValidated', 'noPartialOrOrphanArtifacts']) {
  assert(Object.hasOwn(stateTemplate.reconciliation, field), `missing reconciliation.${field}`);
}

for (const [name, supportingText] of [
  ['codex-browser-automation-fix', browserFix],
  ['browser-automation-page-ownership', browserOwnership],
  ['error-continue', continuation],
]) {
  assert.doesNotMatch(
    supportingText,
    /repeatable-task-automation\.md/,
    `${name} must not call back into the repeatable-task coordinator`,
  );
}

console.log(`repeatable task automation selftest: PASS (seed=${seed})`);
