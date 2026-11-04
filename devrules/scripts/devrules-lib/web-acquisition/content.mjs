import path from 'node:path';

import { webDigest } from './contract.mjs';

const HTML_ENTITIES = Object.freeze({ amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"' });

function decodeHtml(text) {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    const lowered = entity.toLowerCase();
    if (lowered.startsWith('#x')) return String.fromCodePoint(Number.parseInt(lowered.slice(2), 16));
    if (lowered.startsWith('#')) return String.fromCodePoint(Number.parseInt(lowered.slice(1), 10));
    return HTML_ENTITIES[lowered] ?? match;
  });
}

export function mediaTypeFromPath(filePath) {
  const extension = path.extname(String(filePath || '')).toLowerCase();
  return ({
    '.txt': 'text/plain', '.md': 'text/markdown', '.markdown': 'text/markdown', '.html': 'text/html', '.htm': 'text/html',
    '.json': 'application/json', '.xml': 'application/xml', '.csv': 'text/csv', '.tsv': 'text/tab-separated-values',
    '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })[extension] || 'application/octet-stream';
}

export function normalizeMediaType(value, fallback = 'application/octet-stream') {
  return String(value || fallback).split(';')[0].trim().toLowerCase() || fallback;
}

export function isLocallyReadableText(mediaType) {
  const type = normalizeMediaType(mediaType);
  return type.startsWith('text/') || ['application/json', 'application/xml', 'application/xhtml+xml', 'application/javascript'].includes(type);
}

export function extractLocalText(bytes, mediaType, options = {}) {
  const type = normalizeMediaType(mediaType);
  if (!isLocallyReadableText(type)) {
    return {
      text: '',
      parser: { id: 'devrules-content-inspection-router', version: 1, localOnly: true },
      limitations: ['binary-body-not-inlined', 'route-to-file-content-inspection'],
    };
  }
  let text = Buffer.from(bytes).toString('utf8').replace(/\u0000/g, '');
  if (type === 'text/html' || type === 'application/xhtml+xml') {
    text = text
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|section|article|main|header|footer|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    text = decodeHtml(text);
  }
  text = text.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const maxChars = Math.max(256, Math.min(Number(options.maxChars || 120_000), 500_000));
  const truncated = text.length > maxChars;
  return {
    text: truncated ? text.slice(0, maxChars) : text,
    parser: { id: type.includes('html') ? 'devrules-html-text-v1' : 'devrules-utf8-text-v1', version: 1, localOnly: true },
    limitations: truncated ? ['parsed-text-character-limit'] : [],
    truncated,
  };
}

export function buildPassages(text, sourceRef, options = {}) {
  const value = String(text || '');
  const target = Math.max(240, Math.min(Number(options.targetChars || 900), 2_000));
  const maximum = Math.max(1, Math.min(Number(options.maxPassages || 64), 256));
  const passages = [];
  let start = 0;
  while (start < value.length && passages.length < maximum) {
    let end = Math.min(value.length, start + target);
    if (end < value.length) {
      const boundary = Math.max(value.lastIndexOf('\n', end), value.lastIndexOf('. ', end), value.lastIndexOf('。', end));
      if (boundary > start + Math.floor(target / 2)) end = boundary + 1;
    }
    const content = value.slice(start, end).trim();
    if (content) {
      passages.push({
        passageId: `passage-${webDigest(`${sourceRef}\0${start}\0${end}\0${content}`).slice('sha256:'.length, 'sha256:'.length + 20)}`,
        sourceRef,
        startOffset: start,
        endOffset: end,
        content,
        contentHash: webDigest(content),
      });
    }
    start = Math.max(end, start + 1);
  }
  return passages;
}

export function boundedFind(text, needle, options = {}) {
  const source = String(text || '');
  const query = String(needle || '').trim();
  const maxChars = Math.max(128, Math.min(Number(options.maxChars || 2_000), 12_000));
  if (!query) return { found: false, startOffset: null, endOffset: null, content: source.slice(0, maxChars), truncated: source.length > maxChars };
  const index = source.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (index < 0) return { found: false, startOffset: null, endOffset: null, content: '', truncated: false };
  const margin = Math.max(0, Math.floor((maxChars - query.length) / 2));
  const start = Math.max(0, index - margin);
  const end = Math.min(source.length, start + maxChars);
  return {
    found: true,
    startOffset: index,
    endOffset: index + query.length,
    content: source.slice(start, end),
    truncated: start > 0 || end < source.length,
  };
}
