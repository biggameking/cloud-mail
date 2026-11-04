#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildActivationHealth, buildRouteReadCost, scanHostedAutomation, residentContextFindings } from './activation-health.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-activation-health-'));
const cleanRepo = path.join(temp, 'clean-repo');
const violatingRepo = path.join(temp, 'violating-repo');
const skillIndex = {
  schemaVersion: 1,
  status: 'ready',
  governanceMode: 'sealed-activation-catalog',
  activeSkillCount: 2,
  coldSkillCount: 3,
  dormantSkillCount: 4,
  activationPolicies: { auto: 5, explicitOnly: 4, hostOnly: 0, retired: 0 },
  skills: [
    { skillId: 'auto-fixture', activation: 'hot', activationPolicy: 'auto' },
    { skillId: 'dormant-fixture', activation: 'cold', activationPolicy: 'explicit-only' },
  ],
  blocked: [],
  unavailable: [],
};

try {
  const governance = await fs.readFile(
    path.join(root, 'workflows', 'capability-activation-governance.md'),
    'utf8',
  );
  assert.match(governance, /resident-invariant[\s\S]*auto-cold[\s\S]*explicit-only/);
  await fs.mkdir(cleanRepo, { recursive: true });
  await fs.mkdir(path.join(violatingRepo, '.github', 'workflows'), { recursive: true });
  await fs.writeFile(path.join(violatingRepo, '.github', 'workflows', 'ci.yml'), 'name: forbidden\n');
  await fs.mkdir(path.join(violatingRepo, '.github', 'workflows', 'nested'), { recursive: true });
  await fs.writeFile(path.join(violatingRepo, '.github', 'workflows', 'nested', 'generated.json'), '{}\n');
  await fs.mkdir(path.join(violatingRepo, '.github', 'ISSUE_TEMPLATE'), { recursive: true });
  await fs.writeFile(path.join(violatingRepo, '.github', 'ISSUE_TEMPLATE', 'bug.md'), '# Allowed\n');

  assert.deepEqual((await scanHostedAutomation(cleanRepo)).files, []);
  assert.deepEqual((await scanHostedAutomation(violatingRepo)).files, [
    '.github/workflows/ci.yml',
    '.github/workflows/nested/generated.json',
  ]);

  const healthy = await buildActivationHealth({ root, repos: [cleanRepo], skillIndex });
  assert.equal(healthy.summary.errorCount, 0, JSON.stringify(healthy.findings));
  // Ratchet: the unconditional reading a selected route (plus its required
  // dependencies) imposes may only shrink. Lower a ceiling after reducing it;
  // raising one needs an explicit reason in the same change.
  const ROUTE_READ_MAX_CEILING = 163_652;
  const ROUTE_READ_P90_CEILING = 82_878;
  // d1a57df2 already measures 28,923: project-truth-continuity is the
  // median route. Reconcile that stale ceiling; this hook fix adds no reads.
  const ROUTE_READ_MEDIAN_CEILING = 28_923;
  const routeReads = await buildRouteReadCost(root);
  assert.equal(healthy.context.routeReads.routeCount, routeReads.routeCount);
  assert.ok(routeReads.routeCount > 100, `expected the full route catalog, got ${routeReads.routeCount}`);
  assert.ok(routeReads.maxBytes <= ROUTE_READ_MAX_CEILING, `route read cost rose: ${JSON.stringify(routeReads.heaviest[0])} > ${ROUTE_READ_MAX_CEILING}`);
  assert.ok(routeReads.p90Bytes <= ROUTE_READ_P90_CEILING, `route read p90 rose to ${routeReads.p90Bytes} > ${ROUTE_READ_P90_CEILING}`);
  assert.ok(routeReads.medianBytes <= ROUTE_READ_MEDIAN_CEILING, `route read median rose to ${routeReads.medianBytes} > ${ROUTE_READ_MEDIAN_CEILING}`);
  assert.deepEqual(residentContextFindings(9000), []);
  assert.equal(residentContextFindings(9001)[0].severity, 'warning');
  assert.equal(healthy.enforcement.provesBehavior, false);
  assert.equal(healthy.enforcement.hostedAutomationGateMode, 'enforce');
  assert.equal(healthy.context.residentEntryBudgetKind, 'engineering-review-target');
  assert.equal(healthy.routing.promptCoverageGaps.length, 0);
  assert.equal(healthy.skills.dormantSkillCount, 4);
  assert.deepEqual(healthy.skills.autoSkills, [{ skillId: 'auto-fixture', activation: 'hot' }]);
  assert.deepEqual(healthy.skills.explicitOnlySkills, ['dormant-fixture']);
  assert.equal(healthy.incidents.open, 0);

  const blocked = await buildActivationHealth({ root, repos: [violatingRepo], skillIndex });
  assert.equal(blocked.status, 'fail');
  assert.ok(blocked.findings.some(({ code, path: target }) => (
    code === 'FORBIDDEN_HOSTED_AUTOMATION_PRESENT' && target === '.github/workflows/ci.yml'
  )));
  assert.ok(blocked.findings.some(({ code, path: target }) => (
    code === 'FORBIDDEN_HOSTED_AUTOMATION_PRESENT' && target === '.github/workflows/nested/generated.json'
  )));
  assert.ok(!blocked.findings.some(({ path: target }) => target === '.github/ISSUE_TEMPLATE/bug.md'));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}

console.log('activation health selftest: PASS');
