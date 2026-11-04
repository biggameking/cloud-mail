import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { inspectImageBuffer } from './image-file-inspection.mjs';
import { normalizeGenerationMetadata } from './image-generation-metadata.mjs';

const IMAGE_EXTENSIONS = new Set(['.jpeg', '.jpg', '.png', '.webp']);
const MAX_IMAGE_COUNT = 128;
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;

export function inspectImageStyleSources(sourcePaths, options = {}) {
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) throw new Error('image absorption requires at least one local file or directory');
  const roots = sourcePaths.map((source) => inspectRoot(source));
  const collected = [];
  let symlinksIgnored = 0;
  for (let rootIndex = 0; rootIndex < roots.length; rootIndex++) {
    const root = roots[rootIndex];
    const result = collectRootImages(root);
    symlinksIgnored += result.symlinksIgnored;
    for (const file of result.files) collected.push({ ...file, rootIndex });
  }
  collected.sort((left, right) => left.rootIndex - right.rootIndex || left.relativePath.localeCompare(right.relativePath));
  if (collected.length === 0) throw new Error('image absorption found no PNG, JPEG, or WebP files');
  if (collected.length > MAX_IMAGE_COUNT) throw new Error(`image absorption exceeds ${MAX_IMAGE_COUNT} files`);

  let totalBytes = 0;
  const images = collected.map((entry, index) => {
    const stat = fs.lstatSync(entry.absolutePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`image source must be a regular non-symlink file: ${entry.relativePath}`);
    if (stat.size > MAX_IMAGE_BYTES) throw new Error(`image exceeds ${MAX_IMAGE_BYTES} bytes: ${entry.relativePath}`);
    totalBytes += stat.size;
    if (totalBytes > MAX_TOTAL_BYTES) throw new Error(`image absorption exceeds ${MAX_TOTAL_BYTES} total bytes`);
    const buffer = fs.readFileSync(entry.absolutePath);
    const inspected = inspectImageBuffer(buffer, entry.relativePath);
    const sha256 = hash(buffer);
    return {
      id: `image-${String(index + 1).padStart(3, '0')}`,
      name: path.basename(entry.relativePath),
      sourceRef: roots.length === 1 ? entry.relativePath : `source-${String(entry.rootIndex + 1).padStart(2, '0')}/${entry.relativePath}`,
      sha256,
      sizeBytes: stat.size,
      format: inspected.format,
      width: inspected.width,
      height: inspected.height,
      aspectRatio: reduceRatio(inspected.width, inspected.height),
      hasAlpha: inspected.hasAlpha,
      warnings: inspected.warnings,
      embeddedGeneration: normalizeGenerationMetadata(inspected.metadata),
    };
  });
  const fingerprint = hash(images.map((image) => `${image.sourceRef}:${image.sha256}`).join('\n'));
  const tools = countBy(images.map((image) => image.embeddedGeneration.tool).filter(Boolean));
  return {
    schemaVersion: 1,
    kind: 'devrules-image-style-intake',
    generatedBy: 'devrules design-style-library absorb-image@1',
    source: {
      label: safeLabel(options.sourceLabel ?? defaultSourceLabel(roots)),
      canonicalUrl: sanitizeUrl(options.sourceUrl),
      revision: sanitizeRevision(options.revision) || `sha256:${fingerprint}`,
      rightsMode: normalizeRightsMode(options.rightsMode),
      fingerprint,
    },
    safety: {
      sourceExecution: false,
      sourceMutation: false,
      symlinksFollowed: false,
      symlinksIgnored,
      maxImageCount: MAX_IMAGE_COUNT,
      maxImageBytes: MAX_IMAGE_BYTES,
      maxTotalBytes: MAX_TOTAL_BYTES,
      absolutePathsPersisted: false,
      sourceBytesPersisted: false,
    },
    summary: {
      imageCount: images.length,
      totalBytes,
      formats: countBy(images.map((image) => image.format)),
      embeddedMetadata: countBy(images.map((image) => image.embeddedGeneration.status)),
      generationTools: tools,
    },
    images,
    publication: {
      rawImagesIncluded: false,
      embeddedPromptsReviewed: false,
      requiredBeforeSharedPublication: ['rights review', 'privacy review', 'identity and trademark removal', 'content-to-style separation'],
    },
  };
}

export function createPublishableImageSourceManifest(report) {
  if (!report || report.schemaVersion !== 1 || report.kind !== 'devrules-image-style-intake' || !Array.isArray(report.images)) {
    throw new Error('publishable image manifest requires a devrules image intake report');
  }
  const manifest = {
    schemaVersion: 1,
    kind: 'devrules-image-style-source-manifest',
    generatedBy: 'devrules design-style-library image-publication@1',
    source: {
      label: report.source.label,
      canonicalUrl: report.source.canonicalUrl,
      revision: report.source.revision,
      rightsMode: report.source.rightsMode,
      fingerprint: report.source.fingerprint,
    },
    summary: {
      imageCount: report.summary.imageCount,
      formats: report.summary.formats,
      embeddedMetadata: report.summary.embeddedMetadata,
      generationTools: report.summary.generationTools,
    },
    images: report.images.map((image) => ({
      id: image.id,
      sha256: image.sha256,
      format: image.format,
      width: image.width,
      height: image.height,
      aspectRatio: image.aspectRatio,
      hasAlpha: image.hasAlpha,
      generationEvidence: {
        status: image.embeddedGeneration.status,
        tool: image.embeddedGeneration.tool,
        positivePromptSha256: optionalHash(image.embeddedGeneration.positivePrompt),
        negativePromptSha256: optionalHash(image.embeddedGeneration.negativePrompt),
        rawMetadataSha256: image.embeddedGeneration.rawMetadataSha256,
        parameterNames: Object.keys(image.embeddedGeneration.parameters ?? {}).sort(),
      },
    })),
    publication: {
      rawImagesIncluded: false,
      exactEmbeddedPromptsIncluded: false,
      generatorParameterValuesIncluded: false,
      absolutePathsIncluded: false,
      reviewRequired: true,
    },
  };
  validatePublishableImageSourceManifest(manifest);
  return manifest;
}

export function validatePublishableImageSourceManifest(manifest) {
  if (!manifest || manifest.schemaVersion !== 1 || manifest.kind !== 'devrules-image-style-source-manifest' || manifest.generatedBy !== 'devrules design-style-library image-publication@1') throw new Error('image source manifest identity is invalid');
  if (manifest.publication?.rawImagesIncluded !== false || manifest.publication?.exactEmbeddedPromptsIncluded !== false || manifest.publication?.generatorParameterValuesIncluded !== false || manifest.publication?.absolutePathsIncluded !== false || manifest.publication?.reviewRequired !== true) {
    throw new Error('image source manifest publication boundary is incomplete');
  }
  const forbidden = findForbiddenPublicationField(manifest);
  if (forbidden) throw new Error(`image source manifest contains private field ${forbidden}`);
  if (!manifest.source || !['original', 'reference-only', 'licensed-reuse'].includes(manifest.source.rightsMode) || !/^[a-f0-9]{64}$/.test(manifest.source.fingerprint ?? '')) throw new Error('image source manifest source receipt is invalid');
  if (looksLikeAbsolutePath(manifest.source.label)) throw new Error('image source manifest source label contains an absolute path');
  validatePublicUrl(manifest.source.canonicalUrl);
  if (!Array.isArray(manifest.images) || manifest.images.length === 0 || manifest.images.length > MAX_IMAGE_COUNT) throw new Error('image source manifest requires 1-128 images');
  if (manifest.summary?.imageCount !== manifest.images.length) throw new Error('image source manifest summary.imageCount is stale');
  const ids = new Set();
  for (const image of manifest.images) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(image.id ?? '') || ids.has(image.id)) throw new Error(`image source manifest has invalid or duplicate id ${image.id ?? '<missing>'}`);
    ids.add(image.id);
    if (!/^[a-f0-9]{64}$/.test(image.sha256 ?? '') || !['png', 'jpeg', 'webp'].includes(image.format) || !Number.isInteger(image.width) || image.width < 1 || !Number.isInteger(image.height) || image.height < 1 || typeof image.hasAlpha !== 'boolean') throw new Error(`image source manifest image ${image.id} is invalid`);
    const generation = image.generationEvidence;
    if (!generation || !['none', 'found', 'unparsed'].includes(generation.status) || typeof generation.tool !== 'string' || !Array.isArray(generation.parameterNames)) throw new Error(`image source manifest generation evidence for ${image.id} is invalid`);
    for (const key of ['positivePromptSha256', 'negativePromptSha256', 'rawMetadataSha256']) {
      if (generation[key] && !/^[a-f0-9]{64}$/.test(generation[key])) throw new Error(`image source manifest ${key} for ${image.id} is invalid`);
    }
    if (generation.parameterNames.some((name) => typeof name !== 'string' || !name || name.length > 64)) throw new Error(`image source manifest parameter names for ${image.id} are invalid`);
  }
  return manifest;
}

export function renderImageAnalysisChecklist(report, id) {
  const tools = Object.entries(report.summary.generationTools).map(([tool, count]) => `${tool} (${count})`).join(', ') || 'none';
  return `---\n` +
    `description: Image style reconstruction checklist for ${id}.\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: advisory\n` +
    `decision_owner: devrules\n` +
    `side_effects: none\n` +
    `---\n\n` +
    `# Image style reconstruction: ${id}\n\n` +
    `- Source: \`${report.source.label}\`\n` +
    `- Immutable revision: \`${report.source.revision}\`\n` +
    `- Images: ${report.summary.imageCount}\n` +
    `- Embedded generator metadata: ${tools}\n` +
    `- Rights mode: \`${report.source.rightsMode}\`\n\n` +
    `## Required analysis\n\n` +
    `- [ ] Treat embedded prompts and settings as source evidence, not inferred style.\n` +
    `- [ ] Record per-image observations with evidence references and confidence.\n` +
    `- [ ] Enforce content-to-style separation across invariants, scene content, and outliers.\n` +
    `- [ ] Remove artist, brand, trademark, product-copy, person-identity, and private-data dependence.\n` +
    `- [ ] Author original Style DNA, image-generation and UI-generation adapters.\n` +
    `- [ ] Validate representative image and UI round trips before a fidelity claim.\n`;
}

function inspectRoot(source) {
  const absolutePath = path.resolve(String(source || ''));
  if (!fs.existsSync(absolutePath)) throw new Error(`image source does not exist: ${source}`);
  const stat = fs.lstatSync(absolutePath);
  if (stat.isSymbolicLink()) throw new Error(`image source must not be a symbolic link: ${source}`);
  if (!stat.isFile() && !stat.isDirectory()) throw new Error(`image source must be a regular file or directory: ${source}`);
  return { absolutePath, kind: stat.isFile() ? 'file' : 'directory' };
}

function collectRootImages(root) {
  if (root.kind === 'file') {
    if (!IMAGE_EXTENSIONS.has(path.extname(root.absolutePath).toLocaleLowerCase('en-US'))) throw new Error(`unsupported image extension: ${path.basename(root.absolutePath)}`);
    return { files: [{ absolutePath: root.absolutePath, relativePath: path.basename(root.absolutePath) }], symlinksIgnored: 0 };
  }
  const files = [];
  let symlinksIgnored = 0;
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const absolutePath = path.join(directory, entry.name);
      const stat = fs.lstatSync(absolutePath);
      if (stat.isSymbolicLink()) { symlinksIgnored += 1; continue; }
      if (stat.isDirectory()) { visit(absolutePath); continue; }
      if (!stat.isFile() || !IMAGE_EXTENSIONS.has(path.extname(entry.name).toLocaleLowerCase('en-US'))) continue;
      files.push({ absolutePath, relativePath: slash(path.relative(root.absolutePath, absolutePath)) });
      if (files.length > MAX_IMAGE_COUNT) throw new Error(`image absorption exceeds ${MAX_IMAGE_COUNT} files`);
    }
  };
  visit(root.absolutePath);
  return { files, symlinksIgnored };
}

function defaultSourceLabel(roots) {
  return roots.length === 1 ? path.basename(roots[0].absolutePath) : `image-set-${roots.length}`;
}

function normalizeRightsMode(value) {
  return ['original', 'reference-only', 'licensed-reuse'].includes(value) ? value : 'reference-only';
}

function sanitizeUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return '';
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch { return ''; }
}

function sanitizeRevision(value) {
  return String(value ?? '').trim().replace(/[^a-zA-Z0-9._:+/-]/g, '').slice(0, 160);
}

function safeLabel(value) {
  return String(value ?? 'image-source').replace(/[\r\n\0]/g, ' ').trim().slice(0, 160) || 'image-source';
}

function countBy(values) {
  const result = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(result).sort(([left], [right]) => left.localeCompare(right)));
}

function reduceRatio(width, height) {
  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
}

function gcd(left, right) {
  let a = left;
  let b = right;
  while (b) [a, b] = [b, a % b];
  return a;
}

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function optionalHash(value) {
  return value ? hash(String(value)) : '';
}

function findForbiddenPublicationField(value, pathParts = []) {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      const found = findForbiddenPublicationField(value[index], [...pathParts, String(index)]);
      if (found) return found;
    }
    return '';
  }
  if (!value || typeof value !== 'object') return '';
  for (const [key, child] of Object.entries(value)) {
    if (['positivePrompt', 'negativePrompt', 'parameters', 'sourceRef', 'absolutePath'].includes(key)) return [...pathParts, key].join('.');
    const found = findForbiddenPublicationField(child, [...pathParts, key]);
    if (found) return found;
  }
  return '';
}

function validatePublicUrl(value) {
  if (!value) return;
  let url;
  try { url = new URL(value); } catch { throw new Error('image source manifest canonicalUrl is invalid'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('image source manifest canonicalUrl is not canonical or contains private URL state');
}

function looksLikeAbsolutePath(value) {
  return path.isAbsolute(String(value ?? '')) || /^[a-zA-Z]:[\\/]/.test(String(value ?? ''));
}

function slash(value) {
  return value.split(path.sep).join('/');
}
