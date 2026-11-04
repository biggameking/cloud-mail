#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'modules/devrules-intelligence-kernel/module.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const allowedTopLevel = new Set([
  'schemaVersion', 'id', 'revision', 'archetypes', 'owner', 'summary',
  'provides', 'requires', 'resources', 'projections', 'activation', 'policy',
  'conformance', 'interfaces', 'compatibility', 'origin', 'lifecycle', 'discovery',
]);
const allowedResourceKinds = new Set([
  'kernel', 'runtime-support', 'host-adapter', 'host-entry', 'skill',
  'mcp-server', 'workflow', 'rule', 'route', 'template', 'connector',
]);
const allowedResourceModes = new Set(['file', 'set', 'tree']);
const expectedCapabilities = [
  'intelligence.contract@1',
  'intelligence.feature-assessment@1',
  'intelligence.system-snapshot@1',
  'intelligence.activation-gate@1',
  'intelligence.self-growth@1',
  'intelligence.outcome-learning@1',
];

assert.deepEqual(Object.keys(manifest).filter((key) => !allowedTopLevel.has(key)), []);
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.id, 'devrules-intelligence-kernel');
assert.equal(manifest.revision, 8);
assert.deepEqual(manifest.requires.modules, ['safeguard']);
assert.deepEqual(manifest.archetypes, ['capability']);
assert.equal(manifest.owner, 'scripts/devrules-lib/intelligence-kernel');
assert.deepEqual(manifest.provides.capabilities, expectedCapabilities);
assert.deepEqual(manifest.projections, {});
assert.deepEqual(manifest.activation.routes, ['devrules-system-change']);
assert.deepEqual(manifest.activation.commands, ['intelligence']);
assert.deepEqual(manifest.activation.capabilities, expectedCapabilities);
assert.deepEqual(manifest.discovery.terms, [
  'intelligence kernel',
  'intelligence hub',
  '智能中枢',
  '智能中枢系统',
]);
assert.deepEqual(manifest.policy.effects, ['local-read', 'local-write']);
assert.equal(manifest.policy.credentials, 'none');
assert.equal(manifest.policy.dataEgress, 'none');
assert.equal(manifest.policy.globalMutation, 'forbidden');
assert.equal(manifest.policy.background, 'forbidden');

const resourceIds = new Set();
for (const resource of manifest.resources) {
  assert.match(resource.id, /^[a-z0-9][a-z0-9-]{0,79}$/);
  assert.equal(resourceIds.has(resource.id), false, `duplicate resource id: ${resource.id}`);
  resourceIds.add(resource.id);
  assert.equal(allowedResourceKinds.has(resource.kind), true, `unsupported resource kind: ${resource.kind}`);
  assert.equal(allowedResourceModes.has(resource.mode), true, `unsupported resource mode: ${resource.mode}`);
  const source = path.join(root, resource.source);
  assert.equal(fs.existsSync(source), true, `missing resource source: ${resource.source}`);
  if (resource.mode === 'file') {
    assert.equal(fs.statSync(source).isFile(), true, `${resource.source} must be a file`);
    assert.equal(resource.files, undefined);
    assert.equal(resource.extensions, undefined);
  }
  if (resource.mode === 'set') {
    assert.equal(fs.statSync(source).isDirectory(), true, `${resource.source} must be a directory`);
    assert.ok(resource.files.length > 0);
    for (const file of resource.files) {
      assert.equal(fs.existsSync(path.join(source, file)), true, `missing resource file: ${resource.source}/${file}`);
    }
    assert.equal(resource.extensions, undefined);
  }
  if (resource.mode === 'tree') {
    assert.equal(fs.statSync(source).isDirectory(), true, `${resource.source} must be a directory`);
    assert.ok(resource.extensions.length > 0);
    assert.equal(resource.files, undefined);
  }
}

for (const fixture of manifest.conformance.fixtures) {
  assert.equal(fixture.startsWith('test:'), true, fixture);
  assert.equal(fs.existsSync(path.join(root, fixture.slice(5))), true, fixture);
}
const outcome = manifest.resources.find((resource) => resource.id === 'intelligence-kernel-outcome-learning');
assert.ok(outcome);
for (const file of ['experience-feedback.mjs', 'learning.mjs', 'outcome-adapters.mjs', 'outcome.mjs']) {
  assert.ok(outcome.files.includes(file), file);
}
assert.equal(manifest.provides.capabilities.includes('intelligence.bounded-autonomy@1'), false);

for (const [relativePath, revisionPattern] of [
  ['modules/devrules-intelligence-kernel/README.md', /Revision 8/],
  ['modules/devrules-intelligence-kernel/always-readme.md', /Revision 8/],
  ['docs/intelligence-kernel/README.md', /Module revision 8/],
]) {
  const content = fs.readFileSync(path.join(root, relativePath), 'utf8');
  assert.match(content, revisionPattern, `${relativePath} must match module revision ${manifest.revision}`);
}

process.stdout.write('intelligence-kernel module selftest: PASS\n');
