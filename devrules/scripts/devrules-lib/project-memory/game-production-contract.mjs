import path from 'node:path';

export const PROJECT_MEMORY_DOMAIN_PROFILES = Object.freeze(['game.production@1']);
export const GAME_PRODUCTION_MEMORY_LANES = Object.freeze([
  'production',
  'gameplay',
  'asset-art',
  'runtime-performance',
  'playtest-qa',
  'engine-graph',
]);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function identifiers(values, { maxItems = 32, field = 'identifier' } = {}) {
  const input = values === undefined || values === null ? [] : values;
  if (!Array.isArray(input) || input.length > maxItems) {
    throw new Error(`project memory domain ${field} list is invalid`);
  }
  const result = [];
  const seen = new Set();
  for (const value of input) {
    const identifier = String(value || '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(identifier) || seen.has(identifier)) {
      throw new Error(`project memory domain ${field} is invalid`);
    }
    seen.add(identifier);
    result.push(identifier);
  }
  return result;
}

function timestamp(value, field) {
  const result = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(result)
    || !Number.isFinite(Date.parse(result))) {
    throw new Error(`project memory domain ${field} is invalid`);
  }
  return result;
}

function sourceRef(value) {
  const result = String(value || '').replaceAll('\\', '/').trim();
  if (!/^docs\/production-memory\/observations\/[A-Za-z0-9][A-Za-z0-9._:-]{0,159}\.json$/.test(result)) {
    throw new Error('project memory game production sourceRef is invalid');
  }
  return result;
}

export function normalizeProjectMemoryDomain(value) {
  if (!object(value)) return null;
  const profile = String(value.profile || '').trim();
  if (!PROJECT_MEMORY_DOMAIN_PROFILES.includes(profile)) {
    throw new Error('project memory domain profile is unsupported');
  }
  const lane = String(value.lane || '').trim();
  if (!GAME_PRODUCTION_MEMORY_LANES.includes(lane)) {
    throw new Error('project memory game production lane is invalid');
  }
  if (value.authority !== undefined && value.authority !== 'candidate-only') {
    throw new Error('project memory game production authority must remain candidate-only');
  }
  const sourceObservationId = String(value.sourceObservationId || value.source_observation_id || '').trim();
  if (!/^OBS-[A-Za-z0-9._:-]{1,156}$/.test(sourceObservationId)) {
    throw new Error('project memory game production observation identity is invalid');
  }
  const subjectIds = identifiers(value.subjectIds || value.subject_ids, { field: 'subject' });
  if (!subjectIds.includes(sourceObservationId)) {
    throw new Error('project memory game production subjects must include the source observation');
  }
  const evidenceIds = identifiers(value.evidenceIds || value.evidence_ids, { maxItems: 24, field: 'evidence' });
  if (!evidenceIds.length || evidenceIds.some((identifier) => !subjectIds.includes(identifier))) {
    throw new Error('project memory game production evidence identities must be included in its subjects');
  }
  const provenance = object(value.provenance) ? value.provenance : {};
  if (provenance.planHandoffRef !== undefined
    && provenance.planHandoffRef !== 'docs/production-runtime/plan-handoff.json') {
    throw new Error('project memory game production plan handoff ref is invalid');
  }
  if (provenance.evidenceManifestRef !== undefined
    && provenance.evidenceManifestRef !== 'docs/production-runtime/evidence-manifest.json') {
    throw new Error('project memory game production evidence manifest ref is invalid');
  }
  const planHandoffId = String(provenance.planHandoffId || provenance.plan_handoff_id || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(planHandoffId)) {
    throw new Error('project memory game production plan handoff identity is invalid');
  }
  const digests = {
    planBaselineDigest: provenance.planBaselineDigest || provenance.plan_baseline_digest,
    evidenceManifestDigest: provenance.evidenceManifestDigest || provenance.evidence_manifest_digest,
    buildDigest: provenance.buildDigest || provenance.build_digest,
  };
  for (const [field, raw] of Object.entries(digests)) {
    if (!/^sha256:[a-f0-9]{64}$/.test(String(raw || ''))) {
      throw new Error(`project memory game production ${field} is invalid`);
    }
  }
  const retentionClass = String(value.retentionClass || value.retention_class || 'hot').trim();
  if (!['hot', 'cold', 'archive', 'ephemeral'].includes(retentionClass)) {
    throw new Error('project memory game production retention class is invalid');
  }
  const normalizedSourceRef = sourceRef(value.sourceRef || value.source_ref);
  if (path.posix.basename(normalizedSourceRef, '.json') !== sourceObservationId) {
    throw new Error('project memory game production source ref does not match its observation identity');
  }
  const supersedesObservationIds = identifiers(
    value.supersedesObservationIds || value.supersedes_observation_ids,
    { maxItems: 16, field: 'superseded observation' },
  );
  if (supersedesObservationIds.some((identifier) => !identifier.startsWith('OBS-') || identifier === sourceObservationId)) {
    throw new Error('project memory game production supersession identity is invalid');
  }
  const validFrom = timestamp(value.validFrom || value.valid_from, 'validFrom');
  const expiresAt = timestamp(value.expiresAt || value.expires_at, 'expiresAt');
  if (Date.parse(expiresAt) <= Date.parse(validFrom)) {
    throw new Error('project memory game production validity window is invalid');
  }
  return Object.freeze({
    profile,
    lane,
    authority: 'candidate-only',
    sourceRef: normalizedSourceRef,
    sourceObservationId,
    subjectIds: Object.freeze(subjectIds),
    evidenceIds: Object.freeze(evidenceIds),
    supersedesObservationIds: Object.freeze(supersedesObservationIds),
    validFrom,
    expiresAt,
    retentionClass,
    provenance: Object.freeze({
      planHandoffRef: 'docs/production-runtime/plan-handoff.json',
      planHandoffId,
      planBaselineDigest: String(digests.planBaselineDigest),
      evidenceManifestRef: 'docs/production-runtime/evidence-manifest.json',
      evidenceManifestDigest: String(digests.evidenceManifestDigest),
      buildDigest: String(digests.buildDigest),
    }),
  });
}
