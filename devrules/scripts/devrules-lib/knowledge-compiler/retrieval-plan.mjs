import { digestObject, stableClone } from './contract.mjs';
import {
  PRIVATE_ENTRY_STATES,
  validatePrivateKnowledgeCatalog,
} from './private-catalog.mjs';

const ALLOWED_STATES = new Set(PRIVATE_ENTRY_STATES);
const DEFAULT_ACTIVE_STATES = Object.freeze([
  'compiled',
  'candidate-reviewed',
  'eligible-for-promotion-review',
  'private-only',
]);
const AUTHORITY = Object.freeze({
  readRawContent: false,
  openPrivateLocator: false,
  mutateCatalog: false,
  mutateCandidate: false,
  installSkill: false,
  promote: false,
  project: false,
  publish: false,
  network: false,
  credentials: false,
  globalMutation: false,
  productionWrite: false,
});
const SECRET = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{16,}\b|\b(?:github_pat_|gh[oprsu]_)[A-Za-z0-9_]{16,}\b|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}\b/i;
const PRIVATE_PATH = /(^|[\s("'`=:\[])(?:\/(?:Users|home|mnt|private|var|tmp|Volumes)\/|[A-Za-z]:\\)/m;

function boundedLine(value, label, { nullable = false, max = 2000 } = {}) {
  if (nullable && value === null) return;
  if (
    typeof value !== 'string'
    || !value.trim()
    || value.length > max
    || /[\r\n\0]/.test(value)
    || SECRET.test(value)
    || PRIVATE_PATH.test(value)
  ) throw new Error(`${label} must be one bounded non-secret line`);
}

function normalizeSignal(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}._:-]+/gu, ' ')
    .trim();
}

function terms(value) {
  return [...new Set(
    normalizeSignal(value)
      .split(/\s+/u)
      .filter((term) => term.length >= 2),
  )];
}

function entryCorpus(entry) {
  return new Set(terms([entry.title, ...entry.targetTasks, ...entry.tags, entry.entryId].join(' ')));
}

function scoreEntry(entry, requestTerms, requestedTags) {
  const corpus = entryCorpus(entry);
  let score = 0;
  const reasons = [];
  for (const term of requestTerms) {
    if (corpus.has(term)) {
      score += 4;
      reasons.push(`matched term ${term}`);
    }
  }
  const entryTags = new Set(entry.tags.map(normalizeSignal));
  for (const tag of requestedTags) {
    if (entryTags.has(tag)) {
      score += 8;
      reasons.push(`matched tag ${tag}`);
    }
  }
  if (entry.state === 'eligible-for-promotion-review') score += 1;
  return { score, reasons };
}

export function planPrivateKnowledgeRetrieval({
  catalog,
  query,
  targetTask = null,
  tags = [],
  allowedStates = DEFAULT_ACTIVE_STATES,
  maxEntries = 5,
  maxContextBytes = 64 * 1024,
} = {}) {
  const catalogIssues = validatePrivateKnowledgeCatalog(catalog);
  if (catalogIssues.length) {
    throw new Error(`invalid private catalog:\n- ${catalogIssues.join('\n- ')}`);
  }
  boundedLine(query, 'query');
  boundedLine(targetTask, 'targetTask', { nullable: true, max: 500 });
  if (
    !Array.isArray(tags)
    || tags.length > 32
    || new Set(tags).size !== tags.length
  ) throw new Error('tags must be a bounded unique list');
  tags.forEach((tag, index) => boundedLine(tag, `tags[${index}]`, { max: 80 }));
  if (
    !Array.isArray(allowedStates)
    || allowedStates.length < 1
    || new Set(allowedStates).size !== allowedStates.length
    || allowedStates.some((state) => !ALLOWED_STATES.has(state))
  ) throw new Error('allowedStates is invalid');
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 50) {
    throw new Error('maxEntries must be between 1 and 50');
  }
  if (
    !Number.isSafeInteger(maxContextBytes)
    || maxContextBytes < 1024
    || maxContextBytes > 4 * 1024 * 1024
  ) throw new Error('maxContextBytes is invalid');

  const requestTerms = terms(`${query} ${targetTask || ''}`);
  const requestedTags = tags.map(normalizeSignal);
  if (new Set(requestedTags).size !== requestedTags.length) {
    throw new Error('tags must remain unique after normalization');
  }
  const stateSet = new Set(allowedStates);
  const ranked = catalog.entries
    .filter((entry) => stateSet.has(entry.state))
    .map((entry) => ({ entry, ...scoreEntry(entry, requestTerms, requestedTags) }))
    .filter((item) => item.score > 0)
    .sort((left, right) => (
      right.score - left.score
      || left.entry.entryId.localeCompare(right.entry.entryId)
    ));

  const selectedEntries = [];
  let estimatedContextBytes = 0;
  for (const item of ranked) {
    if (selectedEntries.length >= maxEntries) break;
    const estimate = 512
      + Buffer.byteLength(item.entry.title, 'utf8')
      + Buffer.byteLength(item.entry.targetTasks.join(' '), 'utf8')
      + Buffer.byteLength(item.entry.tags.join(' '), 'utf8');
    if (estimatedContextBytes + estimate > maxContextBytes) continue;
    estimatedContextBytes += estimate;
    selectedEntries.push({
      entryId: item.entry.entryId,
      entryDigest: item.entry.recordDigest,
      state: item.entry.state,
      candidateId: item.entry.candidateId,
      candidateBundleId: item.entry.candidateBundleId,
      contentLocator: item.entry.contentLocator,
      score: item.score,
      reasons: item.reasons,
      requestedAction: 'resolve-through-existing-private-owner',
    });
  }

  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-private-knowledge-retrieval-plan',
    catalogId: catalog.catalogId,
    catalogDigest: catalog.catalogDigest,
    queryDigest: digestObject({
      query: normalizeSignal(query),
      targetTask: normalizeSignal(targetTask),
      tags: [...requestedTags].sort(),
    }),
    status: selectedEntries.length ? 'matched' : 'no-match',
    selectedEntries,
    estimatedContextBytes,
    maxContextBytes,
    stopConditions: [
      'stop before opening raw content without the selected private-content owner',
      'stop if an entry digest or locator no longer matches the catalog',
      'stop if rights, confidentiality, egress or lifecycle state changed',
      'stop if the context budget would be exceeded',
    ],
    fallback: selectedEntries.length
      ? 'open only the selected bounded private artifact through its existing owner'
      : 'use ordinary source retrieval or request a narrower task; do not scan the whole private corpus',
    authority: { ...AUTHORITY },
  };
  return Object.freeze(stableClone({
    ...withoutId,
    planId: digestObject(withoutId),
  }));
}
