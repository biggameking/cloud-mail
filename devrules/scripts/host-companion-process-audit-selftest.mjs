#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  HOST_COMPANION_TERMINATE_KIND,
  applyHostCompanionTermination,
  applyHostCompanionAudit,
  isParentBoundCompanion,
  parsePosixEtime,
  planHostCompanionCleanup,
} from './devrules-lib/host-companion-process-audit.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');

function entry({ pid, ppid, args, name = 'node', ageSeconds = 100_000 }) {
  return { pid, ppid, name, args, ageSeconds, startTime: new Date(Date.now() - (Number.isFinite(ageSeconds) ? ageSeconds : 0) * 1000).toISOString() };
}

function basePolicy(overrides = {}) {
  return {
    cleanHostCompanionProcesses: true,
    hostCompanionOrphanGraceMinutes: 60,
    hostCompanionDuplicateWarnAgeMinutes: 60,
    hostCompanionDuplicateInstanceLimit: 6,
    ...overrides,
  };
}

const WATCHDOG_ARGS = 'node -e const fs=require("fs"); function kill(){process.kill(parentPid,"SIGKILL")} // watchdog: kill wedged parent; parent closed pipe -> no orphan timer';

async function run() {
  // --- marker matching is bounded identity, not vendor names ---
  assert.equal(isParentBoundCompanion(entry({ pid: 1, ppid: 2, args: WATCHDOG_ARGS })), true);
  assert.equal(isParentBoundCompanion(entry({ pid: 1, ppid: 2, args: 'node /usr/local/bin/codegraph serve --mcp' })), false, 'server without supervision markers never matches');
  assert.equal(isParentBoundCompanion(entry({ pid: 1, ppid: 2, args: 'node server.js --watchdog=false' })), false, 'marker must pair with explicit parent-binding evidence');
  assert.equal(isParentBoundCompanion(entry({ pid: 1, ppid: 2, args: '' })), false);

  // --- etime parsing: both sides of the format boundary ---
  assert.equal(parsePosixEtime('01:30'), 90);
  assert.equal(parsePosixEtime('1:01:30'), 3690);
  assert.equal(parsePosixEtime('2-03:04:05'), 183_845);
  assert.equal(parsePosixEtime('03:04:05.123'), 11_045.123);
  assert.ok(Number.isNaN(parsePosixEtime('garbage')));

  // --- proven orphan: absent parent + supervision evidence + past grace -> action ---
  const orphan = entry({ pid: 410, ppid: 409, args: WATCHDOG_ARGS, ageSeconds: 90 * 60 });
  const plan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: [orphan] },
    policy: basePolicy(),
  });
  assert.equal(plan.available, true);
  assert.equal(plan.findings.keepaliveOrphans, 1);
  assert.equal(plan.actions.length, 0, 'heuristics never authorize termination');
  assert.equal(plan.orphanReports[0].pid, 410);
  const legacy = { kind: HOST_COMPANION_TERMINATE_KIND, pid: 410 };
  const options = { policy: basePolicy(), terminate: () => assert.fail('must not kill'), getInventory: async () => ({ available: true, processes: [orphan] }) };
  assert.equal((await applyHostCompanionTermination(legacy, options)).deferred, true);
  const replay = await applyHostCompanionAudit({ ...plan, actions: [legacy] }, { ...options, apply: true });
  assert.equal(replay.results[0].deferred, true, 'saved legacy plans cannot revive unsafe execution');

  // --- live parent: never an action ---
  const parent = entry({ pid: 409, ppid: 1, args: 'node serve.js', ageSeconds: 500_000 });
  const livePlan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: [entry({ pid: 410, ppid: 409, args: WATCHDOG_ARGS, ageSeconds: 90 * 60 }), parent] },
    policy: basePolicy(),
  });
  assert.equal(livePlan.findings.keepaliveOrphans, 0, 'companion with live parent is protected');

  // --- young orphan: below grace, protected ---
  const youngPlan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: [entry({ pid: 410, ppid: 409, args: WATCHDOG_ARGS, ageSeconds: 30 * 60 })] },
    policy: basePolicy({ hostCompanionOrphanGraceMinutes: 60 }),
  });
  assert.equal(youngPlan.findings.keepaliveOrphans, 0, 'orphan younger than grace is protected');

  // --- unknown age: never terminated ---
  const unknownAgePlan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: [entry({ pid: 410, ppid: 409, args: WATCHDOG_ARGS, ageSeconds: Number.NaN })] },
    policy: basePolicy(),
  });
  assert.equal(unknownAgePlan.findings.keepaliveOrphans, 0, 'unknown age fails closed');

  // --- duplicate families: report-only, never an action ---
  const dupes = Array.from({ length: 20 }, (_, index) => entry({
    pid: 1000 + index,
    ppid: 500,
    args: 'node /tools/bin/serve --mcp',
    ageSeconds: 5 * 86_400,
  }));
  const dupPlan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: dupes },
    policy: basePolicy(),
  });
  assert.equal(dupPlan.findings.duplicateFamilies, 1);
  assert.equal(dupPlan.duplicateReports.length, 1);
  assert.equal(dupPlan.duplicateReports[0].count, 20);
  assert.equal(dupPlan.actions.length, 0, 'duplicates are never termination actions');
  assert.match(dupPlan.duplicateReports[0].reason, /report-only/);

  // --- duplicates below age threshold: silent ---
  const freshDupes = Array.from({ length: 20 }, (_, index) => entry({
    pid: 1000 + index,
    ppid: 500,
    args: 'node /tools/bin/serve --mcp',
    ageSeconds: 5 * 60,
  }));
  const freshDupPlan = planHostCompanionCleanup({
    inventory: { available: true, error: '', processes: freshDupes },
    policy: basePolicy({ hostCompanionDuplicateWarnAgeMinutes: 60 }),
  });
  assert.equal(freshDupPlan.findings.duplicateFamilies, 0);

  // --- unavailable inventory: fail closed ---
  const unavailablePlan = planHostCompanionCleanup({
    inventory: { available: false, error: 'ps failed', processes: [] },
    policy: basePolicy(),
  });
  assert.equal(unavailablePlan.available, false);
  assert.equal(unavailablePlan.actions.length, 0);

  // --- invalid policy thresholds: fail closed ---
  for (const overrides of [
    { hostCompanionOrphanGraceMinutes: 10 },
    { hostCompanionDuplicateInstanceLimit: 1 },
    { hostCompanionDuplicateWarnAgeMinutes: 5 },
  ]) {
    assert.throws(() => planHostCompanionCleanup({
      inventory: { available: true, error: '', processes: [] },
      policy: basePolicy(overrides),
    }), /validated policy/);
  }

  // --- source contract anchors: shared docs describe the mechanism ---
  const fs = await import('node:fs/promises');
  const safety = await fs.readFile(path.join(ROOT, 'rules', 'device-resource-safety.md'), 'utf8');
  assert.match(safety, /host companion/i, 'device-resource-safety documents the host-companion contract');
  assert.match(safety, /report-only/i, 'duplicate companions stay report-only in the rule');
  const workflow = await fs.readFile(path.join(ROOT, 'workflows', 'idle-resource-maintenance.md'), 'utf8');
  assert.match(workflow, /host-companion-audit/, 'workflow names the executable command');
  const policySource = await fs.readFile(path.join(ROOT, 'scripts', 'devrules-lib', 'idle-resource-policy.mjs'), 'utf8');
  assert.match(policySource, /hostCompanionOrphanGraceMinutes/, 'policy carries the orphan grace');
  const config = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
  assert.equal(config.idleResourceMaintenance.hostCompanionOrphanGraceMinutes, 1440);
  assert.equal(config.idleResourceMaintenance.cleanHostCompanionProcesses, true);
}

const result = await run();
assert.equal(result, undefined);
console.log('host-companion-process-audit-selftest: PASS');
