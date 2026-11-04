#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFile(path.join(templateRoot, relative), 'utf8');

const [
  entry,
  rule,
  workflow,
  replicaLane,
  runtimeRetention,
  carryOver,
  acceptanceMatrix,
  handoff,
  promotion,
  autoUpdate,
  memory,
  hooksText,
  devrulesDomainText,
  coreEngineeringText,
  repositoryInspector,
] = await Promise.all([
  read('always-readme.md'),
  read('rules/git-topology-minimization.md'),
  read('workflows/git-multi-device-sync.md'),
  read('workflows/git-multi-device-sync/registered-replica-lane.md'),
  read('workflows/git-multi-device-sync/runtime-commit-retention.md'),
  read('workflows/git-multi-device-sync/carry-over-review.md'),
  read('workflows/git-multi-device-sync/acceptance-matrix.md'),
  read('workflows/multi-device-registry-handoff.md'),
  read('workflows/devrules-template-promotion.md'),
  read('workflows/template-auto-update.md'),
  read('memory/decisions.md'),
  read('hooks/hooks.json'),
  read('routing/domains/devrules-system.json'),
  read('routing/domains/core-engineering.json'),
  read('scripts/devrules-lib/git-repository.mjs'),
]);

assert.match(entry, /Git writes: `workflows\/git-multi-device-sync\.md`/);
assert.match(workflow, /git-topology-minimization\.md/);
assert.match(rule, /ordinary development[\s\S]*primary worktree[\s\S]*configured default branch/i);
assert.match(rule, /Do not create a branch or linked worktree merely for task\/Agent[\s\S]*isolation/i);
assert.match(rule, /long or risky change must progress while the default branch stays usable/i);
assert.match(rule, /primary worktree stays on the configured default branch\. Never switch/i);
assert.match(rule, /Parallel Lane[\s\S]*git worktree add -b codex\/<task-slug>[\s\S]*remove the worktree and delete the merged branch/i);
assert.match(rule, /another task or session is already active in the primary worktree/i);
assert.match(workflow, /Across devices, every device works on the default branch/i);
assert.doesNotMatch(`${workflow}\n${replicaLane}`, /The branch may use the existing primary worktree/i);
assert.match(rule, /Registered Replica Lane[\s\S]*short-lived[\s\S]*activeDeviceId/i);
assert.match(rule, /does not independently authorize switching branches, moving edits,\s+committing, merging, deleting, or removing an existing worktree/i);
assert.match(workflow, /ordinary development stays[\s\S]*configured default branch/i);
assert.match(workflow, /Use the minimum branches; each justified branch lives in its own linked\s+worktree/i);
assert.match(workflow, /Registered Replica Development Lane[\s\S]*git-multi-device-sync\/registered-replica-lane\.md/i);
assert.match(replicaLane, /Registered Replica Development Lane[\s\S]*location\.status=replica/i);
assert.match(replicaLane, /--replica-branch replica\/<task-slug>/i);
assert.match(replicaLane, /three days of observed replica development/i);
assert.match(workflow, /local edit or an explicitly user-authorized local commit is not a\s+remote publication/i);
assert.match(workflow, /Local Change Assessment[\s\S]*reviewed local commit may continue without remote equality/i);
assert.match(workflow, /blocks only the affected remote-bound action/i);
for (const detail of ['runtime-commit-retention', 'carry-over-review', 'acceptance-matrix']) {
  assert.match(workflow, new RegExp(`git-multi-device-sync/${detail}\\.md`), `workflow must point to its ${detail} section`);
}
assert.doesNotMatch(
  [workflow, replicaLane, runtimeRetention, carryOver, acceptanceMatrix].join('\n'),
  /Divergence, detached HEAD, missing upstream, failed fetch\/authentication,[\s\S]*blocks local writes until explicitly resolved/i,
);
assert.match(workflow, /Every Git-backed product target[\s\S]*fetch-backed repository preflight/i);
assert.match(workflow, /compare the recorded baseline, project content, and new\s+template/i);
assert.match(workflow, /Fetch after publication[\s\S]*ahead=0[\s\S]*behind=0[\s\S]*git status --short/i);
assert.match(rule, /dirty, ahead, or diverged checkout is a state to inspect/i);
assert.match(rule, /not\s+required for local-only work or an explicitly user-authorized local commit/i);
assert.match(handoff, /do not create a branch for handoff convenience/i);
assert.match(handoff, /Service Endpoint Handoff Composes With This Source Handoff/i);
assert.match(handoff, /non-secret readiness result[\s\S]*remote connector can reach/i);
assert.match(handoff, /Cloud Audit Or Development Returned To A Local Agent/i);
assert.match(handoff, /cloud-local-project resolve[\s\S]*registered workspace roots[\s\S]*never overwrites/i);
assert.match(handoff, /endpointStatus[\s\S]*`down`, `unverified`, or `blocked`/i);
assert.match(promotion, /Template file writes are an intermediate state, not successful\s+completion/i);
assert.match(promotion, /semantic three-way comparison[\s\S]*recorded template baseline[\s\S]*current project content[\s\S]*new released template/i);
assert.match(promotion, /Fetch after push[\s\S]*ahead=0[\s\S]*behind=0[\s\S]*git status --short/i);
assert.match(autoUpdate, /Template-owned bytes follow the release: the maintaining device commits and\s+publishes them alone/i);
assert.match(autoUpdate, /never pushes product or project-owned bytes, never opens\s+pull requests, and never force-pushes/i);
assert.match(memory, /Ordinary development stays on trunk without extra worktrees/);
assert.match(memory, /Template-owned bytes settle with the release; project-owned bytes stay with the project/);
assert.doesNotMatch(repositoryInspector, /commit to a WIP\/feature branch/i);
assert.match(repositoryInspector, /do not create a branch or use stash for handoff/i);

const hooks = JSON.parse(hooksText);
const gitHook = hooks.hooks.find((hook) => hook.id === 'git-multi-device-sync');
assert(gitHook, 'git-multi-device-sync hook must exist');
assert(gitHook.read.some((route) => route.target === 'devrules/rules/git-topology-minimization.md'));
assert(gitHook.read.some((route) => route.target === 'devrules/workflows/multi-device-project-portfolio.md'));
assert(gitHook.commandPatterns.some((pattern) => pattern.includes('worktree')));
assert(gitHook.run.some((instruction) => /existing primary worktree and configured default branch/i.test(instruction)));
assert(gitHook.run.some((instruction) => /registered replica/i.test(instruction)));

const devrulesDomain = JSON.parse(devrulesDomainText);
const coreEngineering = JSON.parse(coreEngineeringText);
const gitRoute = coreEngineering.nodes.find((node) => node.id === 'git-multi-device-sync');
assert(gitRoute, 'core engineering Git route must exist');
assert(
  gitRoute.run.some((instruction) => /before remote sync, publication, or handoff/i.test(instruction)),
  'Git route must reserve full preflight for remote-bound actions',
);
assert(
  gitRoute.run.some((instruction) => /local-only work or an explicitly user-authorized local commit/i.test(instruction)),
  'Git route must allow reviewed local work without a branch-only detour',
);
const templateApplyRoute = devrulesDomain.nodes.find(
  (node) => node.id === 'template-sync-propagation',
);
assert(templateApplyRoute, 'template-sync-propagation route must exist');
assert(
  templateApplyRoute.run.some((instruction) => /local-only transaction/i.test(instruction)),
  'template apply route must distinguish local convergence from repository publication',
);
assert(
  templateApplyRoute.run.some((instruction) => /publish-readiness[\s\S]*--verify-host/i.test(instruction)),
  'template apply route must verify the exact publication binding',
);
assert(
  templateApplyRoute.run.some((instruction) => /ahead=0[\s\S]*behind=0[\s\S]*empty git status/i.test(instruction)),
  'template apply route must require post-push local/cloud equality and cleanliness',
);

process.stdout.write('git topology policy selftest: PASS\n');
