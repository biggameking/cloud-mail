#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildAwesomeGptImage2Corpus } from './design-lib/visual-corpus.mjs';
import {
  composeVisualRecipe,
  loadVisualKnowledge,
  recommendVisualKnowledge,
  stableStringify,
  validateVisualRecipeCatalog,
  validateVisualReferenceCorpus,
  validateVisualTaxonomy,
} from './design-lib/visual-knowledge.mjs';
import {
  compileVisualStylePreset,
  findVisualStylePresets,
  resolveVisualStylePreset,
  validateVisualStylePresetCatalog,
} from './design-lib/visual-style-presets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const knowledge = loadVisualKnowledge(path.join(repoRoot, 'design-hub/knowledge'));
const { taxonomy, recipes, presets, corpus } = knowledge;

validateVisualTaxonomy(taxonomy);
validateVisualRecipeCatalog(recipes, taxonomy);
validateVisualStylePresetCatalog(presets, { taxonomy, recipes });
validateVisualReferenceCorpus(corpus, taxonomy);

assert(taxonomy.dimensions.outputCategories.length === 13, 'expected 13 output categories');
assert(taxonomy.dimensions.visualStyles.length >= 24, 'visual-style vocabulary is too small');
assert(taxonomy.dimensions.sceneContexts.length === 10, 'expected 10 normalized scene contexts');
assert(taxonomy.dimensions.gameAssetTypes.length >= 10, 'game-asset vocabulary is too small');
assert(recipes.recipes.length === 33, 'expected 33 industrial recipes');
assert(recipes.recipes.filter((recipe) => recipe.sourceBasis.referenceTemplate).length === 22, 'all 22 external template identities must be absorbed exactly once');
assert(recipes.recipes.filter((recipe) => recipe.sourceBasis.kind === 'original-extension').length === 11, 'expected 11 independently authored UI/game extensions');
assert(presets.presets.length === 24, 'expected one original semantic preset for every visual style');
assert(new Set(presets.presets.flatMap((preset) => preset.classifications.visualStyles)).size === 24, 'semantic presets do not cover all visual styles');

const external = taxonomy.externalMappings['awesome-gpt-image-2'];
assert(external.styleLabels.Poster.dimension === 'outputCategories', 'Poster must normalize as an output category');
assert(external.styleLabels.Products.id === 'product', 'Products synonym did not converge');
assert(external.styleLabels.Characters.id === 'character', 'Characters synonym did not converge');
assert(external.styleLabels.Realistic.dimension === 'visualStyles', 'Realistic must normalize as a visual style');
assert(!taxonomy.dimensions.visualStyles.some((item) => ['poster', 'product', 'ui'].includes(item.id)), 'category-like labels leaked into visualStyles');

assert(corpus.source.revision === '2165987b441a9581553ad78ebd5585c8819d5ead', 'corpus revision drifted');
assert(corpus.records.length === 529, 'corpus must contain 529 cases');
assert(corpus.templates.length === 22, 'corpus must retain 22 template identities');
assert(corpus.summary.uniqueImageDigests === 522, 'corpus image deduplication drifted');
assert(corpus.summary.duplicateImageGroups === 7 && corpus.summary.duplicateImageRecords === 14, 'corpus duplicate-image families drifted');
assert(corpus.summary.uniquePromptDigests === 509, 'corpus prompt deduplication drifted');
assert(corpus.summary.duplicatePromptGroups === 10 && corpus.summary.duplicatePromptRecords === 30, 'corpus duplicate-prompt families drifted');
assert(corpus.summary.missingSourceUrls === 25, 'corpus missing-source count drifted');
assert(stableStringify(corpus.source.caseIdRange.missing) === stableStringify([12, 169, 170]), 'corpus sparse ids drifted');
const corpusText = fs.readFileSync(path.join(knowledge.root, 'corpora', 'awesome-gpt-image-2.json'), 'utf8');
for (const forbidden of ['"prompt":', '"promptPreview":', '"image":', '"imageAlt":', '"title":', '"sourceLabel":', '/tmp/', '/Users/']) {
  assert(!corpusText.includes(forbidden), `corpus contains forbidden source material: ${forbidden}`);
}

const recommendations = [
  { query: '根据截图复刻可实现的 App UI', target: 'ui', expected: 'ui-reference-reconstruction', requiresCases: true },
  { query: '游戏角色设定表，强调玩法可读性', target: 'game-art', expected: 'game-character-production-sheet', requiresCases: true },
  { query: '水墨双重曝光海报', target: 'image', expected: 'ink-double-exposure-poster', requiresCases: true },
  { query: '像素图块和游戏瓦片', target: 'game-art', expected: 'game-tile-texture-system' },
  { query: '可实现 UI 网页开发', target: 'ui', expected: 'production-ui-surface' },
  { query: 'scientific scale diagram with verified units', target: 'image', expected: 'scientific-scale-diagram', requiresCases: true },
  { query: 'game visual language style bible', target: 'game-art', expected: 'game-art-style-bible' },
  { query: 'exact title conceptual typography poster', target: 'image', expected: 'conceptual-typography-poster', requiresCases: true },
];
for (const test of recommendations) {
  const result = recommendVisualKnowledge({ query: test.query, target: test.target, taxonomy, recipes, presets, corpus, limit: 5 });
  assert(result.recipes[0]?.id === test.expected, `query ${test.query} selected ${result.recipes[0]?.id ?? '<none>'}, expected ${test.expected}`);
  if (test.requiresCases) assert(result.cases.length > 0, `query ${test.query} returned no reference cases`);
}

const presetSearches = [
  { query: '电影感', target: 'image', expected: 'nocturne-cinema' },
  { query: '像素风游戏图块', target: 'game-art', expected: 'pocket-pixels' },
  { query: '水墨留白网页', target: 'ui', expected: 'breathing-ink' },
  { query: 'technical diagram blueprint', target: 'game-art', expected: 'signal-blueprint' },
  { query: '分层纸艺图谱', target: 'ui', expected: 'layered-paper-relief' },
];
for (const test of presetSearches) {
  const matches = findVisualStylePresets(presets, test.query, { target: test.target, limit: 5 });
  assert(matches[0]?.id === test.expected, `preset query ${test.query} selected ${matches[0]?.id ?? '<none>'}, expected ${test.expected}`);
  const combined = recommendVisualKnowledge({ query: test.query, target: test.target, taxonomy, recipes, presets, corpus, limit: 5 });
  assert(combined.presets[0]?.id === test.expected, `combined recommendation omitted preset ${test.expected}`);
}

let composedCount = 0;
for (const recipe of recipes.recipes) {
  for (const target of recipe.targets) {
    const contract = recipes.targetContracts[target];
    const context = Object.fromEntries([...new Set([...contract.requiredInputs, ...contract.optionalInputs, ...recipe.requiredInputs, ...recipe.optionalInputs])]
      .map((name) => [name, `fixture ${name.replaceAll('_', ' ')}`]));
    const first = composeVisualRecipe({ recipeId: recipe.id, target, context, taxonomy, recipes });
    const second = composeVisualRecipe({ recipeId: recipe.id, target, context, taxonomy, recipes });
    assert(stableStringify(first) === stableStringify(second), `${recipe.id}/${target} composition is not deterministic`);
    assert(first.positivePrompt.length > 400, `${recipe.id}/${target} positive prompt is incomplete`);
    assert(first.negativePrompt.length > 40, `${recipe.id}/${target} negative prompt is incomplete`);
    assert(first.acceptance.length >= 3, `${recipe.id}/${target} acceptance is incomplete`);
    if (target === 'ui') assert(/responsive|accessibility|focus|keyboard/i.test(first.positivePrompt), `${recipe.id}/ui lacks implementation quality contract`);
    if (target === 'game-art') assert(/gameplay|silhouette|camera/i.test(first.positivePrompt), `${recipe.id}/game-art lacks gameplay-aware quality contract`);
    if (target === 'image') assert(/provider-neutral|subject|facts/i.test(first.positivePrompt), `${recipe.id}/image lacks image-generation quality contract`);
    composedCount += 1;
  }
}

let presetCompositionCount = 0;
for (const preset of presets.presets) {
  const resolved = resolveVisualStylePreset(presets, preset.labels.zh);
  assert(resolved.id === preset.id, `${preset.id} cannot be resolved by Chinese name`);
  for (const target of ['image', 'ui', 'game-art']) {
    const adapter = compileVisualStylePreset(preset, target);
    const secondAdapter = compileVisualStylePreset(preset, target);
    assert(stableStringify(adapter) === stableStringify(secondAdapter), `${preset.id}/${target} adapter is not deterministic`);
    assert(adapter.style.kind === 'semantic-preset' && /^[a-f0-9]{64}$/.test(adapter.style.presetDigest), `${preset.id}/${target} adapter identity is invalid`);
    assert(adapter.core.length >= 4 && adapter.semantic.signatureMechanisms.length >= 6, `${preset.id}/${target} adapter lacks portable mechanisms`);
    assert(adapter.acceptance.length >= 3, `${preset.id}/${target} adapter lacks acceptance checks`);
    const recipe = recipes.recipes.find((entry) => entry.id === adapter.semantic.selectedRecipes[0]);
    assert(recipe?.targets.includes(target), `${preset.id}/${target} selected incompatible recipe`);
    const contract = recipes.targetContracts[target];
    const context = Object.fromEntries([...new Set([...contract.requiredInputs, ...contract.optionalInputs, ...recipe.requiredInputs, ...recipe.optionalInputs])]
      .map((name) => [name, `preset fixture ${name.replaceAll('_', ' ')}`]));
    const composition = composeVisualRecipe({ recipeId: recipe.id, target, context, taxonomy, recipes, styleRecipe: adapter });
    assert(composition.schemaVersion === 2 && composition.style.kind === 'semantic-preset', `${preset.id}/${target} did not produce a semantic-preset composition`);
    assert(composition.style.presetDigest === adapter.style.presetDigest, `${preset.id}/${target} preset digest was not preserved`);
    assert(composition.blocks.some((block) => block.id === 'style-semantic'), `${preset.id}/${target} omitted semantic interpretation`);
    assert(!composition.positivePrompt.includes('undefined'), `${preset.id}/${target} composition contains an unresolved value`);
    presetCompositionCount += 1;
  }
}

assertThrows(() => composeVisualRecipe({ recipeId: 'game-character-production-sheet', target: 'game-art', context: { asset_role: 'hero' }, taxonomy, recipes }), 'missing required inputs');
assertThrows(() => composeVisualRecipe({ recipeId: 'ui-reference-reconstruction', target: 'ui', context: {
  product: 'fixture', surface: 'fixture', user_goal: 'fixture', reference_identity: 'fixture', target_surface: 'fixture', fidelity_scope: 'fixture', unsupported_secret: 'no',
}, taxonomy, recipes }), 'unsupported inputs');

const styledGameComposition = composeVisualRecipe({
  recipeId: 'game-character-production-sheet',
  target: 'game-art',
  context: JSON.parse(fs.readFileSync(path.join(repoRoot, 'scripts', 'fixtures', 'visual-knowledge', 'compose-game.json'), 'utf8')),
  taxonomy,
  recipes,
  styleRecipe: JSON.parse(fs.readFileSync(path.join(repoRoot, 'design-hub/styles', 'paper-cut-atlas', 'prompts', 'game-art-generation.json'), 'utf8')),
});
assert(styledGameComposition.schemaVersion === 2 && styledGameComposition.profile === 'devrules-visual-prompt@2', 'styled game composition did not upgrade to the macro-semantic profile');
assert(styledGameComposition.blocks.some((block) => block.id === 'style-semantic'), 'styled game composition omitted macro semantics');
assert(styledGameComposition.positivePrompt.includes('game-art-style-bible') && styledGameComposition.positivePrompt.includes('elevated-atlas-camera'), 'styled game composition omitted industrial or pixel-evidence mechanisms');
assert(!['solar observatory', 'oceanographic research station', 'botanical transit garden'].some((term) => stableStringify(styledGameComposition).toLowerCase().includes(term)), 'styled game composition leaked source content');

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-visual-corpus-'));
try {
  const source = path.join(temporary, 'source');
  const images = path.join(source, 'data', 'images');
  fs.mkdirSync(images, { recursive: true });
  const referenceA = path.join(repoRoot, 'design-hub/evaluation', 'image-style-cases', 'paper-cut-atlas', 'references', '01-solar-observatory.png');
  const referenceB = path.join(repoRoot, 'design-hub/evaluation', 'image-style-cases', 'paper-cut-atlas', 'references', '02-ocean-station.png');
  fs.copyFileSync(referenceA, path.join(images, 'case1.png'));
  fs.copyFileSync(referenceA, path.join(images, 'case2.png'));
  fs.copyFileSync(referenceB, path.join(images, 'case4.png'));
  const cases = {
    totalCases: 3,
    categories: new Array(13).fill('category'),
    styles: new Array(19).fill('style'),
    scenes: new Array(10).fill('scene'),
    cases: [
      { id: 1, title: 'private title', image: '/images/case1.png', imageAlt: 'private', sourceLabel: '@private', sourceUrl: 'https://example.com/item/1?tracking=secret#fragment', prompt: 'A realistic centered grid with soft light and exact text', promptPreview: 'private', category: 'UI & Interfaces', styles: ['UI', 'Realistic'], scenes: ['Tech'] },
      { id: 2, title: 'private title duplicate', image: '/images/case2.png', imageAlt: 'private', sourceLabel: '@private', sourceUrl: 'https://example.com/item/1?tracking=other', prompt: 'A realistic centered grid with soft light and exact text', promptPreview: 'private', category: 'UI & Interfaces', styles: ['UI', 'Realistic'], scenes: ['Tech'] },
      { id: 4, title: 'private other', image: '/images/case4.png', imageAlt: 'private', sourceLabel: '@private', sourceUrl: '', prompt: 'Ink wash historical poster with asymmetric typography', promptPreview: 'private', category: 'History & Classical Themes', styles: ['Poster', 'Classical'], scenes: ['History'] },
    ],
  };
  const styleLibrary = { templates: [{ id: 'ui-screenshot-system', exampleCases: [1, 2] }, { id: 'history-classical-themes', exampleCases: [4] }] };
  fs.writeFileSync(path.join(source, 'data', 'cases.json'), `${JSON.stringify(cases)}\n`, 'utf8');
  fs.writeFileSync(path.join(source, 'data', 'style-library.json'), `${JSON.stringify(styleLibrary)}\n`, 'utf8');
  const before = treeDigest(source);
  const first = buildAwesomeGptImage2Corpus({ sourceRoot: source, revision: '1111111111111111111111111111111111111111', taxonomy });
  const second = buildAwesomeGptImage2Corpus({ sourceRoot: source, revision: '1111111111111111111111111111111111111111', taxonomy });
  assert(stableStringify(first) === stableStringify(second), 'synthetic corpus build is not deterministic');
  assert(treeDigest(source) === before, 'corpus adapter mutated the external source');
  assert(first.summary.uniqueImageDigests === 2 && first.summary.duplicateImageGroups === 1, 'synthetic image deduplication failed');
  assert(first.summary.uniquePromptDigests === 2 && first.summary.duplicatePromptGroups === 1, 'synthetic prompt deduplication failed');
  assert(first.source.caseIdRange.missing.length === 1 && first.source.caseIdRange.missing[0] === 3, 'synthetic sparse-id audit failed');
  assert(first.records[0].sourceUrl === 'https://example.com/item/1', 'source URL was not sanitized');
  assert(!stableStringify(first).includes('private title'), 'source title leaked into redacted corpus');
  assert(!stableStringify(first).includes('A realistic centered grid'), 'raw prompt leaked into redacted corpus');
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}

process.stdout.write(`[design-visual-knowledge-selftest] OK — ${taxonomy.dimensions.outputCategories.length} categories, ${taxonomy.dimensions.visualStyles.length} styles, ${presets.presets.length} named presets, ${recipes.recipes.length} recipes, ${corpus.records.length} redacted cases, ${recommendations.length + presetSearches.length} bilingual routes, ${composedCount} recipe compositions, and ${presetCompositionCount} preset-target compositions passed\n`);

function treeDigest(root) {
  const hash = crypto.createHash('sha256');
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name))) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join('/');
      if (entry.isDirectory()) visit(absolute);
      else if (entry.isFile()) { hash.update(`${relative}\0`); hash.update(fs.readFileSync(absolute)); }
    }
  };
  visit(root);
  return hash.digest('hex');
}

function assertThrows(callback, expected) {
  let error;
  try { callback(); }
  catch (caught) { error = caught; }
  assert(error && String(error.message).includes(expected), `expected error containing ${expected}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
