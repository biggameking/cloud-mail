import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  sha256,
} from '../retrospective-privacy.mjs';
import {
  GAME_PRODUCTION_MEMORY_LANES,
  createProjectMemoryBundle,
} from './contract.mjs';
import {
  discoverProjectMemory,
  recordProjectMemoryBundle,
} from './projection.mjs';

export const GAME_PRODUCTION_MEMORY_PROFILE = 'game.production@1';
export const GAME_PRODUCTION_OBSERVATION_ROOT = 'docs/production-memory/observations';
const SOURCE_MAX_BYTES = 16 * 1024;
const RUNTIME_MAX_BYTES = 4 * 1024 * 1024;
const TEXT_FIELDS = Object.freeze([
  'problem',
  'context',
  'root_cause',
  'pattern',
  'counterexample',
  'regression_guard',
]);
const OBSERVATION_FIELDS = new Set([
  'schema_version',
  'observation_id',
  'project_id',
  ...TEXT_FIELDS,
  'evidence_ids',
  'memory_profile',
  'memory_lane',
  'subject_ids',
  'supersedes_observation_ids',
  'retention_class',
  'confidence',
  'expires_at',
  'promotion_status',
  'global_skill_mutation_allowed',
  'created_at',
]);

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function identifier(value, field) {
  const text = String(value || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(text)) {
    throw new Error(`game production memory ${field} is invalid`);
  }
  return text;
}

function digest(value, field) {
  const text = String(value || '');
  if (!/^sha256:[a-f0-9]{64}$/.test(text)) throw new Error(`game production memory ${field} is invalid`);
  return text;
}

function timestamp(value, field) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(text) || !Number.isFinite(Date.parse(text))) {
    throw new Error(`game production memory ${field} is invalid`);
  }
  return text;
}

function boundedText(value, field) {
  const text = String(value || '').trim();
  if (!text || text.length > 1_600) throw new Error(`game production memory ${field} must contain 1-1600 characters`);
  return text;
}

async function readBoundedFile(filePath, maxBytes) {
  const state = await fs.lstat(filePath).catch((error) => {
    if (error?.code === 'ENOENT') throw new Error(`game production memory source is missing: ${path.basename(filePath)}`);
    throw error;
  });
  if (state.isSymbolicLink() || !state.isFile()) throw new Error('game production memory source must be a regular file');
  if (state.size <= 0 || state.size > maxBytes) throw new Error(`game production memory source exceeds its ${maxBytes}-byte boundary`);
  return fs.readFile(filePath, 'utf8');
}

async function readJson(filePath, maxBytes = RUNTIME_MAX_BYTES) {
  const raw = await readBoundedFile(filePath, maxBytes);
  try {
    return { raw, value: JSON.parse(raw) };
  } catch {
    throw new Error(`game production memory source is not valid JSON: ${path.basename(filePath)}`);
  }
}

function privacyIssues(raw) {
  const issues = assertNoKnownSecrets(raw);
  const redacted = redactRetrospectiveText(raw, { maxChars: Math.max(80, raw.length + 1) });
  if (redacted.redactionCount > 0) issues.push('private-or-redacted-content');
  return [...new Set(issues)];
}

function normalizeObservation(value, sourceName, now) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('game production observation must be an object');
  const unknownFields = Object.keys(value).filter((field) => !OBSERVATION_FIELDS.has(field));
  if (unknownFields.length) throw new Error(`game production observation contains unsupported fields: ${unknownFields.join(', ')}`);
  const missingFields = [...OBSERVATION_FIELDS].filter((field) => !Object.hasOwn(value, field));
  if (missingFields.length) throw new Error(`game production observation is missing fields: ${missingFields.join(', ')}`);
  if (value.schema_version !== '1.0.0') throw new Error('game production observation schema_version is unsupported');
  const observationId = identifier(value.observation_id, 'observation_id');
  if (`${observationId}.json` !== sourceName) throw new Error('game production observation identity does not match its filename');
  const projectId = identifier(value.project_id, 'project_id');
  const texts = Object.fromEntries(TEXT_FIELDS.map((field) => [field, boundedText(value[field], field)]));
  const evidenceIds = [...new Set((Array.isArray(value.evidence_ids) ? value.evidence_ids : [])
    .map((item) => identifier(item, 'evidence_id')))];
  if (!evidenceIds.length || evidenceIds.length > 24) throw new Error('game production observation requires 1-24 evidence identities');
  if (!['low', 'medium', 'high'].includes(value.confidence)) throw new Error('game production observation confidence is invalid');
  if (value.promotion_status !== 'project_only' || value.global_skill_mutation_allowed !== false) {
    throw new Error('game production observation must remain project-only and cannot mutate governing Skills');
  }
  const createdAt = timestamp(value.created_at, 'created_at');
  const expiresAt = timestamp(value.expires_at, 'expires_at');
  if (Date.parse(createdAt) > now + 5 * 60_000) throw new Error('game production observation validFrom is in the future');
  if (Date.parse(expiresAt) <= now) throw new Error('game production observation is expired');
  const lane = String(value.memory_lane);
  if (!GAME_PRODUCTION_MEMORY_LANES.includes(lane)) throw new Error('game production observation memory_lane is invalid');
  const profile = String(value.memory_profile);
  if (profile !== GAME_PRODUCTION_MEMORY_PROFILE) throw new Error('game production observation memory_profile is unsupported');
  if (!Array.isArray(value.subject_ids) || value.subject_ids.length === 0 || value.subject_ids.length > 32) {
    throw new Error('game production observation subject_ids is invalid');
  }
  const subjectIds = [...new Set(value.subject_ids.map((item) => identifier(item, 'subject_id')))];
  if (subjectIds.length !== value.subject_ids.length
    || ![observationId, projectId, ...evidenceIds].every((item) => subjectIds.includes(item))) {
    throw new Error('game production observation subjects do not cover its observation, project, and evidence identities');
  }
  if (!Array.isArray(value.supersedes_observation_ids) || value.supersedes_observation_ids.length > 16) {
    throw new Error('game production observation supersedes_observation_ids is invalid');
  }
  const supersedesObservationIds = [...new Set(value.supersedes_observation_ids
    .map((item) => identifier(item, 'superseded observation')))]
    .filter((item) => item.startsWith('OBS-') && item !== observationId)
    .slice(0, 16);
  if (supersedesObservationIds.length !== value.supersedes_observation_ids.length) {
    throw new Error('game production observation supersession identities are invalid');
  }
  const retentionClass = String(value.retention_class);
  if (!['hot', 'cold', 'archive', 'ephemeral'].includes(retentionClass)) {
    throw new Error('game production observation retention_class is invalid');
  }
  return {
    ...texts,
    observationId,
    projectId,
    evidenceIds,
    confidence: value.confidence,
    createdAt,
    expiresAt,
    lane,
    profile,
    subjectIds,
    supersedesObservationIds,
    retentionClass,
  };
}

function assertAuthorityChain({ observation, config, state, handoff, manifest }) {
  if (config?.project?.id !== observation.projectId || state?.project_id !== observation.projectId
    || handoff?.project?.id !== observation.projectId || manifest?.project_id !== observation.projectId) {
    throw new Error('game production memory project identity drifted across its runtime sources');
  }
  if (config?.authority?.plan_skill !== 'plan-game-production'
    || config?.authority?.runner_skill !== 'run-game-production'
    || handoff?.gate_owner !== 'plan-game-production') {
    throw new Error('game production memory requires plan-game-production to remain the fact and gate authority');
  }
  for (const policy of ['no_project_acceptance', 'no_skill_mutation', 'no_git_or_release_authority']) {
    if (config?.policies?.[policy] !== true) throw new Error(`game production memory runtime policy ${policy} is not enforced`);
  }
  if (state?.authority !== 'operational_projection_only' || manifest?.authority !== 'candidate_evidence_only') {
    throw new Error('game production memory sources do not declare candidate-only operational authority');
  }
  const handoffId = identifier(handoff?.handoff_id, 'plan handoff id');
  const baselineDigest = digest(handoff?.plan_baseline?.digest, 'plan baseline digest');
  if (state?.plan_handoff_id !== handoffId || state?.plan_baseline_hash !== baselineDigest) {
    throw new Error('game production memory runtime state drifted from the plan handoff');
  }
  return { handoffId, baselineDigest };
}

function verifiedEvidence(observation, manifest) {
  const evidenceById = new Map((Array.isArray(manifest?.evidence) ? manifest.evidence : [])
    .map((item) => [item?.evidence_id, item]));
  return observation.evidenceIds.map((evidenceId) => {
    const evidence = evidenceById.get(evidenceId);
    if (!evidence) throw new Error(`game production memory evidence is not registered: ${evidenceId}`);
    if (evidence.valid !== true || evidence.invalid_reason) {
      throw new Error(`game production memory evidence is not verified: ${evidenceId}`);
    }
    if (!evidence.metrics?.last_verified_at || !evidence.metrics?.last_verified_by) {
      throw new Error(`game production memory evidence lacks verification provenance: ${evidenceId}`);
    }
    const artifactDigest = String(evidence.artifact_sha256 || '');
    if (!/^[a-f0-9]{64}$/.test(artifactDigest)) {
      throw new Error(`game production memory evidence digest is invalid: ${evidenceId}`);
    }
    return { evidenceId, artifactDigest: `sha256:${artifactDigest}` };
  });
}

function buildIdentityDigest(state) {
  const build = state?.build || {};
  return `sha256:${sha256(JSON.stringify({
    gitSha: String(build.git_sha || ''),
    artifactId: String(build.artifact_id || ''),
    engineVersion: String(build.engine_version || ''),
    dirty: build.dirty === true,
  }))}`;
}

export async function createGameProductionMemoryBundle(cwd, input, options = {}) {
  const discovery = await discoverProjectMemory(cwd);
  if (!discovery.active) throw new Error('game production memory requires initialized repository project memory');
  const expectedRoot = path.join(discovery.root, GAME_PRODUCTION_OBSERVATION_ROOT);
  const inputPath = path.resolve(discovery.root, String(input || ''));
  const [expectedState, inputState] = await Promise.all([
    fs.lstat(expectedRoot).catch(() => null),
    fs.lstat(inputPath).catch(() => null),
  ]);
  if (expectedState?.isSymbolicLink() || (expectedState && !expectedState.isDirectory())) {
    throw new Error('game production memory observation root is unsafe');
  }
  if (inputState?.isSymbolicLink()) throw new Error('game production memory input cannot be a symbolic link');
  const [realExpectedRoot, realInput] = await Promise.all([
    fs.realpath(expectedRoot).catch(() => expectedRoot),
    fs.realpath(inputPath).catch(() => inputPath),
  ]);
  if (!inside(discovery.root, realExpectedRoot)
    || !inside(realExpectedRoot, realInput)
    || path.dirname(realInput) !== realExpectedRoot) {
    throw new Error(`game production memory input must be directly inside ${GAME_PRODUCTION_OBSERVATION_ROOT}`);
  }
  const source = await readJson(realInput, SOURCE_MAX_BYTES);
  const sourcePrivacyIssues = privacyIssues(source.raw);
  if (sourcePrivacyIssues.length) {
    throw new Error(`game production memory source contains prohibited private data: ${sourcePrivacyIssues.join(', ')}`);
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const observation = normalizeObservation(source.value, path.basename(realInput), now);
  const runtimeRoot = path.join(discovery.root, 'docs', 'production-runtime');
  const [configFile, stateFile, handoffFile, manifestFile] = await Promise.all([
    readJson(path.join(runtimeRoot, 'runtime-config.json')),
    readJson(path.join(runtimeRoot, 'run-state.json')),
    readJson(path.join(runtimeRoot, 'plan-handoff.json')),
    readJson(path.join(runtimeRoot, 'evidence-manifest.json')),
  ]);
  const authority = assertAuthorityChain({
    observation,
    config: configFile.value,
    state: stateFile.value,
    handoff: handoffFile.value,
    manifest: manifestFile.value,
  });
  const evidence = verifiedEvidence(observation, manifestFile.value);
  const sourceDigest = `sha256:${sha256(source.raw)}`;
  const evidenceRefs = [sourceDigest, ...evidence.map(({ artifactDigest }) => artifactDigest)];
  const sourceRef = path.relative(discovery.root, realInput).split(path.sep).join('/');
  return createProjectMemoryBundle({
    projectId: discovery.projectId,
    source: {
      kind: 'domain-bridge',
      sourceDigest,
      evidenceRefs,
      host: 'run-game-production',
    },
    checkpoint: {
      goal: 'Preserve a reviewed game-production learning candidate without changing game plan authority.',
      currentState: observation.problem,
      completed: [
        `Observed pattern: ${observation.pattern}`,
        `Root-cause candidate: ${observation.root_cause}`,
      ],
      constraints: [
        `Counterexample: ${observation.counterexample}`,
        `Regression guard: ${observation.regression_guard}`,
        'The plan remains the sole owner of game facts, progress, maturity, and gate decisions.',
      ],
      openLoops: [`Revalidate or supersede this candidate before ${observation.expiresAt}.`],
      nextActions: ['Retrieve this candidate only when its game-production lane and subjects match the active task.'],
    },
    candidates: [{
      kind: 'lesson',
      text: `In ${observation.context}, ${observation.pattern} Root-cause candidate: ${observation.root_cause}`,
      scope: `game.production:${observation.lane}`,
      confidence: observation.confidence,
      evidenceRefs,
    }],
    retrievalHints: [
      GAME_PRODUCTION_MEMORY_PROFILE,
      observation.lane,
      observation.observationId,
      ...observation.subjectIds,
    ],
    domain: {
      profile: observation.profile,
      lane: observation.lane,
      sourceRef,
      sourceObservationId: observation.observationId,
      subjectIds: observation.subjectIds,
      evidenceIds: observation.evidenceIds,
      supersedesObservationIds: observation.supersedesObservationIds,
      validFrom: observation.createdAt,
      expiresAt: observation.expiresAt,
      retentionClass: observation.retentionClass,
      provenance: {
        planHandoffId: authority.handoffId,
        planBaselineDigest: authority.baselineDigest,
        evidenceManifestDigest: `sha256:${sha256(manifestFile.raw)}`,
        buildDigest: buildIdentityDigest(stateFile.value),
      },
    },
    createdAt: observation.createdAt,
  });
}

export async function bridgeGameProductionMemory(cwd, input, options = {}) {
  const bundle = await createGameProductionMemoryBundle(cwd, input, options);
  const recorded = await recordProjectMemoryBundle(cwd, bundle, options);
  return {
    schemaVersion: 1,
    command: 'memory bridge',
    status: recorded.status,
    profile: GAME_PRODUCTION_MEMORY_PROFILE,
    authority: 'candidate-only',
    projectId: recorded.projectId,
    bundleId: recorded.bundleId,
    source: {
      ref: bundle.domain.sourceRef,
      digest: bundle.source.sourceDigest,
      observationId: bundle.domain.sourceObservationId,
    },
    lane: bundle.domain.lane,
    subjectCount: bundle.domain.subjectIds.length,
    evidenceCount: bundle.domain.evidenceIds.length,
    repositoryTruthMutation: 'none',
  };
}
