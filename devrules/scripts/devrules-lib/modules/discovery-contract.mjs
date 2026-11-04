const DISCOVERY_FIELDS = new Set(['terms']);

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function validateModuleDiscovery(value, issues) {
  if (!object(value)) {
    issues.push('discovery must be an object');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!DISCOVERY_FIELDS.has(key)) issues.push(`discovery.${key} is not allowed`);
  }
  if (!Object.prototype.hasOwnProperty.call(value, 'terms')) {
    issues.push('discovery.terms is required');
    return;
  }
  if (!Array.isArray(value.terms) || value.terms.length < 1 || value.terms.length > 32) {
    issues.push('discovery.terms must contain 1-32 items');
    return;
  }
  const seen = new Set();
  for (const entry of value.terms) {
    const valid = typeof entry === 'string'
      && entry === entry.normalize('NFKC').trim()
      && entry.length >= 2
      && entry.length <= 80
      && !/[\u0000-\u001f\u007f]/u.test(entry);
    if (!valid) issues.push(`discovery.terms contains an invalid item: ${String(entry)}`);
    if (seen.has(entry)) issues.push(`discovery.terms contains a duplicate item: ${String(entry)}`);
    seen.add(entry);
  }
}
