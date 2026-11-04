import { nowIso, stableFingerprint } from './format.mjs';

export function option(options, ...keys) {
  for (const key of keys) {
    if (options[key] !== undefined && options[key] !== null && options[key] !== '') return options[key];
  }
  return '';
}

export function integerOption(options, key, fallback) {
  const value = options[key];
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${key} must be a positive integer`);
  return parsed;
}

export function eventRecord(type, details = {}) {
  const base = {
    type,
    observedAt: nowIso(),
    source: details.source || 'project-lifecycle-control-plane',
    reason: details.reason || '',
    pathDigest: details.paths?.length ? stableFingerprint([...details.paths].sort()) : '',
    pathCount: details.paths?.length || 0,
  };
  return { ...base, id: stableFingerprint(base) };
}

export function targetDocument(existing, targetId, registry, selectedBy) {
  if (existing?.id === targetId && existing.registryFingerprint === registry.fingerprint) return existing;
  return {
    schemaVersion: 1,
    recordType: 'devrules-project-lifecycle-target',
    id: targetId,
    selectedBy,
    selectedAt: nowIso(),
    registryFingerprint: registry.fingerprint,
  };
}
