#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await fs.readFile(
  path.join(templateRoot, 'workflows', 'apple-app-store-launch.md'),
  'utf8',
);
const releaseAssurance = await fs.readFile(
  path.join(templateRoot, 'templates', 'ops', 'release-assurance', 'README.md'),
  'utf8',
);
const workflowManagement = await fs.readFile(path.join(templateRoot, 'rules/workflow-management.md'), 'utf8');
const codeChange = await fs.readFile(path.join(templateRoot, 'workflows/code-change.md'), 'utf8');
assert.match(codeChange, /## Direct Execution Is The Default[\s\S]*Do not produce a plan, lane classification, impact table, or evidence inventory/);
assert.match(workflowManagement, /This section adds no mandatory plan, classification table, or receipt/);
assert.match(workflowManagement, /Advisory guidance needs no\s+waiver receipt/);
assert.match(workflowManagement, /Name its causal effect on this outcome before allowing it to block/);
assert.match(workflowManagement, /Reopen only criteria whose inputs changed/);
assert.match(workflow, /Project template convergence[\s\S]*do not independently block the product transition/);
assert.doesNotMatch(workflow, /\| G0[^\n]*Verified devrules release\/project convergence/);
const hooks = JSON.parse(
  await fs.readFile(path.join(templateRoot, 'hooks', 'hooks.json'), 'utf8'),
);
const launchHook = hooks.hooks.find((entry) => entry.id === 'apple-app-store-launch');

assert(launchHook, 'Apple Launch route must exist');
assert.match(
  workflow,
  /completeness\s+preflight[\s\S]*missing, stale, or failed receipt as active\s+blocking work/i,
);
assert.match(
  workflow,
  /Preparation or materials:[\s\S]*must not claim submission\s+readiness[\s\S]*Submission:[\s\S]*complete G0-G9 preflight/i,
);
assert.match(
  workflow,
  /launch run must stop that\s+transition[\s\S]*must not perform full-repository\s+audit[\s\S]*specialist retains its own goal/i,
);
assert.match(
  workflow,
  /Safe substantive work owned\s+by another workflow is a `specialist-handoff`, not a shell command/i,
);
assert.match(
  workflow,
  /replacement Build[\s\S]*leave Apple Launch[\s\S]*testflight-packaging\.md/i,
);
assert.match(
  releaseAssurance,
  /full-repository audit[\s\S]*return through\s+a new TestFlight Build[\s\S]*promote it as the formal release candidate/i,
);
assert.match(
  releaseAssurance,
  /`canAutoRun` is reserved for a real machine command[\s\S]*`canAutoContinue` may dispatch a local specialist workflow/i,
);
assert.deepEqual(
  launchHook.requires,
  [],
  'local preparation must not unconditionally load every release specialist',
);
assert.equal(
  launchHook.read.find(
    (entry) => entry.target === 'devrules/workflows/apple-developer-api-automation.md',
  )?.activation,
  'conditional',
  'Apple API work is required only when remote state is read or changed',
);
assert.equal(
  launchHook.read.find(
    (entry) => entry.target === 'devrules/workflows/apple-app-store-aso.md',
  )?.activation,
  'conditional',
  'ASO is required only for naming, listing, localization, materials, or discovery work',
);
assert.equal(
  launchHook.workflows.find(
    (entry) => entry.target === 'apple-app-store-aso.md',
  )?.activation,
  'conditional',
);
for (const target of [
  'product-acceptance.md',
  'full-repository-audit.md',
  'apple-app-review-risk-audit.md',
]) {
  assert.equal(
    launchHook.workflows.find((entry) => entry.target === target)?.activation,
    'conditional',
    `${target} must be available as a missing-receipt handoff without burdening materials-only work`,
  );
}

console.log('apple launch coordination selftest: PASS');
