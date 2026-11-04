import path from 'node:path';
import { normalizeRelPath, shortHash, stableHash, stableJson } from './support.mjs';

export function normalizeText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

export function hasLetter(value) {
  return /\p{L}/u.test(String(value || ''));
}

export function hasCjk(value) {
  return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/u.test(String(value || ''));
}

export function looksLikeLocalizationKey(text) {
  return /^[a-z][a-z0-9]*(?:[._/-][a-z0-9]+){1,10}$/.test(text)
    || /^[A-Z][A-Za-z0-9]*(?:\.[A-Z]?[A-Za-z0-9]+){1,10}$/.test(text);
}

export function isLikelyHumanText(value) {
  const text = normalizeText(value);
  if (text.length < 2 || text.length > 1200 || !hasLetter(text)) return false;
  if (/^(true|false|null|undefined|none|auto|left|right|center|start|end|GET|POST|PUT|PATCH|DELETE)$/i.test(text)) return false;
  if (/^[a-z]+:\/\//i.test(text) || /^#[0-9a-f]{3,8}$/i.test(text)) return false;
  if (/^[\w.-]+@[\w.-]+$/.test(text)) return false;
  if (/^[./~]?[A-Za-z0-9_./-]+\.[A-Za-z0-9]+$/.test(text)) return false;
  if (/^[A-Z0-9_]+$/.test(text) && text.length > 3) return false;
  if (/^[a-z0-9_.:/-]+$/.test(text) && !/[A-Z\s]/.test(text) && !hasCjk(text)) return false;
  return !looksLikeLocalizationKey(text);
}

export function extractPlaceholders(text) {
  const placeholders = [];
  const pattern = /%(?:\d+\$)?(?:[-+0 #]*\d*(?:\.\d+)?)?(?:hh|h|ll|l|z|t|j)?[@diuoxXfFeEgGaAcsp]|%\{[^}]+}|{{\s*[\w.]+\s*}}|\$\{[\w.]+}|\{([A-Za-z_][\w.]*)[^{}]*}/g;
  for (const match of String(text || '').matchAll(pattern)) {
    placeholders.push(match[0].replace(/\s+/g, '').replace(/^%\d+\$/, '%'));
  }
  return placeholders.sort();
}

export function extractRichTextTags(text) {
  const tags = new Set();
  for (const match of String(text || '').matchAll(/<\/?([A-Za-z][A-Za-z0-9-]*)\b[^>]*>/g)) tags.add(match[1].toLowerCase());
  return [...tags].sort();
}

export function extractPluralCategories(text) {
  const categories = new Set();
  for (const match of String(text || '').matchAll(/\b(zero|one|two|few|many|other)\s*(?:\{|:)/g)) categories.add(match[1]);
  return [...categories].sort();
}

export function extractLinks(text) {
  const links = new Set();
  for (const match of String(text || '').matchAll(/\[[^\]]+]\(([^)]+)\)|https?:\/\/[A-Za-z0-9._~:/?#@!$&'()*+,;=%-]+/g)) {
    const link = String(match[1] || match[0]).replace(/[.,!?;:]+$/u, '');
    if (link) links.add(link);
  }
  return [...links].sort();
}

export function classifyRisk({ text, key, path: filePath }) {
  const haystack = `${text || ''} ${key || ''} ${filePath || ''}`.toLowerCase();
  if (/\b(legal|terms|privacy|copyright|license|gdpr|ccpa)\b/.test(haystack)) return 'legal';
  if (/\b(billing|payment|invoice|subscription|refund|price|tax|revenuecat|purchase)\b/.test(haystack)) return 'billing';
  if (/\b(camera|photo library|contacts|location|microphone|tracking|permission|private|personal data)\b/.test(haystack)) return 'privacy';
  if (/\b(password|token|secret|security|credential|keychain|two-factor|2fa)\b/.test(haystack)) return 'security';
  if (/\b(brand|trademark|slogan|product name)\b/.test(haystack)) return 'brand';
  return 'normal';
}

export function namespaceFromPath(relPath) {
  const withoutExtension = normalizeRelPath(relPath).replace(/\.[^.]+$/, '');
  const parts = withoutExtension.split('/').filter(Boolean);
  return parts.length ? parts.slice(0, Math.min(parts.length, 4)).join('.') : 'root';
}

export function namespaceFromKey(key, fallbackPath) {
  const parts = String(key || '').split(/[.:/]/).filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join('.') : namespaceFromPath(fallbackPath || '');
}

export function buildUnit(input) {
  const text = String(input.text || '');
  const sourcePath = normalizeRelPath(input.sourcePath || '');
  const semanticPath = input.semanticPath || `${sourcePath}${input.line ? `:${input.line}` : ''}`;
  const unit = {
    id: String(input.id || `auto.${shortHash(`${semanticPath}\0${normalizeText(text)}`)}`),
    sourceLocale: String(input.sourceLocale || ''),
    text,
    kind: String(input.kind || 'text'),
    namespace: String(input.namespace || namespaceFromPath(sourcePath)),
    sourcePath,
    semanticPath,
    surfaceId: String(input.surfaceId || ''),
    line: Number(input.line || 0),
    placeholders: input.placeholders || extractPlaceholders(text),
    richTextTags: input.richTextTags || extractRichTextTags(text),
    pluralCategories: input.pluralCategories || extractPluralCategories(text),
    links: input.links || extractLinks(text),
    context: String(input.context || ''),
    risk: classifyRisk({ text, key: input.id, path: sourcePath }),
    origin: input.origin || 'source_scan',
    occurrences: input.occurrences || [{ sourcePath, line: Number(input.line || 0), surfaceId: String(input.surfaceId || '') }],
  };
  unit.fingerprint = `sha256:${stableHash(stableJson({
    text: normalizeText(unit.text),
    placeholders: unit.placeholders,
    richTextTags: unit.richTextTags,
    pluralCategories: unit.pluralCategories,
    links: unit.links,
    key: unit.origin === 'resource' ? unit.id : '',
  }))}`;
  return unit;
}

export function mergeDuplicateUnits(units) {
  const byId = new Map();
  for (const unit of units) {
    const existing = byId.get(unit.id);
    if (!existing) {
      byId.set(unit.id, { ...unit, occurrences: [...(unit.occurrences || [])] });
      continue;
    }
    const fingerprints = new Set([existing.fingerprint, unit.fingerprint]);
    if (fingerprints.size > 1 && existing.origin === unit.origin) {
      existing.conflictingFingerprints = [...new Set([...(existing.conflictingFingerprints || []), ...fingerprints])].sort();
    }
    const seen = new Set(existing.occurrences.map((item) => `${item.sourcePath}:${item.line}:${item.surfaceId || ''}`));
    for (const occurrence of unit.occurrences || []) {
      const identity = `${occurrence.sourcePath}:${occurrence.line}:${occurrence.surfaceId || ''}`;
      if (!seen.has(identity)) {
        existing.occurrences.push(occurrence);
        seen.add(identity);
      }
    }
    if (existing.origin !== 'resource' && unit.origin === 'resource') Object.assign(existing, unit, { occurrences: existing.occurrences });
  }
  return [...byId.values()];
}

export function publicUnitSummary(unit) {
  return {
    id: unit.id,
    text: unit.text.length > 90 ? `${unit.text.slice(0, 89)}…` : unit.text,
    namespace: unit.namespace,
    surfaceId: unit.surfaceId,
    sourcePath: unit.sourcePath,
    line: unit.line,
    risk: unit.risk,
    origin: unit.origin,
  };
}

export function filenameWithoutLocale(relPath) {
  return path.posix.basename(normalizeRelPath(relPath)).replace(/\.[^.]+$/, '');
}
