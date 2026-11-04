const ENTITIES = Object.freeze({ amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' });

export function decodeXml(value) {
  return String(value || '').replace(/&(#x[0-9a-f]+|#\d+|amp|apos|gt|lt|quot);/giu, (match, token) => {
    if (token[0] !== '#') return ENTITIES[token] ?? match;
    const numeric = token[1].toLowerCase() === 'x'
      ? Number.parseInt(token.slice(2), 16)
      : Number.parseInt(token.slice(1), 10);
    return Number.isFinite(numeric) && numeric >= 0 && numeric <= 0x10ffff
      ? String.fromCodePoint(numeric)
      : match;
  });
}

export function xmlAttribute(tag, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const match = String(tag || '').match(new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(["'])(.*?)\\1`, 'iu'));
  return match ? decodeXml(match[2]) : '';
}

export function xmlElements(xml, qualifiedName) {
  const escaped = String(qualifiedName).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const expression = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'giu');
  return [...String(xml || '').matchAll(expression)].map((match) => ({ outer: match[0], inner: match[1], index: match.index }));
}

export function xmlStartTags(xml, qualifiedName) {
  const escaped = String(qualifiedName).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return String(xml || '').match(new RegExp(`<${escaped}(?:\\s[^>]*)?\\/?>`, 'giu')) || [];
}

export function stripXml(value) {
  return decodeXml(String(value || '')
    .replace(/<w:tab\s*\/>/giu, '\t')
    .replace(/<(?:w:br|a:br)\s*\/>/giu, '\n')
    .replace(/<[^>]+>/gu, ''));
}

export function compactText(value) {
  return String(value || '')
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    .map((line) => line.replace(/[\t ]+/gu, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function naturalNumericOrder(left, right) {
  return String(left).localeCompare(String(right), 'en', { numeric: true, sensitivity: 'base' });
}
