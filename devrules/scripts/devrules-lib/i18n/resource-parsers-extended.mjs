import { lineNumberAtIndex } from './support.mjs';

const PLURAL_CATEGORIES = new Set(['zero', 'one', 'two', 'few', 'many', 'other']);

export function parseAppleStringsdictValues(raw) {
  const root = parsePlistXml(raw);
  if (!root || Array.isArray(root) || typeof root !== 'object') {
    throw new Error('stringsdict root must be a plist dictionary');
  }
  return Object.entries(root).map(([key, value]) => {
    const leaves = collectStringLeaves(value);
    const pluralLeaves = leaves.filter((leaf) => leaf.categories.length);
    const selected = pluralLeaves.length ? pluralLeaves : leaves;
    return {
      key,
      value: selected.map((leaf) => (
        leaf.categories.length ? `${leaf.categories.at(-1)}: ${leaf.value}` : leaf.value
      )).join(' | '),
      pluralCategories: [...new Set(pluralLeaves.flatMap((leaf) => leaf.categories))].sort(),
      line: lineOfXmlKey(raw, key),
    };
  });
}

export function parseYamlLocaleValues(raw) {
  const records = [];
  const stack = [];
  const seen = new Set();
  const lines = String(raw).replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const original = lines[index];
    if (!original.trim() || original.trimStart().startsWith('#')) continue;
    if (original.includes('\t')) throw new Error(`YAML tabs are not supported (line ${index + 1})`);
    const trimmed = original.trim();
    if (trimmed === '---' || trimmed === '...') continue;
    if (/^-\s/.test(trimmed)) throw new Error(`YAML sequences are not supported (line ${index + 1})`);
    if (/[&*!]|<<\s*:/.test(unquotedYamlText(trimmed))) {
      throw new Error(`YAML anchors, aliases, tags, and merge keys require a project-native parser (line ${index + 1})`);
    }
    const match = original.match(/^(\s*)(?:"((?:\\.|[^"])*)"|'((?:''|[^'])*)'|([^:#][^:]*?))\s*:\s*(.*)$/);
    if (!match) throw new Error(`Unsupported YAML localization syntax (line ${index + 1})`);
    const indent = match[1].length;
    const key = decodeYamlKey(match[2], match[3], match[4]);
    if (!key) throw new Error(`YAML localization key is empty (line ${index + 1})`);
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    const rawValue = stripYamlComment(match[5]).trim();
    if (!rawValue) {
      stack.push({ indent, key });
      continue;
    }
    if (/^[|>]/.test(rawValue) || /^[\[{]/.test(rawValue)) {
      throw new Error(`YAML block and flow collections require a project-native parser (line ${index + 1})`);
    }
    const fullKey = [...stack.map((entry) => entry.key), key].join('.');
    if (seen.has(fullKey)) throw new Error(`Duplicate YAML localization key ${fullKey} (line ${index + 1})`);
    seen.add(fullKey);
    records.push({
      key: fullKey,
      value: decodeYamlScalar(rawValue),
      pluralCategories: stack
        .map((entry) => entry.key)
        .concat(key)
        .filter((part) => PLURAL_CATEGORIES.has(part)),
      line: index + 1,
    });
  }
  return records;
}

export function parseGettextValues(raw, sourceLocale, locale) {
  const records = [];
  const blocks = String(raw).split(/\r?\n\r?\n+/);
  for (const block of blocks) {
    const context = poValue(block, 'msgctxt');
    const source = poValue(block, 'msgid');
    if (!source) continue;
    const pluralSource = poValue(block, 'msgid_plural');
    const translations = poTranslations(block);
    records.push({
      key: context || `msgid.${source}`,
      value: translations.map((entry) => entry.value).join(' | ')
        || (locale === sourceLocale ? [source, pluralSource].filter(Boolean).join(' | ') : ''),
      context,
      pluralCategories: pluralSource ? ['one', 'other'] : [],
      line: lineOfNeedle(raw, `msgid "${source}`),
    });
  }
  return records;
}

function parsePlistXml(raw) {
  const input = String(raw)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/g, '')
    .replace(/<\/?plist\b[^>]*>/g, '');
  const tokens = [];
  const tokenPattern = /\s*(?:<(dict|array)\b[^>]*>|<\/(dict|array)>|<(key|string|integer|real|date|data)\b[^>]*>([\s\S]*?)<\/\3>|<(true|false)\s*\/>)/gy;
  let cursor = 0;
  while (cursor < input.length) {
    tokenPattern.lastIndex = cursor;
    const match = tokenPattern.exec(input);
    if (!match) {
      if (!input.slice(cursor).trim()) break;
      throw new Error(`Unsupported or malformed plist XML near byte ${cursor}`);
    }
    cursor = tokenPattern.lastIndex;
    if (match[1]) tokens.push({ kind: `open_${match[1]}` });
    else if (match[2]) tokens.push({ kind: `close_${match[2]}` });
    else if (match[3]) tokens.push({ kind: match[3], value: decodeXml(match[4]) });
    else tokens.push({ kind: match[5], value: match[5] === 'true' });
  }
  let index = 0;
  const parseValue = () => {
    const token = tokens[index++];
    if (!token) throw new Error('Unexpected end of plist XML');
    if (token.kind === 'open_dict') {
      const value = {};
      while (tokens[index]?.kind !== 'close_dict') {
        const keyToken = tokens[index++];
        if (keyToken?.kind !== 'key') throw new Error('Plist dictionary value is missing a key');
        value[keyToken.value] = parseValue();
      }
      index += 1;
      return value;
    }
    if (token.kind === 'open_array') {
      const value = [];
      while (tokens[index]?.kind !== 'close_array') value.push(parseValue());
      index += 1;
      return value;
    }
    if (['string', 'date', 'data'].includes(token.kind)) return token.value;
    if (token.kind === 'integer' || token.kind === 'real') return Number(token.value);
    if (token.kind === 'true' || token.kind === 'false') return token.value;
    throw new Error(`Unexpected plist token ${token.kind}`);
  };
  const value = parseValue();
  if (index !== tokens.length) throw new Error('Unexpected trailing plist XML');
  return value;
}

function collectStringLeaves(value, trail = []) {
  if (typeof value === 'string') {
    return [{
      value,
      categories: trail.filter((part) => PLURAL_CATEGORIES.has(part)),
    }];
  }
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => (
    key.startsWith('NSString') ? [] : collectStringLeaves(child, [...trail, key])
  ));
}

function lineOfXmlKey(raw, key) {
  const needle = `>${escapeXml(key)}<`;
  const index = String(raw).indexOf(needle);
  return index < 0 ? 0 : lineNumberAtIndex(raw, index);
}

function escapeXml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function decodeXml(value) {
  return String(value)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function unquotedYamlText(value) {
  return String(value).replace(/"(?:\\.|[^"])*"|'(?:''|[^'])*'/g, '');
}

function decodeYamlKey(doubleQuoted, singleQuoted, plain) {
  if (doubleQuoted != null) return decodeJsonString(doubleQuoted);
  if (singleQuoted != null) return singleQuoted.replace(/''/g, "'");
  return String(plain || '').trim();
}

function decodeYamlScalar(value) {
  if (value.startsWith('"') && value.endsWith('"')) return decodeJsonString(value.slice(1, -1));
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}

function decodeJsonString(value) {
  try {
    return JSON.parse(`"${value}"`);
  } catch (error) {
    throw new Error(`Invalid YAML quoted string: ${error.message}`);
  }
}

function stripYamlComment(value) {
  let single = false;
  let double = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "'" && !double) single = !single;
    else if (char === '"' && !single && value[index - 1] !== '\\') double = !double;
    else if (char === '#' && !single && !double && (index === 0 || /\s/.test(value[index - 1]))) {
      return value.slice(0, index);
    }
  }
  return value;
}

function poValue(block, name) {
  const lines = block.split(/\r?\n/);
  const index = lines.findIndex((line) => new RegExp(`^${name}\\s+"`).test(line));
  return index < 0 ? '' : readPoQuotedLines(lines, index);
}

function poTranslations(block) {
  const lines = block.split(/\r?\n/);
  const values = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (/^msgstr(?:\[\d+])?\s+"/.test(lines[index])) values.push({ value: readPoQuotedLines(lines, index) });
  }
  return values;
}

function readPoQuotedLines(lines, start) {
  const values = [];
  const first = lines[start].match(/^[^\s]+\s+("(?:\\.|[^"])*)"\s*$/);
  if (!first) throw new Error(`Malformed gettext string: ${lines[start]}`);
  values.push(JSON.parse(`${first[1]}"`));
  for (let index = start + 1; index < lines.length; index += 1) {
    const continuation = lines[index].match(/^\s*("(?:\\.|[^"])*")\s*$/);
    if (!continuation) break;
    values.push(JSON.parse(continuation[1]));
  }
  return values.join('');
}

function lineOfNeedle(text, needle) {
  const index = String(text).indexOf(needle);
  return index < 0 ? 0 : lineNumberAtIndex(text, index);
}
