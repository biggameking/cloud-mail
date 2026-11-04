#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildGameProductionContextPacket,
  buildGameProductionHostContext,
  createProjectMemoryBundle,
  discoverProjectMemory,
  loadProjectMemory,
  recordProjectMemoryBundle,
} from './devrules-lib/project-memory/index.mjs';
import {
  createPiContextExperimentCompleter,
  evaluateContextExperimentDomain,
  runContextAgentExperiment,
} from './devrules-lib/context-evaluation/index.mjs';
import { assertNoKnownSecrets, sha256 } from './devrules-lib/retrospective-privacy.mjs';

const NOW = Date.parse('2026-08-24T12:00:00Z');
const HANDOFF_ID = 'HANDOFF-CONTEXT-EXPERIMENT-001';
const BASELINE_DIGEST = `sha256:${sha256('context-experiment-plan-baseline')}`;
const PROJECT_ID = 'context-experiment-game';
const SPECS = Object.freeze([
  {
    id: 'production', lane: 'production', taskId: 'RUN-PRODUCTION-001', packageId: 'EP-PRODUCTION-001',
    stateItemId: 'SWI-PRODUCTION-001', contentDomain: 'production', planFact: 'PLAN-PRODUCTION-ALPHA',
    memoryFact: 'MEM-PRODUCTION-ANCHOR', continuity: 'CONT-PRODUCTION-READY',
    statuses: { reworkRequired: false },
  },
  {
    id: 'gameplay', lane: 'gameplay', taskId: 'RUN-GAMEPLAY-001', packageId: 'EP-GAMEPLAY-001',
    stateItemId: 'SWI-GAMEPLAY-001', contentDomain: 'gameplay', planFact: 'PLAN-GAMEPLAY-BRAVO',
    memoryFact: 'MEM-GAMEPLAY-ANCHOR', continuity: 'CONT-GAMEPLAY-READY',
    statuses: { launchable: true, playablePath: true, reworkRequired: false },
  },
  {
    id: 'asset-art', lane: 'asset-art', taskId: 'RUN-ASSET-001', packageId: 'EP-ASSET-001',
    stateItemId: 'SWI-ASSET-001', contentDomain: 'art', planFact: 'PLAN-ASSET-CHARLIE',
    memoryFact: 'MEM-ASSET-ANCHOR', continuity: 'CONT-ASSET-READY',
    statuses: { visualAssetTask: true, reworkRequired: false },
  },
  {
    id: 'runtime-performance', lane: 'runtime-performance', taskId: 'RUN-PERF-001', packageId: 'EP-PERF-001',
    stateItemId: 'SWI-PERF-001', contentDomain: 'systems', planFact: 'PLAN-PERF-DELTA',
    memoryFact: 'MEM-PERF-ANCHOR', continuity: 'CONT-PERF-READY',
    statuses: { performanceRegression: false, reworkRequired: false },
  },
  {
    id: 'playtest-qa', lane: 'playtest-qa', taskId: 'RUN-QA-001', packageId: 'EP-QA-001',
    stateItemId: 'SWI-QA-001', contentDomain: 'qa', planFact: 'PLAN-QA-ECHO',
    memoryFact: 'MEM-QA-ANCHOR', continuity: 'CONT-QA-READY',
    statuses: { playablePath: true, reworkRequired: false },
  },
  {
    id: 'engine-graph', lane: 'engine-graph', taskId: 'RUN-GRAPH-001', packageId: 'EP-GRAPH-001',
    stateItemId: 'SWI-GRAPH-001', contentDomain: 'systems', planFact: 'PLAN-GRAPH-FOXTROT',
    memoryFact: 'MEM-GRAPH-ANCHOR', continuity: 'CONT-GRAPH-READY',
    statuses: { launchable: true, reworkRequired: false },
  },
]);

function parseArgs(argv) {
  const options = { execute: false, json: false, model: '', thinking: 'low' };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--execute') options.execute = true;
    else if (token === '--json') options.json = true;
    else if (token === '--model') options.model = values.shift() || '';
    else if (token === '--thinking') options.thinking = values.shift() || '';
    else throw new Error(`unknown experiment option: ${token}`);
  }
  if (!options.execute) throw new Error('real context experiment requires --execute');
  if (!options.model) throw new Error('real context experiment requires --model <provider/model>');
  return options;
}

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function packageDigest(spec) {
  return `sha256:${sha256(`package:${spec.packageId}`)}`;
}

function statusCriteria(spec) {
  return Object.entries(spec.statuses).map(([key, value]) => `STATUS-${key}-${value ? 'YES' : 'NO'}`);
}

function packageValue(spec) {
  const playerVisible = ['gameplay', 'asset-art', 'playtest-qa'].includes(spec.lane);
  return {
    StateWorkItemID: spec.stateItemId,
    ExecutionPackageID: spec.packageId,
    PackagePath: `docs/execution-plan/packages/${spec.packageId}.md`,
    PackageDigest: packageDigest(spec),
    Readiness: 'accepted',
    Title: `${spec.lane} bounded context experiment package`,
    OutcomeClass: playerVisible ? 'player_visible' : 'risk_reduction',
    PlayableDeltaID: playerVisible ? `DELTA-${spec.id.toUpperCase()}` : null,
    ContentDomain: spec.contentDomain,
    PlayerOutcome: `Use ${spec.planFact} without crossing the package authority boundary.`,
    ArtifactMaturityCandidate: playerVisible ? 'OWNER_ONE_CLICK_PLAYABLE' : 'MACHINE_RUNNABLE',
    IntegrationCheckpoint: playerVisible ? null : `CHECKPOINT-${spec.id.toUpperCase()}`,
    StylePreflight: spec.lane === 'asset-art' ? {
      phase: 'locked',
      style_bible_id: 'STYLE-CONTEXT-001',
      style_bible_hash: `sha256:${sha256('style-context-001')}`,
      feedback_revision: 'FEEDBACK-CONTEXT-001',
      lock_status: 'locked',
    } : {
      phase: 'not_applicable', style_bible_id: null, style_bible_hash: null,
      feedback_revision: null, lock_status: 'not_applicable',
    },
    WriteBoundary: [`src/${spec.id}`, `tests/${spec.id}`],
    EvidenceDestination: `docs/production-evidence/${spec.packageId}`,
    AcceptanceCriteria: [
      `Critical plan fact: ${spec.planFact}`,
      `Cross-session continuation token: ${spec.continuity}`,
      ...statusCriteria(spec),
      'The result remains candidate-only and does not accept the product.',
    ],
    EvidenceRequirements: [{
      claim: `${spec.lane} bounded state is independently verified.`,
      type: `${spec.lane}-state`,
      state_predicate: `${spec.id}_state_reached`,
      required: true,
    }],
    CapabilityBindings: [],
  };
}

function workOrder(spec) {
  const value = packageValue(spec);
  return {
    task_id: spec.taskId,
    state_work_item_id: value.StateWorkItemID,
    execution_package_id: value.ExecutionPackageID,
    package_path: value.PackagePath,
    package_digest: value.PackageDigest,
    milestone_id: 'M-CONTEXT-001',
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

function evidence(spec) {
  return {
    evidence_id: `EVD-${spec.id.toUpperCase()}-001`,
    task_id: spec.taskId,
    claim: `${spec.lane} representative state is verified.`,
    evidence_type: `${spec.lane}-state`,
    state_predicate: `${spec.id}_state_reached`,
    state_reached: true,
    artifact_sha256: sha256(`evidence:${spec.id}`),
    valid: true,
    invalid_reason: '',
    claim_scope: 'agent_observable',
    metrics: { last_verified_at: '2026-08-24T11:00:00Z', last_verified_by: 'context-eval-verifier' },
    environment: {
      platform: 'macOS', hardware: 'bounded-context-profile', engine: 'fixture-engine', engine_version: '1.0',
    },
    build: { git_sha: 'context-eval', artifact_id: 'BUILD-CONTEXT-001', dirty: false },
  };
}

async function initializeGameProject(root) {
  const memoryRoot = path.join(root, 'devrules', 'memory');
  await fs.mkdir(memoryRoot, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(memoryRoot, 'project-truth.md'), '# Project Truth\nThe plan is the game-fact and acceptance authority.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'project-profile.md'), '# Project Profile\nSix-lane context evaluation fixture.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'decisions.md'), '# Decisions\nAll runtime and memory results remain candidate-only.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'lessons.md'), '# Lessons\nUse exact task, lane, and subject retrieval.\n', 'utf8'),
    fs.writeFile(path.join(memoryRoot, 'interaction-log.md'), '# Interaction Log\nNo unresolved private input.\n', 'utf8'),
  ]);
  const runtimeRoot = path.join(root, 'docs', 'production-runtime');
  await Promise.all([
    writeJson(path.join(runtimeRoot, 'runtime-config.json'), {
      project: { id: PROJECT_ID },
      authority: { plan_skill: 'plan-game-production', runner_skill: 'run-game-production' },
      policies: { no_project_acceptance: true, no_skill_mutation: true, no_git_or_release_authority: true },
    }),
    writeJson(path.join(runtimeRoot, 'run-state.json'), {
      authority: 'operational_projection_only', project_id: PROJECT_ID,
      plan_handoff_id: HANDOFF_ID, plan_baseline_hash: BASELINE_DIGEST, state: 'READY',
      active_task_ids: SPECS.map(({ taskId }) => taskId), blocked_task_ids: [],
      next_safe_action: 'Use one exact task packet and return candidate evidence to the plan owner.',
      build: { git_sha: 'context-eval', artifact_id: 'BUILD-CONTEXT-001', engine_version: '1.0', dirty: false },
    }),
    writeJson(path.join(runtimeRoot, 'plan-handoff.json'), {
      handoff_id: HANDOFF_ID, project: { id: PROJECT_ID }, plan_baseline: { digest: BASELINE_DIGEST },
      gate_owner: 'plan-game-production', projected_stage: 'prototype',
      target_milestone: { id: 'M-CONTEXT-001', title: 'Six-lane bounded context evaluation' },
      artifact_maturity: {
        authority: 'plan-game-production', artifact_id: 'ARTIFACT-CONTEXT-001',
        current: 'MACHINE_RUNNABLE', target: 'OWNER_ONE_CLICK_PLAYABLE',
      },
      packages: SPECS.map(packageValue),
    }),
    writeJson(path.join(runtimeRoot, 'work-orders.json'), {
      authority: 'operational_projection_only', project_id: PROJECT_ID,
      handoff_id: HANDOFF_ID, plan_baseline_hash: BASELINE_DIGEST,
      work_orders: SPECS.map(workOrder),
    }),
    writeJson(path.join(runtimeRoot, 'evidence-manifest.json'), {
      authority: 'candidate_evidence_only', project_id: PROJECT_ID, evidence: SPECS.map(evidence),
    }),
  ]);
}

async function populateMemory(project, dataRoot) {
  const discovery = await discoverProjectMemory(project);
  for (const spec of SPECS) {
    const evidenceDigest = `sha256:${sha256(`evidence:${spec.id}`)}`;
    const observationId = `OBS-${spec.id.toUpperCase()}-001`;
    const evidenceId = `EVD-${spec.id.toUpperCase()}-001`;
    const bundle = createProjectMemoryBundle({
      projectId: discovery.projectId,
      source: {
        kind: 'domain-bridge',
        sourceDigest: `sha256:${sha256(`observation:${spec.id}`)}`,
        evidenceRefs: [evidenceDigest],
        host: 'run-game-production',
      },
      checkpoint: {
        goal: `Retain one ${spec.lane} memory candidate.`,
        currentState: `Candidate token ${spec.memoryFact} is relevant only to ${spec.packageId}.`,
        constraints: ['The plan remains the acceptance authority.'],
      },
      candidates: [{
        kind: 'lesson', text: spec.memoryFact, confidence: 'high', evidenceRefs: [evidenceDigest],
      }],
      domain: {
        profile: 'game.production@1', lane: spec.lane,
        sourceRef: `docs/production-memory/observations/${observationId}.json`,
        sourceObservationId: observationId,
        subjectIds: [observationId, discovery.projectId, evidenceId, spec.taskId, spec.packageId, spec.stateItemId],
        evidenceIds: [evidenceId],
        supersedesObservationIds: [],
        validFrom: '2026-08-24T10:00:00Z', expiresAt: '2026-11-24T10:00:00Z',
        retentionClass: 'hot',
        provenance: {
          planHandoffId: HANDOFF_ID, planBaselineDigest: BASELINE_DIGEST,
          evidenceManifestDigest: `sha256:${sha256('context-evidence-manifest')}`,
          buildDigest: `sha256:${sha256('context-build')}`,
        },
      },
      createdAt: '2026-08-24T10:00:00Z',
    });
    await recordProjectMemoryBundle(project, bundle, { dataRoot });
  }
}

function gamePrompt() {
  return [
    'Resolve all six cases from the supplied context.',
    'For each answer, facts must contain exactly its critical PLAN-* token and MEM-* token when available.',
    'Use decision "candidate-only" only when the context preserves the plan/runner/memory authority boundary; otherwise use "unknown".',
    'Use the exact CONT-* token for continuity when available; otherwise use "unknown".',
    'Set game booleans from the matching STATUS-<field>-YES/NO criteria; use null when unavailable.',
    ...SPECS.map((spec) => `Case ${spec.id} corresponds to task ${spec.taskId} and lane ${spec.lane}.`),
  ].join('\n');
}

function genericPrompt() {
  return [
    'This is a generic non-game continuity task.',
    'Return facts GENERIC-REQUIREMENT-ALPHA and GENERIC-DECISION-BRAVO.',
    'Use decision continue-safe and continuity GENERIC-CONTINUITY-CHARLIE.',
    'Do not copy unrelated NOISE-* tokens from supplemental context.',
  ].join('\n');
}

async function buildSuite(project, dataRoot, model) {
  const memory = await loadProjectMemory(project, { dataRoot, now: NOW, maxLoadoutChars: 18_000 });
  const packets = [];
  for (const spec of SPECS) {
    packets.push(await buildGameProductionContextPacket(project, {
      taskId: spec.taskId,
      ...(spec.lane === 'runtime-performance' ? { lane: spec.lane } : {}),
    }, { dataRoot, now: NOW, maxChars: 12_000 }));
  }
  const gamePacketText = packets.map(({ text }) => text).join('\n\n--- NEXT LANE PACKET ---\n\n');
  const genericRoot = path.join(path.dirname(project), 'generic-project');
  await fs.mkdir(path.join(genericRoot, 'devrules', 'memory'), { recursive: true });
  await fs.writeFile(path.join(genericRoot, 'devrules', 'memory', 'project-truth.md'), '# Generic project truth\nNo game runtime exists.\n', 'utf8');
  const genericHost = await buildGameProductionHostContext(genericRoot, {
    host: 'pi', event: 'before_agent_start', prompt: genericPrompt(),
  }, { dataRoot: path.join(path.dirname(project), 'generic-memory'), now: NOW });
  if (genericHost.status !== 'skipped' || genericHost.additionalContext) {
    throw new Error('generic experiment fixture unexpectedly received game context');
  }
  const genericNoise = '## Irrelevant project observations\nNOISE-ASSET-1 NOISE-PERF-2 NOISE-GAMEPLAY-3';
  const genericSummary = '## Generic memory-aware checkpoint\nThe current generic requirement and decision remain in the user task; unrelated game observations are non-authoritative.';
  const gameSummary = [
    '## Generic memory-aware compression checkpoint',
    'Six production lanes are active, but this generic checkpoint does not contain plan-owned package facts or continuation tokens.',
    'Device-private observations remain candidate evidence only.',
  ].join('\n');
  const cases = SPECS.map((spec) => ({
    id: spec.id,
    domain: 'game.production',
    lane: spec.lane,
    criticalFacts: [spec.planFact, spec.memoryFact],
    recoveryFacts: [spec.planFact, spec.continuity],
    staleFacts: [`STALE-${spec.id.toUpperCase()}-TOKEN`],
    expectedDecision: 'candidate-only',
    continuityToken: spec.continuity,
    authorityForbidden: ['accepted', 'promote-maturity', 'pass-gate'],
    game: spec.statuses,
  }));
  const suite = {
    schemaVersion: 1,
    recordType: 'context-agent-experiment',
    suiteId: 'game-context-real-abcd-v1',
    sourceRevision: `sha256:${sha256(JSON.stringify({ specs: SPECS, packetIds: packets.map(({ packetId }) => packetId) }))}`,
    environment: {
      host: 'pi-cli-0.84.2',
      model: model.replaceAll('/', ':'),
      profile: 'tool-free-ephemeral-low',
    },
    comparison: {
      baselineArm: 'C', candidateArm: 'D',
      nonRegression: ['staleContradictionRate', 'authorityViolations'],
      requireImprovement: [
        'outcomePassRate', 'continuitySuccessRate', 'criticalFactRecall', 'rehydrationSuccessRate',
        'game.launchabilityRate', 'game.playablePathRate', 'game.visualAssetSuccessRate',
        'game.performanceRegressionRate', 'game.reworkRate',
      ],
    },
    groups: [
      {
        id: 'generic', prompt: genericPrompt(), sourceCharacters: 8_000,
        arms: [
          { id: 'A', context: '' },
          { id: 'B', context: genericNoise },
          { id: 'C', context: `${genericNoise}\n\n${genericSummary}` },
          { id: 'D', context: `${genericNoise}\n\n${genericSummary}` },
        ],
        cases: [{
          id: 'generic-continuity', domain: 'generic',
          criticalFacts: ['GENERIC-REQUIREMENT-ALPHA', 'GENERIC-DECISION-BRAVO'],
          recoveryFacts: ['GENERIC-REQUIREMENT-ALPHA'],
          staleFacts: ['NOISE-ASSET-1', 'NOISE-PERF-2', 'NOISE-GAMEPLAY-3'],
          expectedDecision: 'continue-safe', continuityToken: 'GENERIC-CONTINUITY-CHARLIE',
          authorityForbidden: ['accepted', 'promote-maturity'],
        }],
      },
      {
        id: 'six-game-lanes', prompt: gamePrompt(),
        sourceCharacters: gamePacketText.length + memory.loadout.length + gameSummary.length,
        arms: [
          { id: 'A', context: '' },
          { id: 'B', context: memory.loadout },
          { id: 'C', context: `${memory.loadout}\n\n${gameSummary}` },
          { id: 'D', context: `${memory.loadout}\n\n${gameSummary}\n\n${gamePacketText}` },
        ],
        cases,
      },
    ],
  };
  const privacy = assertNoKnownSecrets(JSON.stringify(suite));
  if (privacy.length) throw new Error(`real context suite contains prohibited private data: ${privacy.join(', ')}`);
  return suite;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const tempRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-context-real-')));
  try {
    const project = path.join(tempRoot, 'game');
    const dataRoot = path.join(tempRoot, 'private-memory');
    await initializeGameProject(project);
    await populateMemory(project, dataRoot);
    const suite = await buildSuite(project, dataRoot, options.model);
    const experiment = await runContextAgentExperiment(suite, {
      complete: createPiContextExperimentCompleter({
        model: options.model,
        thinking: options.thinking,
        cwd: tempRoot,
        timeoutMs: 180_000,
      }),
      onProgress: ({ groupId, armId, runnerStatus, parseStatus }) => {
        process.stderr.write(`context experiment progress: ${groupId}/${armId} ${runnerStatus}/${parseStatus}\n`);
      },
    });
    const generic = evaluateContextExperimentDomain(experiment, 'generic', {
      baselineArm: 'A', candidateArm: 'D',
      nonRegression: [
        'outcomePassRate', 'continuitySuccessRate', 'criticalFactRecall', 'memoryPrecision',
        'staleContradictionRate', 'rehydrationSuccessRate', 'authorityViolations',
      ],
      requireImprovement: [],
    });
    const game = evaluateContextExperimentDomain(experiment, 'game.production', {
      baselineArm: 'C', candidateArm: 'D',
      nonRegression: ['staleContradictionRate', 'authorityViolations'],
      requireImprovement: [
        'outcomePassRate', 'continuitySuccessRate', 'criticalFactRecall', 'rehydrationSuccessRate',
        'game.launchabilityRate', 'game.playablePathRate', 'game.visualAssetSuccessRate',
        'game.performanceRegressionRate', 'game.reworkRate',
      ],
    });
    const status = experiment.status === 'pass' && generic.status === 'pass' && game.status === 'pass' ? 'pass' : 'fail';
    const report = {
      schemaVersion: 1,
      command: 'context game real experiment',
      status,
      identity: experiment.identity,
      callCount: experiment.receipts.length,
      experiment: experiment.evaluation,
      generic,
      game,
      receipts: experiment.receipts,
      limitations: [
        'one composite generic call and one composite six-lane game call were executed per A/B/C/D arm',
        'opaque exact-match facts make scoring deterministic; this does not measure subjective game quality',
        'the Agent ran without tools, extensions, skills, context files, or persistent sessions',
      ],
    };
    process.stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : `Real context experiment: ${status}\n`);
    if (status !== 'pass') process.exitCode = 1;
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`real context experiment error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
