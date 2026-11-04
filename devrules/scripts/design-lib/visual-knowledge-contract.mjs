import crypto from 'node:crypto';

export const VISUAL_TARGETS = Object.freeze(['image', 'ui', 'game-art']);
export const VISUAL_DIMENSIONS = Object.freeze([
  'outputCategories',
  'visualStyles',
  'techniques',
  'sceneContexts',
  'moodIntents',
  'artifactClasses',
  'gameAssetTypes',
  'keywordFamilies',
]);

const TARGET_SET = new Set(VISUAL_TARGETS);
const DIMENSION_SET = new Set(VISUAL_DIMENSIONS);
const CORPUS_FORBIDDEN_KEYS = new Set([
  'prompt',
  'promptPreview',
  'image',
  'imageAlt',
  'title',
  'sourceLabel',
  'rawPrompt',
  'rawImage',
  'localPath',
  'absolutePath',
]);

export function validateVisualTaxonomy(document) {
  assertObject(document, 'visual taxonomy');
  assert(document.schemaVersion === 1, 'visual taxonomy schemaVersion must be 1');
  assert(document.format === 'devrules-visual-taxonomy', 'visual taxonomy format is invalid');
  assert(document.profile === 'devrules-visual-taxonomy@1', 'visual taxonomy profile is invalid');
  assert(Array.isArray(document.separationRules) && document.separationRules.length >= 5, 'visual taxonomy requires separationRules');
  assertObject(document.dimensions, 'visual taxonomy dimensions');
  for (const dimension of VISUAL_DIMENSIONS) validateDimension(document.dimensions[dimension], dimension);
  for (const key of Object.keys(document.dimensions)) assert(DIMENSION_SET.has(key), `unsupported visual taxonomy dimension ${key}`);
  assert(Array.isArray(document.sourceBasis) && document.sourceBasis.length > 0, 'visual taxonomy requires sourceBasis');
  const sourceIds = new Set();
  for (const source of document.sourceBasis) {
    assertObject(source, 'visual taxonomy source');
    assertSlug(source.id, 'visual taxonomy source id');
    assert(!sourceIds.has(source.id), `duplicate visual taxonomy source ${source.id}`);
    sourceIds.add(source.id);
    assertHttpUrl(source.url, `visual taxonomy source ${source.id} url`);
    assertDigestOrRevision(source.revision, `visual taxonomy source ${source.id} revision`);
    assert(source.rightsMode === 'reference-only', `visual taxonomy source ${source.id} must remain reference-only`);
  }
  validateExternalMappings(document);
  return document;
}

export function validateVisualRecipeCatalog(document, taxonomy) {
  validateVisualTaxonomy(taxonomy);
  assertObject(document, 'visual recipe catalog');
  assert(document.schemaVersion === 1, 'visual recipe catalog schemaVersion must be 1');
  assert(document.format === 'devrules-visual-recipe-catalog', 'visual recipe catalog format is invalid');
  assert(document.profile === 'devrules-visual-recipe@1', 'visual recipe catalog profile is invalid');
  assert(document.rights?.mode === 'original' && document.rights?.externalMaterial === 'reference-only', 'visual recipe rights boundary is invalid');
  assertObject(document.targetContracts, 'visual recipe targetContracts');
  for (const target of VISUAL_TARGETS) validateTargetContract(document.targetContracts[target], target);
  for (const target of Object.keys(document.targetContracts)) assert(TARGET_SET.has(target), `unsupported visual recipe target ${target}`);
  assert(Array.isArray(document.recipes) && document.recipes.length > 0, 'visual recipe catalog requires recipes');
  const ids = new Set();
  const referenceTemplates = new Set();
  const known = dimensionIdSets(taxonomy);
  for (const recipe of document.recipes) {
    assertObject(recipe, 'visual recipe');
    assertSlug(recipe.id, 'visual recipe id');
    assert(!ids.has(recipe.id), `duplicate visual recipe ${recipe.id}`);
    ids.add(recipe.id);
    validateLabels(recipe.labels, `visual recipe ${recipe.id}`);
    if (recipe.aliases !== undefined) validateTextArray(recipe.aliases, `visual recipe ${recipe.id} aliases`, 1, 32);
    cleanText(recipe.family, `visual recipe ${recipe.id} family`);
    validateTargets(recipe.targets, `visual recipe ${recipe.id}`);
    validateKnownIds(recipe.outputCategories, known.outputCategories, `visual recipe ${recipe.id} outputCategories`);
    validateKnownIds(recipe.sceneContexts, known.sceneContexts, `visual recipe ${recipe.id} sceneContexts`);
    cleanText(recipe.useWhen, `visual recipe ${recipe.id} useWhen`);
    cleanText(recipe.avoidWhen, `visual recipe ${recipe.id} avoidWhen`);
    validateInputs(recipe.requiredInputs, recipe.optionalInputs, recipe.id);
    for (const field of ['structure', 'artDirection', 'constraints', 'acceptance']) {
      validateTextArray(recipe[field], `visual recipe ${recipe.id} ${field}`, 1, 12);
    }
    assertObject(recipe.sourceBasis, `visual recipe ${recipe.id} sourceBasis`);
    assert(['independent-synthesis', 'original-extension'].includes(recipe.sourceBasis.kind), `visual recipe ${recipe.id} sourceBasis.kind is invalid`);
    if (recipe.sourceBasis.kind === 'independent-synthesis') {
      assertSlug(recipe.sourceBasis.referenceTemplate, `visual recipe ${recipe.id} referenceTemplate`);
      assert(!referenceTemplates.has(recipe.sourceBasis.referenceTemplate), `duplicate external reference template ${recipe.sourceBasis.referenceTemplate}`);
      referenceTemplates.add(recipe.sourceBasis.referenceTemplate);
    } else {
      assert(recipe.sourceBasis.referenceTemplate === undefined, `original recipe ${recipe.id} must not claim an external reference template`);
    }
  }
  return document;
}

export function validateVisualReferenceCorpus(document, taxonomy) {
  validateVisualTaxonomy(taxonomy);
  assertObject(document, 'visual reference corpus');
  assert(document.schemaVersion === 1, 'visual reference corpus schemaVersion must be 1');
  assert(document.format === 'devrules-visual-reference-corpus', 'visual reference corpus format is invalid');
  assert(document.profile === 'devrules-visual-corpus@1', 'visual reference corpus profile is invalid');
  assert(document.rights?.mode === 'reference-only', 'visual reference corpus must remain reference-only');
  assert(document.rights?.rawPromptBytesIncluded === false, 'visual reference corpus must exclude raw prompts');
  assert(document.rights?.rawImageBytesIncluded === false, 'visual reference corpus must exclude raw images');
  assert(document.rights?.sourceIdentityIncluded === false, 'visual reference corpus must exclude source identity labels');
  const forbidden = findForbiddenKey(document);
  assert(!forbidden, `visual reference corpus contains forbidden field ${forbidden}`);
  assertObject(document.source, 'visual reference corpus source');
  assertHttpUrl(document.source.url, 'visual reference corpus source url');
  assertDigestOrRevision(document.source.revision, 'visual reference corpus source revision');
  assertDigest(document.source.casesDigest, 'visual reference corpus casesDigest');
  assertDigest(document.source.styleLibraryDigest, 'visual reference corpus styleLibraryDigest');
  assert(Array.isArray(document.records) && document.records.length > 0, 'visual reference corpus requires records');
  assert(document.summary?.caseCount === document.records.length, 'visual reference corpus caseCount is stale');
  const known = dimensionIdSets(taxonomy);
  const ids = new Set();
  for (const record of document.records) {
    assertObject(record, 'visual reference corpus record');
    assertSlug(record.id, 'visual reference corpus record id');
    assert(!ids.has(record.id), `duplicate visual reference corpus record ${record.id}`);
    ids.add(record.id);
    assert(Number.isInteger(record.sourceCaseId) && record.sourceCaseId > 0, `visual reference corpus record ${record.id} sourceCaseId is invalid`);
    assert(known.outputCategories.has(record.outputCategory), `visual reference corpus record ${record.id} outputCategory is unknown`);
    validateKnownIds(record.relatedOutputCategories, known.outputCategories, `visual reference corpus record ${record.id} relatedOutputCategories`, { allowEmpty: true });
    validateKnownIds(record.visualStyles, known.visualStyles, `visual reference corpus record ${record.id} visualStyles`, { allowEmpty: true });
    validateKnownIds(record.sceneContexts, known.sceneContexts, `visual reference corpus record ${record.id} sceneContexts`, { allowEmpty: true });
    validateKnownIds(record.keywordFamilies, known.keywordFamilies, `visual reference corpus record ${record.id} keywordFamilies`, { allowEmpty: true });
    for (const key of ['imageDigest', 'promptDigest', 'recordDigest']) assertDigest(record[key], `visual reference corpus record ${record.id} ${key}`);
    assert(['png', 'jpeg', 'webp'].includes(record.imageFormat), `visual reference corpus record ${record.id} imageFormat is invalid`);
    assert(Number.isInteger(record.imageWidth) && record.imageWidth > 0 && Number.isInteger(record.imageHeight) && record.imageHeight > 0, `visual reference corpus record ${record.id} image dimensions are invalid`);
    assertSlug(record.imageFamily, `visual reference corpus record ${record.id} imageFamily`);
    assertSlug(record.promptFamily, `visual reference corpus record ${record.id} promptFamily`);
    assertSlug(record.sourceFamily, `visual reference corpus record ${record.id} sourceFamily`);
    assert(record.sourceUrl === '' || isSanitizedHttpUrl(record.sourceUrl), `visual reference corpus record ${record.id} sourceUrl is not sanitized`);
  }
  validateCorpusSummary(document);
  return document;
}

export function visualDigest(value) {
  return crypto.createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function stableStringify(value, space = 0) {
  return JSON.stringify(sortValue(value), null, space);
}

function validateDimension(items, dimension) {
  assert(Array.isArray(items) && items.length > 0, `visual taxonomy ${dimension} must be non-empty`);
  const ids = new Set();
  const aliases = new Map();
  for (const item of items) {
    assertObject(item, `visual taxonomy ${dimension} item`);
    assertSlug(item.id, `visual taxonomy ${dimension} id`);
    assert(!ids.has(item.id), `duplicate visual taxonomy ${dimension} id ${item.id}`);
    ids.add(item.id);
    validateLabels(item.labels, `visual taxonomy ${dimension}.${item.id}`);
    validateTextArray(item.aliases, `visual taxonomy ${dimension}.${item.id}.aliases`, 1, 64);
    const candidates = [item.id, item.labels.en, item.labels.zh, ...item.aliases];
    for (const candidate of candidates) {
      const normalized = normalize(candidate);
      const owner = aliases.get(normalized);
      assert(!owner || owner === item.id, `ambiguous ${dimension} alias ${candidate}: ${owner} vs ${item.id}`);
      aliases.set(normalized, item.id);
    }
  }
}

function validateExternalMappings(document) {
  assertObject(document.externalMappings, 'visual taxonomy externalMappings');
  const known = dimensionIdSets(document);
  for (const [sourceId, mapping] of Object.entries(document.externalMappings)) {
    assert(document.sourceBasis.some((source) => source.id === sourceId), `external mapping source ${sourceId} is undeclared`);
    assertObject(mapping, `external mapping ${sourceId}`);
    assertObject(mapping.categories, `external mapping ${sourceId}.categories`);
    for (const id of Object.values(mapping.categories)) assert(known.outputCategories.has(id), `external mapping ${sourceId} has unknown category ${id}`);
    assertObject(mapping.styleLabels, `external mapping ${sourceId}.styleLabels`);
    for (const [label, target] of Object.entries(mapping.styleLabels)) {
      assertObject(target, `external style mapping ${label}`);
      assert(['outputCategories', 'visualStyles'].includes(target.dimension), `external style mapping ${label} dimension is invalid`);
      assert(known[target.dimension].has(target.id), `external style mapping ${label} id ${target.id} is unknown`);
    }
    assertObject(mapping.scenes, `external mapping ${sourceId}.scenes`);
    for (const id of Object.values(mapping.scenes)) assert(known.sceneContexts.has(id), `external mapping ${sourceId} has unknown scene ${id}`);
  }
}

function validateTargetContract(contract, target) {
  assertObject(contract, `visual target contract ${target}`);
  validateTextArray(contract.requiredInputs, `visual target contract ${target}.requiredInputs`, 1, 32, { slugs: true });
  validateTextArray(contract.optionalInputs, `visual target contract ${target}.optionalInputs`, 0, 64, { slugs: true });
  const required = new Set(contract.requiredInputs);
  assert(contract.optionalInputs.every((item) => !required.has(item)), `visual target contract ${target} has duplicate required/optional inputs`);
  cleanText(contract.opening, `visual target contract ${target}.opening`);
  validateTextArray(contract.qualityContract, `visual target contract ${target}.qualityContract`, 1, 12);
}

function validateInputs(required, optional, recipeId) {
  validateTextArray(required, `visual recipe ${recipeId} requiredInputs`, 1, 32, { slugs: true });
  validateTextArray(optional, `visual recipe ${recipeId} optionalInputs`, 0, 64, { slugs: true });
  const requiredSet = new Set(required);
  assert(optional.every((item) => !requiredSet.has(item)), `visual recipe ${recipeId} has duplicate required/optional inputs`);
}

function validateCorpusSummary(document) {
  const records = document.records;
  const uniqueImageDigests = new Set(records.map((record) => record.imageDigest)).size;
  const uniquePromptDigests = new Set(records.map((record) => record.promptDigest)).size;
  const uniqueSourceFamilies = new Set(records.map((record) => record.sourceFamily)).size;
  assert(document.summary.uniqueImageDigests === uniqueImageDigests, 'visual reference corpus uniqueImageDigests is stale');
  assert(document.summary.uniquePromptDigests === uniquePromptDigests, 'visual reference corpus uniquePromptDigests is stale');
  assert(document.summary.uniqueSourceFamilies === uniqueSourceFamilies, 'visual reference corpus uniqueSourceFamilies is stale');
  const counts = countBy(records.map((record) => record.outputCategory));
  assert(stableStringify(document.summary.categoryCounts) === stableStringify(counts), 'visual reference corpus categoryCounts is stale');
}

function dimensionIdSets(taxonomy) {
  return Object.fromEntries(VISUAL_DIMENSIONS.map((dimension) => [dimension, new Set(taxonomy.dimensions[dimension].map((item) => item.id))]));
}

function validateKnownIds(items, known, label, { allowEmpty = false } = {}) {
  assert(Array.isArray(items) && (allowEmpty || items.length > 0), `${label} must be ${allowEmpty ? 'an array' : 'a non-empty array'}`);
  assert(new Set(items).size === items.length, `${label} contains duplicates`);
  for (const item of items) assert(known.has(item), `${label} contains unknown id ${item}`);
}

function validateTargets(items, label) {
  assert(Array.isArray(items) && items.length > 0, `${label} must be non-empty`);
  assert(new Set(items).size === items.length, `${label} contains duplicates`);
  for (const target of items) assert(TARGET_SET.has(target), `${label} contains unsupported target ${target}`);
}

function validateLabels(labels, label) {
  assertObject(labels, `${label} labels`);
  cleanText(labels.en, `${label} labels.en`);
  cleanText(labels.zh, `${label} labels.zh`);
}

export function validateTextArray(items, label, minimum, maximum, { slugs = false } = {}) {
  assert(Array.isArray(items) && items.length >= minimum && items.length <= maximum, `${label} requires ${minimum}-${maximum} items`);
  const seen = new Set();
  for (const item of items) {
    if (slugs) assertSnake(item, label);
    else cleanText(item, label);
    const normalized = normalize(item);
    assert(!seen.has(normalized), `${label} contains duplicate ${item}`);
    seen.add(normalized);
  }
}

function findForbiddenKey(value, parts = []) {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findForbiddenKey(value[index], [...parts, String(index)]);
      if (found) return found;
    }
    return '';
  }
  if (!value || typeof value !== 'object') return '';
  for (const [key, child] of Object.entries(value)) {
    if (CORPUS_FORBIDDEN_KEYS.has(key)) return [...parts, key].join('.');
    const found = findForbiddenKey(child, [...parts, key]);
    if (found) return found;
  }
  return '';
}

export function normalize(value) {
  return String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

function countBy(values) {
  const counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

export function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortValue(value[key])]));
}

function assertHttpUrl(value, label) {
  assert(isSanitizedHttpUrl(value), `${label} must be a canonical HTTP(S) URL without credentials, query, or fragment`);
}

function isSanitizedHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export function assertDigest(value, label) {
  assert(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), `${label} must be a lowercase SHA-256 digest`);
}

function assertDigestOrRevision(value, label) {
  assert(typeof value === 'string' && /^[a-zA-Z0-9._:+/-]{7,160}$/.test(value), `${label} is invalid`);
}

export function assertSlug(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), `${label} must be kebab-case`);
}

function assertSnake(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(value), `${label} values must be snake_case`);
}

export function cleanText(value, label) {
  assert(typeof value === 'string' && value.trim().length > 0 && value.length <= 4000 && !/[\0\r]/.test(value), `${label} must be non-empty text no longer than 4000 characters`);
  return value.trim();
}

export function assertObject(value, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

export function assert(condition, message) {
  if (!condition) throw new Error(message);
}
