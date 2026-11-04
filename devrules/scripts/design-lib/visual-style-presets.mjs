import crypto from 'node:crypto';
import fs from 'node:fs';

export const VISUAL_STYLE_PRESET_PROFILE = 'devrules-visual-style-preset@1';
export const VISUAL_STYLE_PRESET_CATALOG_PROFILE = 'devrules-visual-style-preset-catalog@1';
export const VISUAL_STYLE_PRESET_TARGETS = Object.freeze(['image', 'ui', 'game-art']);

const TARGET_SET = new Set(VISUAL_STYLE_PRESET_TARGETS);
const CLASSIFICATION_FIELDS = Object.freeze(['visualStyles', 'techniques', 'moodIntents', 'keywordFamilies']);
const PORTABLE_AXES = new Set([
  'composition', 'color', 'line-shape', 'lighting', 'depth', 'texture-material',
  'typography', 'density', 'camera', 'silhouette', 'worldbuilding',
  'gameplay-readability', 'asset-production', 'rendering',
]);

export function loadVisualStylePresetCatalog(file, { taxonomy, recipes } = {}) {
  let document;
  try {
    document = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`invalid visual style preset catalog: ${error.message}`);
  }
  return validateVisualStylePresetCatalog(document, { taxonomy, recipes });
}

export function validateVisualStylePresetCatalog(document, { taxonomy, recipes } = {}) {
  assertObject(document, 'visual style preset catalog');
  assert(document.schemaVersion === 1, 'visual style preset catalog schemaVersion must be 1');
  assert(document.format === 'devrules-visual-style-preset-catalog', 'visual style preset catalog format is invalid');
  assert(document.profile === VISUAL_STYLE_PRESET_CATALOG_PROFILE, 'visual style preset catalog profile is invalid');
  assert(document.rights?.mode === 'original', 'visual style preset catalog must be original');
  assert(document.rights?.identityPolicy === 'portable-mechanisms-only', 'visual style preset identity policy is invalid');
  assert(document.rights?.artistImitation === 'disallowed', 'visual style preset artist imitation must be disallowed');
  assert(Array.isArray(document.presets) && document.presets.length > 0, 'visual style preset catalog requires presets');

  const taxonomySets = taxonomy ? classificationSets(taxonomy) : null;
  const recipeMap = recipes ? new Map(recipes.recipes.map((recipe) => [recipe.id, recipe])) : null;
  const ids = new Set();
  const names = new Map();
  for (const preset of document.presets) {
    validateVisualStylePreset(preset, { taxonomySets, recipeMap });
    assert(!ids.has(preset.id), `duplicate visual style preset ${preset.id}`);
    ids.add(preset.id);
    for (const value of [preset.id, preset.labels.en, preset.labels.zh, ...preset.aliases]) {
      const normalized = normalize(value);
      const owner = names.get(normalized);
      assert(!owner || owner === preset.id, `ambiguous visual style preset name ${value}: ${owner} vs ${preset.id}`);
      names.set(normalized, preset.id);
    }
  }
  if (taxonomySets) {
    const covered = new Set(document.presets.flatMap((preset) => preset.classifications.visualStyles));
    for (const styleId of taxonomySets.visualStyles) {
      assert(covered.has(styleId), `visual style preset catalog does not cover taxonomy style ${styleId}`);
    }
  }
  return document;
}

export function validateVisualStylePreset(preset, { taxonomySets = null, recipeMap = null } = {}) {
  assertObject(preset, 'visual style preset');
  assert(preset.schemaVersion === 1, 'visual style preset schemaVersion must be 1');
  assert(preset.format === 'devrules-visual-style-preset', 'visual style preset format is invalid');
  assert(preset.profile === VISUAL_STYLE_PRESET_PROFILE, 'visual style preset profile is invalid');
  assertSlug(preset.id, 'visual style preset id');
  validateLabels(preset.labels, `visual style preset ${preset.id}`);
  validateTextArray(preset.aliases, `visual style preset ${preset.id} aliases`, 2, 16);
  cleanText(preset.description, `visual style preset ${preset.id} description`);
  validateTextArray(preset.suitableFor, `visual style preset ${preset.id} suitableFor`, 2, 12);
  validateTextArray(preset.avoidFor, `visual style preset ${preset.id} avoidFor`, 2, 12);
  assertObject(preset.classifications, `visual style preset ${preset.id} classifications`);
  for (const field of CLASSIFICATION_FIELDS) {
    validateTextArray(preset.classifications[field], `visual style preset ${preset.id} classifications.${field}`, field === 'visualStyles' ? 1 : 0, 8, { slugs: true });
    if (taxonomySets) {
      for (const id of preset.classifications[field]) assert(taxonomySets[field].has(id), `visual style preset ${preset.id} has unknown ${field} id ${id}`);
    }
  }
  assertObject(preset.portableStyle, `visual style preset ${preset.id} portableStyle`);
  cleanText(preset.portableStyle.summary, `visual style preset ${preset.id} portableStyle.summary`);
  validateTextArray(preset.portableStyle.exclusions, `visual style preset ${preset.id} portableStyle.exclusions`, 3, 16);
  assert(Array.isArray(preset.portableStyle.mechanisms) && preset.portableStyle.mechanisms.length >= 6 && preset.portableStyle.mechanisms.length <= 16, `visual style preset ${preset.id} requires 6-16 mechanisms`);
  const mechanismIds = new Set();
  const targetMechanisms = Object.fromEntries(VISUAL_STYLE_PRESET_TARGETS.map((target) => [target, 0]));
  for (const mechanism of preset.portableStyle.mechanisms) {
    assertObject(mechanism, `visual style preset ${preset.id} mechanism`);
    assertSlug(mechanism.id, `visual style preset ${preset.id} mechanism id`);
    assert(!mechanismIds.has(mechanism.id), `visual style preset ${preset.id} has duplicate mechanism ${mechanism.id}`);
    mechanismIds.add(mechanism.id);
    assert(PORTABLE_AXES.has(mechanism.axis), `visual style preset ${preset.id} mechanism ${mechanism.id} has unsupported axis ${mechanism.axis}`);
    cleanText(mechanism.instruction, `visual style preset ${preset.id} mechanism ${mechanism.id} instruction`);
    validateTargets(mechanism.targets, `visual style preset ${preset.id} mechanism ${mechanism.id} targets`);
    for (const target of mechanism.targets) targetMechanisms[target] += 1;
  }
  assertObject(preset.targetFit, `visual style preset ${preset.id} targetFit`);
  for (const target of VISUAL_STYLE_PRESET_TARGETS) {
    const fit = preset.targetFit[target];
    assertObject(fit, `visual style preset ${preset.id} targetFit.${target}`);
    assert(['supported', 'conditional'].includes(fit.status), `visual style preset ${preset.id} targetFit.${target}.status is invalid`);
    cleanText(fit.rationale, `visual style preset ${preset.id} targetFit.${target}.rationale`);
    validateTextArray(fit.adaptations, `visual style preset ${preset.id} targetFit.${target}.adaptations`, 2, 10);
    validateTextArray(fit.constraints, `visual style preset ${preset.id} targetFit.${target}.constraints`, 2, 10);
    validateTextArray(fit.acceptance, `visual style preset ${preset.id} targetFit.${target}.acceptance`, 3, 10);
    validateTextArray(fit.preferredRecipes, `visual style preset ${preset.id} targetFit.${target}.preferredRecipes`, 1, 6, { slugs: true });
    assert(targetMechanisms[target] >= 4, `visual style preset ${preset.id} requires at least four ${target} mechanisms`);
    if (recipeMap) {
      for (const recipeId of fit.preferredRecipes) {
        const recipe = recipeMap.get(recipeId);
        assert(recipe, `visual style preset ${preset.id} references unknown recipe ${recipeId}`);
        assert(recipe.targets.includes(target), `visual style preset ${preset.id} recipe ${recipeId} does not support ${target}`);
      }
    }
  }
  assertObject(preset.sourceBasis, `visual style preset ${preset.id} sourceBasis`);
  assert(preset.sourceBasis.kind === 'original-preset', `visual style preset ${preset.id} sourceBasis.kind must be original-preset`);
  assert(preset.sourceBasis.reference === 'devrules-visual-taxonomy@1', `visual style preset ${preset.id} sourceBasis.reference is invalid`);
  return preset;
}

export function listVisualStylePresets(catalog, { target } = {}) {
  validateVisualStylePresetCatalog(catalog);
  if (target !== undefined) assert(TARGET_SET.has(target), `unsupported visual style preset target ${target}`);
  return catalog.presets
    .filter((preset) => !target || ['supported', 'conditional'].includes(preset.targetFit[target].status))
    .map((preset) => summarizePreset(preset, target))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function findVisualStylePresets(catalog, query, { target, limit = 8 } = {}) {
  validateVisualStylePresetCatalog(catalog);
  if (target !== undefined) assert(TARGET_SET.has(target), `unsupported visual style preset target ${target}`);
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 50, 'visual style preset search limit must be 1-50');
  const requested = normalize(query);
  assert(requested, 'visual style preset search query is required');
  const queryTokens = tokenize(requested);
  return catalog.presets
    .map((preset) => {
      const names = [preset.id, preset.labels.en, preset.labels.zh, ...preset.aliases].map(normalize);
      const searchable = normalize([
        ...names,
        preset.description,
        ...preset.suitableFor,
        ...preset.classifications.visualStyles,
        ...preset.classifications.techniques,
        ...preset.classifications.moodIntents,
        ...preset.portableStyle.mechanisms.map((entry) => entry.instruction),
      ].join(' '));
      let score = 0;
      const matchedBy = [];
      if (names.includes(requested)) { score += 240; matchedBy.push('exact-name'); }
      const nameHit = names.find((name) => name.includes(requested) || requested.includes(name));
      if (nameHit) { score += 100 + Math.min(80, nameHit.length * 3); matchedBy.push('name'); }
      const tokenHits = queryTokens.filter((token) => searchable.includes(token));
      if (tokenHits.length) { score += Math.min(12, tokenHits.length) * 14; matchedBy.push(`tokens:${tokenHits.join(',')}`); }
      if (target) {
        score += preset.targetFit[target].status === 'supported' ? 15 : 5;
        matchedBy.push(`target:${preset.targetFit[target].status}`);
      }
      return { ...summarizePreset(preset, target), score, matchedBy };
    })
    .filter((entry) => entry.score > (target ? 15 : 0))
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, limit);
}

export function resolveVisualStylePreset(catalog, idOrName) {
  validateVisualStylePresetCatalog(catalog);
  const requested = normalize(idOrName);
  const matches = catalog.presets.filter((preset) => [preset.id, preset.labels.en, preset.labels.zh, ...preset.aliases].map(normalize).includes(requested));
  assert(matches.length === 1, matches.length === 0 ? `visual style preset not found: ${idOrName}` : `visual style preset is ambiguous: ${idOrName}`);
  return matches[0];
}

export function compileVisualStylePreset(preset, target) {
  validateVisualStylePreset(preset);
  assert(TARGET_SET.has(target), `unsupported visual style preset target ${target}`);
  const digest = visualStylePresetDigest(preset);
  const fit = preset.targetFit[target];
  const classifications = {
    outputCategories: [],
    visualStyles: preset.classifications.visualStyles,
    techniques: preset.classifications.techniques,
    sceneContexts: [],
    moodIntents: preset.classifications.moodIntents,
    artifactClasses: [],
    gameAssetTypes: [],
    keywordFamilies: preset.classifications.keywordFamilies,
  };
  return {
    schemaVersion: 2,
    format: 'devrules-visual-style-adapter',
    profile: 'devrules-visual-style-adapter@1',
    target,
    style: {
      id: preset.id,
      name: `${preset.labels.en} / ${preset.labels.zh}`,
      kind: 'semantic-preset',
      presetDigest: digest,
    },
    semantic: {
      profileDigest: digest,
      artifactClass: 'mixed-reference',
      classifications,
      portableStyleName: `${preset.labels.en} / ${preset.labels.zh}`,
      portableSummary: preset.portableStyle.summary,
      signatureMechanisms: preset.portableStyle.mechanisms.map((entry) => entry.instruction),
      exclusions: preset.portableStyle.exclusions,
      targetFit: {
        status: fit.status,
        rationale: fit.rationale,
        portableMechanisms: fit.adaptations,
        constraints: fit.constraints,
      },
      selectedRecipes: fit.preferredRecipes,
    },
    core: preset.portableStyle.mechanisms
      .filter((entry) => entry.targets.includes(target))
      .map((entry) => ({ axis: entry.axis, key: entry.id, instruction: entry.instruction })),
    conditional: fit.adaptations.map((instruction, index) => ({ axis: 'target-adaptation', key: `adaptation-${index + 1}`, instruction })),
    negative: [],
    acceptance: fit.acceptance,
  };
}

export function visualStylePresetDigest(value) {
  return crypto.createHash('sha256').update(JSON.stringify(sortValue(value))).digest('hex');
}

function summarizePreset(preset, target) {
  return {
    id: preset.id,
    labels: preset.labels,
    description: preset.description,
    visualStyles: preset.classifications.visualStyles,
    techniques: preset.classifications.techniques,
    moods: preset.classifications.moodIntents,
    targetFit: target ? preset.targetFit[target].status : Object.fromEntries(VISUAL_STYLE_PRESET_TARGETS.map((entry) => [entry, preset.targetFit[entry].status])),
    preferredRecipes: target ? preset.targetFit[target].preferredRecipes : undefined,
    digest: visualStylePresetDigest(preset),
  };
}

function classificationSets(taxonomy) {
  assertObject(taxonomy?.dimensions, 'visual taxonomy dimensions');
  return Object.fromEntries(CLASSIFICATION_FIELDS.map((field) => {
    assert(Array.isArray(taxonomy.dimensions[field]), `visual taxonomy is missing ${field}`);
    return [field, new Set(taxonomy.dimensions[field].map((entry) => entry.id))];
  }));
}

function validateLabels(value, label) {
  assertObject(value, label);
  cleanText(value.en, `${label}.en`);
  cleanText(value.zh, `${label}.zh`);
}

function validateTargets(value, label) {
  assert(Array.isArray(value) && value.length > 0, `${label} must be non-empty`);
  assert(new Set(value).size === value.length, `${label} contains duplicates`);
  for (const target of value) assert(TARGET_SET.has(target), `${label} contains unsupported target ${target}`);
}

function validateTextArray(value, label, minimum, maximum, { slugs = false } = {}) {
  assert(Array.isArray(value) && value.length >= minimum && value.length <= maximum, `${label} requires ${minimum}-${maximum} values`);
  assert(new Set(value).size === value.length, `${label} contains duplicates`);
  for (const entry of value) slugs ? assertSlug(entry, label) : cleanText(entry, label);
}

function cleanText(value, label) {
  assert(typeof value === 'string' && value.trim() === value && value.length >= 2 && value.length <= 800, `${label} must be bounded non-empty text`);
  assert(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value), `${label} contains control characters`);
}

function assertSlug(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), `${label} must be kebab-case`);
}

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[_/]+/g, ' ').replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function tokenize(value) {
  const tokens = value.match(/[\p{Script=Han}]{2,}|[a-z0-9-]{2,}/gu) ?? [];
  return [...new Set(tokens)];
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortValue(value[key])]));
}

function assertObject(value, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
