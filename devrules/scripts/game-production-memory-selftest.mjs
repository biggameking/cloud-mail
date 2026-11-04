#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  GAME_PRODUCTION_MEMORY_PROFILE,
  bridgeGameProductionMemory,
  createGameProductionMemoryBundle,
  createProjectMemoryBundle,
  loadProjectMemory,
  planProjectMemoryReflection,
  recordProjectMemoryBundle,
  searchProjectMemory,
  sourceDigestFromDigests,
  validateProjectMemoryBundle,
} from './devrules-lib/project-memory/index.mjs';
import { runProjectMemoryBridgeCommand } from './devrules-lib/project-memory-command.mjs';
import { sha256 } from './devrules-lib/retrospective-privacy.mjs';

const NOW = Date.parse('2026-08-24T12:00:00Z');
const BASELINE_DIGEST = `sha256:${'1'.repeat(64)}`;
const ARTIFACT_DIGEST = '2'.repeat(64);

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function initializeProject(root) {
  const memoryRoot = path.join(root, 'devrules', 'memory');
  const files = {
    'project-truth.md': '# Project Truth\nThe game plan is the only product and progress authority.\n',
    'project-profile.md': '# Project Profile\nGame runtime fixture.\n',
    'decisions.md': '# Decisions\nMemory promotion requires review.\n',
    'lessons.md': '# Lessons\nOnly evidence-backed lessons are durable.\n',
    'interaction-log.md': '# Interaction Log\nNo unresolved item.\n',
  };
  await fs.mkdir(memoryRoot, { recursive: true });
  await Promise.all(Object.entries(files).map(([name, content]) => fs.writeFile(path.join(memoryRoot, name), content, 'utf8')));
  const runtimeRoot = path.join(root, 'docs', 'production-runtime');
  await writeJson(path.join(runtimeRoot, 'runtime-config.json'), {
    project: { id: 'fixture-game' },
    authority: { plan_skill: 'plan-game-production', runner_skill: 'run-game-production' },
    policies: { no_project_acceptance: true, no_skill_mutation: true, no_git_or_release_authority: true },
  });
  await writeJson(path.join(runtimeRoot, 'run-state.json'), {
    authority: 'operational_projection_only',
    project_id: 'fixture-game',
    plan_handoff_id: 'HANDOFF-FIXTURE-001',
    plan_baseline_hash: BASELINE_DIGEST,
    build: { git_sha: 'abc123', artifact_id: 'BUILD-001', engine_version: 'fixture-1', dirty: false },
  });
  await writeJson(path.join(runtimeRoot, 'plan-handoff.json'), {
    handoff_id: 'HANDOFF-FIXTURE-001',
    project: { id: 'fixture-game' },
    plan_baseline: { digest: BASELINE_DIGEST },
    gate_owner: 'plan-game-production',
  });
  await writeJson(path.join(runtimeRoot, 'evidence-manifest.json'), {
    authority: 'candidate_evidence_only',
    project_id: 'fixture-game',
    evidence: [{
      evidence_id: 'EVD-FIXTURE-001',
      valid: true,
      invalid_reason: '',
      artifact_sha256: ARTIFACT_DIGEST,
      metrics: { last_verified_at: '2026-08-24T09:00:00Z', last_verified_by: 'evidence-reviewer' },
    }],
  });
}

function observation(id, overrides = {}) {
  return {
    schema_version: '1.0.0',
    observation_id: id,
    project_id: 'fixture-game',
    problem: 'A candidate queue result can be mistaken for accepted game progress.',
    context: 'A verified representative gameplay package reached CANDIDATE_READY.',
    root_cause: 'Operational completion and plan-owned acceptance are distinct states.',
    pattern: 'Return the candidate evidence to the plan owner before claiming progress.',
    counterexample: 'A plan-owned gate may accept matching evidence after independent review.',
    evidence_ids: ['EVD-FIXTURE-001'],
    regression_guard: 'The bridge never edits plan, runtime, or tracked project-memory truth.',
    memory_profile: GAME_PRODUCTION_MEMORY_PROFILE,
    memory_lane: 'gameplay',
    subject_ids: [id, 'fixture-game', 'EVD-FIXTURE-001', 'EP-001'],
    supersedes_observation_ids: [],
    retention_class: 'hot',
    confidence: 'high',
    expires_at: '2026-11-24T12:00:00Z',
    promotion_status: 'project_only',
    global_skill_mutation_allowed: false,
    created_at: '2026-08-24T10:00:00Z',
    ...overrides,
  };
}

async function trackedSnapshot(project) {
  const relativeFiles = [
    'devrules/memory/project-truth.md',
    'docs/production-runtime/runtime-config.json',
    'docs/production-runtime/run-state.json',
    'docs/production-runtime/plan-handoff.json',
    'docs/production-runtime/evidence-manifest.json',
  ];
  return Object.fromEntries(await Promise.all(relativeFiles.map(async (relative) => [
    relative,
    sha256(await fs.readFile(path.join(project, relative))),
  ])));
}

const tempRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-game-memory-')));
const project = path.join(tempRoot, 'game');
const dataRoot = path.join(tempRoot, 'private-project-memory');

try {
  await initializeProject(project);
  const observationRoot = path.join(project, 'docs', 'production-memory', 'observations');
  const firstId = 'OBS-FIXTURE-001';
  const firstRelative = `docs/production-memory/observations/${firstId}.json`;
  await writeJson(path.join(project, firstRelative), observation(firstId));
  const before = await trackedSnapshot(project);

  const checked = await runProjectMemoryBridgeCommand({
    repo: project,
    input: firstRelative,
    check: true,
    dataRoot,
    now: NOW,
  });
  assert.equal(checked.status, 'validated');
  await assert.rejects(fs.access(dataRoot), /ENOENT/, 'validation-only mode must not create private state');

  const first = await bridgeGameProductionMemory(project, firstRelative, { dataRoot, now: NOW });
  assert.equal(first.status, 'persisted');
  assert.equal(first.profile, GAME_PRODUCTION_MEMORY_PROFILE);
  assert.equal(first.authority, 'candidate-only');
  assert.equal(first.repositoryTruthMutation, 'none');
  assert.equal(first.evidenceCount, 1);
  const repeated = await bridgeGameProductionMemory(project, firstRelative, { dataRoot, now: NOW });
  assert.equal(repeated.status, 'unchanged');
  assert.equal(repeated.bundleId, first.bundleId);
  assert.deepEqual(await trackedSnapshot(project), before, 'bridge must not mutate plan, runtime, evidence, or Project Truth');

  const firstLoad = await loadProjectMemory(project, { dataRoot, now: NOW });
  assert.equal(firstLoad.privateBundleCount, 1);
  assert.match(firstLoad.loadout, /domain=game\.production@1 lane=gameplay authority=candidate-only/);
  assert.match(firstLoad.loadout, /plan remains the sole owner/i);
  const firstBundle = firstLoad._privateState.bundles[0];
  assert.equal(firstBundle.domain.profile, GAME_PRODUCTION_MEMORY_PROFILE);
  assert.equal(firstBundle.source.kind, 'domain-bridge');
  assert.equal(firstBundle.candidates[0].authority, 'game-production-candidate');
  assert.match(firstBundle.domain.provenance.evidenceManifestDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(
    validateProjectMemoryBundle({
      ...firstBundle,
      domain: { ...firstBundle.domain, authority: 'canonical' },
    }).join('; '),
    /invalid domain metadata/,
  );
  assert.throws(() => createProjectMemoryBundle({
    projectId: firstLoad.projectId,
    source: {
      kind: 'domain-bridge',
      sourceDigest: sourceDigestFromDigests(['4'.repeat(64)]),
      evidenceRefs: ['sha256:'.concat('4'.repeat(64))],
      host: 'run-game-production',
    },
    checkpoint: { goal: 'Reject incomplete domain input.', currentState: 'No domain metadata exists.' },
  }), /requires domain metadata/);

  const afterExpiry = await loadProjectMemory(project, { dataRoot, now: Date.parse('2026-11-25T00:00:00Z') });
  assert.equal(afterExpiry.privateBundleCount, 0, 'expired domain candidates remain stored but leave the active loadout');
  assert.equal(afterExpiry._privateState.bundles.length, 1, 'expiry must not delete private history');

  const secondId = 'OBS-FIXTURE-002';
  const secondRelative = `docs/production-memory/observations/${secondId}.json`;
  await writeJson(path.join(project, secondRelative), observation(secondId, {
    problem: 'A newer production observation narrows the original candidate.',
    context: 'New production evidence identifies an explicit plan-return checkpoint.',
    pattern: 'New production pattern replaces the earlier queue-only formulation.',
    supersedes_observation_ids: [firstId],
    subject_ids: [secondId, 'fixture-game', 'EVD-FIXTURE-001', 'EP-001'],
    created_at: '2026-08-24T11:00:00Z',
  }));
  const second = await bridgeGameProductionMemory(project, secondRelative, { dataRoot, now: NOW });
  assert.equal(second.status, 'persisted');
  const supersededLoad = await loadProjectMemory(project, { dataRoot, now: NOW });
  assert.equal(supersededLoad._privateState.bundles.length, 2);
  assert.equal(supersededLoad.privateBundleCount, 1, 'explicit supersession must hide the old candidate without deleting it');
  assert.doesNotMatch(supersededLoad.loadout, /representative gameplay package reached/);
  assert.match(supersededLoad.loadout, /New production pattern/);
  const staleSearch = await searchProjectMemory(project, 'representative gameplay package', { dataRoot, now: NOW });
  assert.equal(staleSearch.resultCount, 0);
  const currentSearch = await searchProjectMemory(project, 'New production pattern', { dataRoot, now: NOW });
  assert.ok(currentSearch.resultCount >= 1);
  assert.ok(currentSearch.results.every((result) => result.domainProfile === GAME_PRODUCTION_MEMORY_PROFILE));
  assert.ok(currentSearch.results.every((result) => result.lane === 'gameplay'));

  const generic = createProjectMemoryBundle({
    projectId: supersededLoad.projectId,
    source: {
      kind: 'context-block',
      sourceDigest: sourceDigestFromDigests(['3'.repeat(64)]),
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
      host: 'pi',
    },
    checkpoint: { goal: 'Keep generic memory backward compatible.', currentState: 'Generic memory remains active.' },
    candidates: [{
      kind: 'constraint',
      text: 'Generic memory retains conversation-candidate authority.',
      confidence: 'high',
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
    }],
    createdAt: '2026-08-24T11:30:00.000Z',
  });
  assert.equal(generic.domain, undefined);
  assert.equal(generic.candidates[0].authority, 'conversation-candidate');
  await recordProjectMemoryBundle(project, generic, { dataRoot });
  const withGeneric = await loadProjectMemory(project, { dataRoot, now: NOW });
  const reflectionPlan = planProjectMemoryReflection(withGeneric, {
    reflectionBundleCount: 2,
    reflectionObservationChars: 99_999,
  });
  assert.equal(reflectionPlan.observationBundleCount, 1, 'generic reflection pressure must exclude domain bundles');
  assert.equal(reflectionPlan.triggered, false);

  const privateId = 'OBS-FIXTURE-PRIVATE';
  const privateRelative = `docs/production-memory/observations/${privateId}.json`;
  const privatePath = ['', 'Users', 'private', 'game'].join('/');
  const privateEmail = ['owner', 'example.com'].join('@');
  await writeJson(path.join(project, privateRelative), observation(privateId, {
    context: `Observed at ${privatePath} with ${privateEmail}.`,
    subject_ids: [privateId, 'fixture-game', 'EVD-FIXTURE-001'],
  }));
  await assert.rejects(
    bridgeGameProductionMemory(project, privateRelative, { dataRoot, now: NOW }),
    /prohibited private data/,
  );

  const unknownId = 'OBS-FIXTURE-UNKNOWN';
  const unknownRelative = `docs/production-memory/observations/${unknownId}.json`;
  await writeJson(path.join(project, unknownRelative), observation(unknownId, {
    evidence_ids: ['EVD-MISSING-001'],
    subject_ids: [unknownId, 'fixture-game', 'EVD-MISSING-001'],
  }));
  await assert.rejects(
    bridgeGameProductionMemory(project, unknownRelative, { dataRoot, now: NOW }),
    /evidence is not registered/,
  );

  const oversizedId = 'OBS-FIXTURE-OVERSIZED';
  const oversizedRelative = `docs/production-memory/observations/${oversizedId}.json`;
  await writeJson(path.join(project, oversizedRelative), observation(oversizedId, {
    context: 'x'.repeat(17_000),
    subject_ids: [oversizedId, 'fixture-game', 'EVD-FIXTURE-001'],
  }));
  await assert.rejects(
    bridgeGameProductionMemory(project, oversizedRelative, { dataRoot, now: NOW }),
    /byte boundary/,
  );

  const rawId = 'OBS-FIXTURE-RAW';
  const rawRelative = `docs/production-memory/observations/${rawId}.json`;
  await writeJson(path.join(project, rawRelative), observation(rawId, {
    subject_ids: [rawId, 'fixture-game', 'EVD-FIXTURE-001'],
    raw_transcript: 'A chat transcript is not a supported memory field.',
  }));
  await assert.rejects(
    bridgeGameProductionMemory(project, rawRelative, { dataRoot, now: NOW }),
    /unsupported fields/,
  );

  const outside = path.join(tempRoot, 'OBS-OUTSIDE.json');
  await writeJson(outside, observation('OBS-OUTSIDE'));
  await assert.rejects(
    bridgeGameProductionMemory(project, outside, { dataRoot, now: NOW }),
    /must be directly inside/,
  );

  const symlinkPath = path.join(observationRoot, 'OBS-FIXTURE-SYMLINK.json');
  await fs.symlink(path.join(project, firstRelative), symlinkPath);
  await assert.rejects(
    bridgeGameProductionMemory(project, symlinkPath, { dataRoot, now: NOW }),
    /cannot be a symbolic link/,
  );

  const manifestPath = path.join(project, 'docs', 'production-runtime', 'evidence-manifest.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const unverifiedManifest = structuredClone(manifest);
  delete unverifiedManifest.evidence[0].metrics.last_verified_at;
  await writeJson(manifestPath, unverifiedManifest);
  await assert.rejects(
    bridgeGameProductionMemory(project, firstRelative, { dataRoot, now: NOW }),
    /lacks verification provenance/,
  );
  await writeJson(manifestPath, manifest);

  const handoffPath = path.join(project, 'docs', 'production-runtime', 'plan-handoff.json');
  const handoff = JSON.parse(await fs.readFile(handoffPath, 'utf8'));
  await writeJson(handoffPath, { ...handoff, gate_owner: 'run-game-production' });
  await assert.rejects(
    bridgeGameProductionMemory(project, firstRelative, { dataRoot, now: NOW }),
    /plan-game-production to remain/,
  );
  await writeJson(handoffPath, handoff);

  assert.equal((await loadProjectMemory(project, { dataRoot, now: NOW }))._privateState.bundles.length, 3);
  const benchmarkStarted = performance.now();
  let benchmarkBundleId = '';
  for (let index = 0; index < 250; index += 1) {
    const bundle = await createGameProductionMemoryBundle(project, secondRelative, { now: NOW });
    benchmarkBundleId ||= bundle.bundleId;
    assert.equal(bundle.bundleId, benchmarkBundleId);
  }
  const benchmarkMs = performance.now() - benchmarkStarted;
  console.log(`game production memory selftest: PASS (250 bridge validations in ${benchmarkMs.toFixed(2)} ms)`);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
