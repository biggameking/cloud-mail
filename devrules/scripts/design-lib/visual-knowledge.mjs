import fs from 'node:fs';
import path from 'node:path';
import { findVisualStylePresets, loadVisualStylePresetCatalog, validateVisualStylePresetCatalog } from './visual-style-presets.mjs';
import { VISUAL_TARGETS, VISUAL_DIMENSIONS, validateVisualTaxonomy, validateVisualRecipeCatalog, validateVisualReferenceCorpus, visualDigest, stableStringify, validateTextArray, normalize, sortValue, assertDigest, assertSlug, cleanText, assertObject, assert } from './visual-knowledge-contract.mjs';
export { VISUAL_TARGETS, VISUAL_DIMENSIONS, validateVisualTaxonomy, validateVisualRecipeCatalog, validateVisualReferenceCorpus, visualDigest, stableStringify } from './visual-knowledge-contract.mjs';

const TARGET_SET = new Set(VISUAL_TARGETS);

export function loadVisualKnowledge(root, { includeCorpus = true } = {}) {
  const resolved = path.resolve(root);
  const taxonomy = readJson(path.join(resolved, 'taxonomy.json'), 'visual taxonomy');
  const recipes = readJson(path.join(resolved, 'recipe-catalog.json'), 'visual recipe catalog');
  validateVisualTaxonomy(taxonomy);
  validateVisualRecipeCatalog(recipes, taxonomy);
  const presets = loadVisualStylePresetCatalog(path.join(resolved, 'style-presets.json'), { taxonomy, recipes });
  const corpusPath = path.join(resolved, 'corpora', 'awesome-gpt-image-2.json');
  const corpus = includeCorpus && fs.existsSync(corpusPath) ? readJson(corpusPath, 'visual reference corpus') : null;
  if (corpus) validateVisualReferenceCorpus(corpus, taxonomy);
  return { root: resolved, taxonomy, recipes, presets, corpus };
}

export function recommendVisualKnowledge({ query, target, taxonomy, recipes, presets = null, corpus = null, limit = 8 }) {
  validateVisualRecipeCatalog(recipes, taxonomy);
  if (presets) validateVisualStylePresetCatalog(presets, { taxonomy, recipes });
  if (corpus) validateVisualReferenceCorpus(corpus, taxonomy);
  if (target !== undefined) assert(TARGET_SET.has(target), `unsupported visual target ${target}`);
  const normalized = normalize(query);
  assert(normalized, 'visual recommendation query is required');
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 50, 'visual recommendation limit must be 1-50');
  const semanticMatches = detectSemanticMatches(normalized, taxonomy);
  const matchedIds = new Map(Object.entries(semanticMatches).map(([dimension, values]) => [dimension, new Set(values.map((item) => item.id))]));
  const recipeMatches = recipes.recipes
    .filter((recipe) => !target || recipe.targets.includes(target))
    .map((recipe) => scoreRecipe(recipe, normalized, matchedIds, target))
    .filter((entry) => entry.score > 0)
    .sort(compareScores)
    .slice(0, limit);
  const caseMatches = corpus
    ? scoreCorpus(corpus, normalized, matchedIds).slice(0, limit)
    : [];
  const presetMatches = presets
    ? findVisualStylePresets(presets, query, { target, limit })
    : [];
  return {
    schemaVersion: 1,
    format: 'devrules-visual-knowledge-recommendation',
    query,
    target: target ?? 'any',
    semanticMatches,
    recipes: recipeMatches,
    presets: presetMatches,
    cases: caseMatches,
    selectionOrder: ['output category', 'artifact class or asset role', 'visual style and technique', 'scene context and intent', 'industrial recipe', 'named semantic preset or evidence-backed Style DNA', 'reference families'],
  };
}

export function composeVisualRecipe({ recipeId, target, context, taxonomy, recipes, styleRecipe = null }) {
  validateVisualRecipeCatalog(recipes, taxonomy);
  assert(TARGET_SET.has(target), `unsupported visual target ${target}`);
  assertObject(context, 'visual recipe context');
  const recipe = resolveRecipe(recipes.recipes, recipeId);
  assert(recipe.targets.includes(target), `visual recipe ${recipe.id} does not support target ${target}`);
  const contract = recipes.targetContracts[target];
  const required = [...new Set([...contract.requiredInputs, ...recipe.requiredInputs])];
  const missing = required.filter((name) => !hasValue(context[name]));
  assert(missing.length === 0, `visual recipe ${recipe.id} is missing required inputs: ${missing.join(', ')}`);
  const allowed = new Set([...required, ...contract.optionalInputs, ...recipe.optionalInputs]);
  const unknown = Object.keys(context).filter((name) => !allowed.has(name)).sort();
  assert(unknown.length === 0, `visual recipe ${recipe.id} received unsupported inputs: ${unknown.join(', ')}`);
  const style = normalizeStyleRecipe(styleRecipe, target);
  const contextRows = Object.entries(context)
    .filter(([, value]) => hasValue(value))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${humanize(name)}: ${renderValue(value)}`);
  const blocks = [
    { id: 'opening', title: 'Outcome', lines: [interpolate(contract.opening, context)] },
    { id: 'context', title: 'Resolved context', lines: contextRows },
    { id: 'structure', title: 'Structure and composition', lines: recipe.structure },
    { id: 'art-direction', title: 'Art direction', lines: recipe.artDirection },
  ];
  if (style) {
    if (style.semantic) {
      const labels = Object.entries(style.semantic.classifications)
        .filter(([, ids]) => ids.length > 0)
        .map(([dimension, ids]) => `${dimension}: ${ids.join(', ')}`);
      blocks.push({
        id: 'style-semantic',
        title: 'Macro semantic interpretation',
        lines: [
          `Named language: ${style.semantic.portableStyleName}`,
          `Portable summary: ${style.semantic.portableSummary}`,
          `Artifact class: ${style.semantic.artifactClass}`,
          ...labels,
          `Target fit: ${style.semantic.targetFit.status} — ${style.semantic.targetFit.rationale}`,
          `Selected industrial recipes: ${style.semantic.selectedRecipes.join(', ')}`,
          ...style.semantic.signatureMechanisms.map((entry) => `Signature mechanism: ${entry}`),
          ...style.semantic.targetFit.portableMechanisms.map((entry) => `Target adaptation: ${entry}`),
        ],
      });
    }
    const styleTitle = style.style.kind === 'semantic-preset' ? 'Named semantic preset' : 'Named evidence-backed style';
    blocks.push({ id: 'style-core', title: `${styleTitle}: ${style.style.name}`, lines: style.core.map((entry) => `[${entry.axis}/${entry.key}] ${entry.instruction}`) });
    if (style.conditional.length > 0) blocks.push({ id: 'style-conditional', title: 'Conditional style mechanisms', lines: style.conditional.map((entry) => `[${entry.axis}/${entry.key}] ${entry.instruction}`) });
  }
  blocks.push(
    { id: 'constraints', title: 'Negative and boundary constraints', lines: [
      ...recipe.constraints,
      ...(style?.semantic?.exclusions ?? []),
      ...(style?.semantic?.targetFit?.constraints ?? []),
      ...(style?.negative.map((entry) => entry.description) ?? []),
    ] },
    { id: 'quality', title: 'Target quality contract', lines: contract.qualityContract },
  );
  if (style?.acceptance?.length) blocks.push({ id: 'style-acceptance', title: 'Named style target acceptance', lines: style.acceptance });
  blocks.push({ id: 'acceptance', title: 'Recipe acceptance checks', lines: recipe.acceptance });
  const positiveBlocks = blocks.filter((block) => block.id !== 'constraints' && block.id !== 'acceptance');
  const negative = blocks.find((block) => block.id === 'constraints').lines;
  const result = {
    schemaVersion: style?.semantic ? 2 : 1,
    format: 'devrules-visual-prompt-composition',
    profile: style?.semantic ? 'devrules-visual-prompt@2' : 'devrules-visual-prompt@1',
    target,
    recipe: { id: recipe.id, labels: recipe.labels, family: recipe.family, digest: visualDigest(recipe) },
    taxonomyDigest: visualDigest(taxonomy),
    context: sortValue(context),
    style: style ? {
      id: style.style.id,
      name: style.style.name,
      kind: style.style.kind ?? 'evidence-style',
      ...(style.style.kind === 'semantic-preset'
        ? { presetDigest: style.style.presetDigest }
        : { dnaDigest: style.style.dnaDigest }),
      ...(style.semantic ? { semanticProfileDigest: style.semantic.profileDigest } : {}),
    } : null,
    blocks,
    positivePrompt: renderBlocks(positiveBlocks),
    negativePrompt: negative.join(' '),
    acceptance: [...recipe.acceptance, ...(style?.acceptance ?? [])],
  };
  result.digest = visualDigest(result);
  return result;
}

export function renderVisualComposition(document) {
  assertObject(document, 'visual prompt composition');
  assert(document.format === 'devrules-visual-prompt-composition', 'visual prompt composition format is invalid');
  const blocks = document.blocks.map((block) => `## ${block.title}\n\n${block.lines.map((line) => `- ${line}`).join('\n')}`).join('\n\n');
  return `---\n` +
    `ownership: shared\n` +
    `governs: product\n` +
    `activation: conditional\n` +
    `enforcement: example\n` +
    `decision_owner: project\n` +
    `side_effects: none\n` +
    `format: ${document.format}\n` +
    `profile: ${document.profile}\n` +
    `target: ${document.target}\n` +
    `recipe: ${document.recipe.id}\n` +
    `digest: ${document.digest}\n` +
    `---\n\n` +
    `# ${document.recipe.labels.en} / ${document.recipe.labels.zh}\n\n` +
    `${blocks}\n\n` +
    `## Copy-ready positive prompt\n\n${document.positivePrompt}\n\n` +
    `## Copy-ready negative prompt\n\n${document.negativePrompt}\n`;
}

function detectSemanticMatches(query, taxonomy) {
  const result = {};
  for (const dimension of VISUAL_DIMENSIONS) {
    const matches = [];
    for (const item of taxonomy.dimensions[dimension]) {
      const terms = [item.id, item.labels.en, item.labels.zh, ...item.aliases].map(normalize);
      const hit = terms
        .filter((term) => term.length >= 2 && query.includes(term))
        .sort((left, right) => right.length - left.length)[0];
      if (hit) matches.push({ id: item.id, labels: item.labels, matched: hit });
    }
    result[dimension] = matches.sort((left, right) => right.matched.length - left.matched.length || left.id.localeCompare(right.id));
  }
  return result;
}

function scoreRecipe(recipe, query, matchedIds, target) {
  let score = 0;
  const matchedBy = [];
  const aliases = [recipe.id, recipe.labels.en, recipe.labels.zh, ...(recipe.aliases ?? [])].map(normalize);
  if (aliases.includes(query)) { score += 150; matchedBy.push('exact'); }
  const nameHit = aliases.filter((value) => value.includes(query) || query.includes(value)).sort((left, right) => right.length - left.length)[0];
  if (nameHit) { score += 70 + Math.min(60, nameHit.length * 3); matchedBy.push('name'); }
  const dimensions = [
    ['outputCategories', recipe.outputCategories, 45],
    ['sceneContexts', recipe.sceneContexts, 30],
  ];
  for (const [dimension, ids, weight] of dimensions) {
    const hits = ids.filter((id) => matchedIds.get(dimension)?.has(id));
    if (hits.length) { score += hits.length * weight; matchedBy.push(`${dimension}:${hits.join(',')}`); }
  }
  const text = normalize([recipe.useWhen, recipe.avoidWhen, ...recipe.structure, ...recipe.artDirection].join(' '));
  const tokens = query.split(/\s+/).filter((item) => item.length >= 2);
  const textHits = tokens.filter((token) => text.includes(token)).length;
  if (textHits) { score += Math.min(textHits, 8) * 8; matchedBy.push('keyword'); }
  if (target && recipe.targets.includes(target)) score += 15;
  return { id: recipe.id, labels: recipe.labels, family: recipe.family, targets: recipe.targets, outputCategories: recipe.outputCategories, sceneContexts: recipe.sceneContexts, score, matchedBy };
}

function scoreCorpus(corpus, query, matchedIds) {
  return corpus.records.map((record) => {
    let score = 0;
    const matchedBy = [];
    if (matchedIds.get('outputCategories')?.has(record.outputCategory)) { score += 50; matchedBy.push(`outputCategory:${record.outputCategory}`); }
    const related = record.relatedOutputCategories.filter((id) => matchedIds.get('outputCategories')?.has(id));
    if (related.length) { score += related.length * 20; matchedBy.push(`related:${related.join(',')}`); }
    const styleHits = record.visualStyles.filter((id) => matchedIds.get('visualStyles')?.has(id));
    if (styleHits.length) { score += styleHits.length * 35; matchedBy.push(`style:${styleHits.join(',')}`); }
    const sceneHits = record.sceneContexts.filter((id) => matchedIds.get('sceneContexts')?.has(id));
    if (sceneHits.length) { score += sceneHits.length * 18; matchedBy.push(`scene:${sceneHits.join(',')}`); }
    const keywordHits = record.keywordFamilies.filter((id) => matchedIds.get('keywordFamilies')?.has(id));
    if (keywordHits.length) { score += keywordHits.length * 12; matchedBy.push(`keyword:${keywordHits.join(',')}`); }
    if (query.includes(String(record.sourceCaseId))) { score += 120; matchedBy.push('sourceCaseId'); }
    return { id: record.id, sourceCaseId: record.sourceCaseId, outputCategory: record.outputCategory, visualStyles: record.visualStyles, sceneContexts: record.sceneContexts, keywordFamilies: record.keywordFamilies, sourceUrl: record.sourceUrl, score, matchedBy };
  }).filter((entry) => entry.score > 0).sort(compareScores);
}

function normalizeStyleRecipe(styleRecipe, target) {
  if (!styleRecipe) return null;
  assertObject(styleRecipe, 'style prompt recipe');
  assert(styleRecipe.target === target, `style prompt recipe target must be ${target}`);
  assertObject(styleRecipe.style, 'style prompt recipe style');
  if (styleRecipe.style.kind === 'semantic-preset') {
    assert(styleRecipe.format === 'devrules-visual-style-adapter', 'semantic preset adapter format is invalid');
    assert(styleRecipe.profile === 'devrules-visual-style-adapter@1', 'semantic preset adapter profile is invalid');
    assertDigest(styleRecipe.style.presetDigest, 'style prompt recipe style.presetDigest');
  } else {
    assertDigest(styleRecipe.style.dnaDigest, 'style prompt recipe style.dnaDigest');
  }
  assert(Array.isArray(styleRecipe.core) && Array.isArray(styleRecipe.conditional) && Array.isArray(styleRecipe.negative), 'style prompt recipe sections are invalid');
  if (styleRecipe.acceptance !== undefined) validateTextArray(styleRecipe.acceptance, 'style prompt recipe acceptance', 3, 12);
  if (styleRecipe.semantic !== undefined) {
    assertObject(styleRecipe.semantic, 'style prompt recipe semantic');
    assertDigest(styleRecipe.semantic.profileDigest, 'style prompt recipe semantic.profileDigest');
    assertSlug(styleRecipe.semantic.artifactClass, 'style prompt recipe semantic.artifactClass');
    assertObject(styleRecipe.semantic.classifications, 'style prompt recipe semantic.classifications');
    cleanText(styleRecipe.semantic.portableStyleName, 'style prompt recipe semantic.portableStyleName');
    cleanText(styleRecipe.semantic.portableSummary, 'style prompt recipe semantic.portableSummary');
    validateTextArray(styleRecipe.semantic.signatureMechanisms, 'style prompt recipe semantic.signatureMechanisms', 3, 24);
    validateTextArray(styleRecipe.semantic.exclusions, 'style prompt recipe semantic.exclusions', 1, 24);
    assertObject(styleRecipe.semantic.targetFit, 'style prompt recipe semantic.targetFit');
    validateTextArray(styleRecipe.semantic.targetFit.portableMechanisms, 'style prompt recipe semantic.targetFit.portableMechanisms', 1, 24);
    validateTextArray(styleRecipe.semantic.targetFit.constraints, 'style prompt recipe semantic.targetFit.constraints', 1, 24);
    assert(Array.isArray(styleRecipe.semantic.selectedRecipes) && styleRecipe.semantic.selectedRecipes.length >= 1 && styleRecipe.semantic.selectedRecipes.length <= 8, 'style prompt recipe semantic.selectedRecipes requires 1-8 ids');
    assert(new Set(styleRecipe.semantic.selectedRecipes).size === styleRecipe.semantic.selectedRecipes.length, 'style prompt recipe semantic.selectedRecipes contains duplicates');
    for (const id of styleRecipe.semantic.selectedRecipes) assertSlug(id, 'style prompt recipe semantic.selectedRecipes id');
  }
  return styleRecipe;
}

function resolveRecipe(recipes, idOrName) {
  const requested = normalize(idOrName);
  const matches = recipes.filter((recipe) => [recipe.id, recipe.labels.en, recipe.labels.zh, ...(recipe.aliases ?? [])].map(normalize).includes(requested));
  assert(matches.length === 1, matches.length === 0 ? `visual recipe not found: ${idOrName}` : `visual recipe is ambiguous: ${idOrName}`);
  return matches[0];
}

function interpolate(template, context) {
  return template.replace(/\{\{([a-z0-9_]+)\}\}/g, (_, name) => hasValue(context[name]) ? renderValue(context[name]) : `[provide ${name}]`);
}

function renderBlocks(blocks) {
  return blocks.map((block) => `${block.title}: ${block.lines.join(' ')}`).join('\n\n');
}

function renderValue(value) {
  if (Array.isArray(value)) return value.map((item) => String(item)).join('; ');
  if (value && typeof value === 'object') return Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, child]) => `${humanize(key)}=${renderValue(child)}`).join('; ');
  return String(value);
}

function hasValue(value) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object') return Object.keys(value).length > 0;
  return value !== undefined && value !== null;
}

function humanize(value) {
  return String(value).replaceAll('_', ' ');
}

function compareScores(left, right) {
  return right.score - left.score || left.id.localeCompare(right.id);
}

function readJson(file, label) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid ${label}: ${error.message}`);
  }
}
