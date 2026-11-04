import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  parseDocx,
  parseEpub,
  parseHtml,
  parseMarkdown,
  parsePlainText,
  parsePptx,
  parseXlsx,
} from './content-inspection-adapters.mjs';
import { openSafeArchive } from './content-inspection-archive.mjs';
import { contentIrTextCharacters, validateContentIr } from './content-inspection-contract.mjs';
import { extractPdfText } from './content-inspection-pdf.mjs';

const TEXT_EXTENSIONS = new Set(['.csv', '.ini', '.json', '.log', '.toml', '.tsv', '.txt', '.xml', '.yaml', '.yml']);
const LEGACY_EXTENSIONS = new Set(['.doc', '.ppt', '.xls']);
const IMAGE_EXTENSIONS = new Set(['.avif', '.bmp', '.gif', '.heic', '.jpeg', '.jpg', '.png', '.tif', '.tiff', '.webp']);
const MEDIA_TYPES = Object.freeze({
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  epub: 'application/epub+zip',
  html: 'text/html',
  markdown: 'text/markdown',
  pdf: 'application/pdf',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  text: 'text/plain',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
  legacy: 'application/x-ole-storage',
  image: 'image/*',
  unknown: 'application/octet-stream',
});
const DARWIN_SYSTEM_ROOT_ALIASES = new Set(['/etc', '/tmp', '/var']);

async function assertNoSymbolicLinkComponents(absolutePath) {
  const parsed = path.parse(absolutePath);
  const segments = path.relative(parsed.root, absolutePath).split(path.sep).filter(Boolean);
  let current = parsed.root;
  let leafStat = await fs.lstat(current);
  for (const segment of segments) {
    current = path.join(current, segment);
    leafStat = await fs.lstat(current);
    if (!leafStat.isSymbolicLink()) continue;
    const allowedDarwinRootAlias = process.platform === 'darwin'
      && path.dirname(current) === parsed.root
      && DARWIN_SYSTEM_ROOT_ALIASES.has(current);
    if (!allowedDarwinRootAlias) {
      throw new Error(`content source must not be a symbolic link: ${current}`);
    }
  }
  return leafStat;
}

function zipFormat(buffer, archiveLimits) {
  const archive = openSafeArchive(buffer, archiveLimits);
  if (archive.has('word/document.xml')) return 'docx';
  if (archive.has('ppt/presentation.xml')) return 'pptx';
  if (archive.has('xl/workbook.xml')) return 'xlsx';
  if (archive.has('META-INF/container.xml')) return 'epub';
  return 'zip';
}

export function detectContentFormat(buffer, filePath, options = {}) {
  const extension = path.extname(filePath).toLocaleLowerCase('en-US');
  let format = 'unknown';
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') format = 'pdf';
  else if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) format = zipFormat(buffer, options.archiveLimits);
  else if (buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) format = 'legacy';
  else if (['.html', '.htm', '.xhtml'].includes(extension)) format = 'html';
  else if (['.md', '.markdown', '.mdown'].includes(extension)) format = 'markdown';
  else if (TEXT_EXTENSIONS.has(extension)) format = 'text';
  else if (IMAGE_EXTENSIONS.has(extension)) format = 'image';
  else if (LEGACY_EXTENSIONS.has(extension)) format = 'legacy';
  const expected = {
    '.docx': 'docx', '.epub': 'epub', '.pdf': 'pdf', '.pptx': 'pptx', '.xlsx': 'xlsx',
  }[extension];
  const warnings = expected && expected !== format
    ? [{ code: 'extension-signature-mismatch', message: `File extension implies ${expected}, but content signature is ${format}.` }]
    : [];
  return { format, extension, mediaType: MEDIA_TYPES[format], warnings };
}

function unsupported(format, title, message, code = 'unsupported-format') {
  return {
    title,
    unitType: 'document',
    units: [],
    warnings: [{ code, message }],
    quality: { status: 'unsupported', confidence: 0, requiresVisual: false, reasons: [message] },
    parserId: 'none',
  };
}

async function parsePdf(filePath, options) {
  const extracted = await extractPdfText(filePath, options.pdf || {});
  const pages = String(extracted.text || '').split('\f').map((value) => value.trim()).filter(Boolean);
  const units = pages.map((text, index) => ({
    id: `page-${index + 1}`,
    ordinal: index + 1,
    locator: { type: 'page', value: `page:${index + 1}`, label: `Page ${index + 1}` },
    blocks: [{ type: 'paragraph', text, sourceLocator: { type: 'page', value: `page:${index + 1}` } }],
  }));
  const textAvailable = units.length > 0 && units.some((unit) => unit.blocks[0].text.length > 0);
  const reason = extracted.available
    ? 'The PDF has no extractable text layer; use OCR or targeted visual inspection.'
    : 'A local PDF semantic parser is unavailable; configure one before targeted visual inspection.';
  return {
    title: options.title || '',
    unitType: 'page',
    units,
    warnings: [...extracted.warnings, ...(!textAvailable ? [{ code: 'pdf-text-unavailable', message: reason }] : [])],
    quality: textAvailable
      ? { status: extracted.warnings.length ? 'partial' : 'complete', confidence: extracted.warnings.length ? 0.8 : 0.95, requiresVisual: false, reasons: [] }
      : { status: 'visual-required', confidence: 0, requiresVisual: true, reasons: [reason] },
    parserId: extracted.parserId,
  };
}

async function parseByFormat(format, buffer, filePath, options) {
  const title = path.basename(filePath, path.extname(filePath));
  if (format === 'text') return { ...parsePlainText(buffer.toString('utf8'), { title }), parserId: 'native-text' };
  if (format === 'markdown') return { ...parseMarkdown(buffer.toString('utf8'), { title }), parserId: 'native-markdown' };
  if (format === 'html') return { ...parseHtml(buffer.toString('utf8'), { title }), parserId: 'native-html' };
  if (format === 'docx') return { ...parseDocx(buffer, { title, archiveLimits: options.archiveLimits }), parserId: 'native-docx' };
  if (format === 'pptx') return { ...parsePptx(buffer, { title, archiveLimits: options.archiveLimits }), parserId: 'native-pptx' };
  if (format === 'xlsx') return { ...parseXlsx(buffer, { title, archiveLimits: options.archiveLimits }), parserId: 'native-xlsx' };
  if (format === 'epub') return { ...parseEpub(buffer, { title, archiveLimits: options.archiveLimits }), parserId: 'native-epub' };
  if (format === 'pdf') return parsePdf(filePath, { ...options, title });
  if (format === 'legacy') return unsupported(format, title, 'Legacy Office content requires a local macro-disabled conversion to OOXML before semantic inspection.', 'legacy-conversion-required');
  if (format === 'image') return {
    ...unsupported(format, title, 'Image content requires local OCR or targeted visual inspection.', 'image-ocr-required'),
    quality: { status: 'visual-required', confidence: 0, requiresVisual: true, reasons: ['The source is pixel-only.'] },
  };
  if (format === 'zip') return unsupported(format, title, 'Generic archives are inventories, not semantic documents; select a contained file explicitly.');
  return unsupported(format, title, 'No safe local semantic adapter recognizes this file.');
}

export async function inspectContentFile(filePath, options = {}) {
  const absolutePath = path.resolve(String(filePath || ''));
  const stat = await assertNoSymbolicLinkComponents(absolutePath);
  if (!stat.isFile()) throw new Error(`content source is not a regular file: ${absolutePath}`);
  const maxSourceBytes = Number(options.maxSourceBytes || 256 * 1024 * 1024);
  if (!Number.isSafeInteger(maxSourceBytes) || maxSourceBytes < 1) throw new Error('maxSourceBytes must be a positive safe integer');
  if (stat.size > maxSourceBytes) throw new Error(`content source exceeds ${maxSourceBytes} bytes`);
  const buffer = await fs.readFile(absolutePath);
  const detected = detectContentFormat(buffer, absolutePath, options);
  const parsed = await parseByFormat(detected.format, buffer, absolutePath, options);
  const ir = {
    schemaVersion: 1,
    kind: 'devrules-content-ir',
    source: {
      path: absolutePath,
      name: path.basename(absolutePath),
      extension: detected.extension,
      mediaType: detected.mediaType,
      sizeBytes: stat.size,
      sha256: createHash('sha256').update(buffer).digest('hex'),
    },
    document: {
      title: parsed.title || path.basename(absolutePath),
      unitType: parsed.unitType,
      unitCount: parsed.units.length,
      format: detected.format,
    },
    units: parsed.units,
    assets: [],
    warnings: [...detected.warnings, ...(parsed.warnings || [])],
    quality: parsed.quality || {
      status: (parsed.warnings || []).length ? 'partial' : 'complete',
      confidence: (parsed.warnings || []).length ? 0.85 : 1,
      requiresVisual: false,
      reasons: [],
    },
    parser: { id: parsed.parserId, version: '1', mode: 'semantic', localOnly: true },
  };
  ir.quality.textCharacters = contentIrTextCharacters(ir);
  const validation = validateContentIr(ir);
  if (!validation.valid) {
    throw new Error(`content parser returned invalid FileIR: ${validation.issues.map((entry) => `${entry.path} ${entry.message}`).join('; ')}`);
  }
  return ir;
}
