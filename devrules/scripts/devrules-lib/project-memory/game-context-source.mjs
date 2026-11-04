import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  sha256,
} from '../retrospective-privacy.mjs';
import { GAME_PRODUCTION_MEMORY_LANES } from './contract.mjs';

const RUNTIME_ROOT = 'docs/production-runtime';
const SOURCE_MAX_BYTES = 4 * 1024 * 1024;
const CONTENT_DOMAIN_LANES = Object.freeze({
  gameplay: Object.freeze(['gameplay', 'runtime-performance']),
  systems: Object.freeze(['gameplay', 'runtime-performance', 'engine-graph']),
  art: Object.freeze(['asset-art', 'runtime-performance']),
  content: Object.freeze(['asset-art', 'runtime-performance']),
  audio: Object.freeze(['asset-art', 'runtime-performance']),
  ui: Object.freeze(['asset-art', 'runtime-performance']),
  tools: Object.freeze(['production', 'runtime-performance', 'engine-graph']),
  qa: Object.freeze(['playtest-qa', 'runtime-performance']),
  production: Object.freeze(['production']),
});
const DEFAULT_CONTENT_DOMAIN_LANE = Object.freeze({
  gameplay: 'gameplay',
  systems: 'engine-graph',
  art: 'asset-art',
  content: 'asset-art',
  audio: 'asset-art',
  ui: 'asset-art',
  tools: 'engine-graph',
  qa: 'playtest-qa',
  production: 'production',
});
const OUTCOME_CLASSES = new Set(['player_visible', 'enabling', 'risk_reduction', 'maintenance']);
const ARTIFACT_MATURITY = new Set([
  'NO_RUNNABLE_ARTIFACT',
  'MACHINE_RUNNABLE',
  'DEVELOPER_PLAYABLE',
  'OWNER_ONE_CLICK_PLAYABLE',
  'EXTERNAL_PLAYTEST_READY',
  'VERTICAL_SLICE_CANDIDATE',
  'RELEASE_CANDIDATE',
]);
const MAX_PLAN_ARRAY_ITEMS = 64;

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function gameContextIdentifier(value, field) {
  const result = String(value || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(result)) {
    throw new Error(`game context packet ${field} is invalid`);
  }
  return result;
}

function digest(value, field) {
  const result = String(value || '');
  if (!/^sha256:[a-f0-9]{64}$/.test(result)) throw new Error(`game context packet ${field} is invalid`);
  return result;
}

function relativeRef(value, field) {
  const result = String(value || '').replaceAll('\\', '/').trim();
  if (!result || result.startsWith('/') || result.split('/').includes('..')) {
    throw new Error(`game context packet ${field} must be a repository-relative reference`);
  }
  return result;
}

export function gameContextSafeText(value, maxChars, field = 'text') {
  const bounded = redactRetrospectiveText(String(value || ''), { maxChars });
  if (bounded.redactionCount > 0 || assertNoKnownSecrets(bounded.text).length > 0) {
    throw new Error(`game context packet ${field} contains prohibited private data`);
  }
  return bounded.text.trim();
}

function planText(value, maxChars, field) {
  const raw = String(value || '');
  if (raw.trim().length > maxChars) throw new Error(`game context packet ${field} exceeds its stable plan boundary`);
  return gameContextSafeText(raw, maxChars, field);
}

function planArray(values, field) {
  const result = Array.isArray(values) ? values : [];
  if (result.length > MAX_PLAN_ARRAY_ITEMS) {
    throw new Error(`game context packet ${field} exceeds its stable plan item boundary`);
  }
  return result;
}

function planTextList(values, { maxChars = 800, field = 'text' } = {}) {
  return planArray(values, field)
    .map((value) => planText(
      typeof value === 'string' ? value : value?.description || value?.claim || '',
      maxChars,
      field,
    ))
    .filter(Boolean);
}

export function gameContextIdentifiers(values, field = 'subject') {
  const result = [];
  const seen = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    const normalized = gameContextIdentifier(value, field);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

export async function readGameContextRuntimeJson(root, filename) {
  const runtimeRoot = path.join(root, RUNTIME_ROOT);
  const target = path.join(runtimeRoot, filename);
  const fileState = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') throw new Error(`game context packet source is missing: ${RUNTIME_ROOT}/${filename}`);
    throw error;
  });
  if (fileState.isSymbolicLink() || !fileState.isFile()) {
    throw new Error(`game context packet source must be a regular file: ${RUNTIME_ROOT}/${filename}`);
  }
  if (fileState.size <= 0 || fileState.size > SOURCE_MAX_BYTES) {
    throw new Error(`game context packet source exceeds its byte boundary: ${RUNTIME_ROOT}/${filename}`);
  }
  const realRoot = await fs.realpath(root);
  const realTarget = await fs.realpath(target);
  if (!inside(realRoot, realTarget)) throw new Error(`game context packet source escapes the repository: ${filename}`);
  const raw = await fs.readFile(realTarget, 'utf8');
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`game context packet source is not valid JSON: ${RUNTIME_ROOT}/${filename}`);
  }
  return {
    ref: `${RUNTIME_ROOT}/${filename}`,
    digest: `sha256:${sha256(raw)}`,
    value,
  };
}

export function assertGameContextRuntimeAuthority({ config, state, handoff, queue, manifest }) {
  const projectId = gameContextIdentifier(handoff?.project?.id, 'plan project id');
  if (config?.project?.id !== projectId
    || state?.project_id !== projectId
    || queue?.project_id !== projectId
    || manifest?.project_id !== projectId) {
    throw new Error('game context packet project identity drifted across runtime sources');
  }
  if (config?.authority?.plan_skill !== 'plan-game-production'
    || config?.authority?.runner_skill !== 'run-game-production'
    || handoff?.gate_owner !== 'plan-game-production') {
    throw new Error('game context packet requires plan-game-production to remain the fact and gate authority');
  }
  for (const policy of ['no_project_acceptance', 'no_skill_mutation', 'no_git_or_release_authority']) {
    if (config?.policies?.[policy] !== true) {
      throw new Error(`game context packet runtime policy ${policy} is not enforced`);
    }
  }
  if (state?.authority !== 'operational_projection_only'
    || queue?.authority !== 'operational_projection_only'
    || manifest?.authority !== 'candidate_evidence_only') {
    throw new Error('game context packet sources do not preserve their declared authority');
  }
  const handoffId = gameContextIdentifier(handoff?.handoff_id, 'plan handoff id');
  const baselineDigest = digest(handoff?.plan_baseline?.digest, 'plan baseline digest');
  if (state?.plan_handoff_id !== handoffId
    || queue?.handoff_id !== handoffId
    || state?.plan_baseline_hash !== baselineDigest
    || queue?.plan_baseline_hash !== baselineDigest) {
    throw new Error('game context packet runtime projection drifted from the plan handoff');
  }
  return { projectId, handoffId, baselineDigest };
}

function sameJson(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function findGameContextTask(queue, taskId) {
  const tasks = Array.isArray(queue?.work_orders) ? queue.work_orders : [];
  const matches = tasks.filter((task) => task?.task_id === taskId);
  if (matches.length !== 1) throw new Error(`game context packet task is not uniquely registered: ${taskId}`);
  return matches[0];
}

export function findGameContextPlanPackage(handoff, executionPackageId) {
  const packages = Array.isArray(handoff?.packages) ? handoff.packages : [];
  const matches = packages.filter((item) => item?.ExecutionPackageID === executionPackageId);
  if (matches.length !== 1) {
    throw new Error(`game context packet execution package is not uniquely accepted by the plan: ${executionPackageId}`);
  }
  return matches[0];
}

export function assertGameContextTaskProjection(task, packageValue, handoff) {
  const comparisons = [
    ['state_work_item_id', 'StateWorkItemID'],
    ['execution_package_id', 'ExecutionPackageID'],
    ['package_path', 'PackagePath'],
    ['package_digest', 'PackageDigest'],
    ['outcome_class', 'OutcomeClass'],
    ['playable_delta_id', 'PlayableDeltaID'],
    ['content_domain', 'ContentDomain'],
    ['player_outcome', 'PlayerOutcome'],
    ['artifact_maturity_candidate', 'ArtifactMaturityCandidate'],
    ['integration_checkpoint', 'IntegrationCheckpoint'],
    ['write_boundary', 'WriteBoundary'],
    ['evidence_destination', 'EvidenceDestination'],
    ['capability_bindings', 'CapabilityBindings'],
  ];
  const drifted = comparisons
    .filter(([taskField, planField]) => !sameJson(task?.[taskField], packageValue?.[planField]))
    .map(([taskField]) => taskField);
  if (task?.milestone_id !== handoff?.target_milestone?.id) drifted.push('milestone_id');
  if (drifted.length) {
    throw new Error(`game context packet task drifted from plan-owned fields: ${drifted.join(', ')}`);
  }
}

export function selectGameContextTaskLane(contentDomain, requestedLane) {
  const domain = String(contentDomain || '');
  const allowed = CONTENT_DOMAIN_LANES[domain];
  if (!allowed) throw new Error(`game context packet content domain is unsupported: ${domain}`);
  if (requestedLane !== undefined && requestedLane !== null && String(requestedLane).trim()) {
    const lane = String(requestedLane).trim();
    if (!GAME_PRODUCTION_MEMORY_LANES.includes(lane)) throw new Error('game context packet lane is invalid');
    if (!allowed.includes(lane)) {
      throw new Error(`game context packet lane ${lane} is incompatible with content domain ${domain}`);
    }
    return { lane, basis: 'explicit-compatible-specialization' };
  }
  return { lane: DEFAULT_CONTENT_DOMAIN_LANE[domain], basis: `content-domain:${domain}` };
}

export function selectExplicitGameContextLane(value) {
  const lane = String(value || '').trim();
  if (!GAME_PRODUCTION_MEMORY_LANES.includes(lane)) throw new Error('game context packet lane is invalid');
  return { lane, basis: 'explicit-lane' };
}

export function gameContextTaskSubjects(task, packageValue) {
  const values = [
    task?.task_id,
    task?.state_work_item_id,
    task?.execution_package_id,
    task?.milestone_id,
    task?.playable_delta_id,
    task?.integration_checkpoint,
    packageValue?.StylePreflight?.style_bible_id,
    ...(Array.isArray(task?.capability_bindings) ? task.capability_bindings.map((item) => item?.capability_id) : []),
  ].filter(Boolean);
  return gameContextIdentifiers(values, 'derived subject');
}

export function normalizeGameContextEvidence(manifest, taskId, lane) {
  const verified = [];
  const limitations = [];
  for (const item of Array.isArray(manifest?.evidence) ? manifest.evidence : []) {
    if (item?.task_id !== taskId) continue;
    const evidenceId = gameContextIdentifier(item?.evidence_id, 'evidence id');
    if (item?.valid !== true || item?.invalid_reason) {
      limitations.push(`task-evidence-invalid:${evidenceId}`);
      continue;
    }
    if (!item?.metrics?.last_verified_at || !item?.metrics?.last_verified_by) {
      limitations.push(`task-evidence-unverified:${evidenceId}`);
      continue;
    }
    const entry = {
      evidenceId,
      authority: 'candidate-evidence-only',
      claim: gameContextSafeText(item?.claim, 500, 'evidence claim'),
      evidenceType: gameContextSafeText(item?.evidence_type, 120, 'evidence type'),
      statePredicate: gameContextSafeText(item?.state_predicate, 200, 'evidence state predicate'),
      stateReached: item?.state_reached === true,
      claimScope: String(item?.claim_scope || ''),
      artifactDigest: digest(`sha256:${String(item?.artifact_sha256 || '')}`, 'evidence artifact digest'),
      verifiedAt: gameContextSafeText(item.metrics.last_verified_at, 80, 'evidence verification timestamp'),
      verifiedBy: gameContextIdentifier(item.metrics.last_verified_by, 'evidence verifier'),
    };
    if (lane === 'runtime-performance') {
      entry.environment = {
        platform: gameContextSafeText(item?.environment?.platform, 100, 'evidence platform'),
        hardware: gameContextSafeText(item?.environment?.hardware, 180, 'evidence hardware'),
        engine: gameContextSafeText(item?.environment?.engine, 100, 'evidence engine'),
        engineVersion: gameContextSafeText(item?.environment?.engine_version, 100, 'evidence engine version'),
      };
      entry.build = {
        gitSha: gameContextSafeText(item?.build?.git_sha, 120, 'evidence git identity'),
        artifactId: gameContextSafeText(item?.build?.artifact_id, 160, 'evidence artifact identity'),
        dirty: item?.build?.dirty === true,
      };
    }
    verified.push(entry);
  }
  verified.sort((left, right) => left.evidenceId.localeCompare(right.evidenceId));
  if (verified.length === 0 && limitations.length === 0) limitations.push('task-evidence-not-yet-registered');
  return { verified, limitations };
}

export function buildGameContextPlan(handoff, packageValue, task) {
  const style = object(packageValue?.StylePreflight) ? packageValue.StylePreflight : {};
  const maturity = object(handoff?.artifact_maturity) ? handoff.artifact_maturity : {};
  if (packageValue?.Readiness !== 'accepted') throw new Error('game context packet requires an accepted plan package');
  if (maturity.authority !== 'plan-game-production') {
    throw new Error('game context packet artifact maturity must remain plan-owned');
  }
  if (!ARTIFACT_MATURITY.has(String(maturity.current || ''))
    || !ARTIFACT_MATURITY.has(String(maturity.target || ''))
    || !ARTIFACT_MATURITY.has(String(packageValue?.ArtifactMaturityCandidate || ''))) {
    throw new Error('game context packet artifact maturity is invalid');
  }
  if (!OUTCOME_CLASSES.has(String(packageValue?.OutcomeClass || ''))) {
    throw new Error('game context packet outcome class is invalid');
  }
  return {
    authority: 'plan-game-production',
    handoffId: gameContextIdentifier(handoff.handoff_id, 'plan handoff id'),
    baselineDigest: digest(handoff.plan_baseline.digest, 'plan baseline digest'),
    projectedStage: planText(handoff.projected_stage, 120, 'projected stage'),
    milestone: {
      id: gameContextIdentifier(handoff.target_milestone.id, 'milestone id'),
      title: planText(handoff.target_milestone.title, 300, 'milestone title'),
    },
    artifactMaturity: {
      authority: String(maturity.authority || ''),
      artifactId: gameContextIdentifier(maturity.artifact_id, 'artifact id'),
      current: String(maturity.current || ''),
      target: String(maturity.target || ''),
    },
    package: {
      taskId: gameContextIdentifier(task.task_id, 'task id'),
      stateWorkItemId: gameContextIdentifier(packageValue.StateWorkItemID, 'state work item id'),
      executionPackageId: gameContextIdentifier(packageValue.ExecutionPackageID, 'execution package id'),
      title: planText(packageValue.Title, 400, 'package title'),
      packageRef: relativeRef(packageValue.PackagePath, 'package ref'),
      packageDigest: digest(packageValue.PackageDigest, 'package digest'),
      outcomeClass: String(packageValue.OutcomeClass || ''),
      playableDeltaId: packageValue.PlayableDeltaID
        ? gameContextIdentifier(packageValue.PlayableDeltaID, 'playable delta id')
        : null,
      contentDomain: String(packageValue.ContentDomain || ''),
      playerOutcome: planText(packageValue.PlayerOutcome, 700, 'player outcome'),
      artifactMaturityCandidate: String(packageValue.ArtifactMaturityCandidate || ''),
      integrationCheckpoint: packageValue.IntegrationCheckpoint
        ? gameContextIdentifier(packageValue.IntegrationCheckpoint, 'integration checkpoint')
        : null,
      writeBoundary: planArray(packageValue.WriteBoundary, 'write boundary')
        .map((item) => relativeRef(item, 'write boundary')),
      evidenceDestination: relativeRef(packageValue.EvidenceDestination, 'evidence destination'),
      acceptanceCriteria: planTextList(packageValue.AcceptanceCriteria, {
        maxChars: 800,
        field: 'acceptance criterion',
      }),
      evidenceRequirements: planArray(packageValue.EvidenceRequirements, 'evidence requirement')
        .map((item) => ({
          claim: planText(item?.claim, 800, 'evidence requirement claim'),
          type: planText(item?.type, 160, 'evidence requirement type'),
          statePredicate: planText(item?.state_predicate, 300, 'evidence requirement predicate'),
          required: item?.required === true,
        })),
      stylePreflight: {
        phase: String(style.phase || ''),
        styleBibleId: style.style_bible_id ? gameContextIdentifier(style.style_bible_id, 'style bible id') : null,
        styleBibleDigest: style.style_bible_hash ? digest(style.style_bible_hash, 'style bible digest') : null,
        feedbackRevision: style.feedback_revision
          ? planText(style.feedback_revision, 160, 'feedback revision')
          : null,
        lockStatus: String(style.lock_status || ''),
      },
      capabilityBindings: planArray(packageValue.CapabilityBindings, 'capability binding')
        .map((item) => ({
          capabilityId: gameContextIdentifier(item?.capability_id, 'capability id'),
          version: planText(item?.version, 100, 'capability version'),
          digest: digest(item?.digest, 'capability digest'),
          status: String(item?.status || ''),
        })),
    },
  };
}

export function buildGameContextRuntime(state, task) {
  return {
    authority: 'operational-projection-only',
    runState: String(state?.state || ''),
    taskState: String(task?.state || ''),
    attempt: Number.isInteger(task?.attempt) ? task.attempt : 0,
    dependencies: gameContextIdentifiers(task?.dependencies || [], 'dependency'),
    blockedBy: gameContextIdentifiers(task?.blocked_by || [], 'blocker'),
    buildDigest: `sha256:${sha256(JSON.stringify({
      gitSha: String(state?.build?.git_sha || ''),
      artifactId: String(state?.build?.artifact_id || ''),
      engineVersion: String(state?.build?.engine_version || ''),
      dirty: state?.build?.dirty === true,
    }))}`,
    nextSafeAction: gameContextSafeText(state?.next_safe_action || '', 500, 'next safe action'),
  };
}
