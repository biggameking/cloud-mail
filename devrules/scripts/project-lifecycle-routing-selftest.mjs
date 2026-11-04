#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { A4_GATES, EVENT_TYPES } from './devrules-lib/project-lifecycle-control/constants.mjs';
import {
  capabilityMap,
  loadLifecycleRegistry,
  resolveTargetClosure,
  validateLifecycleRegistry,
} from './devrules-lib/project-lifecycle-control/registry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let assertions = 0;
function equal(actual, expected, message) {
  assertions += 1;
  assert.equal(actual, expected, message);
}
function ok(value, message) {
  assertions += 1;
  assert.ok(value, message);
}
function deepEqual(actual, expected, message) {
  assertions += 1;
  assert.deepEqual(actual, expected, message);
}

const registry = await loadLifecycleRegistry(root);
const registryAudit = await validateLifecycleRegistry(registry);
equal(registryAudit.errors.length, 0, 'registry validates');
equal(registry.capabilities.length, 12, 'expected capability count');
equal(registry.targets.length, 6, 'expected target count');
ok(registry.fingerprint.length === 64, 'registry fingerprint is stable SHA-256');
const capabilities = capabilityMap(registry);

const expectedOwners = {
  'project.adoption': 'project-lifecycle-control-plane',
  'product.lifecycle-assessment': 'product-development-lifecycle',
  'product.acceptance': 'product-acceptance',
  'repository.full-audit': 'full-repository-audit',
  'apple.aso': 'apple-app-store-aso',
  'apple.review-risk': 'apple-app-review-risk-audit',
  'apple.testflight-beta': 'apple-testflight-release-control',
  'apple.testflight-formal-candidate': 'apple-testflight-release-control',
  'apple.materials-approval': 'apple-app-store-launch',
  'apple.submission-ready': 'apple-app-store-launch',
  'apple.review-submission': 'apple-app-store-launch',
  'apple.store-release': 'apple-app-store-launch',
};
for (const [id, owner] of Object.entries(expectedOwners)) {
  equal(capabilities.get(id)?.owner, owner, `${id} retains ${owner}`);
}

deepEqual(
  Object.fromEntries(Object.entries(A4_GATES).map(([id]) => [id, capabilities.get(id)?.approvalGate])),
  A4_GATES,
  'all four protected capabilities declare their exact gate',
);
equal(new Set(Object.values(A4_GATES)).size, 4, 'protected gates are non-collapsed');

const continuable = resolveTargetClosure(registry, 'project.continuable');
deepEqual(continuable, ['project.adoption', 'product.lifecycle-assessment'], 'continuable closure is minimal');
const releaseCandidate = resolveTargetClosure(registry, 'software.release-candidate');
ok(releaseCandidate.includes('product.acceptance'), 'release candidate requires product acceptance');
ok(releaseCandidate.includes('repository.full-audit'), 'release candidate requires repository audit');
const submission = resolveTargetClosure(registry, 'ios.app-store.submission-ready');
ok(submission.indexOf('product.acceptance') < submission.indexOf('apple.review-risk'), 'product acceptance precedes review risk');
ok(submission.indexOf('repository.full-audit') < submission.indexOf('apple.review-risk'), 'repository audit precedes review risk');
ok(submission.indexOf('apple.testflight-beta') < submission.indexOf('apple.testflight-formal-candidate'), 'beta precedes candidate selection');
ok(submission.indexOf('apple.testflight-formal-candidate') < submission.indexOf('apple.materials-approval'), 'candidate precedes materials');
ok(submission.indexOf('apple.materials-approval') < submission.indexOf('apple.submission-ready'), 'materials precede submission readiness');
const production = resolveTargetClosure(registry, 'ios.app-store.production');
equal(production.at(-1), 'apple.store-release', 'production closure ends at public release');
ok(production.indexOf('apple.review-submission') < production.indexOf('apple.store-release'), 'review submission precedes public release');

for (const capability of registry.capabilities) {
  ok(capability.workflow.startsWith('workflows/'), `${capability.id} workflow is repository-relative`);
  ok(Array.isArray(capability.acceptedArtifactRecordTypes) && capability.acceptedArtifactRecordTypes.length > 0, `${capability.id} declares artifact types`);
  for (const event of capability.invalidatesOn || []) ok(EVENT_TYPES.has(event), `${capability.id} invalidation event is supported`);
}

const requiredPaths = [
  'scripts/project-lifecycle-control.mjs',
  'scripts/devrules-lib/project-lifecycle-control/README.md',
  'scripts/devrules-lib/project-lifecycle-control/command.mjs',
  'scripts/devrules-lib/project-lifecycle-control/constants.mjs',
  'scripts/devrules-lib/project-lifecycle-control/format.mjs',
  'scripts/devrules-lib/project-lifecycle-control/planner.mjs',
  'scripts/devrules-lib/project-lifecycle-control/receipts.mjs',
  'scripts/devrules-lib/project-lifecycle-control/registry.mjs',
  'scripts/devrules-lib/project-lifecycle-control/safe-files.mjs',
  'scripts/devrules-lib/project-lifecycle-control/scanner.mjs',
  'scripts/devrules-lib/project-lifecycle-control/state.mjs',
  'scripts/project-lifecycle-control-selftest.mjs',
  'rules/project-lifecycle-autonomous-routing.md',
  'workflows/project-lifecycle-control-plane.md',
  'docs/project-lifecycle-control-plane/README.md',
  'registry/project-lifecycle/README.md',
];
for (const relative of requiredPaths) {
  ok(await fs.stat(path.join(root, relative)).then((stat) => stat.isFile()).catch(() => false), `${relative} exists`);
}

for (const capability of registry.capabilities) {
  ok(await fs.stat(path.join(root, capability.workflow)).then((stat) => stat.isFile()).catch(() => false), `${capability.id} workflow exists`);
}

const workflow = await fs.readFile(path.join(root, 'workflows/project-lifecycle-control-plane.md'), 'utf8');
ok(/"status":\s*"dry-run"/.test(workflow), 'workflow documents command/lifecycle status separation');
ok(workflow.includes('candidate-selection'), 'workflow documents candidate gate');
ok(workflow.includes('materials'), 'workflow documents materials gate');
ok(workflow.includes('App Review submission'), 'workflow documents review gate');
ok(workflow.includes('public release'), 'workflow documents release gate');
ok(workflow.includes('cannot certify itself') || workflow.includes('not eligible evidence'), 'workflow rejects self-certification');
ok(workflow.includes('`no-progress-blocked`'), 'workflow documents no-progress fuse');

const rule = await fs.readFile(path.join(root, 'rules/project-lifecycle-autonomous-routing.md'), 'utf8');
ok(rule.includes('Independent developer default'), 'rule removes fictional organization blockers');
ok(/never\s+grants external authority/.test(rule), 'rule preserves external authority');
ok(/execute or dispatch only the first actionable capability/i.test(rule), 'rule bounds autonomous progression');

console.log(JSON.stringify({
  status: 'pass',
  assertions,
  capabilityCount: registry.capabilities.length,
  targetCount: registry.targets.length,
  productionClosure: production,
}, null, 2));
