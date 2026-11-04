import path from 'node:path';
import { normalizeLocale, normalizeRelPath } from './support.mjs';

export function targetResourcePathFor(sourcePath, type, sourceLocale, targetLocale) {
  const normalized = normalizeRelPath(sourcePath);
  const source = normalizeLocale(sourceLocale);
  const target = normalizeLocale(targetLocale);
  if (!normalized || !target) return '';
  if (type === 'xcstrings') return normalized;
  if (type === 'strings' || type === 'stringsdict') {
    return normalized.replace(/(^|\/)[^/]+\.lproj\//, `$1${target}.lproj/`);
  }
  if (type === 'android_xml') {
    return normalized.replace(/(^|\/)values(?:-[^/]+)?\//, `$1${androidValuesDirectory(target, source)}/`);
  }
  const pathParts = normalized.split('/');
  for (let index = 0; index < pathParts.length - 1; index += 1) {
    if (normalizeLocale(pathParts[index]) === source) {
      pathParts[index] = target;
      return pathParts.join('/');
    }
  }
  const extension = path.posix.extname(normalized);
  const basename = path.posix.basename(normalized, extension);
  const directory = path.posix.dirname(normalized);
  const sourceTokens = localeTokens(source);
  for (const token of sourceTokens) {
    const pattern = new RegExp(`(^|[._-])${escapeRegExp(token)}(?=$|[._-])`, 'i');
    if (!pattern.test(basename)) continue;
    const nextName = `${basename.replace(pattern, (_, separator) => `${separator}${target}`)}${extension}`;
    return directory === '.' ? nextName : `${directory}/${nextName}`;
  }
  return '';
}

function androidValuesDirectory(targetLocale, sourceLocale) {
  if (targetLocale === sourceLocale) return 'values';
  const [language, ...rest] = targetLocale.split('-');
  if (!rest.length) return `values-${language}`;
  const [region, ...variants] = rest;
  const regionPart = region.length === 2 ? `-r${region.toUpperCase()}` : `-${region}`;
  return `values-${language}${regionPart}${variants.map((part) => `-${part}`).join('')}`;
}

function localeTokens(locale) {
  return [...new Set([locale, locale.replaceAll('-', '_')].filter(Boolean))];
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
