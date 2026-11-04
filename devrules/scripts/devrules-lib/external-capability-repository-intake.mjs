import crypto from 'node:crypto';

export const REPOSITORY_INTAKE_TYPE = 'devrules-external-repository-intake';
export const REPOSITORY_INTAKE_DIRECTORY = 'integrations/external-capability-providers/repository-intakes';
const DOMAINS = new Set(['devrules', 'workrules', 'autogrowth', 'traderules', 'jax-skills']);
const STATES = new Set(['pending', 'candidate', 'reference-only', 'rejected', 'disabled']);
const MODES = new Set(['direct-use', 'bounded-adapter', 'method-absorption', 'reference-only']);
const DENIED = new Set(['rejected', 'disabled']);
const LOCKED = new Set([...DENIED, 'reference-only']);
const ID = /^[a-z0-9][a-z0-9._:-]{0,119}$/;
const SHA = /^[a-f0-9]{40}$/;
const AUTHORITY = Object.freeze({ researchOnly: true, installAuthorized: false,
  executionAuthorized: false, credentialsAuthorized: false, networkAuthorized: false,
  productionAuthorized: false, publicationAuthorized: false, tradingAuthorized: false });

function object(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => !keys.includes(key))) throw new Error(`${label}: invalid shape`);
}
function text(value, label, max = 1000) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\r\n\0]/.test(value)) {
    throw new Error(`${label}: expected bounded non-empty text`);
  }
  return value;
}
function strings(value, label, { min = 0, max = 40, ids = false, textLimit = 500 } = {}) {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Error(`${label}: invalid array`);
  value.forEach((item) => { text(item, label, textLimit); if (ids && !ID.test(item)) throw new Error(`${label}: invalid id`); });
  if (new Set(value).size !== value.length) throw new Error(`${label}: duplicate values`);
  return value;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}
export function repositoryIntakeDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')}`;
}
function privateData(value) {
  if (/(?:^|[\s("'=:\[])(?:\/(?:Users|Volumes|private|var|tmp|home|mnt)\/|[A-Za-z]:\\\\Users\\\\)/m.test(JSON.stringify(value))) throw new Error('intake may not contain private device paths');
  if (/(?:github_pat_|gh[pousr]_|sk-)[A-Za-z0-9_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/i.test(JSON.stringify(value))) {
    throw new Error('intake may not contain credentials');
  }
}

// URL scope stays opaque after owner/repository: branch names may contain slashes.
export function parseRepositorySource(requestedUrl) {
  text(requestedUrl, 'requestedUrl', 2000);
  if (/[\\\s]/.test(requestedUrl)) throw new Error('repository URL contains whitespace or backslashes');
  const url = new URL(requestedUrl);
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== 'github.com'
    || url.username || url.password || url.port) throw new Error('expected credential-free HTTPS github.com URL');
  if ([...url.searchParams.keys()].some((key) => /token|auth|key|secret|signature|credential/i.test(key))) {
    throw new Error('repository URL contains sensitive query data');
  }
  // Check original path as WHATWG parsing can otherwise silently normalize dot segments.
  const rawPath = requestedUrl.replace(/^https:\/\/[^/]+/i, '').split(/[?#]/)[0];
  const parts = rawPath.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
  if (parts.some((part) => part === '.' || part === '..' || /[\/\\\0]/.test(part))) throw new Error('invalid repository URL path');
  if (parts.length < 2) throw new Error('organization URL requires bounded enumeration of actual repositories');
  const owner = parts[0].toLowerCase();
  const name = parts[1].replace(/\.git$/i, '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(owner) || !/^[a-z0-9_.-]+$/.test(name) || ['.', '..'].includes(name)) {
    throw new Error('invalid repository identity');
  }
  if (parts.length > 2 && !['tree', 'blob', 'pull', 'issues', 'commit', 'releases'].includes(parts[2])) {
    throw new Error('unsupported repository sub-object; retain it in source acquisition, not an inferred capability');
  }
  return { sourceId: `github:${owner}/${name}`, repository: `https://github.com/${owner}/${name}`, requestedUrl };
}
export function repositoryIntakeFilename(sourceId) {
  const parsed = parseRepositorySource(`https://github.com/${String(sourceId).replace(/^github:/, '')}`);
  if (parsed.sourceId !== sourceId) throw new Error('non-canonical sourceId');
  return `${repositoryIntakeDigest(sourceId).slice(7)}.json`;
}

function validateCard(card) {
  object(card, ['capability', 'domains', 'platforms', 'useCases', 'triggers', 'excludedUseCases',
    'requiredProjectConstraints', 'excludedProjectConstraints', 'input', 'output', 'entrypoint',
    'mode', 'steps', 'verification', 'fallback', 'evidenceRefs'], 'capability card');
  if (typeof card.capability !== 'string' || !ID.test(card.capability)) throw new Error('capability card requires a neutral stable capability id');
  strings(card.domains, 'domains', { min: 1, ids: true });
  if (card.domains.some((domain) => !DOMAINS.has(domain))) throw new Error('unsupported domain');
  for (const key of ['platforms', 'useCases']) strings(card[key], key, { min: 1, ids: true });
  for (const key of ['excludedUseCases', 'requiredProjectConstraints', 'excludedProjectConstraints']) strings(card[key], key, { ids: true });
  strings(card.triggers, 'triggers', { min: 1 });
  strings(card.steps, 'steps', { min: 1, max: 12 });
  strings(card.evidenceRefs, 'evidenceRefs', { min: 1 });
  for (const key of ['input', 'output', 'entrypoint', 'verification', 'fallback']) text(card[key], key);
  if (!MODES.has(card.mode)) throw new Error('unsupported reuse mode');
  if (['direct-use', 'bounded-adapter'].includes(card.mode) && card.platforms.includes('any')) throw new Error('executable recipe requires explicit platforms');
  if (card.excludedUseCases.some((item) => card.useCases.includes(item))
    || card.excludedProjectConstraints.some((item) => card.requiredProjectConstraints.includes(item))) throw new Error('contradictory capability constraints');
}
function validateReview(review) {
  if (review === null) return;
  object(review, ['commit', 'license', 'evidenceRefs', 'capabilities'], 'review');
  if (!SHA.test(review.commit)) throw new Error('review requires a verified immutable Git commit');
  if (review.license !== null) text(review.license, 'license', 200);
  strings(review.evidenceRefs, 'review evidenceRefs', { min: 1 });
  if (!Array.isArray(review.capabilities) || review.capabilities.length > 40) throw new Error('review capabilities must be bounded');
  review.capabilities.forEach(validateCard);
  if (new Set(review.capabilities.map((card) => card.capability)).size !== review.capabilities.length) throw new Error('duplicate review capabilities');
}
export function validateRepositoryIntake(record) {
  object(record, ['schemaVersion', 'recordType', 'sourceId', 'repository', 'distribution', 'requestedUrls',
    'disposition', 'reason', 'reviews', 'providerRefs', 'createdAt', 'updatedAt', 'digest'], 'intake');
  if (record.schemaVersion !== 1 || record.recordType !== REPOSITORY_INTAKE_TYPE) throw new Error('unsupported intake schema');
  const source = parseRepositorySource(record.repository);
  if (source.sourceId !== record.sourceId || source.repository !== record.repository) throw new Error('intake identity mismatch');
  if (!['universal', 'device-local'].includes(record.distribution)) throw new Error('invalid distribution');
  strings(record.requestedUrls, 'requestedUrls', { min: 1, max: 100, textLimit: 2000 });
  if (record.requestedUrls.some((url) => parseRepositorySource(url).sourceId !== record.sourceId)) throw new Error('requested URL belongs to another repository');
  if (!STATES.has(record.disposition)) throw new Error('invalid disposition');
  text(record.reason, 'reason');
  if (!Array.isArray(record.reviews) || record.reviews.length > 40) throw new Error('reviews must be bounded');
  if (record.disposition === 'pending' && record.reviews.length) throw new Error('pending intake cannot contain reviewed capabilities');
  record.reviews.forEach((review) => { if (review === null) throw new Error('null persisted review'); validateReview(review); });
  if (['candidate', 'reference-only'].includes(record.disposition) && !record.reviews.length) throw new Error('reviewed disposition requires evidence');
  strings(record.providerRefs, 'providerRefs', { ids: true });
  for (const key of ['createdAt', 'updatedAt']) if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record[key]) || !Number.isFinite(Date.parse(record[key]))) throw new Error('invalid timestamp');
  if (record.updatedAt < record.createdAt) throw new Error('updatedAt precedes createdAt');
  const { digest, ...semantic } = record;
  if (digest !== repositoryIntakeDigest(semantic)) throw new Error('intake digest mismatch');
  privateData(record);
  return record;
}
function seal(record) { const { digest: _digest, ...body } = record; return { ...body, digest: repositoryIntakeDigest(body) }; }

export function planRepositoryIntake(request, previous = null, now = new Date().toISOString()) {
  object(request, ['requestedUrl', 'intent', 'sourceRole', 'distribution', 'disposition', 'reason', 'review', 'providerRefs', 'persist'], 'intake request');
  privateData(request);
  if (request.persist !== undefined && typeof request.persist !== 'boolean') throw new Error('persist must be boolean');
  if (!['analyze', 'compare', 'absorb', 'reference', 'inspect'].includes(request.intent)) throw new Error('explicit normalized research intent required');
  if (!['external-source', 'task-target'].includes(request.sourceRole)) throw new Error('explicit source role required');
  if (request.persist === false || request.sourceRole === 'task-target' || request.intent === 'inspect') {
    return { status: 'excluded', changed: false, record: null, authority: { ...AUTHORITY } };
  }
  const source = parseRepositorySource(request.requestedUrl);
  const distribution = request.distribution ?? 'universal';
  if (!['universal', 'device-local'].includes(distribution)) throw new Error('invalid distribution');
  const disposition = request.disposition ?? 'pending';
  if (!STATES.has(disposition)) throw new Error('invalid disposition');
  const review = request.review == null ? null : structuredClone(request.review);
  validateReview(review);
  if (review) {
    review.evidenceRefs.sort();
    review.capabilities.sort((left, right) => left.capability.localeCompare(right.capability));
    for (const card of review.capabilities) {
      for (const key of ['domains', 'platforms', 'useCases', 'triggers', 'excludedUseCases',
        'requiredProjectConstraints', 'excludedProjectConstraints', 'evidenceRefs']) card[key].sort();
    }
  }
  if (['candidate', 'reference-only'].includes(disposition) && !review) throw new Error('cannot mark unread source as reviewed');
  if (disposition === 'pending' && review) throw new Error('pending receipt cannot assert reviewed capabilities');
  text(request.reason, 'reason');
  strings(request.providerRefs ?? [], 'providerRefs', { ids: true });
  if (previous) {
    validateRepositoryIntake(previous);
    if (previous.sourceId !== source.sourceId || previous.distribution !== distribution) throw new Error('intake identity or distribution conflict');
  }
  const record = previous ? structuredClone(previous) : {
    schemaVersion: 1, recordType: REPOSITORY_INTAKE_TYPE, sourceId: source.sourceId,
    repository: source.repository, distribution, requestedUrls: [], disposition, reason: request.reason,
    reviews: [], providerRefs: [], createdAt: now, updatedAt: now,
  };
  record.requestedUrls = [...new Set([...record.requestedUrls, source.requestedUrl])].sort();
  if (!previous || !DENIED.has(previous.disposition)) {
    // An inaccessible repeat must not demote previously reviewed knowledge.
    if (!previous || (disposition !== 'pending'
      && (previous.disposition !== 'reference-only' || disposition === 'reference-only' || DENIED.has(disposition)))) {
      record.disposition = disposition; record.reason = request.reason;
    }
    if (review) {
      const previousRevision = record.reviews.findLast((item) => item.commit === review.commit);
      if (previousRevision) {
        review.evidenceRefs = [...new Set([...previousRevision.evidenceRefs, ...review.evidenceRefs])].sort();
        review.capabilities = [...new Map([...previousRevision.capabilities, ...review.capabilities]
          .map((card) => [card.capability, card])).values()].sort((left, right) => left.capability.localeCompare(right.capability));
      }
      if (!record.reviews.some((item) => repositoryIntakeDigest(item) === repositoryIntakeDigest(review))) record.reviews.push(review);
    }
    record.providerRefs = [...new Set([...record.providerRefs, ...(request.providerRefs ?? [])])].sort();
  }
  if (previous && repositoryIntakeDigest(seal(record)) === repositoryIntakeDigest(previous)) {
    return { status: LOCKED.has(previous.disposition) ? 'retained-exclusion' : 'unchanged', changed: false, record: previous, authority: { ...AUTHORITY } };
  }
  record.updatedAt = now;
  const result = validateRepositoryIntake(seal(record));
  return { status: LOCKED.has(result.disposition) ? 'retained-exclusion' : previous ? 'updated' : 'recorded',
    changed: true, record: result, authority: { ...AUTHORITY } };
}

export function discoverRepositoryIntakes(records, query) {
  object(query, ['domain', 'platform', 'capability', 'useCase', 'task', 'projectConstraints', 'excludedSourceIds', 'limit', 'distribution'], 'discovery query');
  if (!DOMAINS.has(query.domain)) throw new Error('discovery requires a known domain');
  if (!query.capability && !query.useCase && !query.task) throw new Error('discovery requires task purpose, capability or use case');
  for (const key of ['platform', 'capability', 'useCase']) if (query[key] !== undefined && (typeof query[key] !== 'string' || !ID.test(query[key]))) throw new Error(`invalid query ${key}`);
  if (query.task !== undefined) text(query.task, 'task', 2000);
  const constraints = new Set(strings(query.projectConstraints ?? [], 'projectConstraints', { ids: true }));
  const limit = query.limit ?? 5;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new Error('limit must be 1..20');
  if (!Array.isArray(records) || records.length > 1000) throw new Error('intake set must be bounded');
  if (query.distribution !== undefined && !['universal', 'device-local'].includes(query.distribution)) throw new Error('invalid discovery distribution');
  // Scope filters select returned knowledge, not which existing decisions apply.
  records.forEach(validateRepositoryIntake);
  const blockedSources = new Set(strings(query.excludedSourceIds ?? [], 'excludedSourceIds', { max: 1000 }));
  const referenceOnly = new Set();
  const localCapabilities = new Set();
  for (const record of records) {
    if (DENIED.has(record.disposition)) blockedSources.add(record.sourceId);
    if (record.disposition === 'reference-only') referenceOnly.add(record.sourceId);
    if (record.distribution === 'device-local') {
      for (const card of record.reviews.at(-1)?.capabilities ?? []) {
        localCapabilities.add(`${record.sourceId}:${card.capability}`);
      }
    }
  }
  const candidates = [];
  const excluded = [];
  for (const record of records) {
    if (blockedSources.has(record.sourceId)) { excluded.push({ sourceId: record.sourceId, reason: 'existing-owner-exclusion' }); continue; }
    if (query.distribution && record.distribution !== query.distribution) continue;
    // Last review is current research scope. Earlier versions remain available for explicit investigation, never runtime promotion.
    const review = record.reviews.at(-1);
    if (!review) continue;
    for (const card of review.capabilities) {
      if (record.distribution === 'universal' && localCapabilities.has(`${record.sourceId}:${card.capability}`)) continue;
      if (!card.domains.includes(query.domain)) continue;
      if (query.platform && !card.platforms.includes(query.platform) && !card.platforms.includes('any')) continue;
      if (query.useCase && card.excludedUseCases.includes(query.useCase)) continue;
      if (card.excludedProjectConstraints.some((item) => constraints.has(item))) continue;
      if (query.capability && card.capability !== query.capability) continue;
      if (query.useCase && !card.useCases.includes(query.useCase)) continue;
      const task = (query.task ?? '').toLocaleLowerCase('en-US');
      const lexical = card.triggers.some((trigger) => trigger.toLocaleLowerCase('en-US').split(/\s+/).every((term) => task.includes(term)));
      if (!query.capability && !query.useCase && !lexical) continue;
      const mode = referenceOnly.has(record.sourceId) ? 'reference-only' : card.mode;
      candidates.push({ sourceId: record.sourceId, repository: record.repository, distribution: record.distribution,
        reviewedCommit: review.commit, intakeDigest: record.digest, providerRefs: record.providerRefs,
        sourceDisposition: referenceOnly.has(record.sourceId) ? 'reference-only' : record.disposition,
        reuse: { ...structuredClone(card), mode }, match: query.capability || query.useCase ? 'task-facets' : 'trigger-text',
        missingPrerequisites: card.requiredProjectConstraints.filter((item) => !constraints.has(item)),
        status: 'research-only', nextStep: ['method-absorption', 'reference-only'].includes(mode)
          ? 'Read bounded source evidence; apply only the relevant method within current task authority.'
          : 'Check existing adoption, domain binding and exact current-device realization; execute through the existing owner only when authorized.',
        authority: { ...AUTHORITY } });
    }
  }
  candidates.sort((a, b) => a.missingPrerequisites.length - b.missingPrerequisites.length || a.sourceId.localeCompare(b.sourceId) || a.reuse.capability.localeCompare(b.reuse.capability));
  return { status: candidates.length ? 'research-candidates' : 'no-research-match', readOnly: true,
    candidates: candidates.slice(0, limit), truncated: candidates.length > limit, excluded, authority: { ...AUTHORITY } };
}
