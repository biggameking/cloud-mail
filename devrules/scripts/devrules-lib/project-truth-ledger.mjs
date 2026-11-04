import { assertNoKnownSecrets } from './retrospective-privacy.mjs';

export const PROJECT_TRUTH_START = '<!-- DEVRULES:PROJECT-TRUTH-LEDGER-START -->';
export const PROJECT_TRUTH_END = '<!-- DEVRULES:PROJECT-TRUTH-LEDGER-END -->';

export const PROJECT_TRUTH_KINDS = new Set([
  'requirement',
  'preference',
  'external-fact',
  'observed-fact',
  'decision',
  'constraint',
  'non-goal',
  'inference',
]);
export const PROJECT_TRUTH_AUTHORITIES = new Set([
  'current-user',
  'product-owner',
  'approved-source',
  'repository',
  'runtime',
  'provider',
  'agent-inference',
]);
export const PROJECT_TRUTH_VERIFICATIONS = new Set([
  'direct',
  'owner-declared',
  'observed',
  'inferred',
  'unverified',
]);
export const PROJECT_TRUTH_STATES = new Set([
  'active',
  'clarified',
  'superseded',
  'satisfied',
  'stale',
  'conflict',
]);
export const PROJECT_TRUTH_FRESHNESS = new Set([
  'durable',
  'verify-before-use',
  'snapshot',
]);

function cleanInline(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeRelations(value) {
  const items = Array.isArray(value)
    ? value
    : String(value || '').split(',');
  return [...new Set(items.map(cleanInline).filter((item) => item && item !== 'none'))];
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

export function validTruthTimestamp(value) {
  if (typeof value !== 'string' || !value) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

export function positiveTruthMaxAge(value) {
  if (!['number', 'string'].includes(typeof value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeProjectTruthEntry(raw) {
  return {
    id: cleanInline(raw.id).toUpperCase(),
    title: cleanInline(raw.title),
    kind: cleanInline(raw.kind).toLowerCase(),
    claim: cleanInline(raw.claim),
    authority: cleanInline(raw.authority).toLowerCase(),
    verification: cleanInline(raw.verification).toLowerCase(),
    scope: cleanInline(raw.scope),
    state: cleanInline(raw.state).toLowerCase(),
    freshness: cleanInline(raw.freshness).toLowerCase(),
    source: cleanInline(raw.source),
    sourceRef: cleanInline(raw.sourceRef || raw['source-ref']),
    resolver: cleanInline(raw.resolver),
    observedAt: cleanInline(raw.observedAt || raw['observed-at']),
    freshnessMaxAgeHours: positiveTruthMaxAge(raw.freshnessMaxAgeHours ?? raw['freshness-max-age-hours']),
    lastConfirmed: cleanInline(raw.lastConfirmed || raw['last-confirmed']),
    lastValidatedAt: cleanInline(raw.lastValidatedAt || raw['last-validated-at']),
    supersedes: normalizeRelations(raw.supersedes),
    consequence: cleanInline(raw.consequence),
    relations: normalizeRelations(raw.relations),
  };
}

export function validateProjectTruthEntry(raw) {
  const entry = normalizeProjectTruthEntry(raw);
  const issues = [];
  if (!/^PT-\d{3,}$/.test(entry.id)) issues.push('id must match PT-001');
  if (!entry.title) issues.push('title is required');
  if (!PROJECT_TRUTH_KINDS.has(entry.kind)) issues.push(`unsupported kind: ${entry.kind || 'empty'}`);
  if (!entry.claim) issues.push('claim is required');
  if (!PROJECT_TRUTH_AUTHORITIES.has(entry.authority)) issues.push(`unsupported authority: ${entry.authority || 'empty'}`);
  if (!PROJECT_TRUTH_VERIFICATIONS.has(entry.verification)) issues.push(`unsupported verification: ${entry.verification || 'empty'}`);
  if (!entry.scope) issues.push('scope is required');
  if (!PROJECT_TRUTH_STATES.has(entry.state)) issues.push(`unsupported state: ${entry.state || 'empty'}`);
  if (!PROJECT_TRUTH_FRESHNESS.has(entry.freshness)) issues.push(`unsupported freshness: ${entry.freshness || 'empty'}`);
  if (!entry.source) issues.push('source is required');
  if (!validDate(entry.lastConfirmed)) issues.push('lastConfirmed must be a real YYYY-MM-DD date');
  if (!entry.consequence) issues.push('consequence is required');
  if (
    [PROJECT_TRUTH_START, PROJECT_TRUTH_END, '<!--', '-->'].some((token) => (
      JSON.stringify(entry).includes(token)
    ))
  ) {
    issues.push('managed-ledger control markers are not allowed in entry fields');
  }
  if (entry.kind === 'inference' && (
    entry.authority !== 'agent-inference'
    || entry.verification !== 'inferred'
  )) {
    issues.push('inference entries require agent-inference authority and inferred verification');
  }
  if (entry.kind === 'observed-fact' && (
    !['approved-source', 'repository', 'runtime', 'provider'].includes(entry.authority)
    || entry.verification !== 'observed'
  )) {
    issues.push('observed-fact entries require an observable authority and observed verification');
  }
  if (
    ['external-fact', 'observed-fact'].includes(entry.kind)
    && entry.state === 'active'
    && entry.freshness !== 'durable'
    && !entry.resolver
  ) {
    if (!validTruthTimestamp(entry.observedAt)) issues.push('volatile active facts require an ISO observedAt or a resolver');
    if (!entry.sourceRef) issues.push('volatile active facts require sourceRef or a resolver');
    if (!entry.freshnessMaxAgeHours) issues.push('volatile active facts require freshnessMaxAgeHours or a resolver');
  }
  if (entry.kind === 'decision' && !validTruthTimestamp(entry.lastValidatedAt)) {
    issues.push('decision entries require an ISO lastValidatedAt');
  }
  if (entry.state === 'conflict' && entry.relations.length === 0) {
    issues.push('conflict entries require at least one related truth id');
  }
  if (entry.relations.includes(entry.id)) issues.push('an entry cannot relate to itself');
  if (entry.supersedes.includes(entry.id)) issues.push('an entry cannot supersede itself');
  if (entry.kind !== 'decision' && entry.supersedes.length) issues.push('only decision entries can supersede decisions');
  const secretIssues = assertNoKnownSecrets(JSON.stringify(entry));
  if (secretIssues.length) issues.push(`contains private or secret material: ${secretIssues.join(', ')}`);
  return { entry, issues };
}

function renderEntry(entry) {
  return `### ${entry.id} — ${entry.title}

- Kind: ${entry.kind}
- Claim: ${entry.claim}
- Authority: ${entry.authority}
- Verification: ${entry.verification}
- Scope: ${entry.scope}
- State: ${entry.state}
- Freshness: ${entry.freshness}
- Source: ${entry.source}
${entry.sourceRef ? `- Source ref: ${entry.sourceRef}\n` : ''}${entry.resolver ? `- Resolver: ${entry.resolver}\n` : ''}${entry.observedAt ? `- Observed at: ${entry.observedAt}\n` : ''}${entry.freshnessMaxAgeHours ? `- Freshness max age hours: ${entry.freshnessMaxAgeHours}\n` : ''}- Last confirmed: ${entry.lastConfirmed}
${entry.kind === 'decision' ? `- Last validated at: ${entry.lastValidatedAt}\n- Supersedes: ${entry.supersedes.length ? entry.supersedes.join(', ') : 'none'}\n` : ''}- Consequence: ${entry.consequence}
- Relations: ${entry.relations.length ? entry.relations.join(', ') : 'none'}`;
}

export function renderProjectTruthLedger(entries) {
  const ordered = [...entries].sort((left, right) => left.id.localeCompare(right.id, 'en'));
  const body = ordered.length
    ? ordered.map(renderEntry).join('\n\n')
    : '_No reconciled truth claims yet._';
  return `${PROJECT_TRUTH_START}\n${body}\n${PROJECT_TRUTH_END}`;
}

const LEDGER_FIELDS = new Set([
  'kind', 'claim', 'authority', 'verification', 'scope', 'state', 'freshness', 'source',
  'source-ref', 'resolver', 'observed-at', 'freshness-max-age-hours', 'last-confirmed',
  'last-validated-at', 'supersedes', 'consequence', 'relations',
]);

function parseFieldLines(body, id, issues) {
  const result = {};
  for (const line of body.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.match(/^- ([A-Za-z][A-Za-z -]+):\s*(.*)$/);
    if (!match) {
      issues.push(`${id}: unparsed ledger content`);
      continue;
    }
    const key = match[1].trim().toLowerCase().replace(/\s+/g, '-');
    if (!LEDGER_FIELDS.has(key)) issues.push(`${id}: unknown ledger field ${key}`);
    if (Object.hasOwn(result, key)) issues.push(`${id}: duplicate ledger field ${key}`);
    result[key] = match[2].trim();
  }
  return result;
}

export function parseProjectTruthLedger(content) {
  const start = content.indexOf(PROJECT_TRUTH_START);
  const end = content.indexOf(PROJECT_TRUTH_END);
  if (start === -1 || end === -1 || end <= start
    || content.split(PROJECT_TRUTH_START).length !== 2
    || content.split(PROJECT_TRUTH_END).length !== 2) {
    return { entries: [], issues: ['managed Truth Ledger markers are missing or invalid'] };
  }
  const managed = content.slice(start + PROJECT_TRUTH_START.length, end).trim();
  if (!managed || managed === '_No reconciled truth claims yet._') return { entries: [], issues: [] };
  const headings = [...managed.matchAll(/^###\s+(PT-\d{3,})\s+—\s+(.+)$/gm)];
  const entries = [];
  const issues = [];
  const ids = new Set();
  if (!headings.length || managed.slice(0, headings[0].index).trim()) {
    issues.push('unparsed content in managed Truth Ledger');
  }
  for (let index = 0; index < headings.length; index += 1) {
    const match = headings[index];
    if (ids.has(match[1])) issues.push(`${match[1]}: duplicate id`);
    ids.add(match[1]);
    const bodyStart = match.index + match[0].length;
    const bodyEnd = headings[index + 1]?.index ?? managed.length;
    const fields = parseFieldLines(managed.slice(bodyStart, bodyEnd), match[1], issues);
    const validation = validateProjectTruthEntry({
      id: match[1],
      title: match[2],
      kind: fields.kind,
      claim: fields.claim,
      authority: fields.authority,
      verification: fields.verification,
      scope: fields.scope,
      state: fields.state,
      freshness: fields.freshness,
      source: fields.source,
      sourceRef: fields['source-ref'],
      resolver: fields.resolver,
      observedAt: fields['observed-at'],
      freshnessMaxAgeHours: fields['freshness-max-age-hours'],
      lastConfirmed: fields['last-confirmed'],
      lastValidatedAt: fields['last-validated-at'],
      supersedes: fields.supersedes,
      consequence: fields.consequence,
      relations: fields.relations,
    });
    entries.push(validation.entry);
    for (const issue of validation.issues) issues.push(`${validation.entry.id || 'unknown'}: ${issue}`);
  }
  const headingCount = (managed.match(/^###\s+/gm) || []).length;
  if (headingCount !== headings.length) issues.push('one or more ledger headings do not match the required PT-ID format');
  return { entries, issues };
}

// Shared by audit and the proposed reconcile result, before any file write.
export function validateProjectTruthGraph(entries) {
  const issues = [];
  const byId = new Map();
  const claims = new Set();
  for (const entry of entries) {
    if (byId.has(entry.id)) issues.push(`${entry.id}: duplicate id`);
    byId.set(entry.id, entry);
    const key = `${entry.scope.toLowerCase()}\0${entry.claim.toLowerCase()}`;
    if (claims.has(key)) issues.push(`${entry.id}: duplicate claim and scope`);
    claims.add(key);
  }
  for (const entry of entries) {
    for (const relation of entry.relations) {
      if (!byId.has(relation)) issues.push(`${entry.id}: unknown relation ${relation}`);
    }
    for (const superseded of entry.supersedes) {
      if (!byId.has(superseded)) issues.push(`${entry.id}: unknown superseded decision ${superseded}`);
      else if (byId.get(superseded).kind !== 'decision') issues.push(`${entry.id}: supersedes non-decision ${superseded}`);
    }
  }
  // Walk iteratively so an arbitrarily long valid history cannot overflow the stack.
  const completed = new Set();
  for (const entry of entries) {
    if (completed.has(entry.id)) continue;
    const visiting = new Set();
    const stack = [{ id: entry.id, leaving: false }];
    while (stack.length) {
      const item = stack.pop();
      if (item.leaving) {
        visiting.delete(item.id);
        completed.add(item.id);
      } else if (visiting.has(item.id)) {
        issues.push(`${item.id}: decision supersedes cycle`);
      } else if (!completed.has(item.id) && byId.has(item.id)) {
        visiting.add(item.id);
        stack.push({ id: item.id, leaving: true });
        for (const id of byId.get(item.id).supersedes) stack.push({ id, leaving: false });
      }
    }
  }
  const supersededIds = new Set(entries.flatMap((entry) => (
    entry.kind === 'decision' && ['active', 'clarified'].includes(entry.state) ? entry.supersedes : []
  )));
  const activeDecisionIndex = entries
    .filter((entry) => entry.kind === 'decision' && ['active', 'clarified'].includes(entry.state) && !supersededIds.has(entry.id))
    .map((entry) => ({ id: entry.id, scope: entry.scope, claim: entry.claim, lastValidatedAt: entry.lastValidatedAt }));
  const scopes = new Map();
  for (const decision of activeDecisionIndex) {
    const key = decision.scope.toLowerCase();
    if (scopes.has(key)) issues.push(`${decision.id}: duplicate active decision scope with ${scopes.get(key)}`);
    scopes.set(key, decision.id);
  }
  return { issues, activeDecisionIndex };
}
