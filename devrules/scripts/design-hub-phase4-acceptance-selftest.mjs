import assert from 'node:assert/strict';
import path from 'node:path';

import {
  Phase4AcceptanceError,
  buildPhase4AcceptancePlan,
  comparePhase4PacketPaths,
  isPhase4AcceptancePathProhibited,
  parsePhase4AcceptanceArgs,
  phase4AcceptanceCommandPlan,
  runPhase4AcceptanceCli,
} from './design-hub-phase4-acceptance.mjs';

const MAIN = '1'.repeat(40);
const HEAD = '2'.repeat(40);
const BRANCH = 'feat/design-intelligence-hub-critic-pairwise-v9';
const repo = path.resolve('/device-private/devrules');
const mobileRepo = path.resolve('/device-private/mobile-product');
const toolRepo = path.resolve('/device-private/dense-tool');
const output = path.resolve('/device-private/receipts/phase-4.json');

const parsed = parsePhase4AcceptanceArgs([
  'plan',
  '--repo', repo,
  '--branch', BRANCH,
  '--expected-main', MAIN,
  '--expected-head', HEAD,
  '--mobile-repo', mobileRepo,
  '--tool-repo', toolRepo,
  '--json',
]);
assert.equal(parsed.action, 'plan');
assert.equal(parsed.json, true);
assert.equal(parsed.branch, BRANCH);

const plan = buildPhase4AcceptancePlan(parsed);
assert.equal(plan.status, 'planned');
assert.equal(plan.writes.repositories, 0);
assert.equal(plan.writes.outputReceipt, 0);
assert.ok(plan.commandCount >= 30);
assert.equal(new Set(plan.commands.map(({ id }) => id)).size, plan.commandCount);
assert.equal(plan.exactRefPolicy.canonicalBranchLocked, true);
assert.equal(plan.exactRefPolicy.deliveryBaseRef, MAIN);
assert.equal(plan.exactRefPolicy.diffRange, `${MAIN}...${HEAD}`);
assert.equal(plan.exactRefPolicy.localIdentityReadback, 'before-and-after');
assert.equal(plan.exactRefPolicy.remoteIdentityReadback, 'before-and-after');
assert.equal(plan.repositoryIntegrityPolicy.distinctOriginRepositories, true);
assert.equal(
  plan.repositoryIntegrityPolicy.nonCredentialSourceBytesAndIgnoredCredentialMetadata,
  'before-and-after',
);

for (const required of [
  'phase4-review',
  'phase0-contract',
  'phase1-intent',
  'phase2-knowledge-retrieval',
  'phase3-direction',
  'module-audit',
  'module-compile-dry-run',
  'strict-audit',
  'private-project-pilots',
  'delivery-packet',
  'diff-check',
]) {
  assert.ok(plan.commands.some(({ id }) => id === required), required);
}

const commands = phase4AcceptanceCommandPlan(parsed);
const delivery = commands.find(({ id }) => id === 'delivery-packet');
const diff = commands.find(({ id }) => id === 'diff-check');
assert.deepEqual(delivery.args.slice(-2), ['--base-ref', MAIN]);
assert.deepEqual(diff.args, ['diff', '--check', `${MAIN}...${HEAD}`]);
assert.ok(!delivery.args.includes('origin/main'));
assert.ok(!diff.args.includes('origin/main...HEAD'));

const serializedPlan = JSON.stringify(plan);
for (const privateValue of [repo, mobileRepo, toolRepo, output]) {
  assert.ok(!serializedPlan.includes(privateValue), privateValue);
}

const manifestPaths = ['alpha.mjs', 'beta.json'];
const exact = comparePhase4PacketPaths([
  'beta.json',
  'delivery/changes/2026-08-28-design-intelligence-hub-critic-pairwise/report.md',
  'alpha.mjs',
  'delivery/changes/2026-08-28-design-intelligence-hub-critic-pairwise/manifest.json',
], manifestPaths);
assert.equal(exact.exact, true);
assert.equal(exact.missing.length, 0);
assert.equal(exact.extra.length, 0);
const mismatch = comparePhase4PacketPaths(['alpha.mjs'], manifestPaths);
assert.equal(mismatch.exact, false);
assert.ok(mismatch.missing.length > 0);

for (const prohibited of [
  '.github/workflows/phase4.yml',
  'package.json',
  'pnpm-lock.yaml',
  'pyproject.toml',
  'Cargo.lock',
  'Package.swift',
]) {
  assert.equal(isPhase4AcceptancePathProhibited(prohibited), true, prohibited);
}
for (const allowed of [
  'scripts/design-hub-phase4-acceptance.mjs',
  'modules/design-critique-pairwise/module.json',
  'workflows/design-critique-pairwise.md',
]) {
  assert.equal(isPhase4AcceptancePathProhibited(allowed), false, allowed);
}

for (const argv of [
  ['execute', '--repo', repo],
  [
    'plan', '--repo', repo, '--branch', BRANCH, '--expected-main', 'bad',
    '--expected-head', HEAD, '--mobile-repo', mobileRepo, '--tool-repo', toolRepo,
  ],
  [
    'execute', '--repo', repo, '--branch', BRANCH, '--expected-main', MAIN,
    '--expected-head', HEAD, '--mobile-repo', mobileRepo, '--tool-repo', toolRepo,
  ],
  [
    'plan', '--repo', repo, '--branch', 'feat/copied-phase4-branch',
    '--expected-main', MAIN, '--expected-head', HEAD,
    '--mobile-repo', mobileRepo, '--tool-repo', toolRepo,
  ],
]) {
  assert.throws(
    () => parsePhase4AcceptanceArgs(argv),
    (error) => error instanceof Phase4AcceptanceError,
  );
}

assert.throws(
  () => parsePhase4AcceptanceArgs([
    'plan', '--repo', repo, '--branch', 'feat/copied-phase4-branch',
    '--expected-main', MAIN, '--expected-head', HEAD,
    '--mobile-repo', mobileRepo, '--tool-repo', toolRepo,
  ]),
  (error) => error instanceof Phase4AcceptanceError
    && error.code === 'feature-branch-locked',
);

let stdout = '';
let stderr = '';
const cli = await runPhase4AcceptanceCli([
  'plan',
  '--repo', repo,
  '--branch', BRANCH,
  '--expected-main', MAIN,
  '--expected-head', HEAD,
  '--mobile-repo', mobileRepo,
  '--tool-repo', toolRepo,
  '--json',
], {
  stdout: (value) => { stdout += value; },
  stderr: (value) => { stderr += value; },
});
assert.equal(cli.exitCode, 0, stderr);
const cliPlan = JSON.parse(stdout);
assert.equal(cliPlan.status, 'planned');
assert.equal(cliPlan.exactRefPolicy.remoteIdentityReadback, 'before-and-after');
assert.equal(stderr, '');
assert.ok(!stdout.includes(repo));
assert.ok(!stdout.includes(mobileRepo));
assert.ok(!stdout.includes(toolRepo));

console.log('design-hub Phase 4 acceptance selftest: PASS');
