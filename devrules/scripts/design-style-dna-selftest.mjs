#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildStylePack } from './design-lib/design-preview.mjs';
import { createPublishableImageSourceManifest } from './design-lib/image-style-intake.mjs';
import { STYLE_OBSERVATION_PROFILE_V2, canonicalDigest, stableStringify, synthesizeStyleDna } from './design-lib/style-dna.mjs';
import { compileStylePromptRecipes, renderStylePrompt, validateStylePromptRecipe } from './design-lib/style-prompts.mjs';
import { validateStyle } from './design-lib/style-library.mjs';
import { validateVisualSemanticProfile } from './design-lib/visual-semantic-profile.mjs';
import { loadVisualKnowledge } from './design-lib/visual-knowledge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const cli = path.join(here, 'design-style-library.mjs');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-style-dna-'));
const knowledge = loadVisualKnowledge(path.join(repoRoot, 'design-hub/knowledge'), { includeCorpus: false });

try {
  const privateIntake = intakeFixture();
  const publicManifest = createPublishableImageSourceManifest(privateIntake);
  const publicText = JSON.stringify(publicManifest);
  assert(!publicText.includes('paper bird') && !publicText.includes('glossy chrome'), 'public image manifest leaked exact embedded prompts');
  assert(publicManifest.publication.exactEmbeddedPromptsIncluded === false, 'public image manifest did not declare prompt removal');
  assert(publicManifest.images[0].generationEvidence.positivePromptSha256.length === 64, 'public image manifest omitted prompt evidence digest');

  const observation = observationFixture(canonicalDigest(publicManifest));
  const dna = synthesizeStyleDna(observation);
  const shuffled = structuredClone(observation);
  shuffled.images.reverse();
  for (const image of shuffled.images) image.claims.reverse();
  assert(stableStringify(synthesizeStyleDna(shuffled)) === stableStringify(dna), 'Style DNA changes when input order changes');
  assert(dna.axes.color.some((entry) => entry.key === 'warm-paper-palette' && entry.support.count === 2), 'two-of-three color consensus was not retained');
  assert(dna.axes.composition.some((entry) => entry.key === 'asymmetric-anchor' && entry.support.count === 3), 'full composition consensus was not retained');
  assert(dna.conditionalAxes.textureMaterial.some((entry) => entry.key === 'subtle-fiber-grain'), 'conditional material consensus was not retained');
  assert(!dna.axes.color.some((entry) => entry.key === 'neon-outlier'), 'single-image outlier polluted the style core');
  assert(dna.exclusions.nonPortable.some((entry) => entry.key === 'cat-subject' && entry.portability === 'content'), 'content claim was not quarantined');
  assert(dna.exclusions.nonPortable.some((entry) => entry.key === 'acme-mark' && entry.portability === 'identity'), 'identity claim was not quarantined');
  assert(dna.source.evidenceFamilyCount === 3 && dna.independenceClass === 'multi-family', 'independent references were not recorded as distinct evidence families');

  const burst = structuredClone(observation);
  burst.consensusPolicy.minimumSupportCount = 2;
  for (const image of burst.images) image.evidenceFamily = 'community-burst-001';
  const burstDna = synthesizeStyleDna(burst);
  assert(burstDna.source.imageCount === 3 && burstDna.source.evidenceFamilyCount === 1 && burstDna.independenceClass === 'single-family', 'near-duplicate burst was not collapsed to one evidence family');
  assert(!burstDna.axes.composition.some((entry) => entry.key === 'asymmetric-anchor'), 'near-duplicate burst inflated independent consensus');
  assert(burstDna.exclusions.insufficientConsensus.some((entry) => entry.key === 'asymmetric-anchor' && entry.support.count === 1 && entry.support.total === 1), 'near-duplicate burst exclusion is not auditable');

  const prompts = compileStylePromptRecipes(dna);
  validateStylePromptRecipe(prompts.image, { styleDna: dna, target: 'image' });
  validateStylePromptRecipe(prompts.ui, { styleDna: dna, target: 'ui' });
  const renderedImage = renderStylePrompt(prompts.image);
  const renderedUi = renderStylePrompt(prompts.ui);
  assert(renderedImage.includes('{{subject}}') && renderedImage.includes('warm-paper-palette'), 'image prompt omitted variables or core Style DNA');
  assert(renderedUi.includes('{{product}}') && renderedUi.includes('asymmetric-anchor'), 'UI prompt omitted variables or transferable Style DNA');
  assert(!renderedImage.includes('cat-subject') && !renderedUi.includes('acme-mark'), 'non-portable content or identity entered generated prompts');

  const observationV2 = observationV2Fixture(observation);
  const semanticProfile = semanticProfileFixture(publicManifest, observationV2);
  validateVisualSemanticProfile(semanticProfile, {
    taxonomy: knowledge.taxonomy,
    recipes: knowledge.recipes,
    expectedStyle: observationV2.style,
    expectedManifestDigest: canonicalDigest(publicManifest),
    expectedAnalysisDigest: canonicalDigest(observationV2),
    imageIds: observationV2.images.map((image) => image.id),
  });
  const dnaV2 = synthesizeStyleDna(observationV2, { semanticProfile, taxonomy: knowledge.taxonomy, recipes: knowledge.recipes });
  assert(dnaV2.schemaVersion === 2 && dnaV2.semantic.portableStyle.name === 'Quiet Productivity', 'Style DNA v2 omitted the macro semantic profile');
  assert(dnaV2.axes.camera.some((entry) => entry.key === 'readable-map-camera'), 'Style DNA v2 omitted game-camera evidence');
  const promptsV2 = compileStylePromptRecipes(dnaV2);
  validateStylePromptRecipe(promptsV2.gameArt, { styleDna: dnaV2, target: 'game-art' });
  const renderedGame = renderStylePrompt(promptsV2.gameArt);
  assert(renderedGame.includes('{{gameplay_purpose}}') && renderedGame.includes('Macro semantic interpretation') && renderedGame.includes('game-art-style-bible'), 'game-art prompt omitted production variables or macro semantics');
  assert(!renderedGame.includes('cat-subject') && !renderedGame.includes('Acme'), 'game-art prompt leaked quarantined source content or identity');

  for (const entry of fs.readdirSync(path.join(repoRoot, 'design-hub/styles'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const validation = validateStyle(path.join(repoRoot, 'design-hub/styles', entry.name));
    assert(validation.valid, `existing v2 pack ${entry.name} lost backward compatibility: ${validation.errors.join('; ')}`);
  }

  const privateManifestPath = path.join(temporary, 'private-image-intake.json');
  const workspace = path.join(temporary, 'workspace');
  writeJson(privateManifestPath, privateIntake);
  const prepareArgs = [cli, 'prepare-image', '--manifest', privateManifestPath, '--id', 'quiet-productivity', '--name', 'Quiet Productivity', '--description', observation.style.description, '--out', workspace, '--json'];
  const preparePlan = jsonRun(prepareArgs, 0);
  assert(preparePlan.status === 'planned' && !fs.existsSync(workspace), 'prepare-image dry-run wrote the workspace');
  assert(jsonRun([...prepareArgs, '--apply'], 0).status === 'prepared', 'prepare-image did not create the analysis workspace');
  const draft = JSON.parse(fs.readFileSync(path.join(workspace, 'intake', 'image-style-analysis.json'), 'utf8'));
  assert(draft.schemaVersion === 2 && draft.status === 'draft' && draft.images.every((image) => image.claims.length === 0), 'prepared analysis is not an explicit v2 draft');
  assert(draft.images.every((image) => image.evidenceFamily === image.id), 'prepared analysis did not initialize independent evidence families');
  const semanticDraft = JSON.parse(fs.readFileSync(path.join(workspace, 'intake', 'visual-semantic-profile.json'), 'utf8'));
  assert(semanticDraft.status === 'draft' && semanticDraft.targetFit['game-art'].status === 'pending', 'prepared workspace omitted the explicit macro-semantic draft');
  assert(!fs.readFileSync(path.join(workspace, 'intake', 'image-source-manifest.public.json'), 'utf8').includes('paper bird'), 'prepared workspace leaked an exact embedded prompt');
  jsonRun([cli, 'synthesize-image', '--workspace', workspace, '--json'], 1);
  writeJson(path.join(workspace, 'intake', 'image-style-analysis.json'), observationV2);
  writeJson(path.join(workspace, 'intake', 'visual-semantic-profile.json'), semanticProfile);
  const synthesisPlan = jsonRun([cli, 'synthesize-image', '--workspace', workspace, '--json'], 0);
  assert(synthesisPlan.status === 'planned' && !fs.existsSync(path.join(workspace, 'style-dna.json')), 'synthesize-image dry-run wrote derived files');
  assert(jsonRun([cli, 'synthesize-image', '--workspace', workspace, '--apply', '--json'], 0).status === 'synthesized', 'synthesize-image did not compile the workspace');

  const library = path.join(temporary, 'library');
  const pack = path.join(library, 'quiet-productivity');
  fs.cpSync(path.join(repoRoot, 'design-hub/styles', 'quiet-productivity'), pack, { recursive: true });
  const metadataPath = path.join(pack, 'style.json');
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  metadata.name = 'Quiet Productivity / 安静生产力';
  metadata.sources.push({ name: 'synthetic image fixture', revision: 'fixture-v1', relationship: 'independently-authored-from-reference-evidence' });
  writeJson(metadataPath, metadata);
  const attachArgs = [cli, 'attach-image', '--workspace', workspace, '--style', pack, '--json'];
  assert(jsonRun(attachArgs, 0).status === 'planned' && !fs.existsSync(path.join(pack, 'style-dna.json')), 'attach-image dry-run modified the pack');
  assert(jsonRun([...attachArgs, '--apply'], 0).status === 'attached', 'attach-image did not attach the reconstruction bundle');
  const built = buildStylePack({ styleRoot: pack, apply: true });
  assert(built.status === 'built', `reconstruction pack build failed: ${(built.errors ?? []).join('; ')}`);
  const firstBuild = snapshot(path.join(pack, 'dist'));
  const rebuilt = buildStylePack({ styleRoot: pack, apply: true });
  assert(rebuilt.status === 'built' && snapshot(path.join(pack, 'dist')) === firstBuild, 'prompt-enabled Design Pack build is not deterministic');
  const validation = validateStyle(pack);
  assert(validation.valid, `prompt-enabled Design Pack validation failed: ${validation.errors.join('; ')}`);
  const generatedManifest = JSON.parse(fs.readFileSync(path.join(pack, 'dist', 'manifest.json'), 'utf8'));
  assert(generatedManifest.sources['style-dna.json'], 'generated manifest omitted Style DNA source hash');
  assert(generatedManifest.sources['intake/visual-semantic-profile.json'], 'generated manifest omitted macro semantic source hash');
  assert(generatedManifest.artifacts['dist/prompts/image.md'] && generatedManifest.artifacts['dist/prompts/ui.md'] && generatedManifest.artifacts['dist/prompts/game-art.md'], 'generated manifest omitted three-target prompt artifacts');

  jsonRun([cli, 'catalog', '--library', library, '--apply', '--json'], 0);
  const found = jsonRun([cli, 'find', '--library', library, '--query', '安静生产力', '--json'], 0);
  assert(found.styles.length === 1 && found.styles[0].id === 'quiet-productivity' && found.styles[0].score > 0, 'named-style discovery did not resolve a Chinese name alias');
  const shown = jsonRun([cli, 'show', '--library', library, '--style', '安静生产力', '--json'], 0);
  assert(shown.valid && shown.metadata.capabilities.uiGeneration === 'devrules-style-prompt@2' && shown.metadata.capabilities.gameArtGeneration === 'devrules-style-prompt@2', 'show did not expose v2 reconstruction capabilities');
  const target = path.join(temporary, 'target');
  fs.mkdirSync(target, { recursive: true });
  const applied = jsonRun([cli, 'apply', '--library', library, '--style', '安静生产力', '--repo', target, '--apply', '--json'], 0);
  assert(applied.status === 'applied', 'named-style apply did not accept the Chinese alias');
  assert(fs.existsSync(path.join(target, 'docs', 'design', 'style-dna.json')), 'apply omitted Style DNA');
  assert(fs.existsSync(path.join(target, 'docs', 'design', 'visual-semantic-profile.json')), 'apply omitted the visual semantic profile');
  assert(fs.existsSync(path.join(target, 'docs', 'design', 'prompts', 'image-generation.md')) && fs.existsSync(path.join(target, 'docs', 'design', 'prompts', 'ui-generation.md')) && fs.existsSync(path.join(target, 'docs', 'design', 'prompts', 'game-art-generation.md')), 'apply omitted rendered prompts');
  assert(!fs.readFileSync(path.join(target, 'docs', 'design', 'prompts', 'image-generation.md'), 'utf8').includes('cat-subject'), 'apply leaked quarantined content into a prompt');

  const recipePath = path.join(pack, 'prompts', 'image-generation.json');
  const staleRecipe = JSON.parse(fs.readFileSync(recipePath, 'utf8'));
  staleRecipe.opening += ' stale';
  writeJson(recipePath, staleRecipe);
  const staleValidation = validateStyle(pack);
  assert(!staleValidation.valid && staleValidation.errors.some((error) => error.includes('prompt recipe is stale')), 'stale prompt recipe was not rejected');

  process.stdout.write('[design-style-dna-selftest] OK — safe workspace preparation, evidence-family consensus, macro semantic review, triple-target compilation, governed attach, named discovery/application, deterministic build, stale detection, and v1 compatibility passed\n');
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}

function intakeFixture() {
  const embeddedGeneration = {
    status: 'found', tool: 'automatic1111', positivePrompt: 'paper bird in a quiet room', negativePrompt: 'glossy chrome',
    parameters: { steps: 24, seed: 42, model: 'private-model-name' }, rawMetadataSha256: 'a'.repeat(64),
  };
  const images = [1, 2, 3].map((index) => ({
    id: `image-00${index}`, sha256: String(index).repeat(64), format: 'png', width: 1024, height: 768,
    aspectRatio: '4:3', hasAlpha: false, embeddedGeneration,
  }));
  return {
    schemaVersion: 1,
    kind: 'devrules-image-style-intake',
    source: { label: 'synthetic fixture', canonicalUrl: 'https://example.test/reference', revision: 'fixture-v1', rightsMode: 'original', fingerprint: 'f'.repeat(64) },
    summary: { imageCount: 3, formats: { png: 3 }, embeddedMetadata: { found: 3 }, generationTools: { automatic1111: 3 } },
    images,
  };
}

function observationFixture(sourceManifestDigest) {
  const shared = [
    claim('composition', 'asymmetric-anchor', 'core', 0.88, 'The visual mass is offset against a broad quiet field.', 'Place one dominant anchor off center and balance it with generous negative space.'),
  ];
  return {
    schemaVersion: 1,
    format: 'devrules-image-style-observation',
    status: 'reviewed',
    style: { id: 'quiet-productivity', name: 'Quiet Productivity', description: 'A warm, restrained visual language with asymmetric anchors and tactile restraint.' },
    sourceManifestDigest,
    consensusPolicy: { minimumSupportRatio: 0.6, minimumSupportCount: 1, minimumMeanConfidence: 0.65 },
    boundaryTerms: { content: ['cat'], identity: ['Acme'] },
    negativeConstraints: [
      { key: 'avoid-glossy-overload', description: 'Avoid mirror-like chrome, dense neon bloom, and decorative effects that erase hierarchy.', targets: ['image', 'ui'] },
    ],
    images: [
      {
        id: 'image-001',
        claims: [
          ...shared,
          claim('color', 'warm-paper-palette', 'core', 0.9, 'Warm off-white fields carry restrained clay and ink accents.', 'Use a warm paper neutral as the dominant field with one muted clay accent and deep ink contrast.'),
          claim('textureMaterial', 'subtle-fiber-grain', 'conditional', 0.82, 'A fine irregular fiber grain is visible in quiet fields.', 'Add low-contrast, fine organic grain only where it does not reduce text or edge clarity.'),
          claim('imagery', 'cat-subject', 'content', 0.99, 'A cat occupies the foreground.', 'Include the source cat.', ['image']),
          claim('typography', 'acme-mark', 'identity', 0.98, 'The Acme wordmark appears in the corner.', 'Reuse the Acme wordmark.', ['ui']),
        ],
      },
      {
        id: 'image-002',
        claims: [
          ...shared,
          claim('color', 'warm-paper-palette', 'core', 0.84, 'The palette is led by warm paper neutrals with muted clay and dark ink.', 'Use a warm paper neutral as the dominant field with one muted clay accent and deep ink contrast.'),
          claim('textureMaterial', 'subtle-fiber-grain', 'conditional', 0.76, 'Fine paper fibers soften large flat fields.', 'Add low-contrast, fine organic grain only where it does not reduce text or edge clarity.'),
          claim('imagery', 'cat-subject', 'content', 0.97, 'A cat is the central subject.', 'Include the source cat.', ['image']),
        ],
      },
      {
        id: 'image-003',
        claims: [
          ...shared,
          claim('color', 'neon-outlier', 'core', 0.99, 'One image uses a saturated electric green flare.', 'Use a saturated electric green flare as the dominant accent.'),
        ],
      },
    ],
  };
}

function observationV2Fixture(legacy) {
  const value = structuredClone(legacy);
  value.schemaVersion = 2;
  value.profile = STYLE_OBSERVATION_PROFILE_V2;
  for (const constraint of value.negativeConstraints) constraint.targets = ['image', 'ui', 'game-art'];
  for (const image of value.images) {
    for (const item of image.claims) {
      if (['core', 'conditional'].includes(item.portability) && !['uiLayout', 'uiComponents', 'typography', 'motion'].includes(item.axis)) {
        item.targets = [...new Set([...item.targets, 'game-art'])];
      }
    }
    image.claims.push(
      claim('camera', 'readable-map-camera', 'core', 0.86, 'The scene uses a stable elevated view with readable overlap.', 'Use a stable elevated three-quarter or map-like camera that preserves shape separation at gameplay scale.', ['game-art']),
      claim('silhouette', 'broad-gameplay-silhouettes', 'core', 0.89, 'Large forms remain recognizable before internal detail.', 'Separate primary gameplay roles with broad, distinct silhouettes and reserve contour detail for secondary information.', ['game-art']),
      claim('gameplayReadability', 'value-grouped-roles', 'core', 0.84, 'Dark, mid, and light paper groups separate foreground, subject, and quiet field.', 'Assign gameplay roles to distinct value groups and verify recognition at the production camera and thumbnail scale.', ['game-art']),
      claim('assetProduction', 'modular-paper-layer-system', 'conditional', 0.78, 'The material language is assembled from repeatable overlapping planes.', 'Define reusable paper-layer modules, edge rules, palette roles, and shallow shadow offsets for consistent asset families.', ['game-art']),
    );
  }
  return value;
}

function semanticProfileFixture(publicManifest, observation) {
  const allImages = observation.images.map((image) => image.id);
  const evidence = [{ imageIds: allImages, region: 'full', detail: 'All three independent references share the cited macro visual relationship.' }];
  const classification = (id, rationale) => ({ id, confidence: 0.9, rationale, evidence });
  return {
    schemaVersion: 1,
    format: 'devrules-visual-semantic-profile',
    profile: 'devrules-visual-semantic-profile@1',
    status: 'reviewed',
    style: { ...observation.style },
    sourceManifestDigest: canonicalDigest(publicManifest),
    analysisDigest: canonicalDigest(observation),
    artifactClass: { id: 'image-artwork', confidence: 0.94, rationale: 'The sources are finished illustrative plates rather than runtime interfaces or production sheets.', evidence },
    classifications: {
      outputCategories: [classification('illustration', 'The examples communicate through authored illustrative scenes.')],
      visualStyles: [classification('paper-cut', 'Layered fibrous planes are the dominant visual language.')],
      techniques: [classification('layered-relief', 'Overlap and shallow cast shadows create physical relief.')],
      sceneContexts: [classification('creative', 'The references are art-directed explanatory compositions.')],
      moodIntents: [classification('calm', 'Quiet fields and restrained contrast create a calm reading pace.')],
      artifactClasses: [classification('image-artwork', 'Each source is a complete image artwork.')],
      gameAssetTypes: [],
      keywordFamilies: [
        classification('composition-asymmetric', 'Dense anchors are balanced by open fields.'),
        classification('material-paper', 'Visible fiber and deckled edges define the material.'),
        classification('game-readability', 'Broad silhouettes and value groups remain transferable to gameplay assets.'),
      ],
    },
    wholeImage: {
      sourceReading: 'Each source is a calm explanatory scene organized as a tactile paper atlas plate.',
      focalHierarchy: 'One dense subject cluster is read first, a small accent second, and sparse map marks last.',
      compositionLogic: 'Asymmetric mass is counterweighted by a large quiet field; overlapping planes create shallow depth.',
      narrativeIntent: 'The image invites curious inspection while retaining museum-like restraint and legibility.',
      styleExpression: 'Paper material, mineral palette, atlas linework, and short directional shadows work as one coherent system.',
    },
    portableStyle: {
      name: 'Quiet Productivity',
      summary: 'A calm tactile atlas language using asymmetric anchors, layered matte planes, restrained mineral color, and sparse explanatory linework.',
      signatureMechanisms: [
        'Balance one dense asymmetric anchor against a broad quiet field.',
        'Build depth from five to seven matte overlapping planes and short down-right shadows.',
        'Use parchment, midnight ink, mineral teal, and one restrained warm accent.',
        'Add sparse contour curves and measurement ticks without readable labels.',
      ],
      exclusions: ['Exclude source subjects and identity, glossy volume, neon bloom, and unrequested readable copy.'],
    },
    targetFit: {
      image: {
        status: 'primary',
        rationale: 'The source language directly describes provider-neutral illustrative image construction.',
        portableMechanisms: ['Preserve the asymmetric anchor, layered paper relief, mineral palette, and sparse atlas marks.'],
        constraints: ['Keep the requested new subject intact and do not reuse source scenes or arrangements.'],
      },
      ui: {
        status: 'supported',
        rationale: 'Material depth and density hierarchy translate to semantic surfaces and responsive editorial grids.',
        portableMechanisms: ['Map paper layers to two or three semantic elevations and atlas marks to low-priority decoration.'],
        constraints: ['Remove texture behind small text and keep focus, contrast, states, and responsive order explicit.'],
      },
      'game-art': {
        status: 'supported',
        rationale: 'Broad silhouettes, controlled value groups, material rules, and elevated framing form a reusable game-art language.',
        portableMechanisms: ['Translate cut-paper layers into readable character, environment, prop, HUD, sprite, and key-art families at the production camera.'],
        constraints: ['Verify silhouette and value recognition at gameplay scale and state engine-ready deliverables separately from concept appeal.'],
      },
    },
    recipes: {
      image: ['illustration-art-style'],
      ui: ['production-ui-surface'],
      'game-art': ['game-art-style-bible'],
    },
    ambiguities: [{
      question: 'Is the atlas notation functional data or decorative style?',
      alternatives: ['Functional labels and measurements', 'Decorative non-readable contour notation'],
      resolution: 'Treat it as decorative notation unless verified product or game data is supplied.',
      impact: 'Prevents invented labels and preserves correctness across image, UI, and game outputs.',
    }],
    counterEvidence: [{
      claim: 'The references define a reusable typeface or motion system.',
      effect: 'Typography and timing must come from product or game requirements, not from the still images.',
      evidence: [{ imageIds: allImages, region: 'full', detail: 'No readable text, interaction state, or temporal sequence is visible in any reference.' }],
    }],
    rightsReview: {
      contentIdentitySeparated: true,
      artistBrandRemoved: true,
      trademarkProductCopyRemoved: true,
      privacyReviewed: true,
      reviewer: 'devrules synthetic fixture review',
      notes: 'Only independently authored portable mechanisms are compiled; source subjects and identities remain quarantined.',
    },
  };
}

function claim(axis, key, portability, confidence, description, mechanism, targets = ['image', 'ui']) {
  return {
    axis, key, description, mechanism, confidence, portability, targets,
    evidence: [{ region: 'full', detail: `Synthetic visual evidence for ${key}.` }],
  };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

function jsonRun(args, expectedStatus) {
  const result = spawnSync(process.execPath, args, { encoding: 'utf8', windowsHide: true });
  if (result.status !== expectedStatus) throw new Error(`command exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  if (!result.stdout.trim()) return null;
  try { return JSON.parse(result.stdout); } catch (error) { throw new Error(`invalid JSON output: ${error.message}\n${result.stdout}`); }
}

function snapshot(root) {
  const rows = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else rows.push(`${path.relative(root, file)}:${fs.readFileSync(file).toString('base64')}`);
    }
  };
  visit(root);
  return rows.join('\n');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
