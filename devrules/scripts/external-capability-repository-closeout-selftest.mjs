#!/usr/bin/env node
// Synthetic metadata and isolated files only; no upstream tool or device is exercised.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { planRepositoryIntake, discoverRepositoryIntakes, repositoryIntakeDigest,
  validateRepositoryIntake } from './devrules-lib/external-capability-repository-intake.mjs';
import { persistRepositoryIntake, readRepositoryIntakes } from './devrules-lib/external-capability-repository-store.mjs';
import { buildExternalSidecarRecord, emptyExternalSidecarCatalog,
  emptyExternalSidecarDeviceOverlay, sealExternalSidecarDeviceOverlay } from './devrules-lib/external-capability-sidecar-contract.mjs';
import { runRepositoryIntake, parseRepositoryIntakeArgs } from './external-capability-repository.mjs';

const NOW = '2026-09-05T12:00:00.000Z';
const SOURCE = 'https://github.com/example/review-fixture';
function request(overrides = {}) {
  return { requestedUrl: SOURCE, intent: 'analyze', sourceRole: 'external-source',
    disposition: 'candidate', reason: 'Synthetic fixture; no real Provider has been used.',
    review: { commit: 'a'.repeat(40), license: null, evidenceRefs: ['test:closeout#fixture'],
      capabilities: [{ capability: 'documents.action-list', domains: ['workrules'], platforms: ['node'],
        useCases: ['work.actions'], triggers: ['action list', '行动清单'], excludedUseCases: [],
        requiredProjectConstraints: ['authorized-input'], excludedProjectConstraints: [],
        input: 'Synthetic notes', output: 'Source-linked actions', entrypoint: 'test-fixture.md',
        mode: 'direct-use', steps: ['Use the current owned implementation, not this metadata.'],
        verification: 'Compare every action against its input.', fallback: 'Current document owner.',
        evidenceRefs: ['test:closeout#fixture'] }] }, ...overrides };
}
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'intake-closeout-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo'); const dataRoot = path.join(root, 'private');
  await fs.mkdir(path.join(repo, 'integrations', 'external-capability-sidecars'), { recursive: true });
  await fs.writeFile(path.join(repo, 'always-readme.md'), '# Synthetic root\n');
  const catalog = emptyExternalSidecarCatalog(NOW);
  await fs.writeFile(path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json'), JSON.stringify(catalog));
  return { root, repo, dataRoot, catalog, deviceId: 'device-a' };
}
async function put(f, req) { return persistRepositoryIntake(req, f, { apply: true, now: NOW }); }
function discover(f, extra = []) {
  return runRepositoryIntake(['discover', '--repo', f.repo, '--data-root', f.dataRoot,
    '--device-id', f.deviceId, '--domain', 'workrules', '--task', 'Produce an action list', ...extra]);
}
async function overlay(f, sidecars, deviceId = f.deviceId) {
  const value = sealExternalSidecarDeviceOverlay({ ...emptyExternalSidecarDeviceOverlay(deviceId, f.catalog.digest, NOW),
    deviceLocalSidecars: sidecars });
  const file = path.join(f.dataRoot, 'external-capability-sidecars', `${f.deviceId}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(value));
  return file;
}

test('local pending provenance must not hide the reviewed shared capability', async (t) => {
  const f = await fixture(t);
  await put(f, request());
  await put(f, request({ distribution: 'device-local', disposition: 'pending', review: null }));
  const result = await discover(f);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].distribution, 'universal');
});

test('shared and local reviewed capability sets are composed, not whole-record replaced', async (t) => {
  const f = await fixture(t); await put(f, request());
  const other = request({ distribution: 'device-local' });
  other.review.capabilities[0].capability = 'documents.follow-up';
  await put(f, other);
  const result = await discover(f);
  assert.deepEqual(new Set(result.candidates.map((c) => c.reuse.capability)),
    new Set(['documents.action-list', 'documents.follow-up']));
});

test('narrowing research to shared records does not discard a device-private rejection', async (t) => {
  const f = await fixture(t); await put(f, request());
  await put(f, request({ distribution: 'device-local', disposition: 'rejected', reason: 'Current device source denial.' }));
  const result = await discover(f, ['--distribution', 'universal']);
  assert.equal(result.candidates.length, 0);
});

test('disabled device-local Sidecar intent suppresses shared research recommendations', async (t) => {
  const f = await fixture(t); await put(f, request());
  await overlay(f, [buildExternalSidecarRecord({ id: 'private-tool', distribution: 'device-local',
    source: `git:${SOURCE}.git#${'a'.repeat(40)}`, state: 'disabled', now: NOW })]);
  assert.equal((await discover(f)).candidates.length, 0);
});

test('a device overlay with the wrong device id cannot serve as current-device policy', async (t) => {
  const f = await fixture(t); await put(f, request()); await overlay(f, [], 'device-b');
  await assert.rejects(() => discover(f), /device.*identity|device.*mismatch/i);
});

test('reference-only source never returns an executable reuse mode or instruction', () => {
  const record = planRepositoryIntake(request({ disposition: 'reference-only' }), null, NOW).record;
  const result = discoverRepositoryIntakes([record], { domain: 'workrules', task: 'action list' });
  assert.equal(result.candidates[0].reuse.mode, 'reference-only');
  assert.equal(result.candidates[0].sourceDisposition, 'reference-only');
  assert.doesNotMatch(result.candidates[0].nextStep, /execute through/i);
  assert.equal(record.reviews[0].capabilities[0].mode, 'direct-use', 'historical source assertion is retained, not rewritten');
});

test('ordinary repeated intake cannot promote an existing reference-only decision', () => {
  const record = planRepositoryIntake(request({ disposition: 'reference-only' }), null, NOW).record;
  const result = planRepositoryIntake(request(), record, NOW);
  assert.equal(result.record.disposition, 'reference-only');
});

test('a default repeat of a local-only source does not create universal provenance', async (t) => {
  const f = await fixture(t); await put(f, request({ distribution: 'device-local' }));
  const again = await put(f, request());
  assert.equal(again.record.distribution, 'device-local');
  assert.equal((await readRepositoryIntakes({ ...f, distribution: 'universal' })).length, 0);
});

test('explicit scope promotion requires the owning transition instead of silent copying', async (t) => {
  const f = await fixture(t); await put(f, request({ distribution: 'device-local' }));
  await assert.rejects(() => put(f, request({ distribution: 'universal' })), /scope.*review|distribution.*review/i);
  assert.equal((await readRepositoryIntakes({ ...f, distribution: 'universal' })).length, 0);
});

test('CLI preserves the absence of a scope qualifier during a local-only repeat', async (t) => {
  const f = await fixture(t); await put(f, request({ distribution: 'device-local' }));
  const file = path.join(f.root, 'request.json'); await fs.writeFile(file, JSON.stringify(request()));
  const result = await runRepositoryIntake(['record', '--repo', f.repo, '--data-root', f.dataRoot,
    '--device-id', f.deviceId, '--request', file]);
  assert.equal(result.record.distribution, 'device-local');
  assert.equal((await readRepositoryIntakes({ ...f, distribution: 'universal' })).length, 0);
});

test('persisted pending records cannot carry reviewed capabilities even after resealing', () => {
  const record = planRepositoryIntake(request(), null, NOW).record;
  const { digest: oldDigest, ...body } = { ...record, disposition: 'pending' };
  assert.throws(() => validateRepositoryIntake({ ...body, digest: repositoryIntakeDigest(body) }), /pending/i);
});

test('scope typos, duplicate scope flags and ignored safety-relevant flags are rejected', () => {
  assert.throws(() => parseRepositoryIntakeArgs(['discover', '--distribution', 'universal', '--distribution', 'device-local']), /duplicate/);
  assert.throws(() => parseRepositoryIntakeArgs(['record', '--exclude-source', 'github:example/review-fixture']), /not supported|not valid|not allowed/);
});

test('a preserved intent missing a newly reviewed capability is not complete registration', async (t) => {
  const f = await fixture(t); const file = path.join(f.root, 'request.json');
  await fs.writeFile(file, JSON.stringify(request()));
  const args = ['record', '--repo', f.repo, '--data-root', f.dataRoot, '--device-id', f.deviceId, '--request', file];
  await runRepositoryIntake(args);
  const updated = request();
  updated.review.capabilities.push({ ...updated.review.capabilities[0], capability: 'documents.summary' });
  await fs.writeFile(file, JSON.stringify(updated));
  const result = await runRepositoryIntake(args);
  assert.equal(result.registrationComplete, false);
  assert.ok(result.registrationIssues.includes('capability-review-required'));
});

test('local receipt cannot claim a universal existing intent satisfies local registration', async (t) => {
  const f = await fixture(t); const file = path.join(f.root, 'request.json');
  await fs.writeFile(file, JSON.stringify(request()));
  const args = ['record', '--repo', f.repo, '--data-root', f.dataRoot, '--device-id', f.deviceId, '--request', file];
  await runRepositoryIntake(args);
  await fs.writeFile(file, JSON.stringify(request({ distribution: 'device-local' })));
  const result = await runRepositoryIntake(args);
  assert.equal(result.registrationComplete, false);
  assert.ok(result.registrationIssues.includes('distribution-review-required'));
});

test('source exclusions scale consistently with the supported intake set', () => {
  const record = planRepositoryIntake(request(), null, NOW).record;
  const exclusions = Array.from({ length: 41 }, (_, n) => `github:example/excluded-${n}`);
  const result = discoverRepositoryIntakes([record], { domain: 'workrules', task: 'action list', excludedSourceIds: exclusions });
  assert.equal(result.candidates.length, 1);
});

test('shared research cannot ignore a private same-capability applicability restriction', async (t) => {
  const f = await fixture(t); await put(f, request());
  const local = request({ distribution: 'device-local' });
  local.review.capabilities[0].excludedProjectConstraints = ['sensitive-document'];
  await put(f, local);
  assert.equal((await discover(f, ['--distribution', 'universal', '--project-constraint', 'sensitive-document'])).candidates.length, 0);
});
