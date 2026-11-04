import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicWrite, ensureDirectory, readJson, resolveRepositoryPath, withDirectoryLock } from '../project-lifecycle-control/safe-files.mjs';
import { actor, digest, firstUsePacket, list, METHODS, object, text, validateContract, choice } from './contract.mjs';
import { evaluateReview, experienceDecision, validateFirstUse } from './evaluation.mjs';

export const EXPERIENCE_STATE = '.devrules/product-experience/state.json';

class EvidenceChangedError extends Error {}

function activeCriteria(state, beforeIndex = state.rounds.length) {
  const criteria = structuredClone(state.contract.criteria);
  for (const amendment of state.amendments) {
    const index = state.rounds.findIndex((round) => round.id === amendment.roundId);
    if (index >= beforeIndex) continue;
    const item = criteria.find((entry) => entry.id === amendment.criterionId);
    item.claim = amendment.claim;
    item.method = amendment.method;
  }
  return criteria;
}

function validateAmendment(state, input) {
  object(input, ['roundId', 'reviewer', 'criterionId', 'claim', 'method', 'reason', 'sourceRef'], 'criterion amendment');
  const round = state.rounds.find((entry) => entry.id === input.roundId);
  if (!round?.review?.results.some((item) => item.criterionId === input.criterionId && item.validity === 'inadequate')) throw new Error('criterion revision needs an independently observed inadequate-criterion finding');
  actor(input.reviewer, round.producerId, 'amendment reviewer');
  text(input.claim, 'amended claim'); text(input.reason, 'amendment reason');
  choice(input.method, METHODS, 'amended method');
  const criterion = state.contract.criteria.find((item) => item.id === input.criterionId);
  const outcome = state.contract.outcomes.find((item) => item.id === criterion.outcomeId);
  if (input.sourceRef !== outcome.sourceRef) throw new Error('criterion revision must retain the original requirement authority');
  return structuredClone(input);
}

async function fileEvidence(repo, relative, { sourceReadback = false } = {}) {
  const resolved = await resolveRepositoryPath(repo, relative, { mustExist: !sourceReadback, file: true, label: 'experience evidence' });
  if (!resolved.exists) return { path: resolved.normalized, sha256: null };
  const stat = await fs.stat(resolved.target);
  if (stat.size > 20 * 1024 * 1024) throw new Error('experience evidence exceeds 20 MiB; use a bounded capture');
  return { path: resolved.normalized, sha256: `sha256:${createHash('sha256').update(await fs.readFile(resolved.target)).digest('hex')}` };
}

async function verifyFiles(repo, entries, options = {}) {
  for (const entry of entries) {
    const current = await fileEvidence(repo, entry.path, options);
    if (current.sha256 !== entry.sha256) throw new EvidenceChangedError(`experience evidence changed: ${entry.path}`);
  }
}

export async function readExperienceState(repo, { verifyArtifacts = true } = {}) {
  const resolved = await resolveRepositoryPath(repo, EXPERIENCE_STATE, { file: true });
  if (!resolved.exists) return null;
  const state = await readJson(resolved.target);
  if (state.schemaVersion !== 1 || state.recordType !== 'product-experience-state' || state.contractDigest !== digest(validateContract(state.contract))) throw new Error('experience state contract binding is invalid');
  list(state.rounds, 'rounds', { empty: true });
  list(state.amendments, 'amendments', { empty: true }).forEach((item) => validateAmendment(state, item));
  const prefix = { ...state, rounds: [] };
  for (const round of state.rounds) {
    const phase = state.contract.phases.find((item) => item.id === round.phaseId);
    if (!phase || digest(firstUsePacket(state.contract, phase, round.candidate, round.id)) !== round.packetDigest) throw new Error('experience first-use packet binding is invalid');
    const criteria = activeCriteria(state, prefix.rounds.length).filter((item) => phase.criterionIds.includes(item.id));
    if (digest(criteria) !== digest(round.criteria)) throw new Error('experience round criterion revision binding is invalid');
    if (round.observation) {
      validateFirstUse(round.observation, round, state.contract);
      if (digest(round.observation) !== round.observationDigest) throw new Error('sealed first-use observation was changed');
      if (verifyArtifacts) await verifyFiles(repo, round.observation.journeys.flatMap((item) => item.artifacts), { sourceReadback: true });
    }
    if (round.review && digest(evaluateReview(round.review.input, round, prefix)) !== digest(round.review)) throw new Error('experience review does not replay');
    prefix.rounds.push(round);
  }
  return state;
}

async function prepareRound(repo, state, input) {
  object(input, ['phaseId', 'producerId', 'candidate'], 'prepare');
  text(input.producerId, 'producerId');
  const phase = state.contract.phases.find((item) => item.id === input.phaseId);
  if (!phase) throw new Error('unknown phase; changing an anchored product contract requires an explicit product decision');
  const prior = state.rounds.at(-1);
  object(input.candidate, ['id', 'entry', 'environment', 'sourcePaths'], 'candidate');
  for (const key of ['id', 'entry', 'environment']) text(input.candidate[key], `candidate.${key}`);
  list(input.candidate.sourcePaths, 'candidate.sourcePaths');
  const sources = [];
  for (const relative of input.candidate.sourcePaths) sources.push(await fileEvidence(repo, relative));
  // Keep all previously declared build inputs in the candidate snapshot. A
  // later phase cannot silently drop an earlier file from freshness checks.
  for (const relative of new Set(state.rounds.flatMap((round) => round.candidate.sources.map((entry) => entry.path)))) {
    if (!sources.some((entry) => entry.path === relative)) sources.push(await fileEvidence(repo, relative, { sourceReadback: true }));
  }
  sources.sort((a, b) => a.path.localeCompare(b.path));
  if (prior && !prior.review && !prior.invalidated) {
    // A genuine build change can interrupt first use. Retain its observations
    // as counterevidence instead of forcing a review of a no-longer-current build.
    const currentPriorSources = [];
    for (const entry of prior.candidate.sources) currentPriorSources.push(await fileEvidence(repo, entry.path, { sourceReadback: true }));
    if (digest(currentPriorSources) === digest(prior.candidate.sources)) throw new Error('finish the current independent review before preparing another round');
    prior.invalidated = { reason: 'source-changed-during-first-use', currentSourceDigest: digest(currentPriorSources) };
  }
  const candidate = { id: input.candidate.id, entry: input.candidate.entry, environment: input.candidate.environment, sources };
  const id = `experience-${state.rounds.length + 1}-${digest({ contract: state.contractDigest, candidate, phase: phase.id }).slice(7, 19)}`;
  const packet = firstUsePacket(state.contract, phase, candidate, id);
  const criteria = activeCriteria(state).filter((item) => phase.criterionIds.includes(item.id));
  const round = { id, phaseId: phase.id, producerId: input.producerId, candidate, packet, packetDigest: digest(packet), criteria, observation: null, review: null };
  state.rounds.push(round);
  return { roundId: id, packet, packetDigest: round.packetDigest };
}

async function observeRound(repo, state, input) {
  const round = state.rounds.at(-1);
  if (!round) throw new Error('prepare a first-use round before observing');
  const observation = validateFirstUse(input, round, state.contract);
  for (const journey of observation.journeys) {
    const artifacts = [];
    for (const artifact of journey.artifacts) {
      object(artifact, ['path', 'kind', 'sha256'], 'artifact');
      choice(artifact.kind, METHODS, 'artifact kind');
      const bound = await fileEvidence(repo, artifact.path);
      if (artifact.sha256 && artifact.sha256 !== bound.sha256) throw new Error('supplied evidence hash does not match current bytes');
      artifacts.push({ ...bound, kind: artifact.kind });
    }
    journey.artifacts = artifacts;
  }
  if (round.observation) {
    if (digest(observation) !== round.observationDigest) throw new Error('first-use observation is sealed; a correction needs a new observed round');
    return { status: 'unchanged', roundId: round.id };
  }
  await verifyFiles(repo, round.candidate.sources, { sourceReadback: true });
  round.observation = observation;
  round.observationDigest = digest(observation);
  return { roundId: round.id, observationDigest: round.observationDigest, criteriaForReview: round.criteria };
}

export async function runExperienceAction(repo, action, input, { apply = false } = {}) {
  const resolved = await resolveRepositoryPath(repo, EXPERIENCE_STATE, { file: true });
  const execute = async () => {
    let state = await readExperienceState(repo);
    let result = {};
    if (action === 'init') {
      const contract = validateContract(input);
      if (state && state.contractDigest !== digest(contract)) throw new Error('cannot silently replace the anchored product contract or erase its history');
      if (!state) state = { schemaVersion: 1, recordType: 'product-experience-state', contract, contractDigest: digest(contract), rounds: [], amendments: [] };
      result = { contractDigest: state.contractDigest };
    } else {
      if (!state) throw new Error('initialize the product experience contract first');
      if (action === 'prepare') result = await prepareRound(repo, state, input);
      else if (action === 'observe') result = await observeRound(repo, state, input);
      else if (action === 'review') {
        const round = state.rounds.at(-1);
        if (!round) throw new Error('prepare and observe a round before reviewing');
        await verifyFiles(repo, round.candidate.sources, { sourceReadback: true });
        const review = evaluateReview(input, round, state);
        if (round.review && digest(review) !== digest(round.review)) throw new Error('review is sealed; changed conclusions require a new observed round');
        round.review = review;
      } else if (action === 'revise') {
        const amendment = validateAmendment(state, input);
        if (state.rounds.at(-1)?.id !== amendment.roundId) throw new Error('revise the current inadequate criterion before preparing its retest');
        const existing = state.amendments.find((item) => item.roundId === amendment.roundId && item.criterionId === amendment.criterionId);
        if (existing && digest(existing) !== digest(amendment)) throw new Error('criterion amendment is sealed; new changes need new review evidence');
        if (!existing) state.amendments.push(amendment);
        result = { amendmentDigest: digest(amendment) };
      } else if (action !== 'status') throw new Error(`unknown experience action: ${action}`);
    }
    // Enforce the same bounded history contract before persisting as on read.
    // An exhausted capacity must not write a state that the next call rejects.
    list(state.rounds, 'rounds', { empty: true });
    list(state.amendments, 'amendments', { empty: true });
    const decision = experienceDecision(state);
    // A status read never accepts a candidate whose source changed after observation.
    const latest = state.rounds.at(-1);
    if (latest) await verifyFiles(repo, latest.candidate.sources, { sourceReadback: true });
    if (apply && action !== 'status') await atomicWrite(resolved.target, `${JSON.stringify(state, null, 2)}\n`);
    return { schemaVersion: 1, command: `experience ${action}`, applied: apply && action !== 'status', ...result, decision };
  };
  if (!apply || action === 'status') return execute();
  const directory = path.dirname(resolved.target);
  await ensureDirectory(directory);
  return withDirectoryLock(path.join(directory, '.lock'), execute);
}

export async function currentExperienceDecision(repo) {
  let state;
  try { state = await readExperienceState(repo); }
  catch (error) {
    if (!(error instanceof EvidenceChangedError)) throw error;
    // The sealed state still replays, but its raw evidence no longer matches.
    // Keep that integrity failure scoped to dependent experience acceptance.
    state = await readExperienceState(repo, { verifyArtifacts: false });
    return { ...experienceDecision(state), status: 'review-required', action: 'review', evidenceIntegrity: 'changed', contract: state.contract, reason: `${error.message}; restore the original capture bytes before experience review. Independent lifecycle work remains available.` };
  }
  if (!state) return null;
  const latest = state.rounds.at(-1);
  if (latest) {
    try { await verifyFiles(repo, latest.candidate.sources, { sourceReadback: true }); }
    catch (error) {
      if (!(error instanceof EvidenceChangedError)) throw error;
      return { ...experienceDecision(state), status: 'review-required', action: 'review', sourceChanged: true, contract: state.contract, reason: 'The product changed after its last experience observation; reobserve the affected phase.' };
    }
  }
  return { ...experienceDecision(state), contract: state.contract };
}
