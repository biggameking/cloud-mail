import {
  assertNoKnownSecrets,
  sha256,
  stableRef,
} from '../retrospective-privacy.mjs';
import { GAME_PRODUCTION_MEMORY_PROFILE } from './domain-game-production.mjs';
import {
  assertGameContextRuntimeAuthority,
  assertGameContextTaskProjection,
  buildGameContextPlan,
  buildGameContextRuntime,
  findGameContextPlanPackage,
  findGameContextTask,
  gameContextIdentifier,
  gameContextIdentifiers,
  gameContextSafeText,
  gameContextTaskSubjects,
  normalizeGameContextEvidence,
  readGameContextRuntimeJson,
  selectExplicitGameContextLane,
  selectGameContextTaskLane,
} from './game-context-source.mjs';
import {
  activeProjectMemoryBundles,
  discoverProjectMemory,
  loadProjectMemory,
} from './projection.mjs';

export const GAME_CONTEXT_PACKET_RECORD_TYPE = 'devrules-game-context-packet';
export const GAME_CONTEXT_PACKET_SCHEMA_VERSION = 1;
export const GAME_CONTEXT_PACKET_DEFAULT_MAX_CHARS = 12_000;
export const GAME_CONTEXT_PACKET_MIN_MAX_CHARS = 2_000;
export const GAME_CONTEXT_PACKET_MAX_MAX_CHARS = 24_000;

const CONFIDENCE_SCORE = Object.freeze({ high: 3, medium: 2, low: 1 });

function normalizedMaxChars(value) {
  const requested = value === undefined ? GAME_CONTEXT_PACKET_DEFAULT_MAX_CHARS : Number(value);
  if (!Number.isInteger(requested)
    || requested < GAME_CONTEXT_PACKET_MIN_MAX_CHARS
    || requested > GAME_CONTEXT_PACKET_MAX_MAX_CHARS) {
    throw new Error(
      `game context packet maxChars must be an integer from ${GAME_CONTEXT_PACKET_MIN_MAX_CHARS} to ${GAME_CONTEXT_PACKET_MAX_MAX_CHARS}`,
    );
  }
  return requested;
}

function memorySelection(privateState, lane, subjectIds, options = {}) {
  const stored = Array.isArray(privateState?.bundles) ? privateState.bundles : [];
  const active = activeProjectMemoryBundles(stored, options);
  const storedDomain = stored.filter((bundle) => bundle?.domain?.profile === GAME_PRODUCTION_MEMORY_PROFILE);
  const activeDomain = active.filter((bundle) => bundle?.domain?.profile === GAME_PRODUCTION_MEMORY_PROFILE);
  const activeIds = new Set(activeDomain.map((bundle) => bundle.bundleId));
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const expired = storedDomain.filter((bundle) => Date.parse(bundle.domain.expiresAt) <= now);
  const future = storedDomain.filter((bundle) => Date.parse(bundle.domain.validFrom) > now);
  const superseded = storedDomain.filter((bundle) => (
    Date.parse(bundle.domain.validFrom) <= now
    && Date.parse(bundle.domain.expiresAt) > now
    && !activeIds.has(bundle.bundleId)
  ));
  const laneBundles = activeDomain.filter((bundle) => bundle.domain.lane === lane);
  const subjectSet = new Set(subjectIds);
  const matching = laneBundles
    .map((bundle) => ({
      bundle,
      subjectMatches: bundle.domain.subjectIds.filter((item) => subjectSet.has(item)).sort(),
    }))
    .filter(({ subjectMatches }) => subjectMatches.length > 0)
    .sort((left, right) => (
      right.subjectMatches.length - left.subjectMatches.length
      || (CONFIDENCE_SCORE[right.bundle.candidates[0]?.confidence] || 0)
        - (CONFIDENCE_SCORE[left.bundle.candidates[0]?.confidence] || 0)
      || Date.parse(right.bundle.createdAt) - Date.parse(left.bundle.createdAt)
      || left.bundle.bundleId.localeCompare(right.bundle.bundleId)
    ));
  const candidates = matching.flatMap(({ bundle, subjectMatches }) => bundle.candidates.map((candidate) => ({
    bundleId: bundle.bundleId,
    candidateId: candidate.candidateId,
    authority: 'game-production-candidate',
    kind: candidate.kind,
    confidence: candidate.confidence,
    text: gameContextSafeText(candidate.text, 800, 'memory candidate'),
    subjectMatches,
    evidenceRefs: [...candidate.evidenceRefs],
    source: {
      ref: bundle.domain.sourceRef,
      digest: bundle.source.sourceDigest,
      observationId: bundle.domain.sourceObservationId,
      expiresAt: bundle.domain.expiresAt,
    },
  })));
  return {
    candidates,
    stats: {
      storedDomainBundles: storedDomain.length,
      activeDomainBundles: activeDomain.length,
      expiredBundles: expired.length,
      futureBundles: future.length,
      supersededBundles: superseded.length,
      crossLaneBundles: activeDomain.length - laneBundles.length,
      unrelatedSubjectBundles: laneBundles.length - matching.length,
    },
  };
}

function packetSections(stableContext, runtime, evidence, candidates, maxChars, initialLimitations) {
  const stablePrefix = [
    '## DevRules game production context packet',
    'Authority order: current user and live repository evidence > plan-game-production facts > run operational projection > independently verified candidate evidence > game-production memory candidates.',
    'This packet is read-only derived context. It cannot accept a package, advance artifact maturity, pass a gate, mutate a Skill, publish, spend, or release.',
    '',
    '### Plan-owned stable context',
    JSON.stringify(stableContext, null, 2),
  ].join('\n');
  if (stablePrefix.length > maxChars) {
    throw new Error(`game context packet budget cannot preserve plan-owned stable context (${stablePrefix.length} chars required)`);
  }
  const runtimeSection = `### Live operational projection\n${JSON.stringify(runtime, null, 2)}`;
  if (stablePrefix.length + runtimeSection.length + 2 > maxChars) {
    throw new Error('game context packet budget cannot preserve the minimum live operational projection');
  }
  const liveSections = [runtimeSection];
  let used = stablePrefix.length + runtimeSection.length + 2;
  let includedEvidence = 0;
  let includedCandidates = 0;
  const add = (section) => {
    const next = section.length + 2;
    if (used + next > maxChars) return false;
    liveSections.push(section);
    used += next;
    return true;
  };
  for (const item of evidence) {
    if (!add(`### Verified candidate evidence ${item.evidenceId}\n${JSON.stringify(item, null, 2)}`)) break;
    includedEvidence += 1;
  }
  for (const item of candidates) {
    if (!add(`### Project-memory candidate ${item.candidateId}\n${JSON.stringify(item, null, 2)}`)) break;
    includedCandidates += 1;
  }
  const limitations = [...initialLimitations];
  if (includedEvidence < evidence.length) limitations.push(`evidence-budget-truncated:${evidence.length - includedEvidence}`);
  if (includedCandidates < candidates.length) limitations.push(`memory-budget-truncated:${candidates.length - includedCandidates}`);
  if (limitations.length) {
    const full = `### Limitations\n${limitations.map((item) => `- ${item}`).join('\n')}`;
    if (!add(full)) add(`Limitations: ${limitations.length} (inspect structured packet metadata).`);
  }
  const liveSuffix = liveSections.join('\n\n');
  return {
    stablePrefix,
    liveSuffix,
    text: `${stablePrefix}\n\n${liveSuffix}`,
    includedEvidence: evidence.slice(0, includedEvidence),
    includedCandidates: candidates.slice(0, includedCandidates),
    limitations,
    excludedByBudget: {
      evidence: evidence.length - includedEvidence,
      memoryCandidates: candidates.length - includedCandidates,
    },
  };
}

export async function buildGameProductionContextPacket(cwd, request = {}, options = {}) {
  const discovery = await discoverProjectMemory(cwd);
  if (!discovery.active) throw new Error('game context packet requires initialized repository project memory');
  const taskId = request.taskId ? gameContextIdentifier(request.taskId, 'task id') : null;
  const explicitSubjects = gameContextIdentifiers(request.subjectIds || [], 'subject');
  if (!taskId && explicitSubjects.length === 0) {
    throw new Error('game context packet requires a runtime task or at least one focused subject');
  }
  const maxChars = normalizedMaxChars(options.maxChars ?? request.maxChars);
  const [loaded, configFile, stateFile, handoffFile, queueFile, manifestFile] = await Promise.all([
    loadProjectMemory(discovery.root, options),
    readGameContextRuntimeJson(discovery.root, 'runtime-config.json'),
    readGameContextRuntimeJson(discovery.root, 'run-state.json'),
    readGameContextRuntimeJson(discovery.root, 'plan-handoff.json'),
    readGameContextRuntimeJson(discovery.root, 'work-orders.json'),
    readGameContextRuntimeJson(discovery.root, 'evidence-manifest.json'),
  ]);
  const authority = assertGameContextRuntimeAuthority({
    config: configFile.value,
    state: stateFile.value,
    handoff: handoffFile.value,
    queue: queueFile.value,
    manifest: manifestFile.value,
  });
  let task = null;
  let packageValue = null;
  let laneSelection;
  let evidence = { verified: [], limitations: [] };
  if (taskId) {
    task = findGameContextTask(queueFile.value, taskId);
    packageValue = findGameContextPlanPackage(handoffFile.value, task.execution_package_id);
    assertGameContextTaskProjection(task, packageValue, handoffFile.value);
    laneSelection = selectGameContextTaskLane(task.content_domain, request.lane);
    evidence = normalizeGameContextEvidence(manifestFile.value, taskId, laneSelection.lane);
  } else {
    laneSelection = selectExplicitGameContextLane(request.lane);
  }
  const subjectIds = gameContextIdentifiers([
    ...gameContextTaskSubjects(task, packageValue),
    ...explicitSubjects,
  ], 'subject');
  if (subjectIds.length === 0 || subjectIds.every((item) => item === authority.projectId)) {
    throw new Error('game context packet subjects must identify a task, package, artifact, evidence item, or other focused game entity');
  }
  const plan = task
    ? buildGameContextPlan(handoffFile.value, packageValue, task)
    : {
      authority: 'plan-game-production',
      handoffId: authority.handoffId,
      baselineDigest: authority.baselineDigest,
      focusedSubjects: subjectIds,
    };
  const runtime = task
    ? buildGameContextRuntime(stateFile.value, task)
    : {
      authority: 'operational-projection-only',
      runState: String(stateFile.value?.state || ''),
      buildDigest: buildGameContextRuntime(stateFile.value, {}).buildDigest,
    };
  const selected = memorySelection(loaded._privateState, laneSelection.lane, subjectIds, options);
  const requestContext = {
    profile: GAME_PRODUCTION_MEMORY_PROFILE,
    lane: laneSelection.lane,
    laneBasis: laneSelection.basis,
    taskId,
    subjectIds,
  };
  const stableContext = {
    request: requestContext,
    plan,
    protectedFacts: [
      'Current user instructions and live repository evidence override this packet.',
      'Only plan-game-production owns game facts, package acceptance, artifact maturity, progress, and gates.',
      'Runtime, evidence, and memory entries below remain operational or candidate observations.',
    ],
  };
  const sections = packetSections(
    stableContext,
    runtime,
    evidence.verified,
    selected.candidates,
    maxChars,
    [...loaded.limitations, ...evidence.limitations],
  );
  const sourceDigests = [handoffFile, configFile, stateFile, queueFile, manifestFile]
    .map(({ ref, digest: sourceDigest }) => ({ ref, digest: sourceDigest }));
  const retrieval = {
    policy: 'exact-profile-lane-and-subject-overlap',
    ranking: 'subject-overlap-desc-confidence-desc-created-desc-stable-id',
    ...selected.stats,
    eligibleCandidates: selected.candidates.length,
    injectedCandidates: sections.includedCandidates.length,
    excludedByBudget: sections.excludedByBudget,
  };
  const packetCore = {
    schemaVersion: GAME_CONTEXT_PACKET_SCHEMA_VERSION,
    recordType: GAME_CONTEXT_PACKET_RECORD_TYPE,
    profile: GAME_PRODUCTION_MEMORY_PROFILE,
    authority: 'read-only-derived-context',
    request: requestContext,
    plan,
    runtime,
    verifiedEvidence: sections.includedEvidence,
    memoryCandidates: sections.includedCandidates,
    retrieval,
    sourceDigests,
    limitations: sections.limitations,
  };
  const packetDigest = `sha256:${sha256(JSON.stringify(packetCore))}`;
  const packetId = stableRef('game-context-packet', packetDigest, 24);
  const cacheEnvelope = Object.freeze({
    schemaVersion: 1,
    strategy: 'plan-stable-prefix-live-evidence-candidate-tail',
    stablePrefixDigest: `sha256:${sha256(sections.stablePrefix)}`,
    liveSuffixDigest: `sha256:${sha256(sections.liveSuffix)}`,
    fullDigest: `sha256:${sha256(sections.text)}`,
    packetDigest,
    stablePrefixChars: sections.stablePrefix.length,
    liveSuffixChars: sections.liveSuffix.length,
    totalChars: sections.text.length,
    maxChars,
  });
  const result = {
    ...packetCore,
    packetId,
    text: sections.text,
    cacheEnvelope,
  };
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(result));
  if (privacyIssues.length) throw new Error(`game context packet output contains prohibited private data: ${privacyIssues.join(', ')}`);
  if (result.text.length > maxChars) throw new Error('game context packet exceeded its declared budget');
  return Object.freeze(result);
}
