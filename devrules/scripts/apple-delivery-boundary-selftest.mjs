#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => fs.readFile(path.join(root, ...parts), 'utf8');
const [
  lifecycle,
  testFlight,
  packaging,
  fullAudit,
  reviewRisk,
  launch,
  assurance,
  workflowManagement,
] = await Promise.all([
  Promise.all([read('workflows', 'product-development-lifecycle.md'), read('workflows', 'product-lifecycle-phase-profiles.md')]).then((parts) => parts.join('\n')),
  read('workflows', 'apple-testflight-release-control.md'),
  read('templates', 'ops', 'testflight-packaging.md'),
  read('workflows', 'full-repository-audit.md'),
  read('workflows', 'apple-app-review-risk-audit.md'),
  read('workflows', 'apple-app-store-launch.md'),
  read('templates', 'ops', 'release-assurance', 'README.md'),
  read('rules', 'workflow-management.md'),
]);

assert.match(
  lifecycle,
  /Product development -> Beta entry[\s\S]*Beta entry -> TestFlight iteration[\s\S]*Beta complete -> audit and freeze[\s\S]*Audit-clean exact Build -> formal candidate[\s\S]*Formal candidate -> launch/,
);
assert.match(lifecycle, /planned core capability\/module matrix is complete/);
assert.match(lifecycle, /default Apple\s+lifecycle waits for audit\/freeze and a formal candidate before store creative/i);
assert.match(testFlight, /sole coordinator from an accepted Beta Entry Gate[\s\S]*Build 1\.\.N iteration/);
assert.match(testFlight, /first internal Build[\s\S]*never a formal release\s+candidate/i);
assert.match(packaging, /execution leaf of `apple-testflight-release-control\.md`/);
assert.match(packaging, /Apple\s+Launch does not approve or coordinate ordinary TestFlight iteration/);
assert.match(fullAudit, /Completion returns a handoff receipt[\s\S]*does not start Apple Launch/);
assert.match(fullAudit, /changes source or binary inputs[\s\S]*new exact Build/);
assert.match(reviewRisk, /never starts Apple Launch[\s\S]*handoff back here/);
assert.match(launch, /must not perform full-repository\s+audit[\s\S]*specialist retains its own goal/);
assert.match(launch, /replacement Build[\s\S]*leave Apple Launch[\s\S]*TestFlight/);
assert.match(assurance, /full-repository audit[\s\S]*new TestFlight Build[\s\S]*formal release candidate/);
assert.match(
  workflowManagement,
  /`machine-command`[\s\S]*`specialist-handoff`[\s\S]*`authority-handoff`/,
);
assert.match(
  workflowManagement,
  /validates or renders a pre-populated plan[\s\S]*must not be[\s\S]*specialist audit/,
);
assert.match(
  workflowManagement,
  /changed source, binary[\s\S]*changed version\/Build[\s\S]*changed listing[\s\S]*hand-edited evidence\/receipt/,
);

console.log('Apple delivery boundary selftest: PASS');
