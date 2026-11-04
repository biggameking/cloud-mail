import { uniqueStrings, assertUiRelativePath } from './support.mjs';

export function normalizeSurfaceOverrides(value) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new Error('ui.surfaceOverrides must be an array');
  const ids = new Set();
  return value.map((override, index) => {
    if (!override || typeof override !== 'object' || Array.isArray(override)) throw new Error(`ui.surfaceOverrides[${index}] must be an object`);
    if (typeof override.id !== 'string') throw new Error(`ui.surfaceOverrides[${index}].id must be a string`);
    const id = override.id.trim();
    if (!id) throw new Error(`ui.surfaceOverrides[${index}].id is required`);
    if (id === 'product.root') throw new Error('ui.surfaceOverrides id product.root is reserved');
    if (ids.has(id)) throw new Error(`Duplicate ui.surfaceOverrides id: ${id}`);
    ids.add(id);
    const normalized = { ...override, id };
    for (const field of ['label', 'kind', 'route', 'parentId', 'primaryTask']) {
      if (override[field] != null && typeof override[field] !== 'string') {
        throw new Error(`ui.surfaceOverrides[${index}].${field} must be a string`);
      }
    }
    if (override.parentId != null) normalized.parentId = override.parentId.trim();
    for (const field of ['sourcePaths', 'states', 'platforms', 'primaryActions', 'regions', 'componentIds']) {
      if (override[field] == null) continue;
      if (!Array.isArray(override[field]) || override[field].some(item => typeof item !== 'string')) {
        throw new Error(`ui.surfaceOverrides[${index}].${field} must be an array of strings`);
      }
      normalized[field] = uniqueStrings(override[field]);
    }
    if (normalized.sourcePaths) {
      normalized.sourcePaths = normalized.sourcePaths
        .map((item) => assertUiRelativePath(item, `ui.surfaceOverrides[${index}].sourcePaths`));
    }
    return normalized;
  });
}
