const EPISODE_KEYS = Object.freeze([
  'episodeId',
  'problemFingerprint',
  'category',
  'theme',
  'signature',
  'symptom',
  'environment',
  'causalStatus',
  'rootCause',
  'hypotheses',
  'recovery',
  'betterFirstCheck',
  'counterexamples',
  'observedAt',
  'devrulesRuntime',
]);

function selectedFields(value, keys) {
  return Object.fromEntries(keys.filter((key) => value?.[key] !== undefined).map((key) => [key, value[key]]));
}

export function compactRetrospectiveEpisodes(values = []) {
  const seen = new Set();
  const output = [];
  for (const episode of Array.isArray(values) ? values : []) {
    const projectRefs = [];
    for (const projectRef of [...new Set(episode?.projectRefs || [])].sort()) {
      const key = `${projectRef}:${episode?.problemFingerprint || ''}:${episode?.causalStatus || 'unresolved'}:${episode?.rootCause || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      projectRefs.push(projectRef);
    }
    if (!projectRefs.length) continue;
    output.push({ ...selectedFields(episode, EPISODE_KEYS), projectRefs });
  }
  return output;
}

export function compactRetrospectiveCandidate(candidate = {}) {
  const confirmedEpisodes = (candidate.episodes || []).filter((episode) => episode.causalStatus === 'confirmed');
  const {
    episodes,
    signals,
    familyRefs,
    projectLabels,
    executionCoverage,
    ...retained
  } = candidate;
  return {
    ...retained,
    executionCoverage: executionCoverage
      ? Object.fromEntries(Object.entries(executionCoverage).filter(([key]) => key !== 'chainRefs'))
      : executionCoverage,
    confirmedEpisodeCount: candidate.confirmedEpisodeCount ?? confirmedEpisodes.length,
    confirmedBetterFirstCheck: candidate.confirmedBetterFirstCheck
      || confirmedEpisodes[0]?.betterFirstCheck
      || '',
  };
}

export function compactRetrospectiveCandidates(values = []) {
  return (Array.isArray(values) ? values : []).map(compactRetrospectiveCandidate);
}
