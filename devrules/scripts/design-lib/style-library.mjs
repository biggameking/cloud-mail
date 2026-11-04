import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadDesignSource } from './design-source.mjs';
import { validatePublishableImageSourceManifest } from './image-style-intake.mjs';
import { canonicalDigest, stableStringify, synthesizeStyleDna, validateStyleDna } from './style-dna.mjs';
import { findStyles as searchStyles, resolveStyleId } from './style-discovery.mjs';
import { compileStylePromptRecipes, validateStylePromptRecipe } from './style-prompts.mjs';
import { validateVisualSemanticProfile } from './visual-semantic-profile.mjs';
import { loadVisualKnowledge } from './visual-knowledge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultKnowledge = path.resolve(here, '..', '..', 'design-hub/knowledge');

const V1_REQUIRED_FILES = ['style.json', 'DESIGN.md', 'evidence.json', 'application.md'];
const V2_REQUIRED_FILE_KEYS = ['design', 'tokens', 'evidence', 'application', 'previewRecipe'];
const V2_PUBLISHED_FILE_KEYS = ['css', 'resolvedTokens', 'previewCss', 'preview', 'manifest'];
const RECONSTRUCTION_SOURCE_KEYS_V1 = ['imageSourceManifest', 'imageAnalysis', 'styleDna', 'imagePromptRecipe', 'uiPromptRecipe'];
const RECONSTRUCTION_SOURCE_KEYS_V2 = ['imageSourceManifest', 'imageAnalysis', 'semanticProfile', 'styleDna', 'imagePromptRecipe', 'uiPromptRecipe', 'gamePromptRecipe'];
const RECONSTRUCTION_ARTIFACT_KEYS_V1 = ['promptImage', 'promptUi'];
const RECONSTRUCTION_ARTIFACT_KEYS_V2 = ['promptImage', 'promptUi', 'promptGame'];
const MANIFEST_SOURCE_KEYS = [...V2_REQUIRED_FILE_KEYS, 'previewSource'];
const MANIFEST_ARTIFACT_KEYS = ['css', 'resolvedTokens', 'previewCss', 'preview', 'previewDark'];
const RECONSTRUCTION_CAPABILITIES_V1 = Object.freeze({
  imageStyleReconstruction: 'devrules-style-dna@1',
  imageGeneration: 'devrules-style-prompt@1',
  uiGeneration: 'devrules-style-prompt@1',
});
const RECONSTRUCTION_CAPABILITIES_V2 = Object.freeze({
  imageStyleReconstruction: 'devrules-style-dna@2',
  visualSemanticProfile: 'devrules-visual-semantic-profile@1',
  imageGeneration: 'devrules-style-prompt@2',
  uiGeneration: 'devrules-style-prompt@2',
  gameArtGeneration: 'devrules-style-prompt@2',
});
const RECONSTRUCTION_CAPABILITY_KEYS = new Set([...Object.keys(RECONSTRUCTION_CAPABILITIES_V1), ...Object.keys(RECONSTRUCTION_CAPABILITIES_V2)]);
const REQUIRED_SECTIONS = ['Overview', 'Colors', 'Typography', 'Components', "Do's and Don'ts"];
const RIGHTS_MODES = new Set(['original', 'reference-only', 'licensed-reuse']);

function readCatalog(libraryRoot) {
  const catalogPath = path.join(libraryRoot, 'catalog.json');
  if (!fs.existsSync(catalogPath)) return { schemaVersion: 2, styles: [] };
  return JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
}

export function listStyles(libraryRoot) {
  const catalog = readCatalog(libraryRoot);
  return [...(catalog.styles ?? [])].sort((a, b) => a.id.localeCompare(b.id));
}

export function findStyles(libraryRoot, query) {
  return searchStyles(listStyles(libraryRoot), query);
}

export function inspectStyle(libraryRoot, idOrName) {
  const styleRoot = resolveStyle(libraryRoot, idOrName);
  const validation = validateStyle(styleRoot, { expectedId: looksLikeStyleId(idOrName) ? idOrName : undefined });
  return { styleRoot, ...validation };
}

export function rebuildCatalog(libraryRoot, { apply } = {}) {
  const catalog = buildCatalog(libraryRoot);
  const catalogPath = path.join(libraryRoot, 'catalog.json');
  if (apply) {
    fs.mkdirSync(libraryRoot, { recursive: true });
    fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  }
  return { status: apply ? 'cataloged' : 'planned', catalogPath, catalog };
}

export function resolveStyle(libraryRoot, idOrPath) {
  const direct = path.resolve(idOrPath);
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) return direct;
  const root = path.resolve(libraryRoot);
  const byId = path.join(root, idOrPath);
  if (fs.existsSync(byId)) return byId;
  const resolvedId = resolveStyleId(listStyles(root), idOrPath);
  return resolvedId ? path.join(root, resolvedId) : byId;
}

export function validateStyle(styleRoot, { expectedId, sourceOnly = false } = {}) {
  const errors = [];
  const metadataPath = path.join(styleRoot, 'style.json');
  if (!fs.existsSync(metadataPath)) return { valid: false, errors: ['missing style.json'], metadata: null, schemaVersion: null };
  if (!containedFile(styleRoot, 'style.json', errors, 'style.json')) {
    return { valid: false, errors, metadata: null, schemaVersion: null };
  }

  let metadata;
  try {
    metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  } catch (error) {
    return { valid: false, errors: [`invalid style.json: ${error.message}`], metadata: null, schemaVersion: null };
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return { valid: false, errors: ['style.json must contain an object'], metadata: null, schemaVersion: null };
  }

  const schemaVersion = metadata.schemaVersion ?? 1;
  if (![1, 2].includes(schemaVersion)) errors.push('style schemaVersion must be 1 or 2');
  const fileMap = schemaVersion === 2 ? validateV2Files(styleRoot, metadata, errors, sourceOnly) : v1FileMap(styleRoot, errors);
  validateIdentity(styleRoot, metadata, expectedId, errors);

  let evidence;
  if (fileMap.evidence && fs.existsSync(fileMap.evidence)) {
    try {
      evidence = JSON.parse(fs.readFileSync(fileMap.evidence, 'utf8'));
    } catch (error) {
      errors.push(`invalid evidence.json: ${error.message}`);
    }
  }
  if (!evidence || !Array.isArray(evidence.sources) || evidence.sources.length === 0) {
    errors.push('evidence.json requires at least one source');
  }

  if (fileMap.design && fs.existsSync(fileMap.design)) {
    validateDesign(fileMap.design, fileMap.tokens, schemaVersion, errors);
  }
  if (schemaVersion === 2) {
    validateV2Metadata(metadata, evidence, errors);
    validatePreviewRecipe(fileMap, errors);
    validateStyleReconstruction(metadata, fileMap, errors);
    if (!sourceOnly && metadata.status === 'published') validateGeneratedArtifacts(styleRoot, metadata, fileMap, errors);
  }

  return { valid: errors.length === 0, errors, metadata, schemaVersion, files: relativeFileMap(styleRoot, fileMap) };
}

export function publishStyle({ sourceRoot, libraryRoot, apply }) {
  const validation = validateStyle(sourceRoot);
  if (!validation.valid) return { status: 'invalid', ...validation };
  const id = validation.metadata.id;
  const destination = path.join(libraryRoot, id);
  if (fs.existsSync(destination)) {
    return { status: 'conflict', id, destination, message: 'published style already exists; edit it explicitly and validate instead of overwriting' };
  }
  const files = sourceFiles(validation);
  if (!apply) return { status: 'planned', id, destination, files };

  fs.mkdirSync(libraryRoot, { recursive: true });
  fs.mkdirSync(destination, { recursive: false });
  for (const relative of files) copyContainedFile(sourceRoot, destination, relative);
  rebuildCatalog(libraryRoot, { apply: true });
  return { status: 'published', id, destination, files };
}

export function applyStyle({ styleRoot, targetRoot, apply }) {
  const validation = validateStyle(styleRoot);
  if (!validation.valid) return { status: 'invalid', ...validation };

  const metadata = validation.metadata;
  const designRelative = validation.files.design;
  const outputs = [
    { source: path.join(styleRoot, designRelative), target: path.join(targetRoot, 'DESIGN.md') },
    { source: path.join(styleRoot, validation.files.application), target: path.join(targetRoot, 'docs', 'design', 'style-application.md') },
  ];
  if (validation.schemaVersion === 2) {
    outputs.push({ source: path.join(styleRoot, validation.files.tokens), target: path.join(targetRoot, 'design.tokens.json') });
    if (styleReconstructionEnabled(metadata)) {
      const version = reconstructionVersion(metadata);
      outputs.push(
        { source: path.join(styleRoot, validation.files.styleDna), target: path.join(targetRoot, 'docs', 'design', 'style-dna.json') },
        { source: path.join(styleRoot, validation.files.imagePromptRecipe), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'image-generation.json') },
        { source: path.join(styleRoot, validation.files.uiPromptRecipe), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'ui-generation.json') },
        { source: path.join(styleRoot, validation.files.promptImage), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'image-generation.md') },
        { source: path.join(styleRoot, validation.files.promptUi), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'ui-generation.md') },
      );
      if (version === 2) {
        outputs.push(
          { source: path.join(styleRoot, validation.files.semanticProfile), target: path.join(targetRoot, 'docs', 'design', 'visual-semantic-profile.json') },
          { source: path.join(styleRoot, validation.files.gamePromptRecipe), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'game-art-generation.json') },
          { source: path.join(styleRoot, validation.files.promptGame), target: path.join(targetRoot, 'docs', 'design', 'prompts', 'game-art-generation.md') },
        );
      }
    }
  }
  outputs.push({
    content: JSON.stringify({
      schemaVersion: validation.schemaVersion,
      style: metadata.id,
      styleVersion: metadata.version,
      source: `devrules/design-hub/styles/${metadata.id}`,
      tokenFormat: metadata.tokenFormat ?? null,
      rightsMode: metadata.rights?.mode ?? null,
      ...(styleReconstructionEnabled(metadata) ? { capabilities: metadata.capabilities } : {}),
      editableFork: true,
    }, null, 2) + '\n',
    target: path.join(targetRoot, 'docs', 'design', 'style-source.json'),
  });

  const conflicts = outputs.filter((output) => {
    if (!fs.existsSync(output.target)) return false;
    const expected = output.content ?? fs.readFileSync(output.source, 'utf8');
    return fs.readFileSync(output.target, 'utf8') !== expected;
  }).map((output) => slash(path.relative(targetRoot, output.target)));
  if (conflicts.length > 0) {
    return { status: 'conflict', id: metadata.id, conflicts, message: 'target files differ; merge them through design-change instead of overwriting' };
  }

  const relativeOutputs = outputs.map((output) => slash(path.relative(targetRoot, output.target)));
  if (!apply) return { status: 'planned', id: metadata.id, targetRoot, outputs: relativeOutputs };
  for (const output of outputs) {
    fs.mkdirSync(path.dirname(output.target), { recursive: true });
    fs.writeFileSync(output.target, output.content ?? fs.readFileSync(output.source, 'utf8'), 'utf8');
  }
  return { status: 'applied', id: metadata.id, targetRoot, outputs: relativeOutputs };
}

function validateV2Files(styleRoot, metadata, errors, sourceOnly) {
  if (metadata.format !== 'devrules-design-pack') errors.push('v2 style format must be devrules-design-pack');
  if (metadata.tokenFormat !== 'dtcg-2025.10') errors.push('v2 tokenFormat must be dtcg-2025.10');
  if (!metadata.files || typeof metadata.files !== 'object' || Array.isArray(metadata.files)) {
    errors.push('v2 style.json requires a files object');
    return {};
  }
  const reconstruction = hasStyleReconstruction(metadata);
  const reconstructionSourceKeys = reconstruction ? reconstructionSourceKeysFor(metadata) : [];
  const reconstructionArtifactKeys = reconstruction ? reconstructionArtifactKeysFor(metadata) : [];
  const sourceKeys = [...V2_REQUIRED_FILE_KEYS, ...reconstructionSourceKeys];
  const artifactKeys = [...V2_PUBLISHED_FILE_KEYS, ...reconstructionArtifactKeys];
  const required = metadata.status === 'published' && !sourceOnly ? [...sourceKeys, ...artifactKeys] : sourceKeys;
  const fileMap = {};
  for (const key of required) {
    const relative = metadata.files[key];
    if (!relative) {
      errors.push(`v2 files.${key} is required${metadata.status === 'published' && V2_PUBLISHED_FILE_KEYS.includes(key) ? ' for published styles' : ''}`);
      continue;
    }
    fileMap[key] = containedFile(styleRoot, relative, errors, `files.${key}`);
  }
  if (reconstruction && (sourceOnly || metadata.status !== 'published')) {
    for (const key of reconstructionArtifactKeys) {
      if (!metadata.files[key]) errors.push(`v2 files.${key} is required for image style reconstruction`);
      else containedPath(styleRoot, metadata.files[key], errors, `files.${key}`);
    }
  }
  for (const [key, relative] of Object.entries(metadata.files)) {
    if (key in fileMap || typeof relative !== 'string') continue;
    const resolved = containedFile(styleRoot, relative, errors, `files.${key}`, false);
    if (resolved) fileMap[key] = resolved;
  }
  return fileMap;
}

function v1FileMap(styleRoot, errors) {
  return Object.fromEntries(Object.entries({ style: 'style.json', design: 'DESIGN.md', evidence: 'evidence.json', application: 'application.md' })
    .map(([key, relative]) => [key, containedFile(styleRoot, relative, errors, `files.${key}`)]));
}

function validateIdentity(styleRoot, metadata, expectedId, errors) {
  const directoryId = path.basename(styleRoot);
  const id = typeof metadata.id === 'string' ? metadata.id : '<missing>';
  if (typeof metadata.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(metadata.id)) errors.push('style id must be kebab-case');
  if (metadata.id !== directoryId) errors.push(`style id ${id} does not match directory ${directoryId}`);
  if (expectedId && metadata.id !== expectedId) errors.push(`style id ${id} does not match requested id ${expectedId}`);
  if (['name', 'version', 'description'].some((key) => typeof metadata[key] !== 'string' || !metadata[key].trim())) errors.push('style.json requires name, version, and description');
  if (metadata.status !== 'published' && metadata.status !== 'draft') errors.push('style status must be draft or published');
  if (!Array.isArray(metadata.sources) || metadata.sources.length === 0) errors.push('style.json requires at least one source');
}

function validateDesign(designPath, tokenPath, schemaVersion, errors) {
  const design = fs.readFileSync(designPath, 'utf8');
  for (const section of REQUIRED_SECTIONS) {
    if (!new RegExp(`^## ${escapeRegExp(section)}\\s*$`, 'm').test(design)) errors.push(`DESIGN.md missing ## ${section}`);
  }
  if (!/^---\s*[\r\n]/.test(design)) errors.push('DESIGN.md requires YAML front matter');
  if (schemaVersion !== 2) return;
  try {
    const source = loadDesignSource(designPath);
    if (source.mode !== 'v2') errors.push('v2 DESIGN.md requires tokenSource');
    else if (tokenPath && path.resolve(source.tokenPath) !== path.resolve(tokenPath)) errors.push('DESIGN.md tokenSource must match style.json files.tokens');
  } catch (error) {
    errors.push(`invalid v2 design source: ${error.message}`);
  }
}

function validateV2Metadata(metadata, evidence, errors) {
  if (!metadata.rights || !RIGHTS_MODES.has(metadata.rights.mode)) errors.push('v2 style requires rights.mode: original, reference-only, or licensed-reuse');
  if (!metadata.rights?.assetPolicy) errors.push('v2 style requires rights.assetPolicy');
  if (!Array.isArray(metadata.tags) || metadata.tags.length === 0) errors.push('v2 style requires non-empty tags');
  if (!Array.isArray(metadata.suitableFor) || metadata.suitableFor.length === 0) errors.push('v2 style requires non-empty suitableFor');
  if (!Array.isArray(metadata.notFor) || metadata.notFor.length === 0) errors.push('v2 style requires non-empty notFor');
  if (metadata.rights?.mode === 'reference-only' && Array.isArray(evidence?.sources) && evidence.sources.some((source) => !source?.revision)) {
    errors.push('reference-only evidence sources require an immutable revision');
  }
  if (hasStyleReconstruction(metadata)) {
    if (!metadata.capabilities || typeof metadata.capabilities !== 'object' || Array.isArray(metadata.capabilities)) {
      errors.push('image style reconstruction requires a capabilities object');
    } else {
      const capabilities = reconstructionCapabilitiesFor(metadata);
      if (!capabilities) errors.push('capabilities.imageStyleReconstruction must be devrules-style-dna@1 or devrules-style-dna@2');
      for (const [key, expected] of Object.entries(capabilities ?? {})) {
        if (metadata.capabilities[key] !== expected) errors.push(`capabilities.${key} must be ${expected}`);
      }
    }
  }
}

function validatePreviewRecipe(fileMap, errors) {
  if (!fileMap.previewRecipe || !fs.existsSync(fileMap.previewRecipe)) return;
  try {
    const recipe = JSON.parse(fs.readFileSync(fileMap.previewRecipe, 'utf8'));
    if (recipe.schemaVersion !== 1) errors.push('preview recipe schemaVersion must be 1');
    if (!recipe.title || !Array.isArray(recipe.sections) || recipe.sections.length === 0) errors.push('preview recipe requires title and non-empty sections');
  } catch (error) {
    errors.push(`invalid preview recipe: ${error.message}`);
  }
}

function validateStyleReconstruction(metadata, fileMap, errors) {
  if (!hasStyleReconstruction(metadata)) return;
  const version = reconstructionVersion(metadata);
  const sourceKeys = reconstructionSourceKeysFor(metadata);
  if (!version || sourceKeys.some((key) => !fileMap[key] || !fs.existsSync(fileMap[key]))) return;
  try {
    const manifest = readJson(fileMap.imageSourceManifest, 'image source manifest');
    validatePublishableImageSourceManifest(manifest);

    const analysis = readJson(fileMap.imageAnalysis, 'image style analysis');
    const manifestDigest = canonicalDigest(manifest);
    const dna = readJson(fileMap.styleDna, 'Style DNA');
    let semanticProfile = null;
    let expectedDna;
    if (version === 2) {
      semanticProfile = readJson(fileMap.semanticProfile, 'visual semantic profile');
      const knowledge = loadVisualKnowledge(defaultKnowledge, { includeCorpus: false });
      validateVisualSemanticProfile(semanticProfile, {
        taxonomy: knowledge.taxonomy,
        recipes: knowledge.recipes,
        expectedStyle: analysis.style,
        expectedManifestDigest: manifestDigest,
        expectedAnalysisDigest: canonicalDigest(analysis),
        imageIds: analysis.images.map((image) => image.id),
      });
      expectedDna = synthesizeStyleDna(analysis, { semanticProfile, taxonomy: knowledge.taxonomy, recipes: knowledge.recipes });
    } else {
      expectedDna = synthesizeStyleDna(analysis);
    }
    validateStyleDna(dna);
    if (dna.schemaVersion !== version) throw new Error(`Style DNA schemaVersion ${dna.schemaVersion} does not match capability version ${version}`);
    if (stableStringify(dna) !== stableStringify(expectedDna)) throw new Error('Style DNA is stale or does not match image analysis');
    if (dna.source.manifestDigest !== manifestDigest) throw new Error('Style DNA does not match the public image source manifest');
    if (dna.id !== metadata.id) throw new Error('Style DNA id does not match style.json');
    const manifestIds = manifest.images.map((image) => image.id).sort();
    const analysisIds = analysis.images.map((image) => image.id).sort();
    if (stableStringify(manifestIds) !== stableStringify(analysisIds)) throw new Error('image analysis inventory does not match image source manifest');

    const expectedPrompts = compileStylePromptRecipes(dna);
    const imageRecipe = readJson(fileMap.imagePromptRecipe, 'image prompt recipe');
    const uiRecipe = readJson(fileMap.uiPromptRecipe, 'UI prompt recipe');
    validateStylePromptRecipe(imageRecipe, { styleDna: dna, target: 'image' });
    validateStylePromptRecipe(uiRecipe, { styleDna: dna, target: 'ui' });
    let promptMismatch = stableStringify(imageRecipe) !== stableStringify(expectedPrompts.image) || stableStringify(uiRecipe) !== stableStringify(expectedPrompts.ui);
    if (version === 2) {
      const gameRecipe = readJson(fileMap.gamePromptRecipe, 'game-art prompt recipe');
      validateStylePromptRecipe(gameRecipe, { styleDna: dna, target: 'game-art' });
      promptMismatch ||= stableStringify(gameRecipe) !== stableStringify(expectedPrompts.gameArt);
    }
    if (promptMismatch) {
      throw new Error('compiled prompt recipes do not match Style DNA');
    }
  } catch (error) {
    errors.push(`invalid image style reconstruction: ${error.message}`);
  }
}

function validateGeneratedArtifacts(styleRoot, metadata, fileMap, errors) {
  if (!fileMap.manifest || !fs.existsSync(fileMap.manifest)) return;
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(fileMap.manifest, 'utf8'));
  } catch (error) {
    errors.push(`invalid generated manifest: ${error.message}`);
    return;
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    errors.push('generated manifest must contain an object');
    return;
  }
  if (manifest.schemaVersion !== 1 || manifest.generatedBy !== 'devrules-design-pack@2') errors.push('generated manifest has an unsupported schema or generator');
  if (manifest.style !== metadata.id || manifest.styleVersion !== metadata.version) errors.push('generated manifest style identity is stale');
  const sourceKeys = [...MANIFEST_SOURCE_KEYS, ...(hasStyleReconstruction(metadata) ? reconstructionSourceKeysFor(metadata) : [])];
  const artifactKeys = [...MANIFEST_ARTIFACT_KEYS, ...(hasStyleReconstruction(metadata) ? reconstructionArtifactKeysFor(metadata) : [])];
  const expectedSources = sourceKeys
    .map((key) => metadata.files[key]).filter(Boolean).sort();
  const expectedArtifacts = artifactKeys
    .map((key) => metadata.files[key]).filter(Boolean).sort();
  const actualSources = Object.keys(manifest.sources ?? {}).sort();
  const actualArtifacts = Object.keys(manifest.artifacts ?? {}).sort();
  if (JSON.stringify(expectedSources) !== JSON.stringify(actualSources)) errors.push('generated manifest source inventory does not match style.json');
  if (JSON.stringify(expectedArtifacts) !== JSON.stringify(actualArtifacts)) errors.push('generated manifest artifact inventory does not match style.json');
  for (const [relative, expected] of Object.entries(manifest.sources ?? {})) {
    const file = containedFile(styleRoot, relative, errors, `manifest source ${relative}`);
    if (!file || !fs.existsSync(file)) errors.push(`generated manifest source is missing: ${relative}`);
    else if (fileHash(file) !== expected) errors.push(`generated manifest source hash is stale: ${relative}`);
  }
  for (const [relative, expected] of Object.entries(manifest.artifacts ?? {})) {
    const file = containedFile(styleRoot, relative, errors, `manifest artifact ${relative}`);
    if (!file || !fs.existsSync(file)) errors.push(`generated manifest artifact is missing: ${relative}`);
    else if (fileHash(file) !== expected) errors.push(`generated artifact hash is stale: ${relative}`);
  }

  const htmlDocuments = [fileMap.preview, fileMap.previewDark]
    .filter((file) => file && fs.existsSync(file))
    .map((file) => fs.readFileSync(file, 'utf8'));
  const html = htmlDocuments.join('\n');
  const css = [fileMap.css, fileMap.previewCss].filter(Boolean).map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  if (/<script\b/i.test(html) || /<style\b/i.test(html)) errors.push('generated preview must not contain script or inline style blocks');
  if (/\b(?:src|href)=["']https?:/i.test(html) || /@import\b/i.test(css) || /url\(\s*["']?https?:/i.test(css)) errors.push('generated preview must be offline and contain no remote dependencies');
  if (htmlDocuments.some((document) => !/href=["']\.\/variables\.css["']/.test(document) || !/href=["']\.\/preview\.css["']/.test(document))) {
    errors.push('every generated preview must load variables.css and preview.css');
  }
  if (fileMap.previewDark && !/<html\b[^>]*\bclass=["'][^"']*\bdark\b[^"']*["']/i.test(fs.readFileSync(fileMap.previewDark, 'utf8'))) {
    errors.push('generated dark preview must activate the .dark token scope');
  }
  const declarations = new Set([...css.matchAll(/(--[a-z0-9_-]+)\s*:/gi)].map((match) => match[1]));
  const references = new Set([...css.matchAll(/var\(\s*(--[a-z0-9_-]+)/gi)].map((match) => match[1]));
  const missing = [...references].filter((name) => !declarations.has(name)).sort();
  if (missing.length > 0) errors.push(`preview references undeclared design variables: ${missing.join(', ')}`);
}

function sourceFiles(validation) {
  if (validation.schemaVersion === 1) return V1_REQUIRED_FILES;
  return ['style.json', ...Object.values(validation.files)].filter(Boolean).sort();
}

function buildCatalog(libraryRoot) {
  const styles = [];
  if (fs.existsSync(libraryRoot)) {
    for (const entry of fs.readdirSync(libraryRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const root = path.join(libraryRoot, entry.name);
      const validation = validateStyle(root);
      if (!validation.valid || validation.metadata.status !== 'published') continue;
      const { id, name, version, description, tags = [], suitableFor = [], notFor = [], tokenFormat = null, rights = null, capabilities } = validation.metadata;
      const catalogEntry = {
        id, name, version, description, tags, suitableFor, notFor,
        schemaVersion: validation.schemaVersion,
        tokenFormat,
        rightsMode: rights?.mode ?? null,
        preview: validation.files.preview ?? null,
        digest: digestFiles(root, sourceFiles(validation)),
      };
      if (hasStyleReconstruction(validation.metadata)) catalogEntry.capabilities = capabilities;
      styles.push(catalogEntry);
    }
  }
  styles.sort((a, b) => a.id.localeCompare(b.id));
  const catalog = { schemaVersion: 2, styles };
  return catalog;
}

function looksLikeStyleId(value) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value ?? '');
}

export function styleReconstructionEnabled(metadata) {
  return hasStyleReconstruction(metadata);
}

export function styleManifestSourceKeys(metadata) {
  return [...MANIFEST_SOURCE_KEYS, ...(hasStyleReconstruction(metadata) ? reconstructionSourceKeysFor(metadata) : [])];
}

function hasStyleReconstruction(metadata) {
  const capabilities = metadata?.capabilities;
  return Boolean(capabilities && [...RECONSTRUCTION_CAPABILITY_KEYS].some((key) => capabilities[key] !== undefined));
}

function reconstructionVersion(metadata) {
  const value = metadata?.capabilities?.imageStyleReconstruction;
  if (value === 'devrules-style-dna@1') return 1;
  if (value === 'devrules-style-dna@2') return 2;
  return 0;
}

function reconstructionCapabilitiesFor(metadata) {
  const version = reconstructionVersion(metadata);
  if (version === 1) return RECONSTRUCTION_CAPABILITIES_V1;
  if (version === 2) return RECONSTRUCTION_CAPABILITIES_V2;
  return null;
}

function reconstructionSourceKeysFor(metadata) {
  return reconstructionVersion(metadata) === 2 ? RECONSTRUCTION_SOURCE_KEYS_V2 : RECONSTRUCTION_SOURCE_KEYS_V1;
}

function reconstructionArtifactKeysFor(metadata) {
  return reconstructionVersion(metadata) === 2 ? RECONSTRUCTION_ARTIFACT_KEYS_V2 : RECONSTRUCTION_ARTIFACT_KEYS_V1;
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid ${label}: ${error.message}`);
  }
}

function containedPath(root, relative, errors, label) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) {
    errors.push(`${label} must be a non-empty relative path`);
    return null;
  }
  const resolved = path.resolve(root, relative);
  const delta = path.relative(path.resolve(root), resolved);
  if (delta === '..' || delta.startsWith(`..${path.sep}`)) {
    errors.push(`${label} must stay inside the style directory`);
    return null;
  }
  if (fs.existsSync(resolved)) {
    const realDelta = path.relative(fs.realpathSync(root), fs.realpathSync(resolved));
    if (fs.lstatSync(resolved).isSymbolicLink() || path.isAbsolute(realDelta) || realDelta === '..' || realDelta.startsWith(`..${path.sep}`)) {
      errors.push(`${label} must reference a non-symlink file inside the style directory`);
      return null;
    }
  }
  return resolved;
}

function containedFile(root, relative, errors, label, required = true) {
  const file = containedPath(root, relative, errors, label);
  if (!file) return null;
  if (!fs.existsSync(file)) {
    if (required) errors.push(`missing ${relative}`);
    return null;
  }
  if (!fs.statSync(file).isFile()) {
    errors.push(`${label} must reference a file`);
    return null;
  }
  return file;
}

function copyContainedFile(sourceRoot, destinationRoot, relative) {
  const source = path.resolve(sourceRoot, relative);
  const target = path.resolve(destinationRoot, relative);
  if (!source.startsWith(`${path.resolve(sourceRoot)}${path.sep}`) || !target.startsWith(`${path.resolve(destinationRoot)}${path.sep}`)) {
    throw new Error(`refusing path outside style root: ${relative}`);
  }
  if (fs.lstatSync(source).isSymbolicLink()) throw new Error(`refusing symlink in style pack: ${relative}`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

function relativeFileMap(styleRoot, fileMap) {
  return Object.fromEntries(Object.entries(fileMap)
    .filter(([, value]) => value)
    .map(([key, value]) => [key, slash(path.relative(styleRoot, value))]));
}

function digestFiles(root, files) {
  const hash = crypto.createHash('sha256');
  for (const relative of [...new Set(files)].sort()) {
    hash.update(`${relative}\0`);
    hash.update(fs.readFileSync(path.join(root, relative)));
  }
  return hash.digest('hex');
}

function fileHash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slash(value) {
  return value.split(path.sep).join('/');
}
