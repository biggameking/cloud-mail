#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const debugWorkflow = await fs.readFile(path.join(root, 'workflows', 'debug-root-cause.md'), 'utf8');
const maintenance = await fs.readFile(path.join(root, 'workflows', 'debug-experience-maintenance.md'), 'utf8');
const lifecycle = await fs.readFile(path.join(root, 'workflows', 'product-development-lifecycle.md'), 'utf8');
const memory = await fs.readFile(path.join(root, 'rules', 'memory-governance.md'), 'utf8');
const coreDomain = JSON.parse(await fs.readFile(path.join(root, 'routing', 'domains', 'core-engineering.json'), 'utf8'));
const caseSchema = JSON.parse(await fs.readFile(path.join(root, 'templates', 'devrules', 'debug-case.schema.json'), 'utf8'));
const caseTemplate = JSON.parse(await fs.readFile(path.join(root, 'templates', 'devrules', 'debug-case.template.json'), 'utf8'));

for (const required of ['problem oracle', 'same oracle', 'Local', 'Structural', 'controlled experiment', 'causal disposition', 'Search the current project', 'recurrence', 'counterexamples', 'rootCause', 'audit', 'distillation']) {
  assert.match(debugWorkflow, new RegExp(required, 'i'));
}
assert.match(debugWorkflow, /Clear Local Failure Fast Path/);
assert.match(debugWorkflow, /Run it once and preserve the failing observation/i);
assert.match(debugWorkflow, /do not edit speculatively or claim a fix/i);
assert.match(debugWorkflow, /same problem oracle with the same material environment/i);
assert.match(debugWorkflow, /crash path is\s+not "minor"/i);
assert.match(debugWorkflow, /Caller continuity and side-branch containment/);
assert.match(debugWorkflow, /preserve (?:all valid )?parent artifacts/i);
assert.match(debugWorkflow, /control-plane boundary/i);
assert.match(debugWorkflow, /one request timed out/i);
assert.match(debugWorkflow, /network-unverified/i);
assert.match(debugWorkflow, /keep the current conversation alive/i);
for (const required of ['workspace-search', 'propose-evolution', 'applicability', 'architecture', 'observability', 'migrate-lessons']) {
  assert.match(maintenance, new RegExp(required, 'i'));
}
assert.match(lifecycle, /search the project Debug library/i);
assert.match(memory, /debug\/cases\/.*structured failure episodes/i);
assert.deepEqual(caseSchema.properties.schemaVersion.enum, [1, 2]);
assert.equal(caseTemplate.schemaVersion, 2);
for (const field of ['problemOracle', 'baseline', 'scopeAssessment']) {
  assert(caseSchema.properties[field], `Debug case schema must declare ${field}`);
  assert(caseTemplate[field], `Debug case template must seed ${field}`);
}
for (const field of ['prediction', 'controlledVariable', 'causalDisposition']) {
  assert(caseSchema.properties.attempts.items.properties[field], `Debug attempt schema must declare ${field}`);
}
for (const field of ['disposition', 'verificationObservation', 'regressionVerification']) {
  assert(caseSchema.properties.resolution.properties[field], `Debug resolution schema must declare ${field}`);
}

const platformPrompts = [
  'The Web runtime route crashed unexpectedly. Diagnose and fix the root cause.',
  'The iOS app build fails in Xcode with a missing module error. Diagnose the root cause.',
  'The Android app crashes during instrumentation. Diagnose the root cause before changing code.',
];
for (const prompt of platformPrompts) {
  const result = routeFractalContext(root, { prompt, maxRoutes: 20 });
  const route = result.routes.find((item) => item.id === 'failure-root-cause');
  assert(route, `platform failure must route through failure-root-cause: ${prompt}`);
  assert(!route.requiredReads.includes('devrules/workflows/debug-experience-maintenance.md'));
  assert(!route.conditionalRoutes.includes('devrules/workflows/debug-experience-maintenance.md'));
}

for (const prompt of [
  'Agent 已经修了，但问题还是存在。请重新定位并真正修好。',
  '这个行为不对，请把根本原因找到再修。',
  '这个按钮样式偏了一点，修一下细节。',
  'The previous fix did not fix the issue; the wrong behavior remains.',
]) {
  const result = routeFractalContext(root, { prompt, maxRoutes: 20 });
  assert(result.routes.some((item) => item.id === 'failure-root-cause'), `ordinary reported defect must route through failure-root-cause: ${prompt}`);
}

const policyMaintenance = routeFractalContext(root, {
  prompt: '请优化 devrules 调试规则，要求 Agent 遇到问题先复现再修复。',
  maxRoutes: 20,
});
assert(!policyMaintenance.routes.some((item) => item.id === 'failure-root-cause'));

const failureNode = coreDomain.nodes.find((item) => item.id === 'failure-root-cause');
assert.equal(failureNode.enforcement, 'gate');
assert(failureNode.activationContract.requiredActions.some((item) => item.id === 'baseline'));
assert(failureNode.activationContract.requiredEvidence.some((item) => item.id === 'fix-proof'));
assert(failureNode.activationContract.decisions.some((item) => item.activateRoute?.routeId === 'architecture-change-review'));

const escalated = routeFractalContext(root, {
  prompt: platformPrompts[0],
  maxRoutes: 20,
  facts: { 'route.failure-root-cause.material-recurring-or-unclear': true },
});
assert(escalated.routes
  .find((item) => item.id === 'failure-root-cause')
  .conditionalRoutes.includes('devrules/workflows/debug-experience-maintenance.md'));

const structural = routeFractalContext(root, {
  prompt: platformPrompts[0],
  maxRoutes: 20,
  facts: { 'route.failure-root-cause.structural-root-cause': true },
});
assert(structural.routes
  .find((item) => item.id === 'failure-root-cause')
  .conditionalRoutes.includes('devrules/rules/architecture-governance.md'));

for (const prompt of [
  '维护项目的故障经验库，整理复发和失效的旧方案。',
  'Search and distill the cross-project debug knowledge base.',
]) {
  const result = routeFractalContext(root, { prompt, maxRoutes: 20 });
  assert(result.routes.some((item) => item.id === 'debug-experience-maintenance'));
}

console.log('debug experience workflow selftest: PASS');
