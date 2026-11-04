import { stableRef } from './retrospective-privacy.mjs';

export function renderRetrospectiveSuggestion(candidate, generatedAt) {
  const suggestedChange = candidate.semanticReview?.minimalChange || candidate.recommendation;
  const confirmedEpisodes = (candidate.episodes || []).filter((episode) => episode.causalStatus === 'confirmed');
  const confirmedEpisodeCount = candidate.confirmedEpisodeCount ?? confirmedEpisodes.length;
  const confirmedBetterFirstCheck = candidate.confirmedBetterFirstCheck || confirmedEpisodes[0]?.betterFirstCheck;
  const metadata = JSON.stringify({
    schemaVersion: 1,
    candidateId: candidate.candidateId,
    problemFingerprint: candidate.problemFingerprint
      || stableRef('problem', `${candidate.category}:${candidate.theme}:${candidate.signature || 'general'}`),
    category: candidate.category,
    theme: candidate.theme,
    signature: candidate.signature || 'general',
    enforcement: 'advisory',
    promotionId: candidate.promotion?.promotionId || '',
  });
  return `<!-- DEVRULES:RETROSPECTIVE-CANDIDATE:${candidate.candidateId} -->
<!-- DEVRULES:EVOLUTION-METADATA:${metadata} -->
## ${generatedAt.slice(0, 10)} - Retrospective candidate ${candidate.category}/${candidate.theme}/${candidate.signature || 'general'}

- Observed in: ${candidate.familyCount} task families across ${candidate.projectCount} project identities.
- Pattern: Repeated ${candidate.category} evidence in the ${candidate.theme} boundary.
- Suggested template change: ${suggestedChange}
- Confidence: ${candidate.confidence}.
- Enforcement: advisory; this candidate is not an automatic hard rule.
- Outcome evidence: ${candidate.promotion?.outcomeEvidence || 'recorded by the governed promotion command'}.
- Rollback identity: ${candidate.promotion?.rollbackIdentity || 'recorded by the governed promotion command'}.
- Confirmed causal episodes: ${confirmedEpisodeCount}.
- Better first check: ${confirmedBetterFirstCheck || 'Reproduce the smallest operation and compare environment state before changing implementation.'}
- Local evidence: ${candidate.observationCount} redacted observations; raw transcripts and private identities were not promoted.
`;
}
