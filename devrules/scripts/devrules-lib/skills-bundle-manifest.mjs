import { normalizeRel } from './fs-actions.mjs';

const SKILL_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BUNDLE_PROJECTION_SURFACES = new Set([
  'claude',
  'agents',
  'codex',
  'cursor',
  'gemini',
  'antigravity',
  'grok',
]);
export const DEFAULT_BUNDLE_PROJECTION_SURFACES = Object.freeze(['grok']);

export function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function uniqueSorted(values) {
  return [...new Set((values || []).filter(Boolean))].sort(compareText);
}

export function safeRelative(value, label) {
  const normalized = String(value || '').replaceAll('\\', '/');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)) {
    throw new Error(`${label} must be a non-empty relative path`);
  }
  const segments = normalized.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error(`${label} contains an unsafe segment: ${value}`);
  }
  return segments.join('/');
}

export function skillIdIsValid(value) {
  return SKILL_ID_PATTERN.test(String(value || ''));
}

export function normalizeDefaultProjectionSurfaces(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('defaultProjectionSurfaces must be an array');
  const surfaces = uniqueSorted(value.map((surface) => String(surface || '').trim()).filter(Boolean));
  const invalid = surfaces.filter((surface) => !BUNDLE_PROJECTION_SURFACES.has(surface));
  if (invalid.length) throw new Error(`invalid defaultProjectionSurfaces: ${invalid.join(', ')}`);
  return surfaces;
}

function resolveDefaultProjectionSurfaces(policy) {
  if (!policy || !Object.prototype.hasOwnProperty.call(policy, 'defaultProjectionSurfaces')) return [];
  return normalizeDefaultProjectionSurfaces(policy.defaultProjectionSurfaces);
}

export function declarationTargetsRoot(declaration, rootInfo, policy) {
  const surfaces = uniqueSorted([
    ...(declaration.surfaces || []),
    ...resolveDefaultProjectionSurfaces(policy),
  ]);
  return surfaces.some((surface) => (
    surface === rootInfo.surface || rootInfo.surfaces?.includes(surface)
  ));
}

export function validateBundleManifest(value, policy, filePath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('skills bundle manifest must be an object');
  if (value.schemaVersion !== 1) throw new Error('skills bundle manifest schemaVersion must be 1');
  if (value.bundleId !== policy.bundleId) throw new Error(`skills bundle manifest bundleId must be ${policy.bundleId}`);
  if (value.repository !== policy.repository) throw new Error(`skills bundle manifest repository must be ${policy.repository}`);
  if (!Array.isArray(value.skills) || !value.skills.length) throw new Error('skills bundle manifest skills must be a non-empty array');
  const ids = new Set();
  const paths = new Set();
  const skills = value.skills.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error(`skills bundle manifest entry ${index} must be an object`);
    const id = String(entry.id || '').trim();
    const domain = String(entry.domain || '').trim();
    const relativePath = safeRelative(entry.path, `skills bundle manifest path for ${id || index}`);
    if (entry.surfaces !== undefined && !Array.isArray(entry.surfaces)) {
      throw new Error(`skills bundle surfaces for ${id} must be a non-empty array`);
    }
    const surfaces = uniqueSorted((entry.surfaces || []).map((surface) => String(surface || '').trim()));
    if (!skillIdIsValid(id)) throw new Error(`invalid skills bundle skill id: ${id || '<empty>'}`);
    if (!skillIdIsValid(domain)) throw new Error(`invalid skills bundle domain for ${id}`);
    if (entry.surfaces !== undefined && !surfaces.length) {
      throw new Error(`skills bundle surfaces for ${id} must be a non-empty array`);
    }
    const invalidSurfaces = surfaces.filter((surface) => !BUNDLE_PROJECTION_SURFACES.has(surface));
    if (invalidSurfaces.length) {
      throw new Error(`invalid skills bundle projection surface for ${id}: ${invalidSurfaces.join(', ')}`);
    }
    if (!relativePath.startsWith('skills/')) throw new Error(`skills bundle path must live below skills/: ${relativePath}`);
    if (ids.has(id)) throw new Error(`duplicate skills bundle skill id: ${id}`);
    if (paths.has(relativePath)) throw new Error(`duplicate skills bundle path: ${relativePath}`);
    ids.add(id);
    paths.add(relativePath);
    return {
      id,
      domain,
      path: relativePath,
      ...(surfaces.length ? { surfaces } : {}),
      ...(entry.note ? { note: String(entry.note) } : {}),
    };
  }).sort((left, right) => compareText(left.id, right.id));
  return {
    ...value,
    bundleId: value.bundleId,
    repository: value.repository,
    skills,
    path: normalizeRel(filePath),
  };
}
