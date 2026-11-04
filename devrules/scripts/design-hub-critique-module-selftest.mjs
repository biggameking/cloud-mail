import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DOMAIN_CONTRACTS } from '../hooks/host-capability-definitions.mjs';
import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';
import { auditCapabilityModules, compileCapabilityModuleArtifacts } from './devrules-lib/modules/audit.mjs';
import { compileModuleCatalog } from './devrules-lib/modules/catalog.mjs';
import * as publicContract from './devrules-lib/design-hub/critique-contract.mjs';
import * as publicSnapshot from './devrules-lib/design-hub/private-pilot-snapshot.mjs';
import * as publicAcceptance from './design-hub-phase4-acceptance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const module = catalog.modules.find(({ id }) => id === 'design-critique-pairwise');
const direction = catalog.modules.find(({ id }) => id === 'design-direction-synthesis');
assert.ok(module);
assert.ok(direction);
assert.equal(module.manifest.revision, 9);
assert.equal(module.manifest.origin.sourceRevision, 'revision:9');
assert.deepEqual(module.manifest.provides.capabilities, [
  'design.critique@1',
  'design.pairwise-preference@1',
]);
assert.deepEqual(module.manifest.projections, {});
assert.deepEqual(module.manifest.requires.modules, [
  'design-intelligence-hub',
  'design-intent-compiler',
  'design-knowledge-retrieval',
  'design-direction-synthesis',
  'safeguard',
]);
assert.equal(catalog.graph.capabilityOwners.get('design.critique@1'), 'design-critique-pairwise');
assert.equal(catalog.graph.capabilityOwners.get('design.pairwise-preference@1'), 'design-critique-pairwise');
assert.deepEqual(DOMAIN_CONTRACTS['design.critique'], [
  'bind-current-candidate-runtime-evidence',
  'compile-bounded-multi-role-critique',
  'preserve-role-contradictions',
  'enforce-non-overridable-critical-vetoes',
  'degrade-unobserved-visual-claims-honestly',
  'emit-deterministic-critique-receipt',
]);
assert.deepEqual(DOMAIN_CONTRACTS['design.pairwise-preference'], [
  'create-blind-randomized-pairwise-board',
  'enforce-same-candidate-set-and-content-lock',
  'record-left-right-tie-or-reject-both',
  'keep-decision-candidate-observation-only',
  'require-fresh-evidence-for-repair',
  'manage-device-private-review-workspace',
]);
assert.equal(cliCommandMetadata('design-hub-review')?.exportName, 'runDesignHubReviewCli');
const reviewRuntime = module.manifest.resources.find(({ id }) => id === 'review-runtime');
const acceptanceTools = module.manifest.resources.find(({ id }) => id === 'review-acceptance-tools');
assert.ok(reviewRuntime.files.includes('review-evidence.mjs'));
assert.ok(reviewRuntime.files.includes('pairwise.mjs'));
// Import from a declared-files-only deployment; the full checkout must not
// conceal an omitted internal contract dependency.
const isolated = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'design-review-runtime-')));
try {
  const declared = new Set(catalog.modules.flatMap(entry => entry.resources
    .flatMap(resource => resource.files.map(file => file.source))));
  const runtimePaths = [...declared].filter(file => file.endsWith('.mjs'));
  for (const file of runtimePaths) {
    assert(declared.has(file), `undeclared runtime dependency: ${file}`);
    const target = path.join(isolated, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(root, file), target);
  }
  const deployed = await import(pathToFileURL(path.join(isolated, reviewRuntime.source, 'critique-contract.mjs')).href);
  assert.deepEqual(Object.keys(deployed), Object.keys(publicContract));
  for (const [name, value] of Object.entries(publicContract)) {
    assert.equal(typeof deployed[name], typeof value, name);
    if (typeof value === 'function') assert.equal(deployed[name].length, value.length, name);
    else assert.deepEqual(deployed[name], value, name);
  }
  const registry = JSON.parse(await fs.readFile(path.join(root, 'design-hub/critic-registry.json'), 'utf8'));
  assert.deepEqual(deployed.validateDesignReviewContract('critic-registry', registry),
    publicContract.validateDesignReviewContract('critic-registry', registry));
  assert.throws(() => deployed.validateDesignReviewContract('critic-registry', null),
    error => error instanceof deployed.DesignReviewContractError && error.code === 'object-required');
  for (const entry of ['critique.mjs', 'pairwise.mjs']) {
    await import(pathToFileURL(path.join(isolated, reviewRuntime.source, entry)).href);
  }
  const snapshot = await import(pathToFileURL(path.join(isolated, reviewRuntime.source, 'private-pilot-snapshot.mjs')).href);
  assert.deepEqual(Object.keys(snapshot), Object.keys(publicSnapshot));
  const fixture = path.join(isolated, 'snapshot-fixture');
  await fs.mkdir(fixture);
  await fs.writeFile(path.join(fixture, 'source.txt'), 'isolated source');
  await fs.writeFile(path.join(fixture, '.env.local'), 'synthetic credential fixture');
  assert.deepEqual(await snapshot.snapshotPrivatePilotWorkingTree(fixture),
    await publicSnapshot.snapshotPrivatePilotWorkingTree(fixture));
  const acceptance = await import(pathToFileURL(path.join(isolated, 'scripts/design-hub-phase4-acceptance.mjs')).href);
  assert.deepEqual(Object.keys(acceptance), Object.keys(publicAcceptance));
  const planArgs = [
    'plan', '--expected-main', '1'.repeat(40), '--expected-head', '2'.repeat(40),
    '--mobile-repo', path.join(isolated, 'mobile'), '--tool-repo', path.join(isolated, 'tool'), '--json',
  ];
  assert.equal(acceptance.parsePhase4AcceptanceArgs(planArgs).repo, isolated);
  const explicitArgs = [...planArgs, '--repo', root];
  const parsedAcceptance = acceptance.parsePhase4AcceptanceArgs(explicitArgs);
  assert.deepEqual(acceptance.buildPhase4AcceptancePlan(parsedAcceptance),
    publicAcceptance.buildPhase4AcceptancePlan(publicAcceptance.parsePhase4AcceptanceArgs(explicitArgs)));
  assert.throws(() => acceptance.parsePhase4AcceptanceArgs(['execute']),
    error => error instanceof acceptance.Phase4AcceptanceError && error.code === 'required-paths-missing');
  let acceptanceOutput = '';
  const cli = await acceptance.runPhase4AcceptanceCli(explicitArgs, {
    stdout: value => { acceptanceOutput += value; },
    stderr: value => assert.fail(value),
  });
  assert.equal(cli.exitCode, 0);
  assert.deepEqual(JSON.parse(acceptanceOutput), acceptance.buildPhase4AcceptancePlan(parsedAcceptance));
  assert.equal(await fs.stat(path.join(isolated, 'mobile')).then(() => true, error => {
    if (error.code === 'ENOENT') return false;
    throw error;
  }), false, 'deployed plan must not access or create private projects');
} finally {
  await fs.rm(isolated, { recursive: true, force: true });
}
assert.deepEqual(acceptanceTools?.files, [
  'design-hub-critique-private-pilot.mjs',
  'design-hub-phase4-acceptance.mjs',
  'design-hub-phase4-acceptance-contract.mjs',
  'design-hub-phase4-acceptance-runtime.mjs',
  'design-hub-review-fixtures.mjs',
]);
assert.equal(
  module.manifest.resources.find(({ id }) => id === 'review-routes')?.source,
  'hooks/hooks.review.module.json',
);
assert.ok(module.manifest.resources
  .find(({ id }) => id === 'review-templates')
  .files.includes('candidate-evidence-verification.template.json'));
for (const fixture of [
  'test:scripts/design-hub-critique-private-pilot-selftest.mjs',
  'test:scripts/design-hub-phase4-acceptance-selftest.mjs',
]) {
  assert.ok(module.manifest.conformance.fixtures.includes(fixture), fixture);
}
assert.match(module.manifest.summary, /cloud-development continuity/);
assert.match(module.manifest.summary, /local-only runtime verification/);
assert.match(module.manifest.summary, /exact acceptance/);

function resourcePaths(manifest) {
  return new Set(manifest.resources.flatMap((resource) => {
    if (resource.mode === 'file') return [resource.source];
    if (resource.mode === 'set') return resource.files.map((file) => `${resource.source}/${file}`);
    return [`${resource.source}/**`];
  }));
}
const phase3 = resourcePaths(direction.manifest);
const phase4 = resourcePaths(module.manifest);
assert.deepEqual([...phase4].filter((entry) => phase3.has(entry)), []);
const compile = await compileCapabilityModuleArtifacts(root, { apply: false });
assert.equal(compile.status, 'current', JSON.stringify(compile.actions));
const audit = await auditCapabilityModules(root);
assert.equal(audit.status, 'pass', audit.checks.filter(({ ok }) => !ok).map(({ name, detail }) => `${name}: ${detail}`).join('; '));
console.log('design-hub critique module selftest: PASS');
