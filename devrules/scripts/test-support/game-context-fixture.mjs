import fs from 'node:fs/promises';
import path from 'node:path';

import { createProjectMemoryBundle } from '../devrules-lib/project-memory/index.mjs';
import { sha256 } from '../devrules-lib/retrospective-privacy.mjs';

export const NOW = Date.parse('2026-08-24T12:00:00Z');
const BASELINE_DIGEST = `sha256:${'1'.repeat(64)}`;
const PACKAGE_DIGEST = `sha256:${'2'.repeat(64)}`;
const EVIDENCE_DIGEST = '3'.repeat(64);

export async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function packageValue() {
  return {
    StateWorkItemID: 'SWI-001',
    ExecutionPackageID: 'EP-001',
    PackagePath: 'docs/execution-plan/packages/EP-001.md',
    PackageDigest: PACKAGE_DIGEST,
    Readiness: 'accepted',
    Title: 'Build one representative gameplay loop',
    OutcomeClass: 'player_visible',
    PlayableDeltaID: 'DELTA-001',
    ContentDomain: 'gameplay',
    PlayerOutcome: 'The player can complete the representative loop through direct input.',
    ArtifactMaturityCandidate: 'OWNER_ONE_CLICK_PLAYABLE',
    IntegrationCheckpoint: null,
    StylePreflight: {
      phase: 'not_applicable',
      style_bible_id: null,
      style_bible_hash: null,
      feedback_revision: null,
      lock_status: 'not_applicable',
    },
    WriteBoundary: ['src/gameplay', 'tests/gameplay'],
    EvidenceDestination: 'docs/production-evidence/EP-001',
    AcceptanceCriteria: ['The representative path reaches its declared outcome.'],
    EvidenceRequirements: [{
      claim: 'The representative state is reached.',
      type: 'play-path',
      state_predicate: 'outcome_reached',
      required: true,
    }],
    CapabilityBindings: [],
  };
}

function workOrder() {
  const value = packageValue();
  return {
    task_id: 'RUN-EP-001',
    state_work_item_id: value.StateWorkItemID,
    execution_package_id: value.ExecutionPackageID,
    package_path: value.PackagePath,
    package_digest: value.PackageDigest,
    milestone_id: 'M1',
    title: value.Title,
    outcome_class: value.OutcomeClass,
    playable_delta_id: value.PlayableDeltaID,
    content_domain: value.ContentDomain,
    player_outcome: value.PlayerOutcome,
    artifact_maturity_candidate: value.ArtifactMaturityCandidate,
    integration_checkpoint: value.IntegrationCheckpoint,
    style_preflight: value.StylePreflight,
    state: 'READY',
    attempt: 0,
    dependencies: [],
    blocked_by: [],
    write_boundary: value.WriteBoundary,
    evidence_destination: value.EvidenceDestination,
    capability_bindings: value.CapabilityBindings,
  };
}

export function evidence(id, overrides = {}) {
  return {
    evidence_id: id,
    task_id: 'RUN-EP-001',
    claim: 'The representative loop reaches the declared terminal state.',
    evidence_type: 'play-path',
    state_predicate: 'outcome_reached',
    state_reached: true,
    artifact_path: 'docs/production-evidence/EP-001/raw-play-path.log',
    artifact_sha256: EVIDENCE_DIGEST,
    valid: true,
    invalid_reason: '',
    claim_scope: 'agent_observable',
    metrics: { last_verified_at: '2026-08-24T11:00:00Z', last_verified_by: 'independent-reviewer' },
    environment: {
      platform: 'macOS',
      hardware: 'representative-test-profile',
      engine: 'fixture-engine',
      engine_version: '1.0',
    },
    build: { git_sha: 'abc123', artifact_id: 'BUILD-001', dirty: false },
    ...overrides,
  };
}

export async function initializeProject(root) {
  const memoryRoot = path.join(root, 'devrules', 'memory');
  await fs.mkdir(memoryRoot, { recursive: true });
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(memoryRoot, 'project-truth.md'), '# Project Truth\nThe plan is the only game-fact authority.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'project-profile.md'), '# Project Profile\nPacket fixture.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'decisions.md'), '# Decisions\nNo automatic acceptance.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'lessons.md'), '# Lessons\nCandidates require evidence.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'interaction-log.md'), '# Interaction Log\nNo unresolved item.\n', 'utf8'),
  ]);
  const runtimeRoot = path.join(root, 'docs', 'production-runtime');
  const handoff = {
    handoff_id: 'HANDOFF-FIXTURE-001',
    project: { id: 'fixture-game' },
    plan_baseline: { digest: BASELINE_DIGEST },
    gate_owner: 'plan-game-production',
    projected_stage: 'prototype',
    target_milestone: { id: 'M1', title: 'Representative playable outcome' },
    artifact_maturity: {
      authority: 'plan-game-production',
      artifact_id: 'ARTIFACT-MAIN',
      current: 'MACHINE_RUNNABLE',
      target: 'OWNER_ONE_CLICK_PLAYABLE',
    },
    packages: [packageValue()],
  };
  await Promise.all([
    writeJson(path.join(runtimeRoot, 'runtime-config.json'), {
      project: { id: 'fixture-game' },
      authority: { plan_skill: 'plan-game-production', runner_skill: 'run-game-production' },
      policies: { no_project_acceptance: true, no_skill_mutation: true, no_git_or_release_authority: true },
    }),
    writeJson(path.join(runtimeRoot, 'run-state.json'), {
      authority: 'operational_projection_only',
      project_id: 'fixture-game',
      plan_handoff_id: 'HANDOFF-FIXTURE-001',
      plan_baseline_hash: BASELINE_DIGEST,
      state: 'READY',
      active_task_ids: ['RUN-EP-001'],
      blocked_task_ids: [],
      next_safe_action: 'Dispatch the exact accepted package to develop-game.',
      build: { git_sha: 'abc123', artifact_id: 'BUILD-001', engine_version: '1.0', dirty: false },
    }),
    writeJson(path.join(runtimeRoot, 'plan-handoff.json'), handoff),
    writeJson(path.join(runtimeRoot, 'work-orders.json'), {
      authority: 'operational_projection_only',
      project_id: 'fixture-game',
      handoff_id: 'HANDOFF-FIXTURE-001',
      plan_baseline_hash: BASELINE_DIGEST,
      work_orders: [workOrder()],
    }),
    writeJson(path.join(runtimeRoot, 'evidence-manifest.json'), {
      authority: 'candidate_evidence_only',
      project_id: 'fixture-game',
      evidence: [
        evidence('EVD-FIXTURE-001'),
        evidence('EVD-FIXTURE-INVALID', { valid: false, invalid_reason: 'superseded proof' }),
        evidence('EVD-OTHER-001', { task_id: 'RUN-EP-OTHER' }),
      ],
    }),
  ]);
}

export function domainBundle(projectId, observationId, {
  lane = 'gameplay',
  subjects = ['EP-001'],
  supersedes = [],
  createdAt = '2026-08-24T10:00:00Z',
  expiresAt = '2026-11-24T12:00:00Z',
  confidence = 'high',
} = {}) {
  const sourceDigest = `sha256:${sha256(observationId)}`;
  const artifactDigest = `sha256:${EVIDENCE_DIGEST}`;
  return createProjectMemoryBundle({
    projectId,
    source: {
      kind: 'domain-bridge',
      sourceDigest,
      evidenceRefs: [sourceDigest, artifactDigest],
      host: 'run-game-production',
    },
    checkpoint: {
      goal: 'Keep one bounded candidate.',
      currentState: `${observationId} current state.`,
      constraints: ['The plan remains the acceptance authority.'],
    },
    candidates: [{
      kind: 'lesson',
      text: `${observationId} candidate lesson for deterministic retrieval.`,
      confidence,
      evidenceRefs: [artifactDigest],
    }],
    domain: {
      profile: 'game.production@1',
      lane,
      sourceRef: `docs/production-memory/observations/${observationId}.json`,
      sourceObservationId: observationId,
      subjectIds: [observationId, 'fixture-game', 'EVD-FIXTURE-001', ...subjects],
      evidenceIds: ['EVD-FIXTURE-001'],
      supersedesObservationIds: supersedes,
      validFrom: createdAt,
      expiresAt,
      retentionClass: 'hot',
      provenance: {
        planHandoffId: 'HANDOFF-FIXTURE-001',
        planBaselineDigest: BASELINE_DIGEST,
        evidenceManifestDigest: `sha256:${'4'.repeat(64)}`,
        buildDigest: `sha256:${'5'.repeat(64)}`,
      },
    },
    createdAt,
  });
}

export async function fileDigests(root) {
  const files = [
    'docs/production-runtime/runtime-config.json',
    'docs/production-runtime/run-state.json',
    'docs/production-runtime/plan-handoff.json',
    'docs/production-runtime/work-orders.json',
    'docs/production-runtime/evidence-manifest.json',
    'devrules/memory/project-truth.md',
  ];
  return Object.fromEntries(await Promise.all(files.map(async (relative) => [
    relative,
    sha256(await fs.readFile(path.join(root, relative))),
  ])));
}
