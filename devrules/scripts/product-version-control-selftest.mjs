#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { runLifecycleOverview } from './devrules-lib/lifecycle-overview.mjs';
import { ROOT, digest, replay, EMPTY_HASH } from './devrules-lib/product-version-control-state.mjs';
import { readVersions, mutateVersions, versionContext, versionTrace, versionDiff, rebuildVersions } from './devrules-lib/product-version-control-repository.mjs';
import { createTestFlightState, promoteTestFlightBuild } from './devrules-lib/apple-testflight-control-state.mjs';
const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'product-version-'));
const inputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'product-version-input-'));
try {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.invalid');
  await fs.writeFile(path.join(repo, 'source.txt'), 'source\n'); git('add', '.'); git('commit', '-qm', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  const put = async (name, value) => {
    const bytes = typeof value === 'string' ? value : JSON.stringify(value);
    await fs.mkdir(path.dirname(path.join(repo, name)), { recursive: true });
    await fs.writeFile(path.join(repo, name), bytes); return { path: name, sha256: digest(bytes) };
  };
  const requirement = await put('docs/requirements.md', '# REQ-1\nObjective and reviewed acceptance.');
  const evidence = await put('docs/acceptance.json', { criterionId: 'AC-1', status: 'passed', sourceCommit: commit });
  const envelope = async data => ({ data, actor: 'fixture-agent', reason: 'Exercise accepted behavior', correlationId: 'fixture-1', expectedHead: (await readVersions(repo)).state.head });
  const apply = async (type, data) => mutateVersions(repo, type, await envelope(data), { apply: true });
  await mutateVersions(repo, 'init', await envelope({ initiativeId: 'app-1' }));
  await assert.rejects(fs.access(path.join(repo, ROOT)));
  await apply('init', { initiativeId: 'app-1' });
  await assert.rejects(apply('init', { initiativeId: 'again' }));
  await apply('train.plan', { id: 'launch', marketingVersion: '1.0.0', kind: 'regular' });
  await apply('train.activate', { id: 'launch' });
  const version = n => ({ id: `0.${n}.0`, trainId: 'launch', phaseId: `phase-${n}`, objective: 'Verify internal scope to build lineage', scope: { included: ['REQ-1'], excluded: ['REQ-2'], deferred: ['REQ-3'] }, criteria: ['AC-1'], sourceRange: { from: commit, to: commit }, authorityRefs: [requirement] });
  await apply('version.plan', version(1)); await apply('version.plan', version(2));
  await apply('version.activate', { id: '0.1.0' });
  await assert.rejects(apply('version.activate', { id: '0.2.0' }), /single-active-version/);
  await assert.rejects(apply('version.accept', { id: '0.1.0', evidence: [] }), /acceptance/);
  await apply('version.accept', { id: '0.1.0', evidence: [{ criterionId: 'AC-1', authorityRef: evidence }] });
  await assert.rejects(apply('version.plan', version(1)), /version-declaration/);
  await apply('version.activate', { id: '0.2.0' });
  await apply('version.accept', { id: '0.2.0', evidence: [{ criterionId: 'AC-1', authorityRef: evidence }] });
  await apply('version.close', { id: '0.1.0' });
  const tf = createTestFlightState({ app: { name: 'Fixture', platform: 'iOS', bundleId: 'com.example.fixture', internalGroup: 'Internal' }, baseline: { marketingVersion: '1.0.0', buildNumber: 1, sourceCommit: commit, comparisonCommit: commit, distributionStatus: 'internal-testing', qaStatus: 'passed', appleBuildId: 'apple-1', ipaSha256: '1'.repeat(64) } });
  const candidate = promoteTestFlightBuild(tf, { buildNumber: 1, releaseVersion: '1.0.0', releaseNotes: ['Fixture'], selectionAuthority: { confirmedBy: 'user', confirmedAt: '2026-09-05T01:00:00.000Z', evidenceRef: 'docs/requirements.md' } }, []);
  const tfRef = await put('docs/testflight/state.json', tf);
  const link = { id: 'build-1', kind: 'build', trainId: 'launch', versionIds: ['0.1.0', '0.2.0'], authorityRef: tfRef, buildNumber: 1, marketingVersion: '1.0.0' };
  await apply('link', link);
  await apply('link', { ...link, id: 'candidate-1', kind: 'candidate', candidateId: candidate.candidateId });
  await apply('train.candidate', { id: 'launch', linkId: 'candidate-1' });
  await assert.rejects(apply('link', { ...link, id: 'candidate-wrong', kind: 'candidate', candidateId: 'wrong' }), /candidate-identity/);
  const badLaunch = await put('docs/launch.json', { schemaVersion: 1, recordType: 'apple-app-store-launch', release: { candidateId: candidate.candidateId, marketingVersion: '1.0.0', buildNumber: '1' }, liveStorefront: { status: 'live' } });
  await assert.rejects(apply('link', { ...link, id: 'release-lie', kind: 'release', candidateId: candidate.candidateId, authorityRef: badLaunch }));
  const state = (await readVersions(repo)).state;
  assert.equal(versionTrace(state, '1').versions.length, 2);
  assert.equal(versionTrace(state, 'REQ-1').links.length, 2);
  assert.equal(versionDiff(state, '0.1.0', '0.2.0').source.changed, false);
  const before = (await readVersions(repo)).bytes;
  const stale = await envelope({ id: 'later', marketingVersion: '2.0.0', kind: 'regular' });
  await apply('train.plan', { id: 'parallel', marketingVersion: '2.0.0', kind: 'regular' });
  await assert.rejects(mutateVersions(repo, 'train.plan', stale, { apply: true }), /stale-head/);
  assert((await readVersions(repo)).bytes.startsWith(before));
  const cleanContext = await versionContext(repo, (await readVersions(repo)).state);
  assert.equal(cleanContext.readiness, 'references-current');
  assert.equal(cleanContext.linkReadiness.find(item => item.id === 'build-1').facts.appleBuildId, 'apple-1');
  assert.equal(cleanContext.linkReadiness.find(item => item.id === 'build-1').facts.ipaSha256, '1'.repeat(64));
  assert.equal(cleanContext.linkReadiness.find(item => item.id === 'candidate-1').facts.candidateAudit, 'ready');
  const traceCli = () => spawnSync(process.execPath, [path.resolve('scripts/devrules.mjs'), 'product', 'version', 'trace', '--repo', repo, '--query', 'REQ-1', '--json'], { encoding: 'utf8' });
  const traced = traceCli();
  assert.equal(traced.status, 0);
  assert.equal(JSON.parse(traced.stdout).evidence.find(item => item.id === 'build-1').facts.qaStatus, 'passed');
  const overview = await runLifecycleOverview({ repo, dependencies: {
    readTruth: async () => ({ status: 'missing', entries: [], snapshot: null }),
    readThread: async () => ({ available: true, registry: { initiatives: [] } }),
    readHandoff: async () => ({ available: true, registry: { handoffs: [] } }),
  } });
  assert.equal(overview.currentBrief.productVersions.initiativeId, 'app-1');
  assert.equal(overview.currentBrief.productVersions.versions.length, 2);
  assert.equal(overview.dataQuality.sources.find(s => s.id === 'product-versions').status, 'available');
  await rebuildVersions(repo, true);
  const generated = await fs.readFile(path.join(repo, ROOT, 'generated/view.json'), 'utf8');
  await rebuildVersions(repo, true);
  assert.equal(await fs.readFile(path.join(repo, ROOT, 'generated/view.json'), 'utf8'), generated);
  const afterView = await versionContext(repo, (await readVersions(repo)).state);
  assert.deepEqual(cleanContext.git, afterView.git);
  // Exact authority changed: old candidate cannot continue, even if identity is unchanged.
  tf.builds[0].qa.status = 'failed'; await put(tfRef.path, tf);
  assert.equal((await versionContext(repo, state)).readiness, 'blocked-stale-or-unavailable');
  const staleTrace = traceCli();
  assert.equal(staleTrace.status, 1);
  assert(JSON.parse(staleTrace.stdout).evidence.every(item => item.status === 'unavailable-or-stale' && !item.facts));
  await assert.rejects(apply('train.candidate', { id: 'launch', linkId: 'candidate-1' }), /authority-not-current/);
  const changedRef = await put(tfRef.path, tf);
  await assert.rejects(apply('link', { ...link, id: 'candidate-stale-qa', kind: 'candidate', candidateId: candidate.candidateId, authorityRef: changedRef }), /candidate-authority/);
  // Invalid boundaries never append an event.
  const saved = (await readVersions(repo)).bytes;
  await assert.rejects(apply('link', { ...link, id: 'escape', authorityRef: { path: '../outside', sha256: '0'.repeat(64) } }));
  await fs.symlink(inputDir, path.join(repo, 'external'));
  await assert.rejects(apply('link', { ...link, id: 'symlink', authorityRef: { path: 'external/private.json', sha256: '0'.repeat(64) } }));
  await assert.rejects(apply('train.plan', { id: 'secret', marketingVersion: '2.0.0', kind: 'regular', apiKey: 'secret' }), /sensitive/);
  assert.equal((await readVersions(repo)).bytes, saved);
  assert.throws(() => replay(saved.replace('app-1', 'app-2')), /event-integrity/);
  const unsafe = path.join(inputDir, 'unsafe.json'); await fs.writeFile(unsafe, '{"token":"PRIVATE-MARKER"}');
  const cli = spawnSync(process.execPath, [path.resolve('scripts/devrules.mjs'), 'product', 'version', 'init', '--repo', repo, '--input', unsafe, '--apply', '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 1); assert(!cli.stdout.includes('PRIVATE-MARKER')); assert(!cli.stderr.includes('PRIVATE-MARKER'));
  assert.equal((await readVersions(repo)).bytes, saved);
  const route = spawnSync(process.execPath, [path.resolve('scripts/devrules.mjs'), 'workflow', 'evaluate', '--repo', path.resolve('.'), '--prompt', '请规划产品内部版本和发布批次，追溯需求到 TestFlight build', '--host', 'generic', '--json'], { encoding: 'utf8' });
  assert.equal(route.status, 0); assert(JSON.parse(route.stdout).routing.selectedRoutes.includes('product-version-control'));
  console.log('PASS product-version: offline opt-in, lifecycle, many-to-many lineage, actual candidate audit, live denial, stale fence, immutable history, deterministic views, safe boundaries');
} finally { await fs.rm(repo, { recursive: true, force: true }); await fs.rm(inputDir, { recursive: true, force: true }); }
