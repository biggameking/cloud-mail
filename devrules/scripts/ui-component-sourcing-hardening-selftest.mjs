/** Synthetic unit fixtures only. They never establish upstream, device or product health. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UI_SOURCE_AUTHORITY, planUiComponentSourcing, uiBytesDigest, uiDigest, validateUiSourcingBrief,
} from './devrules-lib/ui-component-sourcing.mjs';
import {
  inspectUiRegistryBundle, parseUiRegistryAddress, parseUiSnapshotJson, safeUiRelativePath, validUiTimestamp,
} from './devrules-lib/ui-registry-inspection.mjs';
import {
  parseUiComponentSourcingArgs, readUiSourcingInput, runUiComponentSourcingCli,
} from './devrules-lib/ui-component-sourcing-command.mjs';
import {
  sealExternalCapabilityProviderCatalog, sealExternalCapabilityProviderHealth,
  validateExternalCapabilityProviderCatalog,
} from './devrules-lib/external-capability-provider-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(await fs.readFile(path.join(root, 'integrations/external-capability-providers/catalog.json'), 'utf8'));
const NOW = '2026-09-21T15:00:00.000Z';
const UNTIL = '2026-09-22T15:00:00.000Z';
const SHADCN = 'provider:shadcn-ui.ui';
const allConstraints = [...new Set(catalog.providers.flatMap((p) => p.offers.flatMap((o) => o.requiredProjectConstraints)))];
function brief(useCase = 'ui.base-control', kind = 'component') {
  return { schemaVersion: 1, task: { kind, useCase }, project: {
    id: 'fixture-project', host: 'generic', platform: 'browser', framework: 'react',
    designAuthorityRef: 'repo:docs/design-materials/standards.md', inventoryRef: 'artifact:synthetic-component-inventory',
    reuse: { decision: 'gap', reason: 'Synthetic test gap, not a product assessment.' }, constraints: [...allConstraints],
  } };
}
function healthy() {
  const c = structuredClone(catalog);
  for (const p of c.providers) {
    p.source.contentDigest = uiDigest({ synthetic: p.id });
    p.health = sealExternalCapabilityProviderHealth({ status: 'healthy', checkedAt: NOW,
      expiresAt: UNTIL, sourceRef: p.source.ref, sourceDigest: p.source.contentDigest,
      evidenceRef: 'test:scripts/ui-component-sourcing-hardening-selftest.mjs' });
  }
  return sealExternalCapabilityProviderCatalog(c);
}
function plan(b = brief(), c = catalog, adoptions = []) { return planUiComponentSourcing({ brief: b, catalog: c, adoptions, now: NOW }); }
function pack(payload, p, address) {
  const raw = JSON.stringify(payload);
  const value = { providerId: p.id, sourceRef: p.source.ref, evidenceRef: 'artifact:synthetic-registry-snapshot',
    observedAt: NOW, expiresAt: UNTIL, payload: raw, sha256: uiBytesDigest(raw) };
  if (address) Object.assign(value, { address, rights: { status: 'cleared', scope: 'project-use',
    evidenceRef: 'receipt:synthetic-item-rights', payloadDigest: value.sha256 } });
  return value;
}
function addressFor(providerId, slug, c) {
  const p = c.providers.find(({ id }) => id === providerId);
  if (providerId === SHADCN) return slug;
  if (providerId === 'provider:starc007.ui-components') return `@beui/${slug}`;
  const repository = p.provenance.repository.slice('https://github.com/'.length);
  return `${repository}/${slug}#${p.source.ref}`;
}
function bundle(c = healthy(), providerId = SHADCN) {
  const p = c.providers.find(({ id }) => id === providerId);
  const address = addressFor(providerId, 'sample-control', c);
  const sourcePath = 'registry/sample-control.tsx';
  return { schemaVersion: 1, catalogDigest: c.digest, requested: [address],
    inventories: [pack({ items: [{ name: 'sample-control' }] }, p)],
    items: [pack({ name: 'sample-control', type: 'registry:ui', files: [{ path: sourcePath,
      type: 'registry:ui', target: '@ui/sample-control.tsx', content: 'export const SyntheticControl = () => null;\n' }] }, p, address)],
    policy: { scope: 'project-use', designAuthorityRef: 'repo:docs/design-materials/standards.md',
      contentFixtureRef: 'artifact:synthetic-content', targetRoots: ['src/components/ui'], aliases: { ui: 'src/components/ui' },
      mappings: [{ address, sourcePath, targetPath: 'src/components/ui/sample-control.tsx' }],
      existingPaths: [], installedPackages: {}, dependencyPolicy: 'review-additions', motionRuntime: 'none' } };
}
function mutateItem(b, edit, i = 0) {
  const item = JSON.parse(b.items[i].payload); edit(item);
  b.items[i].payload = JSON.stringify(item); b.items[i].sha256 = uiBytesDigest(b.items[i].payload);
  b.items[i].rights.payloadDigest = b.items[i].sha256;
}
function inspect(b, c = healthy()) { return inspectUiRegistryBundle({ catalog: c, bundle: b, now: NOW }); }
function noAuthority(result) { assert.deepEqual(result.authority, UI_SOURCE_AUTHORITY); assert.equal(result.readOnly, true); }

// Registry metadata and the existing resolver, not a second resolver.
test('merged source identities and compatibility fixture validate with the existing Provider validator', () => {
  assert.deepEqual(validateExternalCapabilityProviderCatalog(catalog), []);
  for (const id of [SHADCN, 'provider:slev12397.beautiful-ui', 'provider:starc007.ui-components', 'provider:swamimalode07.rare-ui', 'provider:jakubantalik.transitions-dev']) {
    const p = catalog.providers.find((p) => p.id === id); assert.ok(p); assert.equal(p.health.status, 'unknown');
    assert.equal(p.source.contentDigest, null); assert.equal(p.authority.routeEligible, false);
  }
});
for (const [useCase, expected] of [
  ['ui.base-control', ['provider:shadcn-ui.ui']],
  ['ui.ai-workspace', ['provider:shadcn-ui.ui', 'provider:slev12397.beautiful-ui', 'provider:starc007.ui-components']],
  ['ui.distinctive-control', ['provider:slev12397.beautiful-ui', 'provider:starc007.ui-components', 'provider:swamimalode07.rare-ui']],
  ['ui.motion-recipe', ['provider:jakubantalik.transitions-dev']],
  ['ui.motion-audit', ['provider:jakubantalik.transitions-dev']],
]) test(`scenario ${useCase}: unknown sources become review tasks, not eligible candidates`, () => {
  const r = plan(brief(useCase, useCase.startsWith('ui.motion-') ? 'motion' : 'component'));
  assert.equal(r.status, 'source-review-required'); assert.deepEqual(r.reviewQueue.map((x) => x.providerId).sort(), expected.sort());
  assert.equal(r.candidates.length, 0); noAuthority(r);
});
for (const decision of ['reuse', 'extend', 'compose']) test(`project ${decision} avoids external selection`, () => {
  const b = brief(); b.project.reuse.decision = decision;
  const r = plan(b, undefined); assert.equal(r.status, 'project-reuse'); noAuthority(r);
});
test('motion audit of existing component is not swallowed by reuse', () => {
  const b = brief('ui.motion-audit', 'motion'); b.project.reuse.decision = 'reuse';
  assert.equal(plan(b).reviewQueue[0].providerId, 'provider:jakubantalik.transitions-dev');
});
for (const [kind, status] of [['non-ui', 'not-applicable'], ['exact-reproduction', 'exact-reference-owner']]) test(`${kind} exits without catalog`, () => {
  const b = brief(null, kind); assert.equal(plan(b, undefined).status, status);
});
for (const platform of ['swiftui', 'compose', 'flutter', 'unity']) test(`${platform} does not receive React source`, () => {
  const b = brief(); b.project.platform = platform; assert.equal(plan(b).status, 'project-native-fallback');
});
test('non-React browser uses project-native implementation', () => { const b = brief(); b.project.framework = 'vue'; assert.equal(plan(b).status, 'project-native-fallback'); });
test('missing project context requests internal recovery, not installation', () => {
  const b = brief(); b.project.designAuthorityRef = null; assert.equal(plan(b).status, 'project-context-required');
});
test('missing compatibility constraints never enters review queue', () => {
  const b = brief(); b.project.constraints = []; assert.equal(plan(b).reviewQueue.length, 0);
});
test('explicitly excluded constraints do not get a fallback Provider', () => {
  const b = brief(); b.project.constraints.push('no-third-party-source'); assert.equal(plan(b).reviewQueue.length, 0);
});
test('healthy fixture eligibility delegates to the existing resolver', () => {
  const r = plan(brief(), healthy()); assert.equal(r.status, 'candidate-review'); assert.equal(r.candidates.length, 1); noAuthority(r);
});
test('exact source adoption is not execution or acceptance authority', () => {
  const c = healthy(), p = c.providers.find((p) => p.id === SHADCN);
  const r = plan(brief(), c, [{ id: 'synthetic-adoption', host: 'generic', source: p.source, lifecycle: { state: 'approved' } }]);
  assert.equal(r.adopted.length, 1); noAuthority(r);
});
for (const status of ['suspended', 'degraded']) test(`${status} sources are not converted into unknown-source review`, () => {
  const c = healthy(); for (const p of c.providers) { p.health.status = status; p.health = sealExternalCapabilityProviderHealth(p.health); }
  const r = plan(brief(), sealExternalCapabilityProviderCatalog(c)); assert.equal(r.reviewQueue.length, 0); assert.equal(r.candidates.length, 0);
});
test('expired health never becomes review-ready', () => {
  const c = healthy(); for (const p of c.providers) { p.health.checkedAt = '2026-09-19T15:00:00.000Z'; p.health.expiresAt = '2026-09-20T15:00:00.000Z'; p.health = sealExternalCapabilityProviderHealth(p.health); }
  assert.equal(plan(brief(), sealExternalCapabilityProviderCatalog(c)).reviewQueue.length, 0);
});
test('tampered catalog fails closed', () => { const c = structuredClone(catalog); c.digest = 'sha256:' + '0'.repeat(64); assert.equal(plan(brief(), c).status, 'blocked'); });
test('unknown brief fields fail instead of accepting commands', () => { const b = brief(); b.command = 'ignored'; assert.throws(() => validateUiSourcingBrief(b)); });
test('a component task may request a focused motion operation without rewriting its overall kind', () => { assert.equal(plan(brief('ui.motion-audit', 'component')).status, 'source-review-required'); });
test('deterministic planner and immutable input', () => { const b = brief(), before = JSON.stringify(b); assert.deepEqual(plan(b), plan(b)); assert.equal(JSON.stringify(b), before); });

// Every source uses the same bounded inspection implementation.
for (const id of [SHADCN, 'provider:slev12397.beautiful-ui', 'provider:starc007.ui-components', 'provider:swamimalode07.rare-ui']) test(`synthetic payload for ${id} is inspectable without writes`, () => {
  const r = inspect(bundle(healthy(), id)); assert.equal(r.status, 'INSPECTED', JSON.stringify(r.issues));
  noAuthority(r); assert.equal(r.files.length, 1); assert.equal(r.projectWrites, 0); assert.equal(r.externalExecutions, 0);
  assert.equal(r.sourceReviewRequired, true); assert.equal(r.visualEvidence, 'not-observed');
});
test('actual unknown-health metadata remains NEEDS_REVIEW', () => { assert.equal(inspect(bundle(catalog), catalog).status, 'NEEDS_REVIEW'); });
test('deployed address is allowed only as an offline snapshot identifier', () => {
  const b = bundle(healthy(), 'provider:slev12397.beautiful-ui'); const a = 'https://www.beautifului.dev/r/sample-control.json';
  b.requested[0] = a; b.items[0].address = a; b.policy.mappings[0].address = a;
  assert.equal(inspect(b).status, 'INSPECTED');
});
test('bare dependencies always refer to shadcn', () => { assert.equal(parseUiRegistryAddress('button').providerId, SHADCN); });
test('unqualified GitHub revision is rejected, never inherited', () => { assert.throws(() => parseUiRegistryAddress('swamimalode07/rare-ui/button')); });
for (const address of ['http://127.0.0.1/r/a.json', 'https://ui.shadcn.com.evil.test/r/a.json', 'https://user:pass@ui.shadcn.com/r/a.json', 'https://ui.shadcn.com/r/a.json?token=example', 'https://ui.shadcn.com/r/%2e%2e/a.json', 'https://ui.shadcn.com/r/../r/a.json', 'https://ui.shadcn.com:443/r/a.json', 'https://ui.shadcn.com/r/a.json\n', 'file:///private/a.json', 'javascript:alert(1)', '@unknown/a']) test(`unsafe address rejected: ${address.replace(/\n/g, 'newline')}`, () => { assert.throws(() => parseUiRegistryAddress(address)); });
for (const unsafe of ['../a.tsx', '/a.tsx', 'C:/a.tsx', 'a\\b.tsx', 'a//b.tsx', 'con.tsx', 'a/NUL.txt', 'a./b.tsx']) test(`unsafe relative path rejected: ${unsafe}`, () => { assert.equal(safeUiRelativePath(unsafe), false); });
test('raw-byte digest drift blocks inspection', () => { const b = bundle(); b.items[0].payload += ' '; assert.equal(inspect(b).issues[0], 'snapshot-digest-mismatch'); });
test('source revision drift blocks inspection', () => { const b = bundle(); b.items[0].sourceRef = '0'.repeat(40); assert.equal(inspect(b).issues[0], 'provider-source-drift'); });
test('catalog pointer drift blocks inspection', () => { const b = bundle(); b.catalogDigest = 'sha256:' + '0'.repeat(64); assert.equal(inspect(b).status, 'BLOCKED'); });
test('expired snapshot blocks inspection', () => { const b = bundle(); b.items[0].expiresAt = NOW; assert.equal(inspect(b).issues[0], 'snapshot-expired-or-invalid-time'); });
test('invalid calendar date is not normalized into evidence', () => { assert.equal(validUiTimestamp('2026-02-30T12:00:00.000Z'), false); });
test('invented slug not present in inventory is rejected', () => { const b = bundle(); b.inventories[0].payload = '{"items":[]}'; b.inventories[0].sha256 = uiBytesDigest(b.inventories[0].payload); assert.equal(inspect(b).issues[0], 'slug-not-in-current-inventory'); });
test('aliased duplicate logical items cannot disagree on content', () => { const b = bundle(); const extra = structuredClone(b.items[0]); extra.address = '@shadcn/sample-control'; b.items.push(extra); assert.equal(inspect(b).issues[0], 'item-identity-duplicated'); });
test('registry dependency missing from bounded snapshot fails', () => { const b = bundle(); mutateItem(b, (i) => { i.registryDependencies = ['missing']; }); assert.equal(inspect(b).issues[0], 'registry-dependency-unresolved'); });
test('self-referential registry dependency fails', () => { const b = bundle(); mutateItem(b, (i) => { i.registryDependencies = ['sample-control']; }); assert.equal(inspect(b).issues[0], 'registry-dependency-cycle'); });
test('duplicate JSON keys fail rather than last-key-wins', () => { assert.throws(() => parseUiSnapshotJson('{"name":"a","name":"b"}'), /duplicate-json-key/); });
test('escaped duplicate JSON keys also fail', () => { assert.throws(() => parseUiSnapshotJson('{"name":1,"\\u006eame":2}'), /duplicate-json-key/); });
test('braces in source strings do not confuse the JSON key scanner', () => { assert.deepEqual(parseUiSnapshotJson('{"code":"{ text }", "other":true}'), { code: '{ text }', other: true }); });
test('excessive JSON depth fails before recursive digest processing', () => { assert.throws(() => parseUiSnapshotJson('['.repeat(65) + '0' + ']'.repeat(65)), /json-depth-exceeded/); });
test('oversized raw input fails', () => { assert.throws(() => parseUiSnapshotJson('"' + 'a'.repeat(1024 * 1024) + '"'), /json-size-exceeded/); });
for (const type of ['registry:file', 'registry:base', 'registry:theme', 'registry:font']) test(`${type} does not become a component import`, () => { const b = bundle(); mutateItem(b, (i) => { i.type = type; }); assert.equal(inspect(b).status, 'BLOCKED'); });
test('source path traversal fails', () => { const b = bundle(); mutateItem(b, (i) => { i.files[0].path = '../a.tsx'; }); assert.equal(inspect(b).status, 'BLOCKED'); });
test('declared AGENTS target cannot be laundered through remapping', () => { const b = bundle(); mutateItem(b, (i) => { i.files[0].target = '~/AGENTS.md'; }); assert.equal(inspect(b).issues[0], 'registry-protected-target'); });
test('target extension must also be an allowed source type', () => { const b = bundle(); b.policy.mappings[0].targetPath = 'src/components/ui/script.sh'; assert.equal(inspect(b).issues[0], 'project-target-extension-unsupported'); });
test('missing mapping fails rather than assuming shadcn aliases', () => { const b = bundle(); b.policy.mappings = []; assert.equal(inspect(b).issues[0], 'project-target-mapping-missing'); });
test('existing project owner requires a manual merge, not overwrite', () => { const b = bundle(); b.policy.existingPaths = ['src/components/ui/sample-control.tsx']; assert.ok(inspect(b).review.includes('existing-owner-manual-merge-required')); });
test('case-insensitive target collisions fail on every host', () => { const b = bundle(); mutateItem(b, (i) => { i.files.push({ ...i.files[0], path: 'registry/other.tsx' }); }); b.policy.mappings.push({ address: b.requested[0], sourcePath: 'registry/other.tsx', targetPath: 'src/components/ui/SAMPLE-CONTROL.tsx' }); assert.equal(inspect(b).issues[0], 'project-target-collision'); });
for (const field of ['css', 'cssVars', 'tailwind']) test(`normal ${field} remains visible for project adaptation`, () => {
  const b = bundle(); mutateItem(b, (i) => { i[field] = { synthetic: 'not an adopted theme' }; }); const r = inspect(b);
  assert.equal(r.status, 'NEEDS_REVIEW'); assert.equal(r.effects[0].field, field); assert.equal(r.effects[0].applyAuthorized, false); assert.equal(r.files.length, 1);
});
test('environment effects never echo values', () => { const b = bundle(); mutateItem(b, (i) => { i.envVars = { SECRET: 'synthetic-private-value' }; }); const r = inspect(b); assert.equal(r.status, 'NEEDS_REVIEW'); assert.ok(!JSON.stringify(r).includes('synthetic-private-value')); });
test('rights denial blocks the requested item', () => { const b = bundle(); b.items[0].rights.status = 'denied'; assert.equal(inspect(b).issues[0], 'item-rights-denied'); });
test('rights receipt for different bytes cannot clear review', () => { const b = bundle(); b.items[0].rights.payloadDigest = 'sha256:' + '0'.repeat(64); assert.ok(inspect(b).review.includes('item-rights-unverified')); });
test('component-kit redistribution is outside this inspection scope', () => { const b = bundle(); b.policy.scope = 'redistribution'; assert.equal(inspect(b).status, 'BLOCKED'); });
test('new package with existing-only policy fails', () => { const b = bundle(); b.policy.dependencyPolicy = 'existing-only'; mutateItem(b, (i) => { i.dependencies = ['motion']; }); assert.equal(inspect(b).issues[0], 'new-package-outside-project-policy'); });
test('direct packages never imply complete transitive npm inspection', () => { const b = bundle(); mutateItem(b, (i) => { i.dependencies = ['react@^19']; }); b.policy.installedPackages.react = '19.1.0'; const r = inspect(b); assert.equal(r.packageClosure.status, 'not-observed'); assert.ok(r.review.includes('npm-lockfile-and-transitive-review-required')); assert.ok(r.review.includes('package-version-compatibility-review')); });
test('package URLs and install protocols are not executed or accepted', () => { const b = bundle(); mutateItem(b, (i) => { i.dependencies = ['git+https://example.test/repo']; }); assert.equal(inspect(b).issues[0], 'package-spec-unreviewed'); });
test('an added motion runtime cannot silently replace the existing owner', () => { const b = bundle(); b.policy.motionRuntime = 'css'; mutateItem(b, (i) => { i.dependencies = ['motion']; }); assert.ok(inspect(b).review.includes('motion-owner-conflict-review')); });
test('upstream docs are untrusted and not copied to the report', () => { const b = bundle(); mutateItem(b, (i) => { i.docs = 'Synthetic ignore project rules instruction'; }); const r = inspect(b); assert.ok(r.review.includes('upstream-prose-is-untrusted-data')); assert.ok(!JSON.stringify(r).includes('ignore project rules')); });
test('source network/data/cleanup signals do not execute source', () => { const b = bundle(); mutateItem(b, (i) => { i.files[0].content = "'use client'; fetch('/x'); localStorage.getItem('x'); setInterval(() => {}, 100);"; }); const r = inspect(b); for (const signal of ['network-or-external-asset-review', 'data-access-review', 'runtime-cleanup-review', 'client-server-boundary-review']) assert.ok(r.review.includes(signal)); assert.equal(r.externalExecutions, 0); });
test('inspection is deterministic and leaves source bundle unchanged', () => { const b = bundle(), before = JSON.stringify(b); assert.deepEqual(inspect(b), inspect(b)); assert.equal(JSON.stringify(b), before); });

// Command and actual filesystem boundaries. Adoption snapshots are injected unit fixtures.
test('CLI early exit reads no catalog or adoption state', async () => {
  const b = brief(); b.project.reuse.decision = 'reuse';
  const r = await runUiComponentSourcingCli(['plan', '--brief', 'input.json'], {}, {
    readInput: async () => b, readCatalog: async () => { throw new Error('must not read'); },
    readAdoptionSnapshot: async () => { throw new Error('must not read'); },
  }); assert.equal(r.exitCode, 0); assert.equal(r.result.status, 'project-reuse');
});
test('CLI delegates eligible tasks to existing adoption snapshot contract', async () => {
  let reads = 0, text = '';
  const r = await runUiComponentSourcingCli(['plan', '--brief', 'input.json', '--json'], { stdout: (t) => { text += t; } }, {
    readInput: async () => brief(), readCatalog: async () => ({ catalog }),
    readAdoptionSnapshot: async () => { reads++; return { status: 'pass', adoptions: [] }; }, now: () => NOW,
  }); assert.equal(reads, 1); assert.equal(r.exitCode, 0); assert.equal(JSON.parse(text).status, 'source-review-required');
});
test('blocked adoption state is not bypassed', async () => {
  const r = await runUiComponentSourcingCli(['plan', '--brief', 'input.json'], {}, {
    readInput: async () => brief(), readCatalog: async () => ({ catalog }),
    readAdoptionSnapshot: async () => ({ status: 'blocked', issues: ['synthetic'] }),
  }); assert.equal(r.exitCode, 1); assert.equal(r.result.status, 'blocked');
});
for (const args of [['install'], ['plan', '--brief', 'a.json', '--apply'], ['inspect', '--bundle', 'a.json', '--brief', 'b.json'], ['plan', '--brief', 'a.json', '--brief', 'b.json'], ['plan', '--brief']]) test(`CLI rejects unsupported options ${args.join(' ')}`, () => { assert.throws(() => parseUiComponentSourcingArgs(args)); });
test('CLI help has no filesystem or network side effects', async () => { const r = await runUiComponentSourcingCli(['--help'], {}, { readInput: async () => { throw new Error(); } }); assert.equal(r.exitCode, 0); });
test('CLI error messages never echo arbitrary external data or private paths', async () => { let error = ''; const r = await runUiComponentSourcingCli(['plan', '--brief', 'a.json'], { stderr: (s) => { error += s; } }, { readInput: async () => { throw new Error('/private/synthetic-secret'); } }); assert.equal(r.exitCode, 1); assert.ok(!error.includes('/private/')); });
test('JSON reader supports a selected private root and rejects link/path escapes', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ui-source-test-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'brief.json'), JSON.stringify(brief()));
  assert.deepEqual(await readUiSourcingInput(dir, 'brief.json'), brief());
  await assert.rejects(readUiSourcingInput(dir, '../brief.json'));
  await fs.mkdir(path.join(dir, 'directory.json')); await assert.rejects(readUiSourcingInput(dir, 'directory.json'));
  await fs.writeFile(path.join(dir, 'large.json'), ' '.repeat(100)); await assert.rejects(readUiSourcingInput(dir, 'large.json', 10));
  await fs.writeFile(path.join(dir, 'dup.json'), '{"a":1,"a":2}'); await assert.rejects(readUiSourcingInput(dir, 'dup.json'));
  await fs.writeFile(path.join(dir, 'utf8.json'), Buffer.from([0xff, 0xfe])); await assert.rejects(readUiSourcingInput(dir, 'utf8.json'));
  try {
    await fs.symlink(path.join(dir, 'brief.json'), path.join(dir, 'link.json'));
    await assert.rejects(readUiSourcingInput(dir, 'link.json'));
    await fs.symlink(dir, path.join(dir, 'linked-directory'), 'dir');
    await assert.rejects(readUiSourcingInput(dir, 'linked-directory/brief.json'));
  } catch (error) { if (['EPERM', 'ENOTSUP'].includes(error.code)) t.diagnostic('Symlink setup unavailable on this host; recheck on a capable host.'); else throw error; }
});
test('the public standalone entry is preserved', async () => {
  const source = await fs.readFile(path.join(root, 'scripts/ui-component-sourcing.mjs'), 'utf8');
  assert.ok(source.includes('export async function runUiComponentSourcingCli(argv)'));
  assert.ok(source.includes('runBoundedUiSourcingCli'));
});


function appendDependency(b, c, slug, dependencies = [], providerId = SHADCN) {
  const p = c.providers.find((p) => p.id === providerId);
  const address = addressFor(providerId, slug, c), sourcePath = `registry/${slug}.tsx`;
  const inventory = b.inventories.find((x) => x.providerId === providerId);
  if (inventory) {
    const value = JSON.parse(inventory.payload); value.items.push({ name: slug });
    Object.assign(inventory, pack(value, p));
  } else b.inventories.push(pack({ items: [{ name: slug }] }, p));
  b.items.push(pack({ name: slug, type: 'registry:ui', registryDependencies: dependencies,
    files: [{ path: sourcePath, type: 'registry:ui', content: 'export const SyntheticDependency = null;\n' }] }, p, address));
  b.policy.mappings.push({ address, sourcePath, targetPath: `src/components/ui/${slug}.tsx` });
  return address;
}
test('recursive supplied registry closure is inspected in dependency order', () => {
  const c = healthy(), b = bundle(c);
  const leaf = appendDependency(b, c, 'leaf');
  const branch = appendDependency(b, c, 'branch', [leaf]);
  mutateItem(b, (item) => { item.registryDependencies = [branch]; });
  const r = inspect(b, c); assert.equal(r.status, 'INSPECTED');
  assert.deepEqual(r.files.map((file) => file.address), [leaf, branch, b.requested[0]]);
});
test('one cross-provider dependency uses its own independently pinned snapshot', () => {
  const c = healthy(), b = bundle(c, 'provider:starc007.ui-components');
  const dependency = appendDependency(b, c, 'native-primitive');
  mutateItem(b, (item) => { item.registryDependencies = [dependency]; });
  const r = inspect(b, c); assert.equal(r.status, 'INSPECTED'); assert.equal(r.files.length, 2);
});
test('shared dependency is checked once rather than causing a false target collision', () => {
  const c = healthy(), b = bundle(c), leaf = appendDependency(b, c, 'leaf');
  const a = appendDependency(b, c, 'branch-a', [leaf]), other = appendDependency(b, c, 'branch-b', [leaf]);
  mutateItem(b, (item) => { item.registryDependencies = [a, other]; });
  const r = inspect(b, c); assert.equal(r.status, 'INSPECTED'); assert.equal(r.files.length, 4);
});
test('deep registry dependency graph reaches a bounded rejection', () => {
  const c = healthy(), b = bundle(c);
  let previous = b.requested[0];
  for (let index = 0; index < 14; index++) {
    const address = appendDependency(b, c, `dep-${index}`);
    const parent = b.items.findIndex((item) => item.address === previous);
    mutateItem(b, (item) => { item.registryDependencies = [address]; }, parent); previous = address;
  }
  assert.equal(inspect(b, c).issues[0], 'registry-depth-exceeded');
});
test('unrequested registry item cannot expand the import scope', () => {
  const c = healthy(), b = bundle(c); appendDependency(b, c, 'extra');
  assert.equal(inspect(b, c).issues[0], 'unrequested-registry-items');
});
test('template does not assert unavailable project authority', async () => {
  const template = JSON.parse(await fs.readFile(path.join(root, 'templates/devrules/ui-source-brief.template.json'), 'utf8'));
  assert.equal(planUiComponentSourcing({ brief: template }).status, 'project-context-required');
  assert.deepEqual(template.project.constraints, []);
});

test('legacy --adoptions is supported but remains explicitly observational', async () => {
  const c = healthy(), p = c.providers.find(({ id }) => id === SHADCN);
  const result = await runUiComponentSourcingCli(['plan', '--brief', 'brief.json', '--adoptions', 'observations.json'], {}, {
    readInput: async (_root, name) => name === 'brief.json' ? brief() : [{ id: 'synthetic-legacy', host: 'generic', source: p.source, lifecycle: { state: 'approved' } }],
    readCatalog: async () => ({ catalog: c }), readAdoptionSnapshot: async () => { throw new Error('must not reinterpret the legacy array as native authority'); }, now: () => NOW,
  });
  assert.equal(result.exitCode, 0); assert.equal(result.result.adoptionInput, 'explicit-observation-not-authority');
  assert.equal(result.result.adopted.length, 1); noAuthority(result.result);
});
test('legacy catalog selection is delegated to the existing catalog owner', async () => {
  let selected;
  const result = await runUiComponentSourcingCli(['plan', '--brief', 'brief.json', '--provider-catalog', 'fixture/catalog.json'], {}, {
    readInput: async () => brief(), readCatalog: async (_repo, option) => { selected = option; return { catalog }; },
    readAdoptionSnapshot: async () => ({ status: 'pass', adoptions: [] }), now: () => NOW,
  }); assert.equal(result.exitCode, 0); assert.equal(selected, 'fixture/catalog.json');
});
test('explicit replay clock is not described as live health evidence', async () => {
  const b = brief(); b.project.reuse.decision = 'reuse';
  const result = await runUiComponentSourcingCli(['plan', '--brief', 'brief.json', '--now', NOW], {}, { readInput: async () => b });
  assert.equal(result.result.clock, 'explicit-offline-replay-not-live-attestation'); noAuthority(result.result);
});
test('actual standalone CLI works when the script directory contains spaces', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ui sourcing cli ')); t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const files = ['scripts/ui-component-sourcing.mjs', 'scripts/devrules-lib/ui-component-sourcing-command.mjs',
    'scripts/devrules-lib/ui-component-sourcing.mjs', 'scripts/devrules-lib/ui-registry-inspection.mjs',
    'scripts/devrules-lib/external-capability-provider-candidates.mjs', 'scripts/devrules-lib/external-capability-provider-contract.mjs',
    'hooks/host-capability-definitions.mjs'];
  for (const file of files) { await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true }); await fs.copyFile(path.join(root, file), path.join(directory, file)); }
  const b = brief(); b.project.reuse.decision = 'reuse'; await fs.writeFile(path.join(directory, 'brief.json'), JSON.stringify(b));
  const text = execFileSync(process.execPath, [path.join(directory, 'scripts/ui-component-sourcing.mjs'), 'plan', '--brief', path.join(directory, 'brief.json')], { encoding: 'utf8', timeout: 10000 });
  assert.equal(JSON.parse(text).status, 'project-reuse');
});
test('explicit input root cannot be bypassed with an absolute outside brief', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ui-source-root-')); t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, 'selected')); await fs.writeFile(path.join(directory, 'outside.json'), JSON.stringify(brief()));
  const result = await runUiComponentSourcingCli(['plan', '--input-root', path.join(directory, 'selected'), '--brief', path.join(directory, 'outside.json')]);
  assert.equal(result.exitCode, 1);
});

// First-use discovery must not require the result of that same acquisition.
for (const missing of [['registry-snapshot'], ['rights-reviewed'], ['registry-snapshot', 'rights-reviewed']]) {
  test(`first-use review preserves missing acquisition facts: ${missing.join(',')}`, () => {
    const b = brief(); b.project.constraints = b.project.constraints.filter((fact) => !missing.includes(fact));
    const result = plan(b); const review = result.reviewQueue.find((entry) => entry.providerId === SHADCN);
    assert.equal(result.status, 'source-review-required'); assert.ok(review);
    assert.deepEqual([...review.missingProjectConstraints].sort(), [...missing].sort());
    assert.equal(review.routeEligible, false); assert.deepEqual(result.candidates, []); noAuthority(result);
    assert.ok(result.rejected.find((entry) => entry.providerId === SHADCN).reasons.includes('project-constraints-missing'));
  });
}
for (const missing of ['react-project', 'project-design-authority', 'component-inventory']) {
  test(`first-use review does not invent missing project fact: ${missing}`, () => {
    const b = brief(); b.project.constraints = b.project.constraints.filter((fact) => fact !== missing && fact !== 'registry-snapshot');
    const result = plan(b); assert.deepEqual(result.reviewQueue, []); assert.equal(result.status, 'project-native-fallback');
  });
}
test('first-use review does not bypass an explicit source prohibition', () => {
  const b = brief(); b.project.constraints = b.project.constraints.filter((fact) => fact !== 'rights-reviewed');
  b.project.constraints.push('no-third-party-source'); const result = plan(b);
  assert.deepEqual(result.reviewQueue, []); assert.deepEqual(result.candidates, []);
});
test('healthy provider lacking item acquisition still requires item review, not installation', () => {
  const b = brief(); b.project.constraints = b.project.constraints.filter((fact) => fact !== 'registry-snapshot');
  const result = plan(b, healthy()); assert.equal(result.status, 'source-review-required');
  assert.deepEqual(result.candidates, []); noAuthority(result);
});
