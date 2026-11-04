#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { parseRepositorySource, repositoryIntakeFilename, planRepositoryIntake,
  discoverRepositoryIntakes, validateRepositoryIntake } from './devrules-lib/external-capability-repository-intake.mjs';
import { persistRepositoryIntake, readRepositoryIntakes } from './devrules-lib/external-capability-repository-store.mjs';
import { parseRepositoryIntakeArgs } from './external-capability-repository.mjs';

const NOW = '2026-09-05T12:00:00.000Z';
const LATER = '2026-09-05T13:00:00.000Z';
const card = () => ({ capability: 'documents.meeting-actions', domains: ['workrules', 'autogrowth'], platforms: ['any'],
  useCases: ['work.meeting-action-items'], triggers: ['会议 行动', 'meeting action items'],
  excludedUseCases: ['work.legal-opinion'], requiredProjectConstraints: ['authorized-input'], excludedProjectConstraints: ['raw-secrets'],
  input: 'User-provided meeting notes', output: 'Source-linked action list', entrypoint: 'docs/actions.md',
  mode: 'method-absorption', steps: ['Read the scoped method.', 'Extract actions with source anchors; mark missing owners explicitly.'],
  verification: 'Every action maps to an input statement; no invented deadlines.', fallback: 'Use the existing document workflow.',
  evidenceRefs: ['test:repository-intake#method-fixture'] });
const pending = (overrides = {}) => ({ requestedUrl: 'https://github.com/example/minutes', intent: 'analyze', sourceRole: 'external-source',
  reason: 'Repository URL received; source acquisition still pending.', ...overrides });
const reviewed = (overrides = {}) => pending({ disposition: 'candidate', reason: 'Reviewed synthetic method fixture, not an installed tool.',
  review: { commit: 'a'.repeat(40), license: null, evidenceRefs: ['test:repository-intake#review-fixture'], capabilities: [card()] }, ...overrides });
const record = (input = reviewed()) => planRepositoryIntake(input, null, NOW).record;
const query = (overrides = {}) => ({ domain: 'workrules', task: '整理会议纪要并提取行动清单', ...overrides });
const cli = fileURLToPath(new URL('./external-capability-repository.mjs', import.meta.url));
async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'repository-intake-test-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  await fs.writeFile(path.join(repo, 'always-readme.md'), '# Synthetic devrules test root\n');
  return { root, repo, dataRoot: path.join(root, 'private') };
}

test('repository identity normalizes case, .git and trailing slash without losing requested scope', () => {
  const urls = ['https://github.com/Example/Minutes.git/', 'https://github.com/example/minutes',
    'https://github.com/Example/Minutes/tree/feature/with/slashes/docs?plain=1#L8',
    'https://github.com/example/minutes/pull/7', 'https://github.com/example/minutes/issues/8'];
  const sources = urls.map(parseRepositorySource);
  assert.ok(sources.every((source) => source.sourceId === 'github:example/minutes'));
  assert.deepEqual(sources.map((source) => source.requestedUrl), urls);
  assert.equal(new Set(sources.map((source) => repositoryIntakeFilename(source.sourceId))).size, 1);
});
test('rejects credential URLs, signed queries, non-GitHub, organization and encoded traversal', () => {
  for (const url of ['https://user:pass@github.com/example/minutes', 'https://github.com/example/minutes?token=private',
    'http://github.com/example/minutes', 'https://github.com.evil.test/example/minutes', 'https://github.com/example',
    'https://github.com/example/minutes/../another', 'https://github.com/example/minutes/%2e%2e/another',
    'https://github.com/example%2fother/minutes', 'https://github.com/example/minutes/wiki/page']) assert.throws(() => parseRepositorySource(url));
});
test('analysis, comparison and absorption default to universal pending intake without sidecar wording', () => {
  for (const intent of ['analyze', 'compare', 'absorb', 'reference']) {
    const result = planRepositoryIntake(pending({ intent }), null, NOW);
    assert.equal(result.status, 'recorded');
    assert.equal(result.record.distribution, 'universal');
    assert.deepEqual(result.record.reviews, []);
    assert.equal(result.authority.executionAuthorized, false);
  }
});
test('explicit no-persist, target repositories and simple inspections are excluded', () => {
  for (const overrides of [{ persist: false }, { sourceRole: 'task-target' }, { intent: 'inspect' }]) {
    assert.equal(planRepositoryIntake(pending(overrides), null, NOW).record, null);
  }
  assert.throws(() => planRepositoryIntake(pending({ persist: 'false' }), null, NOW));
});
test('unverified sources cannot claim reviewed capability, revision or executable recipe portability', () => {
  assert.throws(() => record(pending({ disposition: 'candidate' })), /unread/);
  assert.throws(() => record(reviewed({ review: { ...reviewed().review, commit: 'main' } })), /immutable/);
  assert.throws(() => record(reviewed({ disposition: 'pending' })), /pending/);
  const request = reviewed(); request.review.capabilities[0].mode = 'direct-use';
  assert.throws(() => record(request), /explicit platforms/);
});
test('missing capability ids, unknown fields and private data reject at the input boundary', () => {
  const request = reviewed(); delete request.review.capabilities[0].capability;
  assert.throws(() => record(request), /capability/);
  assert.throws(() => record(reviewed({ installAuthorized: true })), /shape/);
  assert.throws(() => record(pending({ reason: `token ghp_${'a'.repeat(30)}` })), /credentials/);
  assert.throws(() => record(pending({ reason: 'checkout /home/alice/private-tool' })), /private device/);
});
test('identical repeated intake is byte-stable and preserves creation/update timestamps', () => {
  const first = record();
  const again = planRepositoryIntake(reviewed(), first, LATER);
  assert.equal(again.changed, false);
  assert.deepEqual(again.record, first);
});
test('rejected and disabled decisions survive a positive re-analysis and new source URL', () => {
  for (const disposition of ['rejected', 'disabled']) {
    const previous = record(reviewed({ disposition, reason: 'User exclusion remains effective.' }));
    const result = planRepositoryIntake(reviewed({ requestedUrl: 'https://github.com/example/minutes/blob/main/README.md' }), previous, LATER);
    assert.equal(result.record.disposition, disposition);
    assert.equal(result.record.reason, previous.reason);
    assert.deepEqual(result.record.reviews, previous.reviews);
    assert.equal(discoverRepositoryIntakes([result.record], query()).candidates.length, 0);
  }
});
test('inaccessible repeat does not erase an earlier review', () => {
  const previous = record();
  const result = planRepositoryIntake(pending(), previous, LATER);
  assert.equal(result.changed, false);
  assert.deepEqual(result.record, previous);
});
test('new revisions retain prior evidence but discovery binds the latest researched revision', () => {
  const previous = record(); const input = reviewed(); input.review.commit = 'b'.repeat(40);
  const next = planRepositoryIntake(input, previous, LATER).record;
  assert.equal(next.reviews.length, 2);
  assert.equal(next.reviews[0].commit, 'a'.repeat(40));
  const found = discoverRepositoryIntakes([next], query());
  assert.equal(found.candidates[0].reviewedCommit, 'b'.repeat(40));
  assert.equal(found.candidates[0].status, 'research-only');
});
test('different repository or distribution cannot overwrite an existing record', () => {
  assert.throws(() => planRepositoryIntake(reviewed({ requestedUrl: 'https://github.com/example/other' }), record(), LATER), /conflict/);
  assert.throws(() => planRepositoryIntake(reviewed({ distribution: 'device-local' }), record(), LATER), /conflict/);
});
test('new unrelated intake does not change another intake fingerprint', () => {
  const original = record(); const digest = original.digest;
  record(reviewed({ requestedUrl: 'https://github.com/example/other' }));
  assert.equal(original.digest, digest);
});
test('Chinese and English tasks recall the method without any provider or repository name', () => {
  for (const task of ['整理会议纪要并提取行动清单', 'Prepare meeting action items']) {
    const result = discoverRepositoryIntakes([record()], query({ task }));
    assert.equal(result.candidates.length, 1);
    assert.equal(result.candidates[0].reuse.output, 'Source-linked action list');
    assert.deepEqual(result.candidates[0].missingPrerequisites, ['authorized-input']);
    assert.equal(result.candidates[0].authority.executionAuthorized, false);
  }
});
test('structured task facets work when the task wording has no lexical overlap', () => {
  const result = discoverRepositoryIntakes([record()], query({ task: 'organise commitments', capability: 'documents.meeting-actions' }));
  assert.equal(result.candidates[0].match, 'task-facets');
});
test('domain, platform, exclusions and inherited source denials prevent irrelevant recall', () => {
  const input = reviewed(); input.review.capabilities[0].platforms = ['node'];
  for (const overrides of [{ domain: 'traderules' }, { platform: 'native-swiftui' }, { useCase: 'work.legal-opinion' },
    { projectConstraints: ['raw-secrets'] }, { excludedSourceIds: ['github:example/minutes'] }, { task: 'repair a SQL index' }]) {
    assert.equal(discoverRepositoryIntakes([record(input)], query(overrides)).candidates.length, 0);
  }
});
test('bounded discovery and invalid query containers do not degrade into broad recommendations', () => {
  const values = ['one', 'two'].map((name) => record(reviewed({ requestedUrl: `https://github.com/example/${name}` })));
  const result = discoverRepositoryIntakes(values, query({ limit: 1 }));
  assert.equal(result.candidates.length, 1); assert.equal(result.truncated, true);
  for (const overrides of [{ limit: 0 }, { domain: 'unknown' }, { platform: 4 }, { projectConstraints: {} }]) {
    assert.throws(() => discoverRepositoryIntakes(values, query(overrides)));
  }
});
test('persisted digest tampering is detected', () => {
  const invalid = record(); invalid.reason = 'edited without reseal';
  assert.throws(() => validateRepositoryIntake(invalid), /digest/);
});
test('plan does not create directories; record persists, reads back and is idempotent', async (t) => {
  const options = await fixture(t);
  const before = await fs.readdir(options.repo);
  const plan = await persistRepositoryIntake(reviewed(), options, { now: NOW });
  assert.equal(plan.applied, false); assert.deepEqual(await fs.readdir(options.repo), before);
  const written = await persistRepositoryIntake(reviewed(), options, { apply: true, now: NOW });
  assert.equal(written.applied, true);
  const bytes = await fs.readFile(written.target, 'utf8');
  const again = await persistRepositoryIntake(reviewed(), options, { apply: true, now: LATER });
  assert.equal(again.applied, false); assert.equal(await fs.readFile(written.target, 'utf8'), bytes);
  assert.equal((await readRepositoryIntakes(options))[0].digest, written.record.digest);
});
test('opt-out record makes no persistence changes', async (t) => {
  const options = await fixture(t); const before = await fs.readdir(options.repo);
  const result = await persistRepositoryIntake(pending({ persist: false }), options, { apply: true, now: NOW });
  assert.equal(result.applied, false); assert.deepEqual(await fs.readdir(options.repo), before);
});
test('device-local receipts stay outside Git and cannot silently become universal', async (t) => {
  const options = await fixture(t);
  const local = await persistRepositoryIntake(reviewed({ distribution: 'device-local' }), options, { apply: true, now: NOW });
  assert.ok(local.target.startsWith(options.dataRoot));
  assert.deepEqual(await readRepositoryIntakes(options), []);
  assert.equal((await readRepositoryIntakes({ ...options, distribution: 'device-local' })).length, 1);
  await assert.rejects(() => persistRepositoryIntake(reviewed({ distribution: 'device-local' }), { ...options, dataRoot: options.repo }, { apply: true, now: NOW }), /outside/);
});
test('locked writes are visible and cannot overwrite another writer', async (t) => {
  const options = await fixture(t); const first = await persistRepositoryIntake(reviewed(), options, { apply: true, now: NOW });
  await fs.mkdir(`${first.target}.lock`);
  await assert.rejects(() => persistRepositoryIntake(reviewed(), options, { apply: true, now: LATER }), /locked/);
  assert.equal((await readRepositoryIntakes(options))[0].digest, first.record.digest);
});
test('symlinked storage components and files fail without touching the target', async (t) => {
  const options = await fixture(t); const outside = path.join(options.root, 'outside'); await fs.mkdir(outside);
  await fs.symlink(outside, path.join(options.repo, 'integrations'), 'dir');
  await assert.rejects(() => persistRepositoryIntake(reviewed(), options, { apply: true, now: NOW }), /symlinks/);
  assert.deepEqual(await fs.readdir(outside), []);
});
test('malformed existing record is preserved instead of repaired by overwriting', async (t) => {
  const options = await fixture(t); const first = await persistRepositoryIntake(reviewed(), options, { apply: true, now: NOW });
  await fs.writeFile(first.target, '{broken');
  await assert.rejects(() => persistRepositoryIntake(reviewed(), options, { apply: true, now: LATER }));
  assert.equal(await fs.readFile(first.target, 'utf8'), '{broken');
});
test('CLI creates a real receipt file and later recalls its complete recipe', async (t) => {
  const options = await fixture(t); const input = path.join(options.root, 'request.json');
  await fs.writeFile(input, JSON.stringify(reviewed()));
  const invoke = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const registered = invoke(['record', '--repo', options.repo, '--request', input, '--data-root', options.dataRoot]);
  assert.equal(registered.status, 0, registered.stderr);
  assert.equal(JSON.parse(registered.stdout).applied, true);
  const found = invoke(['discover', '--repo', options.repo, '--domain', 'workrules', '--task', '会议 行动', '--data-root', options.dataRoot]);
  assert.equal(found.status, 0, found.stderr);
  assert.equal(JSON.parse(found.stdout).candidates[0].reuse.verification, card().verification);
  const invalid = invoke(['record', '--repo', options.repo, '--request', input, '--execute']);
  assert.notEqual(invalid.status, 0); assert.match(invalid.stderr, /unknown option/);
});
test('CLI device-local request is honored without requiring a redundant scope flag', async (t) => {
  const options = await fixture(t); const input = path.join(options.root, 'local-request.json');
  await fs.writeFile(input, JSON.stringify(reviewed({ distribution: 'device-local' })));
  const result = spawnSync(process.execPath, [cli, 'record', '--repo', options.repo, '--request', input, '--data-root', options.dataRoot], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).record.distribution, 'device-local');
  assert.throws(() => parseRepositoryIntakeArgs(['record', '--request']), /requires a value/);
});
test('set-order changes are idempotent and same-revision research retains other capabilities', () => {
  const initial = reviewed(); const first = record(initial);
  const reordered = reviewed(); reordered.review.capabilities[0].domains.reverse();
  assert.equal(planRepositoryIntake(reordered, first, LATER).changed, false);
  const more = reviewed(); more.review.capabilities[0].capability = 'documents.summary';
  const next = planRepositoryIntake(more, first, LATER).record;
  assert.equal(next.reviews.at(-1).capabilities.length, 2);
  assert.equal(discoverRepositoryIntakes([next], query({ capability: 'documents.meeting-actions' })).candidates.length, 1);
  assert.throws(() => record(pending({ review: false })), /shape/);
});
test('historical Provider receipts are source-bound and discoverable without health promotion', async () => {
  const repo = fileURLToPath(new URL('../', import.meta.url));
  const records = await readRepositoryIntakes({ repo });
  const vgpu = records.find((item) => item.sourceId === 'github:vercel-labs/vgpu');
  assert.ok(vgpu); assert.ok(vgpu.providerRefs.includes('provider:vercel-labs.vgpu'));
  assert.ok(vgpu.reviews.some((review) => review.commit === '7bc3a5301c4df5e893446c26c61b9fea5e92b235'));
  const found = discoverRepositoryIntakes(records, { domain: 'devrules', platform: 'browser', task: '实现网页 GPU 动效' });
  assert.ok(found.candidates.some((item) => item.sourceId === vgpu.sourceId));
  assert.ok(found.candidates.every((item) => item.authority.executionAuthorized === false));
  assert.equal(discoverRepositoryIntakes([vgpu], { domain: 'devrules', platform: 'browser',
    capability: 'frontend.visual.webgpu-effect', useCase: 'ui.general-design' }).candidates.length, 0);
  assert.equal(discoverRepositoryIntakes([vgpu], { domain: 'devrules', platform: 'browser',
    capability: 'frontend.visual.webgpu-effect', projectConstraints: ['runtime.native-swiftui-only'] }).candidates.length, 0);
});
