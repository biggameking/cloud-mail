import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  sha256,
  stableRef,
} from '../retrospective-privacy.mjs';
import { normalizeProjectMemoryDomain } from './game-production-contract.mjs';

export {
  GAME_PRODUCTION_MEMORY_LANES,
  PROJECT_MEMORY_DOMAIN_PROFILES,
  normalizeProjectMemoryDomain,
} from './game-production-contract.mjs';

export const PROJECT_MEMORY_SCHEMA_VERSION = 1;
export const PROJECT_MEMORY_RECORD_TYPE = 'devrules-project-memory-bundle';
export const PROJECT_MEMORY_PHASES = Object.freeze(['observation', 'reflection']);
export const PROJECT_MEMORY_SCOPE_KINDS = Object.freeze(['project', 'worktree', 'initiative', 'thread']);
export const PROJECT_MEMORY_CANDIDATE_KINDS = Object.freeze([
  'requirement',
  'preference',
  'external-fact',
  'observed-fact',
  'decision',
  'constraint',
  'non-goal',
  'lesson',
  'open-loop',
  'inference',
]);
export const PROJECT_MEMORY_CONFIDENCE = Object.freeze(['low', 'medium', 'high']);
export const PROJECT_MEMORY_DEFAULTS = Object.freeze({
  maxCheckpointChars: 6_000,
  maxCandidateChars: 800,
  maxCandidatesPerBundle: 16,
  maxRetrievalHints: 12,
  maxPrivateBundles: 128,
  maxCanonicalAssetChars: 8_000,
  maxLoadoutChars: 18_000,
  maxSearchResults: 8,
  maxSearchChars: 8_000,
  maxObservationChars: 5_000,
  reflectionBundleCount: 8,
  reflectionObservationChars: 12_000,
});

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value, maxChars) {
  const redacted = redactRetrospectiveText(value, { maxChars });
  const issues = assertNoKnownSecrets(redacted.text);
  if (issues.length) throw new Error(`project memory contains prohibited private data: ${issues.join(', ')}`);
  return redacted.text;
}

function cleanList(values, { maxItems = 16, maxChars = 600 } = {}) {
  const result = [];
  const seen = new Set();
  for (const value of Array.isArray(values) ? values : []) {
    const text = cleanText(typeof value === 'string' ? value : value?.text, maxChars);
    const key = text.toLocaleLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length >= maxItems) break;
  }
  return result;
}

function cleanEvidenceRefs(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim())
    .filter((value) => /^(?:ctx-msg-[a-f0-9]{24}-\d+|sha256:[a-f0-9]{64}|source-[a-f0-9]{16,64})$/.test(value)))]
    .slice(0, 32);
}

function cleanBundleRefs(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim())
    .filter((value) => /^pm-bundle-[a-f0-9]{24}$/.test(value)))]
    .slice(0, PROJECT_MEMORY_DEFAULTS.maxPrivateBundles);
}

export function normalizeMemoryScope(value = {}) {
  const scope = object(value) ? value : {};
  const kind = PROJECT_MEMORY_SCOPE_KINDS.includes(String(scope.kind || '').trim().toLowerCase())
    ? String(scope.kind).trim().toLowerCase()
    : 'project';
  const ref = String(scope.ref || '').trim();
  if (kind === 'project') return Object.freeze({ kind: 'project', ref: 'project' });
  if (!/^memory-scope-[a-f0-9]{16}$/.test(ref)) {
    throw new Error(`project memory ${kind} scope requires an anonymous memory-scope ref`);
  }
  return Object.freeze({ kind, ref });
}

export function memoryScopeForSession(projectId, sessionId, kind = 'thread') {
  const normalizedProjectId = String(projectId || '');
  if (!/^project-[a-f0-9]{16}$/.test(normalizedProjectId)) throw new Error('project memory projectId is invalid');
  if (!PROJECT_MEMORY_SCOPE_KINDS.includes(kind) || kind === 'project') return normalizeMemoryScope();
  const identity = String(sessionId || '').trim();
  if (!identity) return normalizeMemoryScope();
  return normalizeMemoryScope({
    kind,
    ref: stableRef('memory-scope', `${normalizedProjectId}\0${kind}\0${identity}`, 16),
  });
}

export function normalizeMemoryCheckpoint(value = {}) {
  const checkpoint = object(value) ? value : {};
  return Object.freeze({
    goal: cleanText(checkpoint.goal || '', 1_200),
    currentState: cleanText(checkpoint.currentState || checkpoint.current_state || '', 1_600),
    completed: Object.freeze(cleanList(checkpoint.completed, { maxItems: 12, maxChars: 600 })),
    constraints: Object.freeze(cleanList(checkpoint.constraints, { maxItems: 12, maxChars: 600 })),
    openLoops: Object.freeze(cleanList(checkpoint.openLoops || checkpoint.open_loops, { maxItems: 12, maxChars: 600 })),
    nextActions: Object.freeze(cleanList(checkpoint.nextActions || checkpoint.next_actions, { maxItems: 12, maxChars: 600 })),
  });
}

export function normalizeMemoryCandidate(value, index = 0, authority = 'conversation-candidate') {
  if (!object(value)) return null;
  const kind = String(value.kind || '').trim().toLowerCase();
  const text = cleanText(value.text || value.claim || '', PROJECT_MEMORY_DEFAULTS.maxCandidateChars);
  if (!PROJECT_MEMORY_CANDIDATE_KINDS.includes(kind) || !text) return null;
  const confidence = PROJECT_MEMORY_CONFIDENCE.includes(String(value.confidence || '').toLowerCase())
    ? String(value.confidence).toLowerCase()
    : 'low';
  const scope = cleanText(value.scope || 'project', 200) || 'project';
  const evidenceRefs = cleanEvidenceRefs(value.evidenceRefs || value.evidence_refs);
  return Object.freeze({
    candidateId: stableRef('pm-candidate', `${kind}\0${scope}\0${text.toLocaleLowerCase()}\0${index}`, 24),
    kind,
    text,
    scope,
    confidence,
    evidenceRefs: Object.freeze(evidenceRefs),
    authority,
    state: 'pending',
    destinationSuggestion: candidateDestination(kind),
  });
}

export function candidateDestination(kind) {
  if (['requirement', 'preference', 'external-fact', 'observed-fact', 'constraint', 'non-goal', 'inference'].includes(kind)) {
    return 'project-truth-candidate';
  }
  if (kind === 'decision') return 'decisions-candidate';
  if (kind === 'lesson') return 'lessons-candidate';
  return 'working-context';
}

function normalizeSource(value = {}) {
  const source = object(value) ? value : {};
  const sourceDigest = String(source.sourceDigest || source.source_digest || '');
  if (!/^sha256:[a-f0-9]{64}$/.test(sourceDigest)) throw new Error('project memory sourceDigest is invalid');
  return Object.freeze({
    kind: ['context-block', 'native-compaction', 'reflection', 'domain-bridge'].includes(source.kind) ? source.kind : 'context-block',
    sourceDigest,
    evidenceRefs: Object.freeze(cleanEvidenceRefs(source.evidenceRefs || source.evidence_refs)),
    bundleRefs: Object.freeze(cleanBundleRefs(source.bundleRefs || source.bundle_refs)),
    host: cleanText(source.host || 'unknown', 80) || 'unknown',
  });
}

export function createProjectMemoryBundle({
  projectId,
  source,
  checkpoint,
  candidates = [],
  retrievalHints = [],
  summary = '',
  phase = 'observation',
  scope = {},
  domain = null,
  createdAt = new Date().toISOString(),
} = {}) {
  const normalizedProjectId = String(projectId || '');
  if (!/^project-[a-f0-9]{16}$/.test(normalizedProjectId)) throw new Error('project memory projectId is invalid');
  const normalizedSource = normalizeSource(source);
  const normalizedPhase = PROJECT_MEMORY_PHASES.includes(String(phase || '').trim().toLowerCase())
    ? String(phase).trim().toLowerCase()
    : 'observation';
  const normalizedScope = normalizeMemoryScope(scope);
  const normalizedDomain = normalizeProjectMemoryDomain(domain);
  if (normalizedDomain && normalizedSource.kind !== 'domain-bridge') {
    throw new Error('project memory domain metadata requires a domain-bridge source');
  }
  if (!normalizedDomain && normalizedSource.kind === 'domain-bridge') {
    throw new Error('project memory domain-bridge source requires domain metadata');
  }
  if (normalizedPhase === 'reflection' && normalizedSource.kind !== 'reflection') {
    throw new Error('project memory reflection bundle requires a reflection source');
  }
  if (normalizedPhase === 'reflection' && normalizedSource.bundleRefs.length === 0) {
    throw new Error('project memory reflection bundle requires source bundle refs');
  }
  const normalizedCheckpoint = normalizeMemoryCheckpoint(checkpoint);
  const sourceEvidence = new Set(normalizedSource.evidenceRefs);
  const fallbackEvidence = normalizedSource.evidenceRefs.length <= 6
    ? normalizedSource.evidenceRefs
    : [normalizedSource.evidenceRefs[0], normalizedSource.evidenceRefs.at(-1)];
  const normalizedCandidates = (Array.isArray(candidates) ? candidates : [])
    .slice(0, PROJECT_MEMORY_DEFAULTS.maxCandidatesPerBundle)
    .map((candidate, index) => normalizeMemoryCandidate(
      candidate,
      index,
      normalizedDomain ? 'game-production-candidate' : 'conversation-candidate',
    ))
    .filter(Boolean)
    .map((candidate) => {
      const matchedEvidence = candidate.evidenceRefs.filter((ref) => sourceEvidence.has(ref));
      return Object.freeze({
        ...candidate,
        evidenceRefs: Object.freeze(matchedEvidence.length ? matchedEvidence : fallbackEvidence),
      });
    });
  const normalizedHints = cleanList(retrievalHints, {
    maxItems: PROJECT_MEMORY_DEFAULTS.maxRetrievalHints,
    maxChars: 240,
  });
  const normalizedSummary = cleanText(summary || renderMemoryCheckpoint(normalizedCheckpoint), PROJECT_MEMORY_DEFAULTS.maxCheckpointChars);
  if (!normalizedSummary) throw new Error('project memory bundle summary is empty');
  const legacyCompatibleIdentity = normalizedPhase === 'observation'
    && normalizedScope.kind === 'project';
  const bundleIdentity = legacyCompatibleIdentity
    ? `${normalizedProjectId}\0${normalizedSource.kind}\0${normalizedSource.sourceDigest}\0${normalizedSource.host}`
    : `${normalizedProjectId}\0${normalizedScope.kind}\0${normalizedScope.ref}\0${normalizedPhase}\0${normalizedSource.kind}\0${normalizedSource.sourceDigest}\0${normalizedSource.host}`;
  const bundleId = stableRef('pm-bundle', bundleIdentity, 24);
  const bundle = {
    schemaVersion: PROJECT_MEMORY_SCHEMA_VERSION,
    recordType: PROJECT_MEMORY_RECORD_TYPE,
    bundleId,
    projectId: normalizedProjectId,
    phase: normalizedPhase,
    scope: normalizedScope,
    createdAt,
    source: normalizedSource,
    checkpoint: normalizedCheckpoint,
    candidates: Object.freeze(normalizedCandidates),
    retrievalHints: Object.freeze(normalizedHints),
    summary: normalizedSummary,
    promotion: 'candidate-only',
  };
  if (normalizedDomain) bundle.domain = normalizedDomain;
  const issues = validateProjectMemoryBundle(bundle);
  if (issues.length) throw new Error(`invalid project memory bundle: ${issues.join('; ')}`);
  return Object.freeze(bundle);
}

export function validateProjectMemoryBundle(bundle) {
  const issues = [];
  if (!object(bundle)) return ['bundle must be an object'];
  if (bundle.schemaVersion !== PROJECT_MEMORY_SCHEMA_VERSION) issues.push('unsupported schemaVersion');
  if (bundle.recordType !== PROJECT_MEMORY_RECORD_TYPE) issues.push('invalid recordType');
  if (!/^pm-bundle-[a-f0-9]{24}$/.test(String(bundle.bundleId || ''))) issues.push('invalid bundleId');
  if (!/^project-[a-f0-9]{16}$/.test(String(bundle.projectId || ''))) issues.push('invalid projectId');
  if (!PROJECT_MEMORY_PHASES.includes(bundle.phase || 'observation')) issues.push('invalid phase');
  try {
    normalizeMemoryScope(bundle.scope || {});
  } catch {
    issues.push('invalid scope');
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(String(bundle.createdAt || ''))) issues.push('invalid createdAt');
  if (!object(bundle.source) || !/^sha256:[a-f0-9]{64}$/.test(String(bundle.source?.sourceDigest || ''))) issues.push('invalid source');
  if (bundle.phase === 'reflection' && bundle.source?.kind !== 'reflection') issues.push('reflection phase requires reflection source');
  if (bundle.phase === 'reflection' && (!Array.isArray(bundle.source?.bundleRefs) || bundle.source.bundleRefs.length === 0)) {
    issues.push('reflection source lacks bundle refs');
  }
  if (!object(bundle.checkpoint)) issues.push('invalid checkpoint');
  if (!Array.isArray(bundle.candidates) || bundle.candidates.length > PROJECT_MEMORY_DEFAULTS.maxCandidatesPerBundle) issues.push('invalid candidates');
  const sourceEvidence = new Set(Array.isArray(bundle.source?.evidenceRefs) ? bundle.source.evidenceRefs : []);
  for (const candidate of Array.isArray(bundle.candidates) ? bundle.candidates : []) {
    const expectedAuthority = bundle.domain ? 'game-production-candidate' : 'conversation-candidate';
    if (candidate?.authority !== expectedAuthority) issues.push('candidate authority does not match its source');
    if (!Array.isArray(candidate?.evidenceRefs) || candidate.evidenceRefs.length === 0) {
      issues.push('candidate lacks source evidence');
    } else if (candidate.evidenceRefs.some((ref) => !sourceEvidence.has(ref))) {
      issues.push('candidate evidence is outside the source range');
    }
  }
  if (bundle.domain !== undefined) {
    try {
      normalizeProjectMemoryDomain(bundle.domain);
      if (bundle.source?.kind !== 'domain-bridge') issues.push('domain metadata requires a domain-bridge source');
    } catch {
      issues.push('invalid domain metadata');
    }
  }
  if (bundle.source?.kind === 'domain-bridge' && bundle.domain === undefined) {
    issues.push('domain-bridge source lacks domain metadata');
  }
  if (!Array.isArray(bundle.retrievalHints) || bundle.retrievalHints.length > PROJECT_MEMORY_DEFAULTS.maxRetrievalHints) issues.push('invalid retrievalHints');
  if (typeof bundle.summary !== 'string' || !bundle.summary || bundle.summary.length > PROJECT_MEMORY_DEFAULTS.maxCheckpointChars) issues.push('invalid summary');
  if (bundle.promotion !== 'candidate-only') issues.push('automatic memory must remain candidate-only');
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(bundle));
  if (privacyIssues.length) issues.push(`contains prohibited private data: ${privacyIssues.join(', ')}`);
  return [...new Set(issues)];
}

export function renderMemoryCheckpoint(checkpoint = {}) {
  const lines = [
    '## Continuation checkpoint',
    `- Goal: ${checkpoint.goal || 'not established'}`,
    `- Current state: ${checkpoint.currentState || 'not established'}`,
  ];
  const sections = [
    ['Completed with evidence', checkpoint.completed],
    ['Active constraints', checkpoint.constraints],
    ['Open loops', checkpoint.openLoops],
    ['Next actions', checkpoint.nextActions],
  ];
  for (const [title, values] of sections) {
    lines.push('', `### ${title}`);
    lines.push(...((Array.isArray(values) && values.length) ? values.map((value) => `- ${value}`) : ['- none recorded']));
  }
  return lines.join('\n');
}

function firstJsonObject(text) {
  const input = String(text || '').trim();
  const fenced = input.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidates = [fenced, input].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate);
      if (object(value)) return value;
    } catch {
      const start = candidate.indexOf('{');
      const end = candidate.lastIndexOf('}');
      if (start >= 0 && end > start) {
        try {
          const value = JSON.parse(candidate.slice(start, end + 1));
          if (object(value)) return value;
        } catch {
          // Continue to the next representation.
        }
      }
    }
  }
  return null;
}

export function parseProjectMemoryModelOutput(text) {
  const value = firstJsonObject(text);
  if (!value) throw new Error('project memory model output is not valid JSON');
  return {
    checkpoint: normalizeMemoryCheckpoint(value.checkpoint),
    candidates: (Array.isArray(value.candidates) ? value.candidates : [])
      .slice(0, PROJECT_MEMORY_DEFAULTS.maxCandidatesPerBundle),
    retrievalHints: cleanList(value.retrievalHints || value.retrieval_hints, {
      maxItems: PROJECT_MEMORY_DEFAULTS.maxRetrievalHints,
      maxChars: 240,
    }),
  };
}

export function sourceDigestFromDigests(digests = []) {
  const values = (Array.isArray(digests) ? digests : []).map(String).filter(Boolean);
  return `sha256:${sha256(values.join('\n'))}`;
}

export function sourceDigestFromBundleIds(bundleIds = []) {
  const values = cleanBundleRefs(bundleIds);
  if (!values.length) throw new Error('reflection source requires at least one valid bundle id');
  return `sha256:${sha256(values.join('\n'))}`;
}
