import path from 'node:path';
import {
  collectFiles,
  lineNumberAtIndex,
  normalizeLocale,
  normalizeRelPath,
  readFileRetry,
  resolveRepoPath,
} from './support.mjs';
import {
  buildUnit,
  extractLinks,
  extractPlaceholders,
  extractPluralCategories,
  extractRichTextTags,
  mergeDuplicateUnits,
  namespaceFromKey,
} from './text.mjs';
import {
  parseAppleStringsdictValues,
  parseGettextValues,
  parseYamlLocaleValues,
} from './resource-parsers-extended.mjs';
import { parseJsonResource } from './json-resource-parser.mjs';
import { sanitizeCodeForScan } from './source-sanitizers.mjs';

export async function scanResources(repoPath, config) {
  const collected = await collectFiles(repoPath, {
    includePatterns: config.resourcePatterns,
    excludePatterns: config.excludePatterns,
    maxFiles: config.maxFiles,
  });
  const files = [];
  const records = [];
  const issues = [...collected.issues];
  for (const relPath of collected.files) {
    const absolutePath = resolveRepoPath(repoPath, relPath, 'resource path');
    const stat = await import('node:fs/promises').then(({ default: fs }) => fs.stat(absolutePath));
    if (stat.size > config.maxFileBytes * 4) {
      issues.push({
        code: 'resource_file_too_large',
        path: relPath,
        bytes: stat.size,
        limit: config.maxFileBytes * 4,
        message: 'Locale resource was not scanned because it exceeds the explicit byte limit.',
      });
      continue;
    }
    const parsed = parseResourceFile(relPath, await readFileRetry(absolutePath), config);
    files.push(parsed.file);
    records.push(...parsed.records);
    if (parsed.file.parseError) {
      issues.push({
        code: 'resource_parse_error',
        path: relPath,
        resourceType: parsed.file.type,
        message: parsed.file.parseError,
      });
    }
  }

  const grouped = groupResourceRecords(records);
  const units = [];
  for (const [groupKey, familyRecords] of grouped) {
    const source = familyRecords.find((record) => record.locale === config.sourceLocale);
    const representative = source || familyRecords[0];
    units.push(buildUnit({
      id: representative.key,
      sourceLocale: config.sourceLocale,
      text: source?.value || '',
      kind: 'locale_resource',
      namespace: namespaceFromKey(representative.key, representative.sourcePath),
      sourcePath: source?.sourcePath || representative.sourcePath,
      line: source?.line || representative.line,
      context: representative.context || '',
      origin: 'resource',
      placeholders: source?.placeholders || [],
      richTextTags: source?.richTextTags || [],
      pluralCategories: source?.pluralCategories || [],
      links: source?.links || [],
      semanticPath: groupKey,
    }));
  }
  return {
    files,
    records,
    units: mergeDuplicateUnits(units),
    groups: grouped,
    issues,
    summary: {
      files: files.length,
      parseErrors: files.filter((file) => file.parseError).length,
      keys: grouped.size,
      locales: [...new Set(records.map((record) => record.locale).filter(Boolean))].sort(),
      types: Object.fromEntries([...new Set(files.map((file) => file.type))].sort().map((type) => [
        type,
        files.filter((file) => file.type === type).length,
      ])),
    },
  };
}

export function parseResourceFile(relPath, raw, config) {
  const extension = path.posix.extname(relPath).toLowerCase();
  if (extension === '.xcstrings') return parseXcstrings(relPath, raw, config);
  if (extension === '.strings') return parseAppleStrings(relPath, raw, config);
  if (extension === '.stringsdict') return parseAppleStringsdict(relPath, raw, config);
  if (['.json', '.jsonc', '.arb'].includes(extension)) return parseJsonLocale(relPath, raw, config);
  if (['.yaml', '.yml'].includes(extension)) return parseYamlLocale(relPath, raw, config);
  if (['.po', '.pot'].includes(extension)) return parseGettext(relPath, raw, config);
  if (['strings.xml', 'plurals.xml'].includes(path.posix.basename(relPath).toLowerCase())) {
    return parseAndroidXml(relPath, raw, config);
  }
  return emptyParsedResource(
    relPath,
    extension.slice(1) || 'unknown',
    `No safe built-in parser for ${extension || path.posix.basename(relPath)}; configure a project-native adapter or remove the pattern.`,
  );
}

function parseXcstrings(relPath, raw, config) {
  try {
    const json = parseJsonResource(raw);
    const strings = json.strings && typeof json.strings === 'object' ? json.strings : {};
    const sourceLocale = normalizeLocale(config.sourceLocale || json.sourceLanguage);
    const records = [];
    for (const [key, entry] of Object.entries(strings)) {
      for (const [rawLocale, localization] of Object.entries(entry?.localizations || {})) {
        const locale = normalizeLocale(rawLocale);
        const leaves = xcstringLeaves(localization);
        const value = leaves.map((leaf) => leaf.value).join(' | ');
        records.push(makeRecord({
          key,
          locale,
          value,
          sourcePath: relPath,
          type: 'xcstrings',
          family: relPath,
          line: lineOfNeedle(raw, JSON.stringify(key)),
          context: String(entry?.comment || ''),
          pluralCategories: leaves.flatMap((leaf) => leaf.categories),
          state: leaves.every((leaf) => leaf.state === 'translated') ? 'translated' : 'incomplete',
        }));
      }
      if (
        sourceLocale
        && !records.some((record) => record.key === key && record.locale === sourceLocale)
        && /\p{L}/u.test(key)
        && !/^[a-z0-9_.:/-]+$/.test(key)
      ) {
        records.push(makeRecord({
          key,
          locale: sourceLocale,
          value: key,
          sourcePath: relPath,
          type: 'xcstrings',
          family: relPath,
          line: lineOfNeedle(raw, JSON.stringify(key)),
          context: String(entry?.comment || ''),
          state: 'source',
        }));
      }
    }
    return parsedFile(relPath, 'xcstrings', sourceLocale, records);
  } catch (error) {
    return emptyParsedResource(relPath, 'xcstrings', error.message);
  }
}

function xcstringLeaves(value, trail = []) {
  if (!value || typeof value !== 'object') return [];
  const leaves = [];
  if (value.stringUnit && typeof value.stringUnit === 'object') {
    leaves.push({
      value: String(value.stringUnit.value || ''),
      state: String(value.stringUnit.state || ''),
      categories: trail.filter((part) => /^(zero|one|two|few|many|other)$/.test(part)),
    });
  }
  for (const [key, child] of Object.entries(value)) {
    if (key === 'stringUnit') continue;
    leaves.push(...xcstringLeaves(child, [...trail, key]));
  }
  return leaves;
}

function parseAppleStrings(relPath, raw, config) {
  try {
    const locale = localeFromResourcePath(relPath, config.sourceLocale);
    const records = [];
    const sanitized = sanitizeCodeForScan(stripBom(raw));
    const regex = /"((?:\\.|[^"\\])*)"\s*=\s*"((?:\\.|[^"\\])*)"\s*;/g;
    for (const match of sanitized.matchAll(regex)) {
      records.push(makeRecord({
        key: decodeQuoted(match[1]),
        locale,
        value: decodeQuoted(match[2]),
        sourcePath: relPath,
        type: 'strings',
        family: resourceFamily(relPath, 'strings', locale),
        line: lineNumberAtIndex(raw, match.index || 0),
      }));
    }
    if (sanitized.replace(regex, '').trim()) throw new Error('Unsupported or malformed Apple .strings syntax');
    return parsedFile(relPath, 'strings', locale, records);
  } catch (error) {
    return emptyParsedResource(relPath, 'strings', error.message);
  }
}

function parseAppleStringsdict(relPath, raw, config) {
  try {
    const locale = localeFromResourcePath(relPath, config.sourceLocale);
    const records = parseAppleStringsdictValues(raw).map((entry) => makeRecord({
      ...entry,
      locale,
      sourcePath: relPath,
      type: 'stringsdict',
      family: resourceFamily(relPath, 'stringsdict', locale),
    }));
    return parsedFile(relPath, 'stringsdict', locale, records);
  } catch (error) {
    return emptyParsedResource(relPath, 'stringsdict', error.message);
  }
}

function parseJsonLocale(relPath, raw, config) {
  try {
    const extension = path.posix.extname(relPath).toLowerCase();
    const json = parseJsonResource(raw, { comments: extension === '.jsonc' });
    const declaredLocale = typeof json?.['@@locale'] === 'string' ? json['@@locale'] : '';
    const locale = normalizeLocale(declaredLocale || localeFromResourcePath(relPath, config.sourceLocale));
    const records = [];
    for (const [key, value] of flattenStrings(json)) {
      if (!key || key.startsWith('@')) continue;
      records.push(makeRecord({
        key,
        locale,
        value,
        sourcePath: relPath,
        type: path.posix.extname(relPath).slice(1) || 'json',
        family: resourceFamily(relPath, 'json', locale),
        line: lineOfNeedle(raw, JSON.stringify(key.split('.').at(-1))),
      }));
    }
    return parsedFile(relPath, path.posix.extname(relPath).slice(1) || 'json', locale, records);
  } catch (error) {
    return emptyParsedResource(relPath, path.posix.extname(relPath).slice(1) || 'json', error.message);
  }
}

function parseYamlLocale(relPath, raw, config) {
  try {
    const locale = localeFromResourcePath(relPath, config.sourceLocale);
    const records = parseYamlLocaleValues(raw).map((entry) => makeRecord({
      ...entry,
      locale,
      sourcePath: relPath,
      type: path.posix.extname(relPath).slice(1),
      family: resourceFamily(relPath, 'yaml', locale),
    }));
    return parsedFile(relPath, path.posix.extname(relPath).slice(1), locale, records);
  } catch (error) {
    return emptyParsedResource(relPath, path.posix.extname(relPath).slice(1), error.message);
  }
}

function parseAndroidXml(relPath, raw, config) {
  if (!/<resources\b[^>]*>[\s\S]*<\/resources>\s*$/i.test(stripBom(raw).trim())) {
    return emptyParsedResource(relPath, 'android_xml', 'Android locale XML must contain one closed <resources> root.');
  }
  for (const tag of ['string', 'plurals', 'string-array']) {
    const opens = [...raw.matchAll(new RegExp(`<${tag}\\b(?![^>]*\\/>)`, 'g'))].length;
    const closes = [...raw.matchAll(new RegExp(`</${tag}>`, 'g'))].length;
    if (opens !== closes) return emptyParsedResource(relPath, 'android_xml', `Unbalanced <${tag}> elements.`);
  }
  const locale = localeFromResourcePath(relPath, config.sourceLocale);
  const family = resourceFamily(relPath, 'android_xml', locale);
  const records = [];
  const stringPattern = /<string\b[^>]*\bname=["']([^"']+)["'][^>]*>([\s\S]*?)<\/string>/g;
  for (const match of raw.matchAll(stringPattern)) {
    if (/\btranslatable=["']false["']/.test(match[0])) continue;
    records.push(makeRecord({
      key: match[1],
      locale,
      value: xmlText(match[2]),
      sourcePath: relPath,
      type: 'android_xml',
      family,
      line: lineNumberAtIndex(raw, match.index || 0),
    }));
  }
  const pluralPattern = /<plurals\b[^>]*\bname=["']([^"']+)["'][^>]*>([\s\S]*?)<\/plurals>/g;
  for (const match of raw.matchAll(pluralPattern)) {
    if (/\btranslatable=["']false["']/.test(match[0])) continue;
    const values = [];
    const categories = [];
    for (const item of match[2].matchAll(/<item\b[^>]*\bquantity=["']([^"']+)["'][^>]*>([\s\S]*?)<\/item>/g)) {
      categories.push(item[1]);
      values.push(`${item[1]}: ${xmlText(item[2])}`);
    }
    records.push(makeRecord({
      key: match[1],
      locale,
      value: values.join(' | '),
      sourcePath: relPath,
      type: 'android_xml',
      family,
      line: lineNumberAtIndex(raw, match.index || 0),
      pluralCategories: categories,
    }));
  }
  const arrayPattern = /<string-array\b[^>]*\bname=["']([^"']+)["'][^>]*>([\s\S]*?)<\/string-array>/g;
  for (const match of raw.matchAll(arrayPattern)) {
    if (/\btranslatable=["']false["']/.test(match[0])) continue;
    const values = [...match[2].matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)].map((item) => xmlText(item[1]));
    records.push(makeRecord({
      key: match[1],
      locale,
      value: values.join(' | '),
      sourcePath: relPath,
      type: 'android_xml',
      family,
      line: lineNumberAtIndex(raw, match.index || 0),
      itemCount: values.length,
    }));
  }
  for (const match of raw.matchAll(/<string\b[^>]*\bname=["']([^"']+)["'][^>]*\/>/g)) {
    if (/\btranslatable=["']false["']/.test(match[0])) continue;
    records.push(makeRecord({
      key: match[1],
      locale,
      value: '',
      sourcePath: relPath,
      type: 'android_xml',
      family,
      line: lineNumberAtIndex(raw, match.index || 0),
    }));
  }
  return parsedFile(relPath, 'android_xml', locale, records);
}

function parseGettext(relPath, raw, config) {
  try {
    const locale = localeFromResourcePath(relPath, config.sourceLocale);
    const family = resourceFamily(relPath, 'gettext', locale);
    const records = parseGettextValues(raw, config.sourceLocale, locale).map((entry) => makeRecord({
      ...entry,
      locale,
      sourcePath: relPath,
      type: 'gettext',
      family,
    }));
    return parsedFile(relPath, 'gettext', locale, records);
  } catch (error) {
    return emptyParsedResource(relPath, 'gettext', error.message);
  }
}

function parsedFile(relPath, type, sourceLocale, records) {
  return {
    file: {
      path: relPath,
      type,
      sourceLocale,
      locales: [...new Set(records.map((record) => record.locale).filter(Boolean))].sort(),
      keyCount: records.length,
      parseError: '',
    },
    records,
  };
}

function emptyParsedResource(relPath, type, parseError) {
  return {
    file: { path: relPath, type, sourceLocale: '', locales: [], keyCount: 0, parseError },
    records: [],
  };
}

function makeRecord(input) {
  const value = String(input.value || '');
  return {
    key: String(input.key || ''),
    locale: normalizeLocale(input.locale),
    value,
    sourcePath: normalizeRelPath(input.sourcePath),
    type: input.type,
    family: input.family,
    line: Number(input.line || 0),
    context: String(input.context || ''),
    placeholders: extractPlaceholders(value),
    richTextTags: extractRichTextTags(value),
    pluralCategories: [...new Set(input.pluralCategories || extractPluralCategories(value))].sort(),
    links: extractLinks(value),
    state: String(input.state || ''),
    itemCount: Number(input.itemCount || 0),
  };
}

export function groupResourceRecords(records) {
  const groups = new Map();
  for (const record of records) {
    const groupKey = `${record.family}:${record.key}`;
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(record);
  }
  for (const group of groups.values()) group.sort((left, right) => left.locale.localeCompare(right.locale));
  return groups;
}

export function resourceFamily(relPath, type, locale) {
  const normalized = normalizeRelPath(relPath);
  if (type === 'xcstrings') return normalized;
  if (type === 'strings' || type === 'stringsdict') {
    return normalized.replace(/(^|\/)[^/]+\.lproj\//, '$1*.lproj/');
  }
  if (type === 'android_xml') return normalized.replace(/(^|\/)values(?:-[^/]+)?\//, '$1values*/');
  let family = normalized;
  if (locale) {
    const escaped = locale.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    family = family
      .replace(new RegExp(`(^|/)${escaped}(?=/)`, 'i'), '$1*')
      .replace(new RegExp(`([._-])${escaped}(?=\\.[^.]+$)`, 'i'), '$1*')
      .replace(new RegExp(`(^|/)${escaped}(?=\\.[^.]+$)`, 'i'), '$1*');
  }
  return family;
}

export function localeFromResourcePath(relPath, sourceLocale = '') {
  const normalized = normalizeRelPath(relPath);
  for (const part of normalized.split('/')) {
    const lproj = part.match(/^(.+)\.lproj$/);
    if (lproj) return normalizeLocale(lproj[1]);
    if (part === 'values') return normalizeLocale(sourceLocale);
    const android = part.match(/^values-(.+)$/);
    if (android) return normalizeLocale(android[1].replace(/-r/g, '-'));
  }
  const parts = normalized.split('/');
  const localeRootIndex = parts.findIndex((part) => /^(locales?|i18n|l10n|translations?)$/i.test(part));
  if (localeRootIndex >= 0) {
    for (const candidate of parts.slice(localeRootIndex + 1, -1)) {
      if (isLocaleToken(candidate)) return normalizeLocale(candidate);
    }
  }
  const basename = path.posix.basename(normalized).replace(/\.(?:jsonc?|arb|ya?ml|po|pot)$/i, '');
  const tokens = basename.split(/[._-]/);
  for (let index = tokens.length - 1; index >= 0; index -= 1) {
    if (isLocaleToken(tokens[index])) return normalizeLocale(tokens[index]);
  }
  return '';
}

function isLocaleToken(value) {
  return /^[a-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/i.test(value);
}

function flattenStrings(value, prefix = '') {
  if (typeof value === 'string') return [[prefix, value]];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([key, child]) => flattenStrings(child, prefix ? `${prefix}.${key}` : key));
}

function stripBom(value) {
  return String(value).replace(/^\uFEFF/, '');
}

function decodeQuoted(value) {
  try {
    return JSON.parse(`"${String(value).replace(/"/g, '\\"')}"`);
  } catch {
    return String(value).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
}

function xmlText(value) {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)]]>/g, '$1')
    .replace(/<xliff:g\b[^>]*>([\s\S]*?)<\/xliff:g>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/gi, (_, value) => String.fromCodePoint(Number.parseInt(value, 16)))
    .replace(/\s+/g, ' ').trim();
}

function lineOfNeedle(text, needle) {
  const index = text.indexOf(needle);
  return index < 0 ? 0 : lineNumberAtIndex(text, index);
}
