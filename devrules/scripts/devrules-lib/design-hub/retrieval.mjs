import {
  assertDesignHubPublicSafe,
  designHubDigest,
} from './contract.mjs';
import {
  validateDesignKnowledgeContract,
} from './knowledge-contract.mjs';
import { loadDesignKnowledgeRegistry } from './knowledge-registry.mjs';

import { normalized, tokens, unique, normalizeCatalog, projectEntries } from './retrieval-catalog.mjs';

function ontologyTerms(ontology, query) {
  const raw = normalized(query.query);
  const desired = new Set(query.desiredMechanisms.map(normalized));
  const matched = [];
  for (const entry of ontology.entries) {
    const aliases = [
      entry.id,
      entry.labels.en,
      entry.labels.zh,
      ...entry.aliases,
    ].map(normalized);
    if (desired.has(normalized(entry.id))
      || aliases.some((alias) => alias && (raw === alias || raw.includes(alias)))) {
      matched.push(entry);
    }
  }
  const canonical = unique(matched.flatMap((entry) => [entry.id, ...entry.concepts]));
  return {
    matched: matched.map((entry) => entry.id),
    terms: canonical.length
      ? canonical
      : unique([...tokens(query.query), ...query.desiredMechanisms]),
  };
}

function overlapScore(entry, terms, target, surfaceFamily, platforms) {
  const haystack = `${entry.searchText} ${normalized(entry.mechanisms.join(' '))} ${normalized(entry.fit.join(' '))}`;
  let score = 0;
  for (const term of terms) {
    const clean = normalized(term).replace(/^[a-z-]+:/, '');
    if (!clean) continue;
    if (haystack.includes(clean)) score += clean.length > 8 ? 80 : 45;
    else {
      for (const token of tokens(clean)) {
        if (token.length > 1 && haystack.includes(token)) score += 8;
      }
    }
  }
  if (entry.targetFit === 'direct') score += 90;
  else if (entry.targetFit === 'conditional') score += 25;
  if (entry.searchText.includes(normalized(target))) score += 30;
  if (surfaceFamily && entry.searchText.includes(normalized(surfaceFamily))) score += 20;
  for (const platform of platforms) {
    if (entry.searchText.includes(normalized(platform))) score += 8;
  }
  score += Math.floor(entry.priority / 10);
  return score;
}

function notForMatches(entry, queryText) {
  const queryTokens = new Set(tokens(queryText).filter((token) => token.length > 1));
  return entry.notFor.some((phrase) => {
    const normalizedPhrase = normalized(phrase);
    if (normalizedPhrase && normalized(queryText).includes(normalizedPhrase)) return true;
    const phraseTokens = tokens(phrase).filter((token) => token.length > 1);
    const hits = phraseTokens.filter((token) => queryTokens.has(token)).length;
    return phraseTokens.length >= 2 && hits >= Math.min(2, phraseTokens.length);
  });
}

function excludedMechanismMatches(entry, excluded) {
  const haystack = normalized(`${entry.id} ${entry.mechanisms.join(' ')} ${entry.searchText}`);
  return excluded.some((item) => {
    const clean = normalized(item).replace(/^[a-z-]+:/, '');
    return clean && haystack.includes(clean);
  });
}

function ownerRank(registry, entry) {
  const order = registry.rankingPolicy.ownerOrder;
  const index = order.indexOf(entry.owner);
  if (index >= 0) return index;
  if (entry.owner === 'project-authority') return -2;
  if (entry.owner === 'canonical-standard') return order.indexOf('canonical-standard');
  if (entry.owner === 'reference-only') return order.indexOf('reference-only');
  if (entry.owner === 'research-only' || entry.owner === 'benchmark-only') {
    return order.indexOf('research-only');
  }
  return order.length + 1;
}

function exclusionReason(entry, query, registry) {
  if (registry.rankingPolicy.excludedStatuses.includes(entry.status)
    || entry.adapterRisk === 'prohibited') {
    return 'blocked-status';
  }
  if (!query.includeResearch
    && registry.rankingPolicy.defaultExcludedStatuses.includes(entry.status)) {
    return 'research-opt-in-required';
  }
  if (entry.reviewAfter && entry.reviewAfter < query.asOf && !query.includeStale) {
    return 'stale-opt-in-required';
  }
  if (entry.targetFit === 'unsupported') return 'target-unsupported';
  const context = `${query.query} ${query.context.surfaceFamily} ${query.desiredMechanisms.join(' ')}`;
  if (notForMatches(entry, context)) return 'not-for-match';
  if (excludedMechanismMatches(entry, query.excludedMechanisms)) {
    return 'excluded-mechanism';
  }
  return '';
}

function assertReceiptInvariants(receipt, query) {
  const resultIds = receipt.results.map(({ id }) => id);
  const excludedIds = receipt.excluded.map(({ id }) => id);
  if (new Set(resultIds).size !== resultIds.length) {
    throw new Error('Design Hub knowledge results contain duplicate ids');
  }
  if (new Set(excludedIds).size !== excludedIds.length) {
    throw new Error('Design Hub knowledge exclusions contain duplicate ids');
  }
  if (receipt.results.some(({ adapterRisk }) => adapterRisk === 'prohibited')) {
    throw new Error('Design Hub prohibited knowledge entered results');
  }
  if (!query.includeResearch && receipt.results.some(({ status }) => (
    ['research-only', 'benchmark-only'].includes(status)
  ))) {
    throw new Error('Design Hub research-only knowledge entered default results');
  }
  const firstShared = receipt.results.findIndex(({ owner }) => owner !== 'project-authority');
  if (firstShared >= 0 && receipt.results.slice(firstShared).some(({ owner }) => (
    owner === 'project-authority'
  ))) {
    throw new Error('Design Hub project authority ordering is invalid');
  }
}

export function retrieveDesignKnowledgeFromLoaded(
  loaded,
  query,
  { projectContext = null } = {},
) {
  validateDesignKnowledgeContract('knowledge-query', query);
  if (!loaded.registry.queryPolicy.supportedTargets.includes(query.target)) {
    throw new Error('Design Hub knowledge target is unsupported');
  }
  if (!loaded.registry.queryPolicy.supportedLocales.includes(query.locale)) {
    throw new Error('Design Hub knowledge locale is unsupported');
  }
  const expansion = ontologyTerms(loaded.ontology, query);
  const entries = [
    ...projectEntries(projectContext, query),
    ...loaded.catalogs.flatMap((catalog) => normalizeCatalog(catalog, query.target)),
  ];
  const eligible = [];
  const excluded = [];
  for (const entry of entries) {
    const reason = exclusionReason(entry, query, loaded.registry);
    if (reason) {
      excluded.push({ id: entry.id, catalogId: entry.catalogId, reason });
      continue;
    }
    const score = overlapScore(
      entry,
      expansion.terms,
      query.target,
      query.context.surfaceFamily,
      query.context.platforms,
    );
    if (score <= Math.floor(entry.priority / 10) && expansion.terms.length) {
      excluded.push({
        id: entry.id,
        catalogId: entry.catalogId,
        reason: 'no-semantic-match',
      });
      continue;
    }
    eligible.push({ ...entry, score });
  }
  eligible.sort((left, right) => (
    ownerRank(loaded.registry, left) - ownerRank(loaded.registry, right)
    || right.score - left.score
    || right.priority - left.priority
    || left.id.localeCompare(right.id)
  ));
  const results = eligible
    .slice(0, Math.min(query.maxResults, loaded.registry.rankingPolicy.maximumResults))
    .map(({ searchText, reviewAfter, priority, ...entry }) => entry);
  const receipt = {
    schemaVersion: 1,
    queryId: query.queryId,
    queryDigest: designHubDigest(query),
    registryDigest: loaded.registryDigest,
    ontologyDigest: loaded.ontologyDigest,
    authority: { ...query.context },
    corpusDigests: {
      ...loaded.catalogDigests,
      ...(projectContext
        ? { 'project-authority': designHubDigest(projectContext) }
        : {}),
    },
    filters: {
      includeResearch: query.includeResearch,
      includeStale: query.includeStale,
      excludedStatuses: [...loaded.registry.rankingPolicy.excludedStatuses],
    },
    ranking: {
      policyVersion: 'deterministic-v1',
      deterministic: true,
      projectAuthorityFirst: true,
      notForExcludes: true,
    },
    results,
    excluded: excluded.sort((left, right) => (
      `${left.catalogId}:${left.id}`.localeCompare(`${right.catalogId}:${right.id}`)
    )),
    limitations: [
      'metadata-and-original-mechanism-index-only',
      'no-source-byte-ingestion',
      'no-network',
      'no-design-direction-generation',
      'project-authority-remains-decision-owner',
      'project-private-summaries-remain-local-and-must-not-enter-shared-git',
      ...(expansion.matched.length ? [] : ['no-ontology-alias-match']),
    ],
    status: results.length ? 'ready' : 'empty',
  };
  assertReceiptInvariants(receipt, query);
  validateDesignKnowledgeContract('knowledge-retrieval-receipt', receipt);
  assertDesignHubPublicSafe(receipt);
  return receipt;
}

export async function retrieveDesignKnowledge(templateRoot, query, options = {}) {
  const loaded = await loadDesignKnowledgeRegistry(templateRoot);
  return retrieveDesignKnowledgeFromLoaded(loaded, query, options);
}
