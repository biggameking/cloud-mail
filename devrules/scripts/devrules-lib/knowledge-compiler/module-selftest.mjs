#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import * as publicContract from './contract.mjs';

import {
  HOST_ADAPTER_EVENTS,
  hostCapabilityRegistry,
} from '../../../hooks/host-capability-registry.mjs';
import { assertModuleManifest } from '../modules/contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const manifest = JSON.parse(fs.readFileSync(
  path.join(root, 'modules/knowledge-compiler/module.json'),
  'utf8',
));
const registry = hostCapabilityRegistry();
const capabilityIds = new Set(Object.entries(registry.capabilities || {})
  .map(([id, definition]) => `${id}@${definition.version}`));

assertModuleManifest(manifest, {
  capabilityIds,
  hostIds: new Set(Object.keys(registry.hosts || {})),
  hostEvents: new Set(HOST_ADAPTER_EVENTS),
});

assert.equal(manifest.id, 'knowledge-compiler');
assert.equal(manifest.revision, 6);
assert.deepEqual(manifest.archetypes, ['foundation']);
assert.deepEqual(manifest.provides.capabilities, []);
assert.deepEqual(manifest.projections, {});
assert.deepEqual(manifest.interfaces, {});
assert.equal(manifest.activation.mode, 'explicit');
assert.deepEqual(manifest.activation.routes, []);
assert.deepEqual(manifest.activation.commands, []);
assert.deepEqual(manifest.activation.capabilities, []);
assert.deepEqual(manifest.policy.effects, ['local-read', 'local-write']);
assert.equal(manifest.policy.credentials, 'none');
assert.equal(manifest.policy.dataEgress, 'none');
assert.equal(manifest.policy.globalMutation, 'forbidden');
assert.equal(manifest.policy.background, 'forbidden');
assert.equal(manifest.conformance.minimumEvidenceLevel, 'E3');

const resources = new Map(manifest.resources.map((resource) => [resource.id, resource]));
assert.deepEqual([...resources.keys()].sort(), [
  'book-to-skill-provider-adapter',
  'book-to-skill-provider-bridge',
  'knowledge-compiler-acquisition-compatibility',
  'knowledge-compiler-contract-schemas',
  'knowledge-compiler-lifecycle-observation',
  'knowledge-compiler-private-candidate-runtime',
  'knowledge-compiler-private-catalog-review',
  'knowledge-compiler-runtime',
]);
assert.deepEqual(resources.get('knowledge-compiler-runtime').files, [
  'contract-candidate.mjs',
  'contract-evaluation.mjs',
  'contract-intake.mjs',
  'contract-ir.mjs',
  'contract-planner.mjs',
  'contract-primitives.mjs',
  'contract-source.mjs',
  'contract.mjs',
  'index.mjs',
  'plan.mjs',
]);

// A complete development checkout can hide omitted distribution dependencies.
// Load the public contract and planner using only the declared runtime files.
const runtimeResource = resources.get('knowledge-compiler-runtime');
const isolatedRuntime = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-compiler-runtime-'));
try {
  for (const file of runtimeResource.files) {
    fs.copyFileSync(path.join(root, runtimeResource.source, file), path.join(isolatedRuntime, file));
  }
  const deployedContract = await import(pathToFileURL(path.join(isolatedRuntime, 'contract.mjs')).href);
  const deployedPlanner = await import(pathToFileURL(path.join(isolatedRuntime, 'plan.mjs')).href);
  assert.equal(typeof deployedPlanner.planKnowledgeCompilation, 'function');
  assert.deepEqual(Object.keys(deployedContract), Object.keys(publicContract));
  for (const [name, value] of Object.entries(publicContract)) {
    assert.equal(typeof deployedContract[name], typeof value, name);
    if (typeof value === 'function') assert.equal(deployedContract[name].length, value.length, name);
    else assert.deepEqual(deployedContract[name], value, name);
  }
  assert.deepEqual(deployedContract.validateIntake(null), publicContract.validateIntake(null));
} finally {
  fs.rmSync(isolatedRuntime, { recursive: true, force: true });
}
assert.deepEqual(resources.get('knowledge-compiler-private-candidate-runtime').files, [
  'candidate-bundle.mjs',
  'candidate-constants.mjs',
  'candidate-content.mjs',
  'candidate-helpers.mjs',
  'candidate-input.mjs',
  'candidate-materializer.mjs',
  'candidate-pipeline.mjs',
  'candidate-renderer.mjs',
  'candidate-reports.mjs',
  'candidate-revision.mjs',
  'comparative-evaluation.mjs',
]);
assert.deepEqual(resources.get('knowledge-compiler-acquisition-compatibility').files, [
  'compatibility.mjs',
  'contract.mjs',
  'index.mjs',
  'normalize.mjs',
]);
assert.deepEqual(resources.get('knowledge-compiler-private-catalog-review').files, [
  'private-catalog.mjs',
  'promotion-eligibility.mjs',
]);
assert.deepEqual(resources.get('knowledge-compiler-lifecycle-observation').files, [
  'effect-review.mjs',
  'lifecycle-observation-primitives.mjs',
  'lifecycle-observation.mjs',
  'lifecycle-source-observation.mjs',
  'retrieval-plan.mjs',
  'usage-observation.mjs',
]);

for (const resource of manifest.resources) {
  const source = path.join(root, resource.source);
  assert.equal(fs.existsSync(source), true, `missing resource source: ${resource.source}`);
  if (resource.mode === 'file') assert.equal(fs.statSync(source).isFile(), true);
  else assert.equal(fs.statSync(source).isDirectory(), true);
  for (const file of resource.files || []) {
    assert.equal(fs.existsSync(path.join(source, file)), true, `missing ${resource.source}/${file}`);
  }
}

const schemaRoot = path.join(root, 'modules/knowledge-compiler/contracts');
const schemas = fs.readdirSync(schemaRoot).filter((name) => name.endsWith('.schema.json')).sort();
assert.deepEqual(schemas, [
  'candidate-package.schema.json',
  'evaluation.schema.json',
  'extraction-record.schema.json',
  'intake.schema.json',
  'knowledge-ir.schema.json',
  'lifecycle-transition.schema.json',
  'planner-output.schema.json',
  'skill-plan.schema.json',
  'source-set.schema.json',
]);
for (const name of schemas) {
  const schema = JSON.parse(fs.readFileSync(path.join(schemaRoot, name), 'utf8'));
  assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
  assert.equal(schema.type, 'object');
  assert.equal(schema.additionalProperties, false);
}

for (const fixture of manifest.conformance.fixtures) {
  assert.equal(fixture.startsWith('test:'), true, fixture);
  assert.equal(fs.existsSync(path.join(root, fixture.slice(5))), true, fixture);
}

const moduleReadme = fs.readFileSync(
  path.join(root, 'modules/knowledge-compiler/README.md'),
  'utf8',
);
assert.match(moduleReadme, /P4 — isolated private candidates/i);
assert.match(moduleReadme, /successful extraction never implies a new Skill/i);
assert.match(moduleReadme, /P5 — existing acquisition compatibility/i);
assert.match(moduleReadme, /P2\s+planner remains the sole formation authority/i);
assert.match(moduleReadme, /P7 — metadata-only catalog and promotion eligibility/i);
assert.match(moduleReadme, /Even `ELIGIBLE_FOR_REVIEW` has `promote=false`/i);
assert.match(moduleReadme, /Private catalog is not a content vault/i);
assert.match(moduleReadme, /canonical Host Capability/i);
assert.match(moduleReadme, /no-overwrite/i);
assert.match(moduleReadme, /P8 — retrieval, drift, usage, and effect observation/i);
assert.match(moduleReadme, /A recommendation never changes a catalog entry or Skill/i);
assert.match(moduleReadme, /Catalog membership, retrieval selection, observation, or review never grants raw\s+content access/i);

const runtimeReadme = fs.readFileSync(
  path.join(root, 'scripts/devrules-lib/knowledge-compiler/README.md'),
  'utf8',
);
assert.match(runtimeReadme, /candidate-materializer\.mjs/);
assert.match(runtimeReadme, /does not install a\s+Skill/i);
assert.match(runtimeReadme, /private-catalog\.mjs/);
assert.match(runtimeReadme, /promotion-eligibility\.mjs/);
assert.match(runtimeReadme, /does not grant catalog mutation/i);
for (const file of [
  'lifecycle-observation-primitives.mjs',
  'lifecycle-observation.mjs',
  'lifecycle-source-observation.mjs',
  'retrieval-plan.mjs',
  'usage-observation.mjs',
  'effect-review.mjs',
]) assert.match(runtimeReadme, new RegExp(file.replace('.', '\\.')));

const acquisitionReadme = fs.readFileSync(
  path.join(root, 'scripts/devrules-lib/knowledge-compiler/acquisition/README.md'),
  'utf8',
);
assert.match(acquisitionReadme, /does not fetch a URL/i);
assert.match(acquisitionReadme, /never becomes a second fetcher/i);

const p4LocalAcceptance = fs.readFileSync(
  path.join(root, 'docs/workrules-knowledge-compiler/P4-LOCAL-ACCEPTANCE.md'),
  'utf8',
);
assert.match(p4LocalAcceptance, /rights-safe end-to-end trial/i);
assert.match(p4LocalAcceptance, /canonical `system-map\.md`/i);

const p5LocalAcceptance = fs.readFileSync(
  path.join(root, 'docs/workrules-knowledge-compiler/P5-LOCAL-ACCEPTANCE.md'),
  'utf8',
);
assert.match(p5LocalAcceptance, /article-internalizer regression/i);
assert.match(p5LocalAcceptance, /canonical `system-map\.md`/i);

const p7LocalAcceptance = fs.readFileSync(
  path.join(root, 'docs/workrules-knowledge-compiler/P7-LOCAL-ACCEPTANCE.md'),
  'utf8',
);
assert.match(p7LocalAcceptance, /metadata-only private catalog/i);
assert.match(p7LocalAcceptance, /maintained-Skill governance owner/i);
assert.match(p7LocalAcceptance, /Keep P7 Draft/i);

const p8LocalAcceptance = fs.readFileSync(
  path.join(root, 'docs/workrules-knowledge-compiler/P8-LOCAL-ACCEPTANCE.md'),
  'utf8',
);
assert.match(p8LocalAcceptance, /metadata-first retrieval pilot/i);
assert.match(p8LocalAcceptance, /de-identified usage and effect pilot/i);
assert.match(p8LocalAcceptance, /Keep P8 Draft/i);

process.stdout.write('knowledge-compiler module selftest: PASS\n');
