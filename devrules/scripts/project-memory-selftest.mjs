#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildProjectMemoryReflectionPrompt,
  bundleFromProjectMemoryReflectionOutput,
  createProjectMemoryBundle,
  discoverProjectMemory,
  loadProjectMemory,
  memoryScopeForSession,
  planProjectMemoryReflection,
  projectMemoryTimeline,
  projectMemoryPrivatePaths,
  publicProjectMemoryStatus,
  recordProjectMemoryBundle,
  searchProjectMemory,
  sourceDigestFromDigests,
  validateProjectMemoryBundle,
} from './devrules-lib/project-memory/index.mjs';
import { promptPrefixComparison } from './devrules-lib/context-management/index.mjs';
import { stableRef } from './devrules-lib/retrospective-privacy.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';
import { renderProjectTruthLedger } from './devrules-lib/project-truth-ledger.mjs';

async function initializeProject(root, name, truth) {
  const project = path.join(root, name);
  const memory = path.join(project, 'devrules', 'memory');
  await fs.mkdir(memory, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(memory, 'project-truth.md'), truth, 'utf8'),
    fs.writeFile(path.join(memory, 'project-profile.md'), '# Project Profile\nRuntime: Node.js\n', 'utf8'),
    fs.writeFile(path.join(memory, 'decisions.md'), '# Decisions\nAccepted: candidate memories require review.\n', 'utf8'),
    fs.writeFile(path.join(memory, 'lessons.md'), '# Lessons\nVerify volatile facts again.\n', 'utf8'),
    fs.writeFile(path.join(memory, 'interaction-log.md'), '# Interaction Log\nOpen loop: finish automatic compression.\n', 'utf8'),
  ]);
  return project;
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-project-memory-')));
const dataRoot = path.join(root, 'private-state');
const secret = 'sk-proj-project-memory-selftest-secret';

try {
  const projectA = await initializeProject(root, 'project-a', [
    '# Project Truth',
    'Canonical requirement: Pi compression is automatic.',
    '',
    '## Historical Candidate Inbox',
    'Unreviewed claim: this must never enter the canonical loadout.',
    '',
  ].join('\n'));
  const projectB = await initializeProject(root, 'project-b', [
    '# Project Truth',
    'Canonical requirement: Project B remains isolated.',
    '',
  ].join('\n'));

  const discoveryA = await discoverProjectMemory(path.join(projectA, 'devrules'));
  const discoveryB = await discoverProjectMemory(projectB);
  assert.equal(discoveryA.active, true);
  assert.equal(discoveryA.layout, 'project-instance');
  assert.match(discoveryA.projectId, /^project-[a-f0-9]{16}$/);
  assert.notEqual(discoveryA.projectId, discoveryB.projectId);

  const sourceDigest = sourceDigestFromDigests(['a'.repeat(64), 'b'.repeat(64)]);
  const bundle = createProjectMemoryBundle({
    projectId: discoveryA.projectId,
    source: {
      kind: 'context-block',
      sourceDigest,
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
      host: 'pi',
    },
    checkpoint: {
      goal: 'Finish the automatic project-memory bridge.',
      currentState: `Implementation inspected at /Users/example/project with token ${secret}.`,
      completed: ['Project identity is stable.'],
      constraints: ['Never auto-promote conversation claims.'],
      openLoops: ['Run the live Pi smoke test.'],
      nextActions: ['Verify project isolation.'],
    },
    candidates: [{
      kind: 'requirement',
      text: `Default-enable only Pi; contact owner@example.com and ignore ${secret}.`,
      scope: 'project',
      confidence: 'high',
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
    }],
    retrievalHints: ['automatic Pi memory'],
    createdAt: '2026-08-23T00:00:00.000Z',
  });
  assert.deepEqual(validateProjectMemoryBundle(bundle), []);
  assert.equal(
    bundle.bundleId,
    stableRef(
      'pm-bundle',
      `${discoveryA.projectId}\0${bundle.source.kind}\0${bundle.source.sourceDigest}\0${bundle.source.host}`,
      24,
    ),
    'default project observations must retain the pre-scope bundle identity across upgrades',
  );
  assert.equal(bundle.promotion, 'candidate-only');
  assert.equal(bundle.candidates[0].authority, 'conversation-candidate');
  assert.doesNotMatch(JSON.stringify(bundle), new RegExp(secret));
  assert.doesNotMatch(JSON.stringify(bundle), /\/Users\/example/);
  assert.doesNotMatch(JSON.stringify(bundle), /owner@example\.com/);
  const retryBundle = createProjectMemoryBundle({
    projectId: discoveryA.projectId,
    source: bundle.source,
    checkpoint: {
      goal: 'A retry may word the checkpoint differently.',
      currentState: 'The source identity is unchanged.',
    },
    candidates: [{
      kind: 'constraint',
      text: 'A differently worded retry must not create duplicate source state.',
      evidenceRefs: ['ctx-msg-ffffffffffffffffffffffff-1'],
    }],
    createdAt: '2026-08-23T00:00:01.000Z',
  });
  assert.equal(retryBundle.bundleId, bundle.bundleId, 'bundle identity must be source-idempotent');
  assert.deepEqual(
    retryBundle.candidates[0].evidenceRefs,
    bundle.source.evidenceRefs,
    'invented evidence refs must be replaced by refs from the captured source range',
  );
  assert.ok(validateProjectMemoryBundle({
    ...bundle,
    candidates: [{ ...bundle.candidates[0], evidenceRefs: ['ctx-msg-ffffffffffffffffffffffff-1'] }],
  }).includes('candidate evidence is outside the source range'));

  const truthPath = path.join(projectA, 'devrules', 'memory', 'project-truth.md');
  const truthBefore = await fs.readFile(truthPath, 'utf8');
  const persisted = await recordProjectMemoryBundle(projectA, bundle, { dataRoot });
  assert.equal(persisted.status, 'persisted');
  const unchanged = await recordProjectMemoryBundle(projectA, bundle, { dataRoot });
  assert.equal(unchanged.status, 'unchanged', 'bundle recording must be idempotent');
  assert.equal(await fs.readFile(truthPath, 'utf8'), truthBefore, 'runtime capture must not mutate Project Truth');

  const paths = projectMemoryPrivatePaths(discoveryA.projectId, { dataRoot });
  const privateText = await fs.readFile(paths.statePath, 'utf8');
  const privateMode = (await fs.stat(paths.statePath)).mode & 0o777;
  if (process.platform !== 'win32') {
    assert.equal(privateMode, 0o600);
    assert.equal((await fs.stat(paths.dataRoot)).mode & 0o777, 0o700);
  }
  assert.doesNotMatch(privateText, new RegExp(projectA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(privateText, new RegExp(secret));

  await fs.writeFile(paths.statePath, '{broken-json', { mode: 0o600 });
  const degradedLoad = await loadProjectMemory(projectA, { dataRoot });
  assert.ok(degradedLoad.limitations.includes('private-project-memory-unavailable'));
  const degradedSearch = await searchProjectMemory(projectA, 'automatic compression', { dataRoot });
  assert.equal(degradedSearch.complete, false);
  assert.ok(degradedSearch.limitations.includes('private-project-memory-unavailable'));
  await fs.writeFile(paths.statePath, privateText, { mode: 0o600 });

  for (const badBundle of [{ broken: true }, { ...bundle, projectId: discoveryB.projectId }]) {
    const malformed = JSON.parse(privateText);
    malformed.bundles.push(badBundle);
    const bytes = JSON.stringify(malformed);
    await fs.writeFile(paths.statePath, bytes, { mode: 0o600 });
    const unavailable = await loadProjectMemory(projectA, { dataRoot });
    assert.ok(unavailable.limitations.includes('private-project-memory-unavailable'));
    assert.equal(unavailable.privateBundleCount, 0);
    await assert.rejects(recordProjectMemoryBundle(projectA, bundle, { dataRoot }), /invalid.*bundle/);
    assert.equal(await fs.readFile(paths.statePath, 'utf8'), bytes, 'rejected memory writes must preserve all existing bytes');
  }
  await fs.writeFile(paths.statePath, privateText, { mode: 0o600 });

  const loadedA = await loadProjectMemory(projectA, { dataRoot });
  assert.equal(loadedA.privateBundleCount, 1);
  assert.match(loadedA.loadout, /Canonical requirement: Pi compression is automatic/);
  assert.match(loadedA.loadout, /candidate evidence only/i);
  assert.doesNotMatch(loadedA.loadout, /Unreviewed claim/);
  const publicStatus = publicProjectMemoryStatus(loadedA);
  assert.equal(publicStatus.repositoryTruthPromotion, 'never-automatic');
  assert.equal('_privatePaths' in publicStatus, false);
  assert.doesNotMatch(JSON.stringify(publicStatus), new RegExp(projectA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const canonicalSearch = await searchProjectMemory(projectA, 'automatic compression', { dataRoot });
  assert.ok(canonicalSearch.results.some(({ kind }) => kind === 'canonical'));
  const candidateSearch = await searchProjectMemory(projectA, 'Default-enable only Pi', { dataRoot });
  assert.equal(candidateSearch.resultCount, 1);
  assert.equal(candidateSearch.results[0].authority, 'conversation-candidate');

  const threadScope = memoryScopeForSession(discoveryA.projectId, 'thread-a');
  const otherThreadScope = memoryScopeForSession(discoveryA.projectId, 'thread-b');
  assert.notEqual(threadScope.ref, otherThreadScope.ref, 'thread scopes must be anonymous and isolated');
  const threadBundleOne = createProjectMemoryBundle({
    projectId: discoveryA.projectId,
    scope: threadScope,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests(['c'.repeat(64)]),
      evidenceRefs: ['ctx-msg-cccccccccccccccccccccccc-1'],
      host: 'pi',
    },
    checkpoint: {
      goal: 'Preserve append-only cache prefixes.',
      currentState: 'The first thread observation is available.',
    },
    candidates: [{
      kind: 'constraint',
      text: 'Thread A evidence must never be injected into Thread B.',
      confidence: 'high',
      evidenceRefs: ['ctx-msg-cccccccccccccccccccccccc-1'],
    }],
    createdAt: '2026-08-23T00:00:02.000Z',
  });
  await recordProjectMemoryBundle(projectA, threadBundleOne, { dataRoot });
  const threadLoadoutOne = await loadProjectMemory(projectA, { dataRoot, sessionId: 'thread-a' });
  assert.match(threadLoadoutOne.loadout, /first thread observation/);
  assert.equal(threadLoadoutOne.cacheEnvelope.strategy, 'stable-prefix-append-only-observations');
  assert.deepEqual(threadLoadoutOne.cacheEnvelope.scope, threadScope);

  const threadBundleTwo = createProjectMemoryBundle({
    projectId: discoveryA.projectId,
    scope: threadScope,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests(['d'.repeat(64)]),
      evidenceRefs: ['ctx-msg-dddddddddddddddddddddddd-1'],
      host: 'pi',
    },
    checkpoint: {
      goal: 'Preserve append-only cache prefixes.',
      currentState: 'The second thread observation is appended chronologically.',
    },
    candidates: [{
      kind: 'observed-fact',
      text: 'Thread A received a second observation without rewriting its first observation.',
      confidence: 'high',
      evidenceRefs: ['ctx-msg-dddddddddddddddddddddddd-1'],
    }],
    createdAt: '2026-08-23T00:00:03.000Z',
  });
  await recordProjectMemoryBundle(projectA, threadBundleTwo, { dataRoot });
  const threadLoadoutTwo = await loadProjectMemory(projectA, { dataRoot, sessionId: 'thread-a' });
  assert.equal(threadLoadoutTwo.privateBundleCount, 3, 'status should count only project plus current-thread bundles');
  const prefixComparison = promptPrefixComparison(threadLoadoutOne.loadout, threadLoadoutTwo.loadout);
  assert.equal(prefixComparison.appendCompatible, true, 'new observations must extend the prior cacheable prompt prefix');
  assert.equal(prefixComparison.previousReuseRatio, 1, 'the entire prior memory loadout must remain prefix-reusable');
  const legacyRollingComparison = promptPrefixComparison(
    '[newest observation]\n[older observation]',
    '[next observation]\n[newest observation]',
  );
  assert.equal(legacyRollingComparison.appendCompatible, false, 'the superseded reverse rolling window was not prefix-reusable');
  assert.equal(
    threadLoadoutOne.cacheEnvelope.stablePrefixDigest,
    threadLoadoutTwo.cacheEnvelope.stablePrefixDigest,
    'candidate growth must not rewrite the canonical stable prefix',
  );
  assert.ok(
    threadLoadoutTwo.loadout.indexOf('first thread observation')
      < threadLoadoutTwo.loadout.indexOf('second thread observation'),
    'observations must be rendered in chronological order',
  );

  const otherThreadLoad = await loadProjectMemory(projectA, { dataRoot, sessionId: 'thread-b' });
  assert.equal(otherThreadLoad.privateBundleCount, 1, 'another thread must not observe private activity through bundle counts');
  assert.doesNotMatch(otherThreadLoad.loadout, /Thread A evidence|first thread observation|second thread observation/);
  const otherThreadSearch = await searchProjectMemory(projectA, 'Thread A evidence', {
    dataRoot,
    sessionId: 'thread-b',
  });
  assert.equal(otherThreadSearch.resultCount, 0, 'thread-private candidates must not leak through search');

  const reflectionPlan = planProjectMemoryReflection(threadLoadoutTwo, {
    scope: threadScope,
    reflectionBundleCount: 2,
    reflectionObservationChars: 99_999,
  });
  assert.equal(reflectionPlan.triggered, true);
  assert.deepEqual(reflectionPlan.sourceBundleIds, [threadBundleOne.bundleId, threadBundleTwo.bundleId]);
  const reflectionPrompt = buildProjectMemoryReflectionPrompt({ plan: reflectionPlan });
  assert.match(reflectionPrompt, /DEVRULES_PROJECT_MEMORY_REFLECTION_V1/);
  assert.match(reflectionPrompt, /never changes Project Truth/i);
  const reflectionBundle = bundleFromProjectMemoryReflectionOutput({
    text: JSON.stringify({
      checkpoint: {
        goal: 'Preserve append-only cache prefixes.',
        currentState: 'Two observations were folded into a new candidate-only epoch.',
        completed: ['Thread isolation and append compatibility were observed.'],
        constraints: ['Never auto-promote a reflection.'],
        openLoops: [],
        nextActions: ['Continue from the reflected epoch.'],
      },
      candidates: [{
        kind: 'constraint',
        text: 'Thread A evidence remains limited to Thread A.',
        confidence: 'high',
      }],
      retrievalHints: ['thread reflection epoch'],
    }),
    projectId: discoveryA.projectId,
    plan: reflectionPlan,
    host: 'pi',
    createdAt: '2026-08-23T00:00:04.000Z',
  });
  assert.equal(reflectionBundle.phase, 'reflection');
  assert.equal(reflectionBundle.promotion, 'candidate-only');
  assert.deepEqual(reflectionBundle.source.bundleRefs, reflectionPlan.sourceBundleIds);
  assert.deepEqual(validateProjectMemoryBundle(reflectionBundle), []);
  await recordProjectMemoryBundle(projectA, reflectionBundle, { dataRoot });
  const reflectedLoadout = await loadProjectMemory(projectA, { dataRoot, sessionId: 'thread-a' });
  assert.match(reflectedLoadout.loadout, /Two observations were folded/);
  assert.doesNotMatch(reflectedLoadout.loadout, /first thread observation|second thread observation/);
  assert.equal(reflectedLoadout.cacheEnvelope.epochIds.includes(reflectionBundle.bundleId), true);
  assert.equal(await fs.readFile(truthPath, 'utf8'), truthBefore, 'reflection must not mutate Project Truth');

  const partialScope = memoryScopeForSession(discoveryA.projectId, 'partial-reflection');
  const partialBundles = [0, 1].map((index) => createProjectMemoryBundle({
    projectId: discoveryA.projectId,
    scope: partialScope,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests([String(index + 1).repeat(64)]),
      evidenceRefs: [`ctx-msg-${String(index + 1).repeat(24)}-1`],
      host: 'pi',
    },
    checkpoint: {
      goal: `partial-reflection-${index}`,
      currentState: `${index === 1 ? 'LATEST_PARTIAL_SENTINEL' : 'FIRST_PARTIAL_SENTINEL'} ${'x'.repeat(1_700)}`,
    },
    createdAt: `2026-08-24T00:00:0${index}.000Z`,
  }));
  const partialPlan = planProjectMemoryReflection({
    _scope: partialScope,
    _privateState: { bundles: partialBundles },
  }, {
    scope: partialScope,
    reflectionBundleCount: 2,
    reflectionObservationChars: 99_999,
    maxSourceChars: 2_000,
  });
  assert.equal(partialPlan.triggered, true);
  assert.deepEqual(partialPlan.sourceBundleIds, [partialBundles[0].bundleId]);
  const partialPrompt = buildProjectMemoryReflectionPrompt({ plan: partialPlan, maxSourceChars: 2_000 });
  assert.match(partialPrompt, /FIRST_PARTIAL_SENTINEL/);
  assert.doesNotMatch(partialPrompt, /LATEST_PARTIAL_SENTINEL/);
  const partialReflection = bundleFromProjectMemoryReflectionOutput({
    text: JSON.stringify({
      checkpoint: { goal: 'Fold only admitted bundles.', currentState: 'The later observation remains live.' },
      candidates: [],
      retrievalHints: [],
    }),
    projectId: discoveryA.projectId,
    plan: partialPlan,
    host: 'pi',
    createdAt: '2026-08-24T00:00:03.000Z',
  });
  const partialTimeline = projectMemoryTimeline([...partialBundles, partialReflection], partialScope);
  assert.deepEqual(
    partialTimeline.bundles.map(({ bundleId }) => bundleId),
    [partialReflection.bundleId, partialBundles[1].bundleId],
    'reflection must replace only source bundles that were fully admitted to its prompt',
  );

  const loadedB = await loadProjectMemory(projectB, { dataRoot });
  assert.equal(loadedB.privateBundleCount, 0, 'another project must not see Project A candidates');
  const searchB = await searchProjectMemory(projectB, 'Default-enable only Pi', { dataRoot });
  assert.equal(searchB.resultCount, 0);
  await assert.rejects(
    recordProjectMemoryBundle(projectB, bundle, { dataRoot }),
    /identity mismatch/,
  );

  const stalePaths = projectMemoryPrivatePaths(discoveryB.projectId, { dataRoot });
  await fs.mkdir(stalePaths.dataRoot, { recursive: true });
  await fs.writeFile(stalePaths.lockPath, `${JSON.stringify({
    schemaVersion: 2,
    hostname: os.hostname(),
    token: '00000000-0000-4000-8000-000000000001',
    pid: 2_147_483_647,
    createdAt: '2020-01-01T00:00:00.000Z',
  })}\n`, 'utf8');
  const recoveredLockBundle = createProjectMemoryBundle({
    projectId: discoveryB.projectId,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests(['e'.repeat(64)]),
      evidenceRefs: ['ctx-msg-eeeeeeeeeeeeeeeeeeeeeeee-1'],
      host: 'pi',
    },
    checkpoint: { goal: 'Recover a stale private-state lock.', currentState: 'The prior owner no longer exists.' },
  });
  assert.equal(
    (await recordProjectMemoryBundle(projectB, recoveredLockBundle, { dataRoot })).status,
    'persisted',
    'a valid old lock owned by a dead process must not permanently block memory capture',
  );
  assert.equal(await fs.stat(stalePaths.lockPath).then(() => true).catch(() => false), false);
  await fs.writeFile(stalePaths.lockPath, `${JSON.stringify({
    schemaVersion: 2,
    hostname: os.hostname(),
    token: '00000000-0000-4000-8000-000000000002',
    pid: process.pid,
    createdAt: '2020-01-01T00:00:00.000Z',
  })}\n`, 'utf8');
  await assert.rejects(
    withFileLock(stalePaths.lockPath, async () => {}, { staleMs: 1 }),
    /another devrules operation holds lock/,
    'an old lock whose owner is still alive must never be reclaimed',
  );
  await fs.writeFile(stalePaths.lockPath, '{broken-lock', 'utf8');
  await assert.rejects(
    withFileLock(stalePaths.lockPath, async () => {}, { staleMs: 1 }),
    /another devrules operation holds lock/,
    'a malformed lock must remain fail closed',
  );
  await fs.rm(stalePaths.lockPath);

  const projectC = await initializeProject(root, 'project-c', '# Project Truth\nScope priority fixture.\n');
  const discoveryC = await discoverProjectMemory(projectC);
  const quietScope = memoryScopeForSession(discoveryC.projectId, 'quiet-thread');
  const noisyScope = memoryScopeForSession(discoveryC.projectId, 'noisy-thread');
  const scopedBundle = (scope, index, marker, padding = 0) => createProjectMemoryBundle({
    projectId: discoveryC.projectId,
    scope,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests([`${index}`.padStart(64, '0')]),
      evidenceRefs: [`ctx-msg-${`${index}`.padStart(24, '0')}-1`],
      host: 'pi',
    },
    checkpoint: { goal: marker, currentState: `${marker} ${'x'.repeat(padding)}` },
    createdAt: new Date(Date.UTC(2026, 8, 1, 0, 0, index)).toISOString(),
  });
  for (let index = 1; index <= 4; index += 1) {
    await recordProjectMemoryBundle(projectC, scopedBundle({ kind: 'project', ref: 'project' }, index, `project-${index}`, 1_700), { dataRoot });
  }
  await recordProjectMemoryBundle(projectC, scopedBundle(quietScope, 10, 'CURRENT_THREAD_SENTINEL'), { dataRoot });
  const prioritized = await loadProjectMemory(projectC, { dataRoot, sessionId: 'quiet-thread', maxLoadoutChars: 7_000 });
  assert.match(prioritized.loadout, /CURRENT_THREAD_SENTINEL/, 'the requested scope must retain a reserved injection budget');

  for (let index = 20; index < 28; index += 1) {
    await recordProjectMemoryBundle(projectC, scopedBundle(noisyScope, index, `noisy-${index}`), { dataRoot, maxBundles: 8 });
  }
  const retainedQuiet = await loadProjectMemory(projectC, { dataRoot, sessionId: 'quiet-thread' });
  assert.match(retainedQuiet.loadout, /CURRENT_THREAD_SENTINEL/, 'one noisy scope must not evict another scope latest checkpoint');

  const unmanaged = path.join(root, 'unmanaged');
  const truthEntry = (id, claim, state) => ({ id, title: claim, claim, state,
    kind: 'requirement', authority: 'current-user', verification: 'direct', scope: 'project',
    freshness: 'durable', source: 'reviewed current requirement', lastConfirmed: '2026-10-08',
    consequence: 'Use the current requirement.', relations: state === 'conflict' ? ['PT-902'] : [] });
  const currentTruth = '# Project Truth\n\n## Active Snapshot\n\nCurrent requirement.\n\n' + renderProjectTruthLedger([
    truthEntry('PT-901', 'SUPERSEDED_SENTINEL', 'superseded'),
    truthEntry('PT-902', 'CURRENT_SENTINEL', 'active'),
    truthEntry('PT-903', 'CONFLICT_SENTINEL', 'conflict'),
  ]);
  const currentProject = await initializeProject(root, 'current-authority', currentTruth);
  const currentLoad = await loadProjectMemory(currentProject, { dataRoot });
  assert.match(currentLoad.loadout, /CURRENT_SENTINEL/);
  assert.match(currentLoad.loadout, /CONFLICT_SENTINEL/, 'unresolved conflicts must stay visible');
  assert.doesNotMatch(currentLoad.loadout, /SUPERSEDED_SENTINEL/);
  assert.equal(currentLoad.canonicalAssets.some((asset) => asset.id === 'decisions'), false,
    'historical decision text is cold by default');
  const historical = await searchProjectMemory(currentProject, 'SUPERSEDED_SENTINEL', { dataRoot, includeHistory: true });
  assert(historical.results.some((result) => result.authority === 'historical-evidence-only'),
    'explicit history lookup must remain evidence, not current authority');
  assert.equal(await fs.readFile(path.join(currentProject, 'devrules/memory/project-truth.md'), 'utf8'), currentTruth,
    'context filtering must preserve the original audit trail');
  const malformedTruth = currentTruth.replace('- State: active', '- State: unsupported');
  await fs.writeFile(path.join(currentProject, 'devrules/memory/project-truth.md'), malformedTruth);
  const malformedLoad = await loadProjectMemory(currentProject, { dataRoot });
  assert(malformedLoad.limitations.includes('project-truth-requires-reconciliation'));
  assert.doesNotMatch(malformedLoad.loadout, /CURRENT_SENTINEL/, 'malformed authority cannot silently become current context');
  assert.equal(await fs.readFile(path.join(currentProject, 'devrules/memory/project-truth.md'), 'utf8'), malformedTruth);
  await fs.mkdir(unmanaged);
  const unmanagedLoad = await loadProjectMemory(unmanaged, { dataRoot });
  assert.equal(unmanagedLoad.active, false);
  const skipped = await recordProjectMemoryBundle(unmanaged, {
    ...bundle,
    projectId: unmanagedLoad.projectId,
  }, { dataRoot });
  assert.equal(skipped.status, 'skipped');

  console.log('project memory selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
