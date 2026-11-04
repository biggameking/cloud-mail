export function findStyles(styles, query) {
  const normalized = normalizeSearch(query);
  if (!normalized) return [...styles].sort((left, right) => left.id.localeCompare(right.id)).map((style) => ({ ...style, score: 0, matchedBy: ['catalog'] }));
  const tokens = normalized.split(/\s+/).filter(Boolean);
  return styles.map((style) => scoreStyle(style, normalized, tokens))
    .filter((style) => style.score > 0)
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
}

export function resolveStyleId(styles, idOrName) {
  const requested = normalizeSearch(idOrName);
  const matches = styles.filter((style) => styleAliases(style).includes(requested));
  if (matches.length > 1) throw new Error(`style name is ambiguous: ${idOrName}; use a stable id`);
  return matches[0]?.id ?? null;
}

function scoreStyle(style, query, tokens) {
  const aliases = styleAliases(style);
  const fields = {
    id: normalizeSearch(style.id),
    name: normalizeSearch(style.name),
    tags: (style.tags ?? []).map(normalizeSearch),
    suitableFor: (style.suitableFor ?? []).map(normalizeSearch),
    description: normalizeSearch(style.description),
  };
  let score = 0;
  const matchedBy = [];
  if (fields.id === query) { score += 120; matchedBy.push('id'); }
  if (aliases.includes(query)) { score += 110; matchedBy.push('name'); }
  if (fields.tags.includes(query)) { score += 90; matchedBy.push('tag'); }
  if (fields.id.startsWith(query)) { score += 70; matchedBy.push('id-prefix'); }
  if (fields.name.includes(query)) { score += 60; matchedBy.push('name-text'); }
  const haystack = [fields.id, fields.name, fields.description, ...fields.tags, ...fields.suitableFor];
  const tokenHits = tokens.filter((token) => haystack.some((field) => field.includes(token))).length;
  if (tokenHits > 0) { score += tokenHits * 10; matchedBy.push('keyword'); }
  return { ...style, score, matchedBy: [...new Set(matchedBy)] };
}

function styleAliases(style) {
  return [...new Set([
    style.id,
    style.name,
    ...String(style.name ?? '').split(/[\/／|｜]/),
  ].map(normalizeSearch).filter(Boolean))];
}

function normalizeSearch(value) {
  return String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
}
