import { assertIntelligencePublicSafe } from './contract-core.mjs';
import { readGrowthState } from './growth-store.mjs';
import { learningSources, hasAdverseObservation } from './learning.mjs';
import { revalidateOutcomeArtifacts } from './outcome-verification.mjs';

const MAX_FEEDBACK_ITEMS = 8;
const MAX_TEXT = 1200;

function compact(value, max = MAX_TEXT) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function tokens(value) {
  return new Set(compact(value, 8000).toLowerCase().split(/[^\p{L}\p{N}._-]+/u).filter((entry) => entry.length >= 3));
}

function score(query, values) {
  if (!query.size) return 0;
  const candidate = tokens(values.join(' '));
  let matches = 0;
  for (const token of query) if (candidate.has(token)) matches += 1;
  return matches / Math.max(1, query.size);
}

function closedRealRows(state) {
  const observations = new Map(state.observations.map((entry) => [entry.observationId, entry]));
  const episodes = new Map(state.episodes.map((entry) => [entry.episodeId, entry]));
  return state.cycles.flatMap((cycle) => {
    if (cycle.state !== 'closed' || !cycle.outcomeObservationId || !cycle.episodeId) return [];
    const observation = observations.get(cycle.outcomeObservationId);
    const episode = episodes.get(cycle.episodeId);
    if (!observation || !episode || !observation.realObserved || observation.synthetic || observation.testFixture) return [];
    const sources=learningSources(state,observation.lessonKey);
    if(sources.observations.some(o=>hasAdverseObservation(o)||!o.realObserved)||sources.cycles.some(c=>['open','observing'].includes(c.state)))return [];
    return [{ cycle, observation, episode }];
  });
}

export async function loadExperienceFeedback(root, proposal = {}, options = {}) {
  const maxItems=options.maxItems??MAX_FEEDBACK_ITEMS;
  if(!Number.isInteger(maxItems)||maxItems<0||maxItems>MAX_FEEDBACK_ITEMS)throw new Error('maxItems must be an integer between 0 and 8');
  const { state, stateDigest } = await readGrowthState(root, options);
  const query = tokens([
    proposal.request,
    proposal.problem,
    ...(proposal.expectedOutcomes || []),
    ...(proposal.constraints || []),
  ].filter(Boolean).join(' '));
  const ranked = closedRealRows(state).map((row) => ({
    ...row,
    score: score(query, [
      row.episode.originalProblem,
      row.episode.reusableLesson,
      ...(row.episode.applicability || []),
      ...row.cycle.expectedOutcomes,
      ...row.observation.actualOutcomes,
    ]),
  })).sort((left, right) => right.score - left.score || right.episode.createdAt.localeCompare(left.episode.createdAt));

  const selected = ranked.filter((entry) => entry.score > 0 || query.size === 0).slice(0, maxItems);
  for(const row of selected)if(!await revalidateOutcomeArtifacts(root,row.observation,row.cycle))throw new Error('experience source artifacts no longer match');
  const relatedDecisions = selected.map(({ cycle, observation }) => compact(
    `${cycle.decisionId} | ${observation.classification} | option=${cycle.selectedOption} | context=${cycle.contextKey}`,
  ));
  const validatedExperience = selected.map(({ episode, observation }) => compact(
    `${episode.episodeId} | direction=${observation.direction} | lesson=${episode.reusableLesson || 'none'} | applicability=${(episode.applicability || []).join(', ') || 'unspecified'}`,
  ));
  const result = {
    schemaVersion: 1,
    stateDigest,
    relatedDecisions,
    validatedExperience,
    sourceEpisodeIds: selected.map((entry) => entry.episode.episodeId),
  };
  assertIntelligencePublicSafe(result);
  return result;
}
