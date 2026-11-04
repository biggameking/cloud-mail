#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';

// Covers workflows/device-daily-update.md (the "One daily device-update task"
// contract from workflows/template-auto-update.md): the shipped daily task must
// always re-project the agent surfaces. A drifted hand-rolled daily script once
// dropped that step, the pi module projection was never installed, and the Goal
// kernel silently never reached the host (debug case DBG-20260903-4C1110E3D3).
import {
  buildDailyUpdatePlan,
  classifyStepOutcome,
  dailyUpdateSurfaces,
  planApprovedProjectClaims,
} from './device-daily-update.mjs';

const templateRoot = path.resolve('/srv/devrules-template');
const workspaceRoot = path.resolve('/srv/workspace');

// Plan-shape checks select fixture surfaces rather than the device's opt-ins.
// An explicit empty selection exercises the shipped pi default.
const applyPlan = buildDailyUpdatePlan({ apply: true, templateRoot, workspaceRoot, surfaces: [] });

assert.deepEqual(
  applyPlan.steps.map((step) => step.id),
  ['runtime-update', 'workspace-sync', 'agent-surfaces:pi', 'skills-freshness'],
  'the default plan must update the runtime, sync the workspace, re-project agent surfaces, and refresh skills',
);

const surfaceStep = applyPlan.steps.find((step) => step.id === 'agent-surfaces:pi');
assert.equal(surfaceStep.role, 'mandatory', 'agent-surface re-projection is mandatory, never advisory');
assert.deepEqual(
  surfaceStep.argv.slice(-4),
  ['install', '--surface', 'pi', '--apply'],
  'the agent-surface step must run the managed installer with --surface pi --apply',
);
assert.equal(
  surfaceStep.argv[1],
  path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
  'the agent-surface step must invoke the repository-owned installer',
);

assert.equal(applyPlan.logPath, path.join(workspaceRoot, '.devrules-daily.log'), 'the default log lives under the workspace root');

const adoptPlan = buildDailyUpdatePlan({
  apply: true, templateRoot, workspaceRoot, adoptApproved: true, surfaces: [],
});
assert.deepEqual(
  adoptPlan.steps.map((step) => step.id),
  ['runtime-update', 'approved-project-claims', 'workspace-sync', 'agent-surfaces:pi', 'skills-freshness'],
);
assert.equal(adoptPlan.steps.find(({ id }) => id === 'approved-project-claims').role, 'advisory');
assert.equal(applyPlan.steps.some(({ id }) => id === 'approved-project-claims'), false);

const decisions = [{
  decisionId: `pending-decision-${'a'.repeat(24)}`,
  status: 'resolved',
  kind: 'project-location',
  projectId: 'project-devrules',
  repoPath: path.join(workspaceRoot, 'devrules'),
  resolution: { disposition: 'accepted' },
}, {
  decisionId: `pending-decision-${'b'.repeat(24)}`,
  status: 'resolved',
  kind: 'project-registration',
  projectId: '',
  repoPath: path.join(workspaceRoot, 'unknown'),
  resolution: { disposition: 'accepted' },
}, {
  decisionId: `pending-decision-${'c'.repeat(24)}`,
  status: 'resolved',
  kind: 'project-location',
  projectId: 'project-outside',
  repoPath: path.resolve('/outside/workspace/project'),
  resolution: { disposition: 'accepted' },
}];
assert.deepEqual(planApprovedProjectClaims(decisions, { workspaceRoot }), [{
  decisionId: `pending-decision-${'a'.repeat(24)}`,
  projectId: 'project-devrules',
  repoPath: path.join(workspaceRoot, 'devrules'),
}]);

const dryPlan = buildDailyUpdatePlan({ apply: false, templateRoot, workspaceRoot, surfaces: [] });
assert.equal(
  dryPlan.steps.some((step) => step.argv.includes('--apply')),
  false,
  'a dry-run plan must not contain any --apply flag',
);

const releasePlan = buildDailyUpdatePlan({
  apply: true,
  updateMode: 'release',
  surfaces: [],
  templateRoot,
  workspaceRoot,
});
assert.deepEqual(
  releasePlan.steps.find((step) => step.id === 'runtime-update').argv.slice(-5),
  ['template', 'auto-update', 'run', '--apply', '--reconcile-ownership'],
  'release-mode devices delegate the runtime update to the built-in updater',
);
assert.ok(
  releasePlan.steps.some((step) => step.id === 'agent-surfaces:pi'),
  'release-mode plans still re-project the agent surfaces explicitly',
);

const expanded = buildDailyUpdatePlan({
  apply: true,
  templateRoot,
  workspaceRoot,
  surfaces: ['pi', 'cursor'],
});
assert.deepEqual(
  expanded.steps.filter((step) => step.id.startsWith('agent-surfaces:')).map((step) => step.id),
  ['agent-surfaces:pi', 'agent-surfaces:cursor'],
  'each opted-in surface gets its own installer invocation',
);
assert.throws(
  () => dailyUpdateSurfaces({ surfaces: ['pi/../evil'] }),
  'surface ids are strictly validated',
);

const requiredCursor = buildDailyUpdatePlan({
  apply: true,
  templateRoot,
  workspaceRoot,
  agentCapabilities: { cursorAgentCli: 'required', pi: 'required' },
});
assert.deepEqual(
  requiredCursor.steps.filter((step) => step.id.startsWith('agent-surfaces:')).map((step) => step.id),
  ['agent-surfaces:pi', 'agent-surfaces:cursor'],
  'devices that require cursor-agent re-project that surface daily like pi',
);

const minimal = buildDailyUpdatePlan({ apply: true, templateRoot, surfaces: [] });
assert.equal(
  minimal.steps.some((step) => step.id === 'workspace-sync'),
  false,
  'without a workspace root the plan skips workspace sync instead of guessing',
);
assert.equal(minimal.logPath, null, 'without a workspace root there is no default log file');

// Outcome classification: a release-gate-blocked sync is a deferral, a conflict
// is a failure, and every other non-zero outcome stays a failure.
const syncStep = { id: 'workspace-sync', role: 'mandatory' };
assert.equal(
  classifyStepOutcome(syncStep, { code: 0, output: 'Actions: copy=1084' }).disposition,
  'pass',
);
assert.deepEqual(
  classifyStepOutcome(syncStep, {
    code: 1,
    output: 'Blocked registered workspace template sync\nBlocked repositories: 4\nRepos with conflicts: none',
  }),
  { disposition: 'deferred', reason: 'release-gate-deferred' },
  'a release-gate-blocked sync must defer with a warning, not fail the task',
);
assert.equal(
  classifyStepOutcome(syncStep, {
    code: 1,
    output: 'Blocked registered workspace template sync\nRepos with conflicts: ExampleProject',
  }).disposition,
  'fail',
  'a conflicted sync must still fail the task',
);
assert.equal(
  classifyStepOutcome({ id: 'agent-surfaces:pi', role: 'mandatory' }, { code: 1, output: 'installer error' }).disposition,
  'fail',
  'non-sync step failures are never deferred',
);
assert.equal(
  classifyStepOutcome(syncStep, undefined).disposition,
  'pass',
  'a missing outcome means the step reported success',
);

process.stdout.write('device-daily-update selftest: PASS\n');
