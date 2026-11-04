import path from 'node:path';
import {
  collectFiles,
  lineNumberAtIndex,
  normalizeRelPath,
  readFileRetry,
  resolveRepoPath,
  safeStat,
  shortHash,
} from './support.mjs';
import {
  buildUnit,
  isLikelyHumanText,
  looksLikeLocalizationKey,
  mergeDuplicateUnits,
  namespaceFromPath,
  normalizeText,
} from './text.mjs';
import {
  maskScriptAndStyle,
  sanitizeCodeForScan,
  sanitizeMarkdownForKeyScan,
  sanitizeMarkupForScan,
} from './source-sanitizers.mjs';
import { describeSurfaceFile } from '../product-surface/identity.mjs';

export { describeSurfaceFile } from '../product-surface/identity.mjs';

const COPY_PROPERTY_NAMES = [
  'title', 'subtitle', 'heading', 'label', 'message', 'description', 'placeholder',
  'tooltip', 'caption', 'helper', 'hint', 'error', 'success', 'emptyState',
  'buttonText', 'actionText', 'accessibilityLabel', 'accessibilityHint',
];

export async function scanSource(repoPath, config) {
  const sourcePatterns = config.sourceGlobs.length
    ? config.sourceGlobs
    : await defaultSourcePatterns(repoPath, config);
  const collected = await collectFiles(repoPath, {
    includePatterns: sourcePatterns,
    excludePatterns: [...config.excludePatterns, ...config.resourcePatterns],
    extensions: config.sourceExtensions,
    maxFiles: config.maxFiles,
  });
  const issues = [...collected.issues];
  const units = [];
  const keyReferences = [];
  const files = [];

  for (const relPath of collected.files) {
    const absolutePath = resolveRepoPath(repoPath, relPath, 'source path');
    const stat = await safeStat(absolutePath);
    if (!stat) {
      issues.push({ code: 'source_file_disappeared', path: relPath, message: 'Source file disappeared during scan.' });
      continue;
    }
    if (stat.size > config.maxFileBytes) {
      issues.push({
        code: 'source_file_too_large',
        path: relPath,
        bytes: stat.size,
        limit: config.maxFileBytes,
        message: 'Source file was not scanned because it exceeds i18n.maxFileBytes.',
      });
      continue;
    }
    const text = await readFileRetry(absolutePath);
    const descriptor = describeSurfaceFile(relPath);
    const extracted = extractSourceFile(relPath, text, config, descriptor);
    units.push(...extracted.units);
    keyReferences.push(...extracted.keyReferences);
    files.push({ path: relPath, bytes: stat.size, ...descriptor });
  }

  return {
    sourcePatterns,
    files,
    units: mergeDuplicateUnits(units),
    keyReferences: dedupeKeyReferences(keyReferences),
    issues,
  };
}

async function defaultSourcePatterns(repoPath, config) {
  const roots = [];
  for (const candidate of config.sourceRoots) {
    const stat = await safeStat(path.join(repoPath, candidate));
    if (stat) roots.push(normalizeRelPath(candidate).replace(/\/+$/, ''));
  }
  const extensionPattern = `{${config.sourceExtensions.map((item) => item.replace(/^\./, '')).join(',')}}`;
  if (!roots.length) return [`**/*.${extensionPattern}`];
  return roots.map((root) => path.posix.extname(root) ? root : `${root}/**/*.${extensionPattern}`);
}

function extractSourceFile(relPath, text, config, descriptor) {
  const extension = path.posix.extname(relPath).toLowerCase();
  const scanText = ['.md', '.mdx'].includes(extension)
    ? sanitizeMarkdownForKeyScan(text)
    : ['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.html', '.htm', '.xml', '.storyboard', '.xib'].includes(extension)
      ? sanitizeMarkupForScan(text, extension)
      : sanitizeCodeForScan(text, extension);
  const keyReferences = extractLocalizationKeyReferences(relPath, scanText, config, descriptor.surfaceId);
  let candidates = [];
  if (['.md', '.mdx'].includes(extension)) candidates = extractMarkdown(relPath, text);
  else if (extension === '.swift') candidates = extractSwift(relPath, scanText);
  else if (['.tsx', '.jsx', '.vue', '.svelte', '.astro', '.html', '.htm', '.xml', '.storyboard', '.xib'].includes(extension)) {
    candidates = extractMarkup(relPath, scanText);
  } else if (['.kt', '.kts', '.java'].includes(extension)) candidates = extractAndroidSource(relPath, scanText);
  else if (extension === '.dart') candidates = extractDart(relPath, scanText);
  else candidates = extractCopyProperties(relPath, scanText);

  const localizedCandidates = new Set(keyReferences.map((reference) => `${reference.line}\0${reference.key}`));
  const units = candidates
    .filter((candidate) => !localizedCandidates.has(`${candidate.line}\0${candidate.text.trim()}`))
    .filter((candidate) => isLikelyHumanText(candidate.text))
    .map((candidate) => buildSourceUnit(relPath, candidate, config.sourceLocale, descriptor.surfaceId));
  return { units: mergeDuplicateUnits(units), keyReferences };
}

function extractLocalizationKeyReferences(relPath, text, config, surfaceId) {
  const references = [];
  const patterns = [
    { regex: /\b(?:t|\$t|i18n\.t|formatMessage|localizedText|localizedString)\s*\(\s*["'`]([^"'`]+)["'`]/g },
    { regex: /\b(?:NSLocalizedString|LocalizedStringResource)\s*\(\s*["']([^"']+)["']/g, allowAny: true },
    { regex: /\bString\s*\(\s*localized\s*:\s*["']([^"']+)["']/g, allowAny: true },
    { regex: /\bdefineMessage\s*\(\s*\{[\s\S]{0,240}?\bid\s*:\s*["']([^"']+)["']/g },
    { regex: /\b(?:intl\.)?formatMessage\s*\(\s*\{[\s\S]{0,160}?\bid\s*:\s*["']([^"']+)["']/g },
    { regex: /\b(?:stringResource|getString)\s*\(\s*R\.string\.([A-Za-z_][A-Za-z0-9_]*)/g, allowSimple: true },
    { regex: /\b(?:Text|Label|Button|Toggle|Picker|Section|NavigationLink|Menu|Link|TextField|SecureField)\s*\(\s*["']([^"']+)["']/g, allowAny: true, swiftOnly: true },
    { regex: /\.(?:navigationTitle|alert|confirmationDialog|help|accessibilityLabel|accessibilityHint)\s*\(\s*["']([^"']+)["']/g, allowAny: true, swiftOnly: true },
    { regex: /\b(?:i18nKey|messageId)\s*=\s*["']([^"']+)["']/g },
    { regex: /<FormattedMessage\b[^>]*\bid\s*=\s*["']([^"']+)["']/g },
    { regex: /\b(?:AppLocalizations|S)\.of\([^)]*\)!?\.([A-Za-z_][A-Za-z0-9_]*)/g, allowSimple: true },
    { regex: /\b(?:context\.)?(?:l10n|loc|localizations)\.([A-Za-z_][A-Za-z0-9_]*)/g, allowSimple: true },
  ];
  for (const call of config.localizationCalls) {
    if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(call)) continue;
    const escaped = call.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    patterns.push({ regex: new RegExp(`\\b${escaped}\\s*\\(\\s*["'\`]([^"'\`]+)["'\`]`, 'g') });
  }
  const extension = path.posix.extname(relPath).toLowerCase();
  for (const pattern of patterns) {
    if (pattern.swiftOnly && extension !== '.swift') continue;
    for (const match of text.matchAll(pattern.regex)) {
      const key = String(match[1] || '').trim();
      if (pattern.swiftOnly && key.includes('\\(')) continue;
      const simpleKey = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key);
      if (!key || (!pattern.allowAny && !looksLikeLocalizationKey(key) && !(pattern.allowSimple && simpleKey))) continue;
      references.push({
        key,
        sourcePath: relPath,
        line: lineNumberAtIndex(text, match.index || 0),
        surfaceId,
      });
    }
  }
  return references;
}

function extractMarkdown(relPath, text) {
  const candidates = [];
  const lines = text.split(/\r?\n/);
  let inFence = false;
  let inFrontmatter = lines[0]?.trim() === '---';
  let paragraph = [];
  let paragraphStart = 0;
  const flush = () => {
    const value = cleanupMarkdown(paragraph.join(' '));
    paragraph = [];
    if (value) candidates.push({ text: value, line: paragraphStart, kind: 'markdown_paragraph' });
  };
  for (let index = 0; index < lines.length; index += 1) {
    const trimmed = lines[index].trim();
    if (index === 0 && inFrontmatter) continue;
    if (inFrontmatter) {
      if (trimmed === '---') inFrontmatter = false;
      continue;
    }
    if (/^(```|~~~)/.test(trimmed)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence || /^<!--/.test(trimmed)) continue;
    if (!trimmed) {
      flush();
      continue;
    }
    const standalone = trimmed.match(/^(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+)(.+)$/);
    if (standalone) {
      flush();
      candidates.push({ text: cleanupMarkdown(standalone[1]), line: index + 1, kind: 'markdown_structural' });
      continue;
    }
    if (!paragraph.length) paragraphStart = index + 1;
    paragraph.push(trimmed);
  }
  flush();
  return candidates;
}

function cleanupMarkdown(value) {
  return String(value)
    .replace(/!\[[^\]]*]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)]\([^)]+\)/g, '$1')
    .replace(/`[^`]+`/g, '')
    .replace(/[*_~>#]+/g, '')
    .trim();
}

function extractSwift(relPath, text) {
  const candidates = [];
  const patterns = [
    ['swiftui_text', /\b(?:Text|Label|Button|Toggle|Picker|Section|NavigationLink|Menu|Link|TextField|SecureField)\s*\(\s*"((?:\\.|[^"\\])*)"/g],
    ['swiftui_modifier', /\.(?:navigationTitle|alert|confirmationDialog|help|accessibilityLabel|accessibilityHint)\s*\(\s*"((?:\\.|[^"\\])*)"/g],
    ['uikit_property', /\.(?:text|title|message|placeholder|accessibilityLabel|accessibilityHint)\s*=\s*"((?:\\.|[^"\\])*)"/g],
    ['uikit_set_title', /\bsetTitle\s*\(\s*"((?:\\.|[^"\\])*)"\s*,/g],
  ];
  for (const [kind, pattern] of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = swiftStaticCopy(match[1]);
      if (candidate) candidates.push({ text: candidate, line: lineNumberAtIndex(text, match.index || 0), kind });
    }
  }
  return candidates;
}

function swiftStaticCopy(value) {
  let text = String(value || '').replace(/\\\([^)]*\)/g, ' ');
  const unterminatedInterpolation = text.indexOf('\\(');
  if (unterminatedInterpolation >= 0) text = text.slice(0, unterminatedInterpolation);
  return decodeQuoted(text).trim();
}

function extractMarkup(relPath, text) {
  const candidates = [];
  const sanitized = stripScriptAndStyle(text);
  for (const match of sanitized.matchAll(/>([^<]{2,600})</g)) {
    const visible = match[1].replace(/\{\{[\s\S]*?}}|\{[\s\S]*?}/g, ' ');
    candidates.push({ text: decodeEntities(visible).trim(), line: lineNumberAtIndex(text, match.index || 0), kind: 'markup_text' });
  }
  const attributePattern = /\b(?:(?:android:)?(?:text|hint|contentDescription)|title|placeholder|alt|aria-label|aria-description|tooltip)\s*=\s*["']([^"'{}]+)["']/g;
  for (const match of sanitized.matchAll(attributePattern)) {
    if (/^@(?:string|android:string)\//.test(match[1]) || /^@null$/.test(match[1])) continue;
    candidates.push({ text: decodeEntities(match[1]), line: lineNumberAtIndex(text, match.index || 0), kind: 'markup_attribute' });
  }
  return [...candidates, ...extractCopyProperties(relPath, text)];
}

function extractAndroidSource(relPath, text) {
  const candidates = [];
  const pattern = /\b(?:Text|Button|setText|setTitle|Toast\.makeText|contentDescription)\s*\(\s*["']([^"']+)["']/g;
  for (const match of text.matchAll(pattern)) {
    candidates.push({ text: match[1], line: lineNumberAtIndex(text, match.index || 0), kind: 'android_ui_text' });
  }
  return [...candidates, ...extractCopyProperties(relPath, text)];
}

function extractDart(relPath, text) {
  const candidates = [];
  const pattern = /\b(?:Text|Tooltip|Semantics)\s*\(\s*(?:message\s*:\s*|label\s*:\s*)?["']([^"']+)["']/g;
  for (const match of text.matchAll(pattern)) {
    candidates.push({ text: match[1], line: lineNumberAtIndex(text, match.index || 0), kind: 'flutter_ui_text' });
  }
  return [...candidates, ...extractCopyProperties(relPath, text)];
}

function extractCopyProperties(relPath, text) {
  const candidates = [];
  const names = COPY_PROPERTY_NAMES.join('|');
  const pattern = new RegExp(`\\b(?:${names})\\b\\s*[:=]\\s*(["'\`])((?:\\\\.|(?!\\1)[^\\\\]){2,800})\\1`, 'gi');
  for (const match of text.matchAll(pattern)) {
    candidates.push({ text: decodeQuoted(match[2]), line: lineNumberAtIndex(text, match.index || 0), kind: 'copy_property' });
  }
  return candidates;
}

function buildSourceUnit(relPath, candidate, sourceLocale, surfaceId) {
  const text = normalizeText(candidate.text);
  const semanticIdentity = `${surfaceId}\0${candidate.kind}\0${text}`;
  return buildUnit({
    id: `auto.${shortHash(semanticIdentity)}`,
    sourceLocale,
    text,
    kind: candidate.kind,
    namespace: namespaceFromPath(relPath),
    sourcePath: relPath,
    semanticPath: `${surfaceId}:${candidate.kind}`,
    surfaceId,
    line: candidate.line,
    origin: 'source_scan',
  });
}

function stripScriptAndStyle(text) {
  return maskScriptAndStyle(text)
    .replace(/\{\/\*[\s\S]*?\*\/}/g, '');
}

function decodeQuoted(value) {
  return String(value).replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\`/g, '`');
}

function decodeEntities(value) {
  return String(value).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function dedupeKeyReferences(references) {
  const seen = new Set();
  return references.filter((reference) => {
    const identity = `${reference.key}:${reference.sourcePath}:${reference.line}`;
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).sort((left, right) => (
    left.sourcePath.localeCompare(right.sourcePath)
    || left.line - right.line
    || left.key.localeCompare(right.key)
  ));
}
