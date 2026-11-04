#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  sealExternalCapabilityProviderCatalog,
  sealExternalCapabilityProviderHealth,
  validateExternalCapabilityProviderCatalog,
} from './devrules-lib/external-capability-provider-contract.mjs';
import { planUiComponentSourcing, uiBytesDigest } from './devrules-lib/ui-component-sourcing.mjs';
import { inspectUiRegistryBundle, parseUiRegistryAddress, safeUiRelativePath } from './devrules-lib/ui-registry-inspection.mjs';

const catalog = JSON.parse(fs.readFileSync('integrations/external-capability-providers/catalog.json', 'utf8'));
assert.deepEqual(validateExternalCapabilityProviderCatalog(catalog), []);
for (const providerId of [
  'provider:slev12397.beautiful-ui',
  'provider:starc007.ui-components',
  'provider:swamimalode07.rare-ui',
  'provider:jakubantalik.transitions-dev',
  'provider:shadcn-ui.ui',
]) assert.ok(catalog.providers.some(({ id }) => id === providerId), `${providerId} must be registered`);

const constraints = ['react-project', 'project-design-authority', 'component-inventory', 'registry-snapshot', 'rights-reviewed'];
const brief = {
  schemaVersion: 1,
  task: { kind: 'component', useCase: 'ui.base-control' },
  project: {
    id: 'fixture.project', host: 'codex', platform: 'browser', framework: 'react',
    designAuthorityRef: 'repo:docs/design.md', inventoryRef: 'repo:src/components',
    reuse: { decision: 'gap', reason: 'no project-native owner satisfies the required behavior' },
    constraints,
  },
};
const unknownPlan = planUiComponentSourcing({ brief, catalog, now: '2026-09-21T15:10:00.000Z' });
assert.equal(unknownPlan.status, 'source-review-required');
assert.ok(unknownPlan.reviewQueue.some(({ providerId }) => providerId === 'provider:shadcn-ui.ui'));
assert.equal(unknownPlan.authority.installAuthorized, false);
assert.equal(unknownPlan.evidence.visual, 'not-observed');

const reused = structuredClone(brief);
reused.project.reuse = { decision: 'reuse', reason: 'the project owner already covers the behavior' };
assert.equal(planUiComponentSourcing({ brief: reused, catalog }).status, 'project-reuse');
const native = structuredClone(brief);
native.project.platform = 'native-swiftui'; native.project.framework = 'swiftui';
assert.equal(planUiComponentSourcing({ brief: native, catalog }).status, 'project-native-fallback');
const exact = structuredClone(brief); exact.task = { kind: 'exact-reproduction', useCase: null };
assert.equal(planUiComponentSourcing({ brief: exact, catalog }).status, 'exact-reference-owner');

const inspectedCatalog = structuredClone(catalog);
const shadcn = inspectedCatalog.providers.find(({ id }) => id === 'provider:shadcn-ui.ui');
shadcn.source.contentDigest = `sha256:${'a'.repeat(64)}`;
shadcn.health = sealExternalCapabilityProviderHealth({
  status: 'healthy', checkedAt: '2026-09-21T15:00:00.000Z', expiresAt: '2026-09-22T15:00:00.000Z',
  sourceRef: shadcn.source.ref, sourceDigest: shadcn.source.contentDigest,
  evidenceRef: 'test:scripts/ui-component-sourcing-selftest.mjs#healthy-fixture',
});
const healthyCatalog = sealExternalCapabilityProviderCatalog(inspectedCatalog);
const candidatePlan = planUiComponentSourcing({ brief, catalog: healthyCatalog, now: '2026-09-21T15:10:00.000Z' });
assert.equal(candidatePlan.status, 'candidate-review');
assert.ok(candidatePlan.candidates.some(({ providerId }) => providerId === shadcn.id));
assert.equal(candidatePlan.candidates.find(({ providerId }) => providerId === shadcn.id).authority.routeEligible, false);

assert.deepEqual(parseUiRegistryAddress('button'), { providerId: shadcn.id, slug: 'button', ref: null });
assert.deepEqual(parseUiRegistryAddress('@beui/hero-card'), { providerId: 'provider:starc007.ui-components', slug: 'hero-card', ref: null });
assert.equal(safeUiRelativePath('src/components/ui/button.tsx'), true);
assert.equal(safeUiRelativePath('../outside.tsx'), false);
assert.throws(() => parseUiRegistryAddress('https://evil.example/r/button.json'), /unreviewed/);

const observedAt = '2026-09-21T15:00:00.000Z';
const expiresAt = '2026-09-21T16:00:00.000Z';
const inventoryPayload = JSON.stringify({ items: [{ name: 'button' }] });
const itemPayload = JSON.stringify({
  name: 'button', type: 'registry:ui', dependencies: ['react@19.0.0'],
  registryDependencies: [], files: [{ path: 'registry/button.tsx', type: 'registry:ui', target: '@ui/button.tsx', content: 'export function Button() { return null; }' }],
});
const itemDigest = uiBytesDigest(itemPayload);
const bundle = {
  schemaVersion: 1, catalogDigest: healthyCatalog.digest, requested: ['button'],
  inventories: [{ providerId: shadcn.id, sourceRef: shadcn.source.ref, evidenceRef: 'artifact:fixture/inventory', observedAt, expiresAt, payload: inventoryPayload, sha256: uiBytesDigest(inventoryPayload) }],
  items: [{
    providerId: shadcn.id, sourceRef: shadcn.source.ref, evidenceRef: 'artifact:fixture/button', observedAt, expiresAt,
    payload: itemPayload, sha256: itemDigest, address: 'button',
    rights: { status: 'cleared', scope: 'project-use', evidenceRef: 'repo:LICENSE.md', payloadDigest: itemDigest },
  }],
  policy: {
    scope: 'project-use', designAuthorityRef: 'repo:docs/design.md', contentFixtureRef: 'repo:fixtures/button.json',
    targetRoots: ['src/components'], aliases: { components: 'src/components', ui: 'src/components/ui', lib: 'src/lib', hooks: 'src/hooks' },
    mappings: [{ address: 'button', sourcePath: 'registry/button.tsx', targetPath: 'src/components/ui/button.tsx' }],
    existingPaths: [], installedPackages: { react: '19.0.0' }, dependencyPolicy: 'existing-only', motionRuntime: 'none',
  },
};
const inspection = inspectUiRegistryBundle({ catalog: healthyCatalog, bundle, now: '2026-09-21T15:10:00.000Z' });
assert.equal(inspection.status, 'NEEDS_REVIEW');
assert.ok(inspection.review.includes('npm-lockfile-and-transitive-review-required'));
assert.equal(inspection.packageClosure.status, 'not-observed');
assert.equal(inspection.files.length, 1);
assert.equal(inspection.externalExecutions, 0);
assert.equal(inspection.networkRequests, 0);
assert.equal(inspection.projectWrites, 0);
const escaped = structuredClone(bundle);
escaped.policy.mappings[0].targetPath = '../outside.tsx';
assert.equal(inspectUiRegistryBundle({ catalog: healthyCatalog, bundle: escaped, now: '2026-09-21T15:10:00.000Z' }).status, 'BLOCKED');

const { runUiComponentSourcingCli: runBoundedCli } = await import('./devrules-lib/ui-component-sourcing-command.mjs');
for (const extra of [[], ['--input-root', process.cwd()]]) {
  const relativeInput = await runBoundedCli(['plan', '--brief', './templates/devrules/ui-source-brief.template.json', ...extra]);
  assert.equal(relativeInput.exitCode, 0);
  assert.equal(relativeInput.result.status, 'project-context-required');
}

console.log('ui component sourcing selftest: PASS');
