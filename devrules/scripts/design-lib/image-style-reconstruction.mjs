import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createPublishableImageSourceManifest, validatePublishableImageSourceManifest } from './image-style-intake.mjs';
import { STYLE_OBSERVATION_PROFILE_V2, canonicalDigest, stableStringify, synthesizeStyleDna, validateStyleObservation } from './style-dna.mjs';
import { compileStylePromptRecipes, renderStylePrompt, validateStylePromptRecipe } from './style-prompts.mjs';
import { validateStyle } from './style-library.mjs';
import { createDraftVisualSemanticProfile, validateVisualSemanticProfile } from './visual-semantic-profile.mjs';
import { loadVisualKnowledge } from './visual-knowledge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultKnowledge = path.resolve(here, '..', '..', 'design-hub/knowledge');

export const IMAGE_STYLE_WORKSPACE_FILES = Object.freeze({
  publicManifest: 'intake/image-source-manifest.public.json',
  analysis: 'intake/image-style-analysis.json',
  semanticProfile: 'intake/visual-semantic-profile.json',
  guide: 'ANALYSIS.md',
  styleDna: 'style-dna.json',
  imagePromptRecipe: 'prompts/image-generation.json',
  uiPromptRecipe: 'prompts/ui-generation.json',
  gamePromptRecipe: 'prompts/game-art-generation.json',
  promptImage: 'dist/prompts/image.md',
  promptUi: 'dist/prompts/ui.md',
  promptGame: 'dist/prompts/game-art.md',
});

const LEGACY_CAPABILITIES = Object.freeze({
  imageStyleReconstruction: 'devrules-style-dna@1',
  imageGeneration: 'devrules-style-prompt@1',
  uiGeneration: 'devrules-style-prompt@1',
});
const V2_CAPABILITIES = Object.freeze({
  imageStyleReconstruction: 'devrules-style-dna@2',
  visualSemanticProfile: 'devrules-visual-semantic-profile@1',
  imageGeneration: 'devrules-style-prompt@2',
  uiGeneration: 'devrules-style-prompt@2',
  gameArtGeneration: 'devrules-style-prompt@2',
});

export function prepareImageStyleWorkspace(intake, style) {
  assertStyle(style);
  const publicManifest = createPublishableImageSourceManifest(intake);
  const analysis = {
    schemaVersion: 2,
    format: 'devrules-image-style-observation',
    profile: STYLE_OBSERVATION_PROFILE_V2,
    status: 'draft',
    style: { id: style.id, name: style.name, description: style.description },
    sourceManifestDigest: canonicalDigest(publicManifest),
    consensusPolicy: { minimumSupportRatio: 0.6, minimumSupportCount: 1, minimumMeanConfidence: 0.65 },
    boundaryTerms: { content: [], identity: [] },
    negativeConstraints: [{
      key: 'avoid-source-identity-copy',
      description: 'Do not reproduce source people, artists, brands, logos, characters, products, product copy, or other identity-bound elements.',
      targets: ['image', 'ui', 'game-art'],
    }],
    images: publicManifest.images.map((image) => ({ id: image.id, evidenceFamily: image.id, claims: [] })),
  };
  const semanticProfile = createDraftVisualSemanticProfile({ style, publicManifest });
  validateStyleObservation(analysis, { allowDraft: true });
  validateVisualSemanticProfile(semanticProfile, { allowDraft: true });
  return { publicManifest, analysis, semanticProfile, guide: renderAnalysisGuide(analysis, publicManifest) };
}

export function writePreparedImageStyleWorkspace({ intake, style, workspace, apply }) {
  const root = path.resolve(workspace);
  const prepared = prepareImageStyleWorkspace(intake, style);
  const outputContent = {
    publicManifest: json(prepared.publicManifest),
    analysis: json(prepared.analysis),
    semanticProfile: json(prepared.semanticProfile),
    guide: prepared.guide,
  };
  const outputs = describeOutputs(root, outputContent);
  if (!apply) return { status: 'planned', id: style.id, workspace: root, outputs };
  requireEmptyDirectory(root);
  for (const [key, content] of Object.entries(outputContent)) writeAtomic(contained(root, IMAGE_STYLE_WORKSPACE_FILES[key]), content);
  return { status: 'prepared', id: style.id, workspace: root, outputs };
}

export function synthesizeImageStyleWorkspace({ workspace, apply }) {
  const root = path.resolve(workspace);
  const bundle = compileWorkspace(root);
  const outputContent = {
    styleDna: json(bundle.styleDna),
    imagePromptRecipe: json(bundle.prompts.image),
    uiPromptRecipe: json(bundle.prompts.ui),
    ...(bundle.prompts.gameArt ? { gamePromptRecipe: json(bundle.prompts.gameArt) } : {}),
    promptImage: renderStylePrompt(bundle.prompts.image),
    promptUi: renderStylePrompt(bundle.prompts.ui),
    ...(bundle.prompts.gameArt ? { promptGame: renderStylePrompt(bundle.prompts.gameArt) } : {}),
  };
  const outputs = describeOutputs(root, outputContent);
  if (!apply) return { status: 'planned', id: bundle.styleDna.id, workspace: root, outputs, summary: summarize(bundle) };
  for (const [key, content] of Object.entries(outputContent)) writeAtomic(contained(root, IMAGE_STYLE_WORKSPACE_FILES[key]), content);
  return { status: 'synthesized', id: bundle.styleDna.id, workspace: root, outputs, summary: summarize(bundle) };
}

export function verifyImageStyleWorkspace(workspace) {
  const root = path.resolve(workspace);
  const bundle = compileWorkspace(root);
  const expected = {
    styleDna: bundle.styleDna,
    imagePromptRecipe: bundle.prompts.image,
    uiPromptRecipe: bundle.prompts.ui,
    ...(bundle.prompts.gameArt ? { gamePromptRecipe: bundle.prompts.gameArt } : {}),
  };
  for (const [key, value] of Object.entries(expected)) {
    const file = contained(root, IMAGE_STYLE_WORKSPACE_FILES[key]);
    if (!fs.existsSync(file)) throw new Error(`image style workspace is missing ${IMAGE_STYLE_WORKSPACE_FILES[key]}`);
    const actual = readJson(file, IMAGE_STYLE_WORKSPACE_FILES[key]);
    if (stableStringify(actual) !== stableStringify(value)) throw new Error(`image style workspace has stale ${IMAGE_STYLE_WORKSPACE_FILES[key]}`);
  }
  validateStylePromptRecipe(expected.imagePromptRecipe, { styleDna: expected.styleDna, target: 'image' });
  validateStylePromptRecipe(expected.uiPromptRecipe, { styleDna: expected.styleDna, target: 'ui' });
  if (expected.gamePromptRecipe) validateStylePromptRecipe(expected.gamePromptRecipe, { styleDna: expected.styleDna, target: 'game-art' });
  return { root, ...bundle, summary: summarize(bundle) };
}

export function attachImageStyleWorkspace({ workspace, styleRoot, apply }) {
  const bundle = verifyImageStyleWorkspace(workspace);
  const root = path.resolve(styleRoot);
  const validation = validateStyle(root, { sourceOnly: true });
  if (!validation.valid) return { status: 'invalid', errors: validation.errors, styleRoot: root };
  if (validation.schemaVersion !== 2) return { status: 'invalid', errors: ['image style reconstruction requires a Design Pack v2 target'], styleRoot: root };
  const metadata = validation.metadata;
  if (metadata.id !== bundle.styleDna.id) return { status: 'invalid', errors: [`workspace style ${bundle.styleDna.id} does not match pack ${metadata.id}`], styleRoot: root };
  const sourceRevision = bundle.publicManifest.source.revision;
  if (!metadata.sources.some((source) => source.revision === sourceRevision)) {
    return { status: 'invalid', errors: [`style.json sources must cite image revision ${sourceRevision}`], styleRoot: root };
  }
  if (bundle.publicManifest.source.rightsMode === 'reference-only' && metadata.rights?.mode !== 'reference-only') {
    return { status: 'invalid', errors: ['reference-only image evidence requires reference-only pack rights'], styleRoot: root };
  }

  const expectedMetadata = structuredClone(metadata);
  expectedMetadata.capabilities = { ...(metadata.capabilities ?? {}) };
  const capabilities = capabilitiesForVersion(bundle.styleDna.schemaVersion);
  for (const [key, value] of Object.entries(capabilities)) {
    const existing = expectedMetadata.capabilities[key];
    const compatibleLegacy = bundle.styleDna.schemaVersion === 2 && existing === LEGACY_CAPABILITIES[key];
    if (existing && existing !== value && !compatibleLegacy) return { status: 'conflict', conflicts: [`style.json capabilities.${key}`], styleRoot: root };
    expectedMetadata.capabilities[key] = value;
  }
  expectedMetadata.files = { ...metadata.files };
  for (const [key, relative] of Object.entries(packFileMap(bundle.styleDna.schemaVersion))) {
    if (expectedMetadata.files[key] && expectedMetadata.files[key] !== relative) return { status: 'conflict', conflicts: [`style.json files.${key}`], styleRoot: root };
    expectedMetadata.files[key] = relative;
  }

  const workspaceSources = {
    imageSourceManifest: IMAGE_STYLE_WORKSPACE_FILES.publicManifest,
    imageAnalysis: IMAGE_STYLE_WORKSPACE_FILES.analysis,
    ...(bundle.styleDna.schemaVersion === 2 ? { semanticProfile: IMAGE_STYLE_WORKSPACE_FILES.semanticProfile } : {}),
    styleDna: IMAGE_STYLE_WORKSPACE_FILES.styleDna,
    imagePromptRecipe: IMAGE_STYLE_WORKSPACE_FILES.imagePromptRecipe,
    uiPromptRecipe: IMAGE_STYLE_WORKSPACE_FILES.uiPromptRecipe,
    ...(bundle.styleDna.schemaVersion === 2 ? { gamePromptRecipe: IMAGE_STYLE_WORKSPACE_FILES.gamePromptRecipe } : {}),
  };
  const content = { style: json(expectedMetadata) };
  for (const [key, sourceRelative] of Object.entries(workspaceSources)) {
    content[key] = fs.readFileSync(contained(bundle.root, sourceRelative), 'utf8');
  }
  const targets = { style: 'style.json', ...packFileMap(bundle.styleDna.schemaVersion) };
  const conflicts = Object.entries(content).filter(([key, value]) => {
    const target = contained(root, targets[key]);
    return fs.existsSync(target) && fs.readFileSync(target, 'utf8') !== value;
  }).filter(([key]) => key !== 'style').map(([key]) => targets[key]);
  if (conflicts.length > 0) return { status: 'conflict', id: metadata.id, styleRoot: root, conflicts };
  const outputs = Object.keys(content).map((key) => targets[key]);
  if (!apply) return { status: 'planned', id: metadata.id, styleRoot: root, outputs, requiresBuild: true };
  for (const key of Object.keys(content).filter((key) => key !== 'style')) writeAtomic(contained(root, targets[key]), content[key]);
  writeAtomic(path.join(root, 'style.json'), content.style);
  return { status: 'attached', id: metadata.id, styleRoot: root, outputs, requiresBuild: true };
}

function compileWorkspace(root) {
  const publicManifest = readJson(contained(root, IMAGE_STYLE_WORKSPACE_FILES.publicManifest), 'public image source manifest');
  validatePublishableImageSourceManifest(publicManifest);
  const analysis = readJson(contained(root, IMAGE_STYLE_WORKSPACE_FILES.analysis), 'image style analysis');
  validateStyleObservation(analysis);
  if (String(analysis.sourceManifestDigest).replace(/^sha256:/, '').toLowerCase() !== canonicalDigest(publicManifest)) throw new Error('image style analysis does not match public source manifest');
  const manifestIds = publicManifest.images.map((image) => image.id).sort();
  const analysisIds = analysis.images.map((image) => image.id).sort();
  if (stableStringify(manifestIds) !== stableStringify(analysisIds)) throw new Error('image style analysis inventory does not match public source manifest');
  let semanticProfile = null;
  let styleDna;
  const semanticPath = contained(root, IMAGE_STYLE_WORKSPACE_FILES.semanticProfile);
  if (fs.existsSync(semanticPath)) {
    semanticProfile = readJson(semanticPath, 'visual semantic profile');
    const knowledge = loadVisualKnowledge(defaultKnowledge, { includeCorpus: false });
    validateVisualSemanticProfile(semanticProfile, {
      taxonomy: knowledge.taxonomy,
      recipes: knowledge.recipes,
      expectedStyle: analysis.style,
      expectedManifestDigest: canonicalDigest(publicManifest),
      expectedAnalysisDigest: canonicalDigest(analysis),
      imageIds: analysis.images.map((image) => image.id),
    });
    styleDna = synthesizeStyleDna(analysis, { semanticProfile, taxonomy: knowledge.taxonomy, recipes: knowledge.recipes });
  } else {
    styleDna = synthesizeStyleDna(analysis);
  }
  const prompts = compileStylePromptRecipes(styleDna);
  return { publicManifest, analysis, semanticProfile, styleDna, prompts };
}

function renderAnalysisGuide(analysis, manifest) {
  return `---\n` +
    `description: Governed image style analysis workspace for ${analysis.style.id}.\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: gate\n` +
    `decision_owner: project\n` +
    `side_effects: none\n` +
    `---\n\n` +
    `# Analyze ${analysis.style.name}\n\n` +
    `This workspace contains ${manifest.images.length} hashed image references. Exact embedded prompts, generator parameter values, local paths, and source bytes are excluded from the public manifest.\n\n` +
    `## Completion gate\n\n` +
    `1. Inspect every image and add claims for the applicable axes: medium, composition, color, lineShape, lighting, depth, textureMaterial, typography, imagery, motion, uiLayout, uiComponents, camera, silhouette, worldbuilding, gameplayReadability, assetProduction, and rendering.\n` +
    `2. Give every claim a stable key, observable description, portable mechanism, image/UI/game-art targets, confidence, and regional evidence.\n` +
    `3. Mark source subjects as content; artists, people, brands, logos, characters, products, and distinctive identity as identity; unresolved claims as unknown. Add their literal terms to boundaryTerms.\n` +
    `4. Group crops, variants, burst outputs, and near-duplicates under one stable evidenceFamily. Consensus counts independent families, not raw file count.\n` +
    `5. Compare across independent families. Keep coherent repeated mechanisms; do not average unrelated references or promote an outlier.\n` +
    `6. Complete intake/visual-semantic-profile.json as the macro interpretation: distinguish artifact class from visual style, explain whole-image hierarchy and intent, name the portable style, record counterevidence, and choose industrial recipes for image, UI, and game art.\n` +
    `7. Bind the semantic profile analysisDigest to the reviewed analysis canonical digest, pass all four rights checks, and change both documents from draft to reviewed.\n\n` +
    `Run synthesize-image only after both reviewed gates. Generated Style DNA v2 and all three prompt recipes must not be edited directly.\n`;
}

function summarize(bundle) {
  const count = (axisMap) => Object.values(axisMap).reduce((sum, entries) => sum + entries.length, 0);
  return {
    imageCount: bundle.styleDna.source.imageCount,
    evidenceClass: bundle.styleDna.evidenceClass,
    evidenceFamilyCount: bundle.styleDna.source.evidenceFamilyCount,
    independenceClass: bundle.styleDna.independenceClass,
    coreClaims: count(bundle.styleDna.axes),
    conditionalClaims: count(bundle.styleDna.conditionalAxes),
    excludedNonPortable: bundle.styleDna.exclusions.nonPortable.length,
    excludedInsufficientConsensus: bundle.styleDna.exclusions.insufficientConsensus.length,
    styleDnaDigest: canonicalDigest(bundle.styleDna),
    semanticProfileDigest: bundle.semanticProfile ? canonicalDigest(bundle.semanticProfile) : null,
    promptTargets: bundle.prompts.gameArt ? ['image', 'ui', 'game-art'] : ['image', 'ui'],
  };
}

function packFileMap(version = 1) {
  const files = {
    imageSourceManifest: IMAGE_STYLE_WORKSPACE_FILES.publicManifest,
    imageAnalysis: IMAGE_STYLE_WORKSPACE_FILES.analysis,
    styleDna: IMAGE_STYLE_WORKSPACE_FILES.styleDna,
    imagePromptRecipe: IMAGE_STYLE_WORKSPACE_FILES.imagePromptRecipe,
    uiPromptRecipe: IMAGE_STYLE_WORKSPACE_FILES.uiPromptRecipe,
    promptImage: IMAGE_STYLE_WORKSPACE_FILES.promptImage,
    promptUi: IMAGE_STYLE_WORKSPACE_FILES.promptUi,
  };
  if (version === 2) {
    files.semanticProfile = IMAGE_STYLE_WORKSPACE_FILES.semanticProfile;
    files.gamePromptRecipe = IMAGE_STYLE_WORKSPACE_FILES.gamePromptRecipe;
    files.promptGame = IMAGE_STYLE_WORKSPACE_FILES.promptGame;
  }
  return files;
}

function capabilitiesForVersion(version) {
  return version === 2 ? V2_CAPABILITIES : LEGACY_CAPABILITIES;
}

function describeOutputs(root, outputContent) {
  return Object.fromEntries(Object.entries(outputContent).map(([key, content]) => [key, {
    path: IMAGE_STYLE_WORKSPACE_FILES[key],
    sha256: crypto.createHash('sha256').update(content).digest('hex'),
    bytes: Buffer.byteLength(content),
    exists: fs.existsSync(contained(root, IMAGE_STYLE_WORKSPACE_FILES[key])),
  }]));
}

function requireEmptyDirectory(root) {
  if (fs.existsSync(root) && fs.readdirSync(root).length > 0) throw new Error(`workspace directory is not empty: ${root}`);
  fs.mkdirSync(root, { recursive: true });
}

function contained(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) throw new Error('image style workspace path must be relative');
  const target = path.resolve(root, relative);
  const delta = path.relative(path.resolve(root), target);
  if (delta === '..' || delta.startsWith(`..${path.sep}`)) throw new Error(`image style workspace path escapes root: ${relative}`);
  return target;
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, content, 'utf8');
  fs.renameSync(temporary, file);
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid ${label}: ${error.message}`);
  }
}

function assertStyle(style) {
  if (!style || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(style.id ?? '') || typeof style.name !== 'string' || !style.name.trim() || typeof style.description !== 'string' || !style.description.trim()) {
    throw new Error('image style workspace requires kebab-case id, name, and description');
  }
}

function json(value) {
  return JSON.stringify(value, null, 2) + '\n';
}
