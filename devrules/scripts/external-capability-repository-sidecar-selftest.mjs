#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { emptyExternalSidecarCatalog, buildExternalSidecarRecord, sealExternalSidecarCatalog,
  emptyExternalSidecarDeviceOverlay, buildExternalSidecarRealization, sealExternalSidecarDeviceOverlay,
  loadExternalSidecarDeviceOverlay } from './devrules-lib/external-capability-sidecar-contract.mjs';
import { runExternalSidecarCli } from './devrules-lib/external-capability-sidecar-command.mjs';
import { runRepositoryIntake } from './external-capability-repository.mjs';

const NOW = '2026-09-05T12:00:00.000Z';
const SHA = 'a'.repeat(40);
const source = `git:https://github.com/example/minutes.git#${SHA}`;
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repository-sidecar-test-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  const catalogPath = path.join(repo, 'integrations', 'external-capability-sidecars', 'catalog.json');
  await fs.mkdir(path.dirname(catalogPath), { recursive: true });
  await fs.writeFile(path.join(repo, 'always-readme.md'), '# Synthetic fixture\n');
  const catalog = emptyExternalSidecarCatalog(NOW);
  await fs.writeFile(catalogPath, JSON.stringify(catalog));
  return { root, repo, catalogPath, catalog, dataRoot: path.join(root, 'private') };
}
async function invoke(options, extra = []) {
  let error = '';
  const result = await runExternalSidecarCli(['plan', '--repo', options.repo, '--id', 'test-minutes', '--source', source,
    '--preserve-existing', '--apply', '--json', ...extra], { stderr: (text) => { error += text; } });
  return { ...result, error };
}
function request() {
  return { requestedUrl: 'https://github.com/example/minutes', intent: 'analyze', sourceRole: 'external-source',
    disposition: 'candidate', reason: 'Synthetic source-bound fixture; not upstream behavior evidence.',
    review: { commit: SHA, license: null, evidenceRefs: ['test:repository-sidecar'], capabilities: [{
      capability: 'documents.meeting-actions', domains: ['workrules'], platforms: ['any'],
      useCases: ['work.meeting-actions'], triggers: ['会议 行动'], excludedUseCases: [],
      requiredProjectConstraints: [], excludedProjectConstraints: [], input: 'Authorized notes', output: 'Anchored action list',
      entrypoint: 'docs/actions.md', mode: 'method-absorption', steps: ['Extract actions from explicit statements.'],
      verification: 'Check every item against its source.', fallback: 'Use the existing office workflow.', evidenceRefs: ['test:repository-sidecar'],
    }] } };
}

test('preserve-existing reuses source identity, creation time, approved state and catalogue bytes', async (t) => {
  const f = await fixture(t);
  const prior = buildExternalSidecarRecord({ id: 'previous-id', source, state: 'approved', now: NOW });
  await fs.writeFile(f.catalogPath, JSON.stringify(sealExternalSidecarCatalog({ ...f.catalog, sidecars: [prior] })));
  const before = await fs.readFile(f.catalogPath, 'utf8');
  const result = await invoke(f);
  assert.equal(result.exitCode, 0, result.error);
  assert.equal(result.result.status, 'unchanged');
  assert.deepEqual(result.result.record, prior);
  assert.equal(await fs.readFile(f.catalogPath, 'utf8'), before);
});
test('research cannot revive disabled intent or replace a previous revision', async (t) => {
  const f = await fixture(t);
  for (const state of ['disabled', 'approved']) {
    const prior = buildExternalSidecarRecord({ id: 'previous-id', source, state, now: NOW });
    await fs.writeFile(f.catalogPath, JSON.stringify(sealExternalSidecarCatalog({ ...f.catalog, sidecars: [prior] })));
    const before = await fs.readFile(f.catalogPath, 'utf8');
    const result = await invoke(f, ['--source', source.replace(SHA, 'b'.repeat(40))]);
    assert.equal(result.result.status, state === 'disabled' ? 'retained-exclusion' : 'revision-review-required');
    assert.equal(await fs.readFile(f.catalogPath, 'utf8'), before);
  }
});
test('identity collision and existing writer lock are controlled failures, not lost updates', async (t) => {
  const f = await fixture(t);
  const prior = buildExternalSidecarRecord({ id: 'test-minutes', source: source.replace('minutes', 'other'), now: NOW });
  await fs.writeFile(f.catalogPath, JSON.stringify(sealExternalSidecarCatalog({ ...f.catalog, sidecars: [prior] })));
  assert.equal((await invoke(f)).exitCode, 1);
  await fs.mkdir(`${f.catalogPath}.lock`);
  const locked = await invoke(f); assert.equal(locked.exitCode, 1); assert.match(locked.error, /locked/);
  assert.equal((await fs.stat(`${f.catalogPath}.lock`)).isDirectory(), true);
});
test('complete CLI intake registers a real candidate, remains idempotent and recalls its recipe', async (t) => {
  const f = await fixture(t); const requestPath = path.join(f.root, 'request.json');
  await fs.writeFile(requestPath, JSON.stringify(request()));
  const args = ['record', '--repo', f.repo, '--request', requestPath, '--data-root', f.dataRoot];
  const first = await runRepositoryIntake(args);
  assert.equal(first.registrationComplete, true); assert.equal(first.sidecar.status, 'applied');
  const catalog = JSON.parse(await fs.readFile(f.catalogPath, 'utf8'));
  assert.equal(catalog.sidecars.length, 1); assert.equal(catalog.sidecars[0].state, 'candidate');
  assert.ok(Object.values(catalog.sidecars[0].authority).every((value) => value === false));
  const before = await fs.readFile(f.catalogPath, 'utf8');
  assert.equal((await runRepositoryIntake(args)).sidecar.status, 'unchanged');
  assert.equal(await fs.readFile(f.catalogPath, 'utf8'), before);
  const found = await runRepositoryIntake(['discover', '--repo', f.repo, '--domain', 'workrules', '--task', '会议 行动', '--data-root', f.dataRoot]);
  assert.equal(found.candidates.length, 1); assert.equal(found.candidates[0].reuse.output, 'Anchored action list');
  catalog.sidecars[0].state = 'disabled';
  await fs.writeFile(f.catalogPath, JSON.stringify(sealExternalSidecarCatalog(catalog)));
  assert.equal((await runRepositoryIntake(['discover', '--repo', f.repo, '--domain', 'workrules', '--task', '会议 行动', '--data-root', f.dataRoot])).candidates.length, 0);
});
test('a blocked registration preserves intake for a successful idempotent retry', async (t) => {
  const f = await fixture(t); const requestPath = path.join(f.root, 'request.json');
  await fs.writeFile(requestPath, JSON.stringify(request())); await fs.mkdir(`${f.catalogPath}.lock`);
  const args = ['record', '--repo', f.repo, '--request', requestPath];
  const blocked = await runRepositoryIntake(args);
  assert.equal(blocked.status, 'blocked'); assert.equal(blocked.applied, true); assert.equal(blocked.registrationComplete, false);
  await fs.rmdir(`${f.catalogPath}.lock`);
  const retry = await runRepositoryIntake(args); assert.equal(retry.applied, false); assert.equal(retry.registrationComplete, true);
});
test('device-local intake registers only in private overlay and is found on that device by default', async (t) => {
  const f = await fixture(t); const input = request(); input.distribution = 'device-local';
  const requestPath = path.join(f.root, 'request.json'); await fs.writeFile(requestPath, JSON.stringify(input));
  const result = await runRepositoryIntake(['record', '--repo', f.repo, '--request', requestPath, '--data-root', f.dataRoot, '--device-id', 'device-a']);
  assert.equal(result.sidecar.distribution.mode, 'device-local');
  assert.equal(JSON.parse(await fs.readFile(f.catalogPath, 'utf8')).sidecars.length, 0);
  const found = await runRepositoryIntake(['discover', '--repo', f.repo, '--domain', 'workrules', '--task', '会议 行动', '--data-root', f.dataRoot]);
  assert.equal(found.candidates.length, 1);
  const other = await runRepositoryIntake(['discover', '--repo', f.repo, '--domain', 'workrules', '--task', '会议 行动', '--data-root', path.join(f.root, 'device-b')]);
  assert.equal(other.candidates.length, 0);
});
test('catalogue refresh preserves exact unaffected device realization without rewriting its file', async (t) => {
  const f = await fixture(t);
  const prior = buildExternalSidecarRecord({ id: 'minutes', source, now: NOW });
  const oldCatalog = sealExternalSidecarCatalog({ ...f.catalog, sidecars: [prior] });
  const realization = buildExternalSidecarRealization({ sidecar: prior, installationState: 'installed', checkoutPath: path.join(f.root, 'checkout'), availability: 'available', health: 'healthy', enabled: true, checkedAt: NOW });
  const overlay = sealExternalSidecarDeviceOverlay({ ...emptyExternalSidecarDeviceOverlay('device-a', oldCatalog.digest, NOW), realizations: [realization] });
  const file = path.join(f.root, 'overlay.json'); await fs.writeFile(file, JSON.stringify(overlay));
  const next = sealExternalSidecarCatalog({ ...oldCatalog, sidecars: [prior, buildExternalSidecarRecord({ id: 'other', source: source.replace('minutes', 'other'), now: NOW })] });
  await assert.rejects(() => loadExternalSidecarDeviceOverlay(file, next));
  const refreshed = await loadExternalSidecarDeviceOverlay(file, next, { allowCatalogRefresh: true });
  assert.deepEqual(refreshed.realizations, overlay.realizations); assert.equal(refreshed.sharedCatalogDigest, next.digest);
  assert.equal(await fs.readFile(file, 'utf8'), JSON.stringify(overlay));
  const changed = sealExternalSidecarCatalog({ ...next, sidecars: [buildExternalSidecarRecord({ id: 'minutes', source: source.replace(SHA, 'b'.repeat(40)), now: NOW })] });
  await assert.rejects(() => loadExternalSidecarDeviceOverlay(file, changed, { allowCatalogRefresh: true }), /drifted/);
  await assert.rejects(() => loadExternalSidecarDeviceOverlay(file, f.catalog, { allowCatalogRefresh: true }), /matching/);
  overlay.realizations[0].enabled = false; await fs.writeFile(file, JSON.stringify(overlay));
  await assert.rejects(() => loadExternalSidecarDeviceOverlay(file, next, { allowCatalogRefresh: true }), /invalid device overlay/);
});
test('non-mutating plan cannot claim completed registration and caller source denials suppress recall', async (t) => {
  const f = await fixture(t); const requestPath = path.join(f.root, 'request.json');
  await fs.writeFile(requestPath, JSON.stringify(request()));
  const planned = await runRepositoryIntake(['plan', '--repo', f.repo, '--request', requestPath]);
  assert.equal(planned.registrationComplete, false); assert.equal(planned.sidecar.applied, false);
  await runRepositoryIntake(['record', '--repo', f.repo, '--request', requestPath]);
  const result = await runRepositoryIntake(['discover', '--repo', f.repo, '--domain', 'workrules', '--task', '会议 行动',
    '--data-root', f.dataRoot, '--exclude-source', 'github:example/minutes']);
  assert.equal(result.candidates.length, 0);
});
test('malformed Sidecar state reports durable partial intake instead of losing its receipt', async (t) => {
  const f = await fixture(t); const requestPath = path.join(f.root, 'request.json');
  await fs.writeFile(requestPath, JSON.stringify(request())); await fs.writeFile(f.catalogPath, '{invalid');
  const result = await runRepositoryIntake(['record', '--repo', f.repo, '--request', requestPath]);
  assert.equal(result.status, 'blocked'); assert.equal(result.applied, true); assert.equal(result.registrationComplete, false);
  assert.equal(await fs.readFile(f.catalogPath, 'utf8'), '{invalid');
});
