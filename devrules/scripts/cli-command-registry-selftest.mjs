#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  cliCommandMetadata,
  cliCommandRegistry,
  validateCliCommandRegistry,
} from './devrules-lib/cli-command-registry.mjs';
import { formatCliHelp } from './devrules-lib/cli-help.mjs';
import { selectAffectedSelftests } from './devrules-lib/selftest-catalog.mjs';

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'devrules.mjs');
const selfPath = path.relative(root, fileURLToPath(import.meta.url)).replaceAll(path.sep, '/');

assert.deepEqual(validateCliCommandRegistry(), []);
assert.equal(cliCommandMetadata('workflow').executionClass, 'hot-path');
assert.equal(cliCommandMetadata('routing').mutability, 'read-only');
assert.equal(cliCommandMetadata('flow').exportName, 'runFlowCli');
assert.equal(cliCommandMetadata('flow').mutability, 'read-only');
assert.equal(cliCommandMetadata('flow').authorityBoundary, 'routing-workflow-lifecycle-session-projection');
assert.equal(cliCommandMetadata('session').exportName, 'runSessionCli');
assert.equal(cliCommandMetadata('context').mutability, 'read-only');
assert.equal(cliCommandMetadata('context').exportName, 'runContextEvaluationCli');
assert.equal(cliCommandMetadata('testing').exportName, 'runTestingCli');
assert.equal(cliCommandMetadata('testing').mutability, 'read-only');
assert.equal(cliCommandMetadata('testing').authorityBoundary, 'project-owned-test-evidence-and-compatibility-audit');
assert.equal(cliCommandMetadata('testing').outputSchema, 'devrules-test-evidence-audit-v1');
assert.equal(cliCommandMetadata('chatgpt-cloud').exportName, 'runChatgptCloudCli');
assert.equal(cliCommandMetadata('chatgpt-cloud').mutability, 'device-local');
assert.equal(
  cliCommandMetadata('chatgpt-cloud').authorityBoundary,
  'explicit-private-chatgpt-account-scope-and-conversation-reconciliation',
);
assert.equal(cliCommandMetadata('cloud-local-project').exportName, 'runCloudLocalProjectCli');
assert.equal(cliCommandMetadata('cloud-local-project').mutability, 'mixed');
assert.equal(
  cliCommandMetadata('cloud-local-project').authorityBoundary,
  'registered-device-workspace-project-resolution-and-explicit-local-materialization',
);
assert.equal(cliCommandMetadata('memory').exportName, 'runMemoryCli');
assert.equal(cliCommandMetadata('memory').authorityBoundary, 'candidate-only-project-memory-bridge-and-reviewed-canonical-compaction');
assert.equal(cliCommandMetadata('review').exportName, 'runReviewExchangeCli');
assert.equal(cliCommandMetadata('antigravity').exportName, 'runAntigravityInstanceCli');
assert.equal(cliCommandMetadata('antigravity').mutability, 'device-local');
assert.equal(cliCommandMetadata('codex').exportName, 'runCodexCli');
assert.equal(cliCommandMetadata('codex').authorityBoundary, 'explicit-device-local-codex-trust-projection');
assert.equal(cliCommandMetadata('safeguard').authorityBoundary, 'unified-security-control-plane');
assert.equal(cliCommandMetadata('services').mode, 'direct-services');
assert.equal(cliCommandMetadata('design-hub-direction').exportName, 'runDesignHubDirectionCli');
assert.equal(cliCommandMetadata('design-hub-direction').mutability, 'device-local');
assert.equal(cliCommandMetadata('design-hub-direction').authorityBoundary, 'authority-bound-unselected-direction-candidates-and-device-private-workspace');
assert.equal(cliCommandMetadata('design-hub-review').exportName, 'runDesignHubReviewCli');
assert.equal(cliCommandMetadata('design-hub-review').mutability, 'device-local');
assert.equal(cliCommandMetadata('design-hub-review').authorityBoundary, 'evidence-bound-critique-blind-candidate-decision-and-device-private-review-workspace');
assert.equal(cliCommandMetadata('skills').mode, 'legacy');
assert.equal(cliCommandMetadata('missing'), null);
assert.equal(new Set(cliCommandRegistry().map(({ id }) => id)).size, cliCommandRegistry().length);
for (const loader of new Set(cliCommandRegistry().map(({ loader }) => loader))) {
  await fs.access(path.resolve(path.dirname(cli), loader));
}

const workflow = await execFileAsync(process.execPath, [cli, 'workflow', '--help'], { encoding: 'utf8' });
assert.match(workflow.stdout, /devrules workflow/);
const flow = await execFileAsync(process.execPath, [cli, 'flow', '--help'], { encoding: 'utf8' });
assert.match(flow.stdout, /devrules flow/);
assert.match(flow.stdout, /read-only facade/);
const session = await execFileAsync(process.execPath, [cli, 'session', '--help'], { encoding: 'utf8' });
assert.match(session.stdout, /session boundary/);
const antigravity = await execFileAsync(process.execPath, [cli, 'antigravity', '--help'], { encoding: 'utf8' });
assert.match(antigravity.stdout, /explicit purpose/);
const codex = await execFileAsync(process.execPath, [cli, 'codex', '--help'], { encoding: 'utf8' });
assert.match(codex.stdout, /exact-path bootstrap gate/);
const context = await execFileAsync(process.execPath, [cli, 'context', '--help'], { encoding: 'utf8' });
assert.match(context.stdout, /aggregate compression\/cache metrics/);
assert.match(context.stdout, /context experiment.*--execute.*--agent pi.*--model/s);
const testing = await execFileAsync(process.execPath, [cli, 'testing', '--help'], { encoding: 'utf8' });
assert.match(testing.stdout, /Audits whether project tests carry meaningful, implementation-independent/);
assert.match(testing.stdout, /legacy-unreviewed/);
const memory = await execFileAsync(process.execPath, [cli, 'memory', '--help'], { encoding: 'utf8' });
assert.match(memory.stdout, /candidate-only device-private memory/);
const cloudLocalProject = await execFileAsync(process.execPath, [cli, 'cloud-local-project', '--help'], { encoding: 'utf8' });
assert.match(cloudLocalProject.stdout, /cloud-local project handoff/);
assert.match(cloudLocalProject.stdout, /Apply never overwrites/);
const safeguard = await execFileAsync(process.execPath, [cli, 'safeguard', '--help'], { encoding: 'utf8' });
assert.match(safeguard.stdout, /devrules safeguard/);
assert.match(safeguard.stdout, /safe-search/);
const direction = await execFileAsync(process.execPath, [cli, 'design-hub-direction', '--help'], { encoding: 'utf8' });
assert.match(direction.stdout, /Phase 3 compiles and validates unselected direction candidates/);
const review = await execFileAsync(process.execPath, [cli, 'design-hub-review', '--help'], { encoding: 'utf8' });
assert.match(review.stdout, /Phase 4 verifies actual evidence bytes before critique\. It never persists a long-term preference/);
assert.match(review.stdout, /critical veto/i);
const routing = await execFileAsync(process.execPath, [cli, 'routing', 'query', '--repo', root, '--prompt', 'change code', '--json'], {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});
assert.equal(JSON.parse(routing.stdout).status, 'direct');
const legacy = await execFileAsync(process.execPath, [cli, 'location', 'show', '--json'], {
  encoding: 'utf8',
  maxBuffer: 8 * 1024 * 1024,
});
assert.equal(JSON.parse(legacy.stdout).command, 'show');

// The front door cannot be imported — scripts/devrules.mjs runs its dispatcher
// at module load and the legacy dispatcher has no exports — so this aggregate
// exercises it as a subprocess. That is a real dependency the static import
// closure cannot see, and an unclaimed executable change silently resets
// selection to the entire suite, which is what this asserts against. The help
// module is claimed by the import above; the other two by EXPLICIT_DEPENDENCIES.
for (const frontDoor of ['scripts/devrules.mjs', 'scripts/devrules-legacy.mjs', 'scripts/devrules-lib/cli-help.mjs']) {
  const selection = await selectAffectedSelftests(root, [selfPath], [frontDoor]);
  assert.equal(selection.reason, 'dependency-closure', `${frontDoor} must have an owning test closure`);
  assert.deepEqual(selection.files, [selfPath], `${frontDoor} must select this aggregate`);
  assert.deepEqual(selection.uncoveredExecutableChanges, [], `${frontDoor} must not be an uncovered executable change`);
}

// Top-level help is rendered by cli-help and printed by the legacy dispatcher.
// Comparing the spawned bytes against the renderer proves the entry delegates
// rather than keeping a second copy of the help text — which is also what makes
// both files above genuinely executed rather than merely spawned.
const helpRun = await execFileAsync(process.execPath, [cli, '--help'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
const helpVersion = helpRun.stdout.match(/^devrules (\d+\.\d+\.\d+)/m)?.[1];
assert.ok(helpVersion, 'top-level help must open with a version line');
assert.equal(
  helpRun.stdout,
  `${formatCliHelp({ version: helpVersion, defaultAdoptionProfile: 'minimal' })}\n`,
  'top-level help must be exactly what cli-help renders for the announced version and profile',
);
assert.doesNotMatch(helpRun.stdout, /\bundefined\b/, 'help must never interpolate an undefined value');

console.log('CLI command registry selftest: PASS');
