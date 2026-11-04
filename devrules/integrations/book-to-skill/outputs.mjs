import fs from 'node:fs/promises';
import path from 'node:path';

import {
  BOOK_TO_SKILL_OUTPUT_META,
  BOOK_TO_SKILL_OUTPUT_TEXT,
} from './constants.mjs';
import {
  exactKeys,
  inside,
  integer,
  line,
  object,
  sha256,
} from './primitives.mjs';

const METADATA_SOURCE_FIELDS = new Set([
  'source_file',
  'filename',
  'format',
  'extraction_method',
  'file_size_mb',
  'pages',
  'pages_label',
  'chars',
  'words',
  'estimated_tokens',
  'images_dropped',
  'chapters_detected',
  'chapters_method',
  'has_toc',
]);

async function boundedOutputFile(workdir, name, maxBytes) {
  const target = path.join(workdir, name);
  const before = await fs.lstat(target).catch(() => null);
  if (!before?.isFile() || before.isSymbolicLink()) {
    throw new Error(`provider output is missing or unsafe: ${name}`);
  }
  const real = await fs.realpath(target);
  if (!inside(workdir, real) || path.dirname(real) !== workdir) {
    throw new Error(`provider output escapes the exact workdir: ${name}`);
  }
  if (before.size > maxBytes) throw new Error(`provider output exceeds its limit: ${name}`);
  return { path: real, bytes: await fs.readFile(real), sizeBytes: before.size };
}

function nonNegativeNumber(value, label) {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be non-negative`);
  return value;
}

function decodeUtf8(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${label} is not valid UTF-8`);
  }
}

function sourceMarker(sourcePath, filename) {
  const rule = '='.repeat(80);
  return `${rule}\nSOURCE: ${filename} (Path: ${sourcePath})\n${rule}\n\n`;
}

function splitExtractedText(text, normalizedSources) {
  const positions = normalizedSources.map((source) => {
    const marker = sourceMarker(source.sourcePath, source.filename);
    const index = text.indexOf(marker);
    if (index < 0) throw new Error(`full_text.txt lacks the exact marker for ${source.sourceId}`);
    if (text.indexOf(marker, index + marker.length) >= 0) {
      throw new Error(`full_text.txt duplicates the exact marker for ${source.sourceId}`);
    }
    return { source, marker, index };
  }).sort((a, b) => a.index - b.index);

  const output = new Map();
  for (let index = 0; index < positions.length; index += 1) {
    const current = positions[index];
    const start = current.index + current.marker.length;
    const end = positions[index + 1]?.index ?? text.length;
    const extractedText = text.slice(start, end).replace(/^\s+|\s+$/g, '');
    if (!extractedText) throw new Error(`full_text.txt has no extracted text for ${current.source.sourceId}`);
    output.set(current.source.sourceId, extractedText);
  }
  return output;
}

function normalizeMetadata(metadata, plan) {
  if (!object(metadata) || !Array.isArray(metadata.sources)) {
    throw new Error('metadata.json must contain a sources array');
  }
  integer(metadata.total_sources, 'metadata.total_sources', { min: 1, max: plan.sources.length });
  if (metadata.total_sources !== metadata.sources.length) {
    throw new Error('metadata.total_sources does not match metadata.sources');
  }
  if (path.resolve(String(metadata.workdir || '')) !== plan.workdir) {
    throw new Error('metadata.workdir does not match the exact workdir');
  }
  if (path.resolve(String(metadata.output_text || '')) !== path.join(plan.workdir, BOOK_TO_SKILL_OUTPUT_TEXT)) {
    throw new Error('metadata.output_text does not match the expected output');
  }

  const requestedByPath = new Map(plan.sources.map((source) => [source.path, source]));
  const seen = new Set();
  const processed = [];
  for (const [index, raw] of metadata.sources.entries()) {
    if (!object(raw)) throw new Error(`metadata.sources[${index}] must be an object`);
    for (const key of Object.keys(raw)) {
      if (!METADATA_SOURCE_FIELDS.has(key)) {
        throw new Error(`metadata.sources[${index}].${key} is not allowed`);
      }
    }
    const sourcePath = path.resolve(String(raw.source_file || ''));
    const requested = requestedByPath.get(sourcePath);
    if (!requested) throw new Error(`metadata reports an unrequested source at index ${index}`);
    if (seen.has(requested.sourceId)) throw new Error(`metadata duplicates source ${requested.sourceId}`);
    seen.add(requested.sourceId);

    const filename = line(raw.filename, `metadata.sources[${index}].filename`, { max: 255 });
    if (filename !== requested.filename) {
      throw new Error(`metadata filename mismatch for ${requested.sourceId}`);
    }
    processed.push({
      sourceId: requested.sourceId,
      sourcePath,
      filename,
      format: line(raw.format, `metadata.sources[${index}].format`, { max: 80 }),
      extractionMethod: line(
        raw.extraction_method,
        `metadata.sources[${index}].extraction_method`,
        { max: 160 },
      ),
      pages: nonNegativeNumber(raw.pages, `metadata.sources[${index}].pages`),
      chars: nonNegativeNumber(raw.chars, `metadata.sources[${index}].chars`),
      words: nonNegativeNumber(raw.words, `metadata.sources[${index}].words`),
      estimatedTokens: nonNegativeNumber(
        raw.estimated_tokens,
        `metadata.sources[${index}].estimated_tokens`,
      ),
      imagesDropped: raw.images_dropped === null
        ? 0
        : nonNegativeNumber(raw.images_dropped, `metadata.sources[${index}].images_dropped`),
      chaptersDetected: nonNegativeNumber(
        raw.chapters_detected,
        `metadata.sources[${index}].chapters_detected`,
      ),
      chaptersMethod: line(
        raw.chapters_method,
        `metadata.sources[${index}].chapters_method`,
        { max: 40 },
      ),
      hasToc: raw.has_toc === true,
    });
  }
  return processed;
}

export async function readBookToSkillOutputs(plan) {
  const metadataFile = await boundedOutputFile(
    plan.workdir,
    BOOK_TO_SKILL_OUTPUT_META,
    plan.limits.maxMetadataBytes,
  );
  const textFile = await boundedOutputFile(
    plan.workdir,
    BOOK_TO_SKILL_OUTPUT_TEXT,
    plan.limits.maxOutputTextBytes,
  );
  if (textFile.bytes.includes(0)) throw new Error('full_text.txt contains a NUL byte');

  let metadata;
  try {
    metadata = JSON.parse(decodeUtf8(metadataFile.bytes, 'metadata.json'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('metadata.json is not valid JSON');
    throw error;
  }
  const text = decodeUtf8(textFile.bytes, 'full_text.txt');
  if (!text.trim()) throw new Error('full_text.txt is empty');

  const processed = normalizeMetadata(metadata, plan);
  const perSourceText = splitExtractedText(text, processed);
  return Object.freeze({
    processed: Object.freeze(processed.map((source) => Object.freeze({
      sourceId: source.sourceId,
      filename: source.filename,
      format: source.format,
      extractionMethod: source.extractionMethod,
      pages: source.pages,
      chars: source.chars,
      words: source.words,
      estimatedTokens: source.estimatedTokens,
      imagesDropped: source.imagesDropped,
      chaptersDetected: source.chaptersDetected,
      chaptersMethod: source.chaptersMethod,
      hasToc: source.hasToc,
      extractedTextDigest: sha256(perSourceText.get(source.sourceId)),
      extractedTextBytes: Buffer.byteLength(perSourceText.get(source.sourceId), 'utf8'),
    }))),
    textDigest: sha256(textFile.bytes),
    textBytes: textFile.sizeBytes,
    metadataDigest: sha256(metadataFile.bytes),
    metadataBytes: metadataFile.sizeBytes,
  });
}

export function extractionObservations(processed, stderr, failedSourceIds) {
  const sanitizationFindings = [];
  for (const source of processed) {
    if (String(stderr || '').split(/\r?\n/).some((lineText) => (
      lineText.includes('[security]') && lineText.includes(source.filename)
    ))) {
      sanitizationFindings.push(`${source.sourceId}: invisible Unicode was removed during extraction`);
    }
  }
  if (!sanitizationFindings.length && String(stderr || '').includes('[security]')) {
    sanitizationFindings.push('provider reported invisible Unicode removal for an extracted source');
  }

  return Object.freeze({
    sanitizationFindings,
    mediaLoss: processed
      .filter((source) => source.imagesDropped > 0)
      .map((source) => `${source.sourceId}: ${source.imagesDropped} image(s) were not extracted`),
    structureWarnings: [
      ...processed
        .filter((source) => !source.hasToc)
        .map((source) => `${source.sourceId}: table of contents not detected`),
      ...processed
        .filter((source) => source.chaptersMethod === 'none')
        .map((source) => `${source.sourceId}: chapter structure not detected`),
      ...failedSourceIds.map((sourceId) => `${sourceId}: provider did not report a processed source`),
    ],
  });
}
