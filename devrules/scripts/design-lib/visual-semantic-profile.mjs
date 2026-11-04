import crypto from 'node:crypto';

import { VISUAL_DIMENSIONS, VISUAL_TARGETS, validateVisualRecipeCatalog, validateVisualTaxonomy } from './visual-knowledge.mjs';

export const VISUAL_SEMANTIC_PROFILE = 'devrules-visual-semantic-profile@1';
export const VISUAL_SEMANTIC_FORMAT = 'devrules-visual-semantic-profile';

const TARGET_SET = new Set(VISUAL_TARGETS);
const FIT_STATUSES = new Set(['primary', 'supported', 'conditional', 'unsupported']);
const DRAFT_FIT_STATUSES = new Set(['pending', ...FIT_STATUSES]);

export function createDraftVisualSemanticProfile({ style, publicManifest }) {
  assertStyle(style, 'semantic profile');
  assertObject(publicManifest, 'semantic profile public manifest');
  const sourceManifestDigest = digestText(publicManifest);
  const document = {
    schemaVersion: 1,
    format: VISUAL_SEMANTIC_FORMAT,
    profile: VISUAL_SEMANTIC_PROFILE,
    status: 'draft',
    style: { id: style.id, name: style.name, description: style.description },
    sourceManifestDigest,
    analysisDigest: '',
    artifactClass: { id: '', confidence: 0, rationale: '', evidence: [] },
    classifications: Object.fromEntries(VISUAL_DIMENSIONS.map((dimension) => [dimension, []])),
    wholeImage: {
      sourceReading: '',
      focalHierarchy: '',
      compositionLogic: '',
      narrativeIntent: '',
      styleExpression: '',
    },
    portableStyle: {
      name: style.name,
      summary: '',
      signatureMechanisms: [],
      exclusions: [],
    },
    targetFit: Object.fromEntries(VISUAL_TARGETS.map((target) => [target, {
      status: 'pending',
      rationale: '',
      portableMechanisms: [],
      constraints: [],
    }])),
    recipes: Object.fromEntries(VISUAL_TARGETS.map((target) => [target, []])),
    ambiguities: [],
    counterEvidence: [],
    rightsReview: {
      contentIdentitySeparated: false,
      artistBrandRemoved: false,
      trademarkProductCopyRemoved: false,
      privacyReviewed: false,
      reviewer: '',
      notes: '',
    },
  };
  validateVisualSemanticProfile(document, { allowDraft: true });
  return document;
}

export function validateVisualSemanticProfile(document, {
  allowDraft = false,
  taxonomy = null,
  recipes = null,
  expectedStyle = null,
  expectedManifestDigest = null,
  expectedAnalysisDigest = null,
  imageIds = null,
} = {}) {
  assertObject(document, 'visual semantic profile');
  if (document.schemaVersion !== 1 || document.format !== VISUAL_SEMANTIC_FORMAT || document.profile !== VISUAL_SEMANTIC_PROFILE) {
    throw new Error(`visual semantic profile requires schemaVersion 1, format ${VISUAL_SEMANTIC_FORMAT}, and profile ${VISUAL_SEMANTIC_PROFILE}`);
  }
  if (!['draft', 'reviewed'].includes(document.status)) throw new Error('visual semantic profile status must be draft or reviewed');
  const draft = document.status === 'draft';
  if (draft && !allowDraft) throw new Error('visual semantic profile must be reviewed before synthesis');
  assertStyle(document.style, 'visual semantic profile');
  if (expectedStyle && document.style.id !== expectedStyle.id) throw new Error('visual semantic profile style does not match the image analysis');
  const manifestDigest = validateDigest(document.sourceManifestDigest, 'visual semantic profile sourceManifestDigest');
  if (expectedManifestDigest && manifestDigest !== normalizeDigest(expectedManifestDigest)) throw new Error('visual semantic profile does not match the public image source manifest');
  if (draft && document.analysisDigest === '') {
    // The draft is created before the observation is complete.
  } else {
    const analysisDigest = validateDigest(document.analysisDigest, 'visual semantic profile analysisDigest');
    if (expectedAnalysisDigest && analysisDigest !== normalizeDigest(expectedAnalysisDigest)) throw new Error('visual semantic profile does not match the reviewed image analysis');
  }

  const knownImageIds = imageIds ? new Set(imageIds) : null;
  validateArtifactClass(document.artifactClass, { draft, knownImageIds, taxonomy });
  assertObject(document.classifications, 'visual semantic profile classifications');
  const knownDimensions = taxonomy ? dimensionSets(taxonomy) : null;
  for (const dimension of VISUAL_DIMENSIONS) {
    const minimum = draft ? 0 : requiredClassificationCount(dimension, document);
    validateClassificationItems(document.classifications[dimension], dimension, { minimum, known: knownDimensions?.[dimension], knownImageIds });
  }
  for (const dimension of Object.keys(document.classifications)) {
    if (!VISUAL_DIMENSIONS.includes(dimension)) throw new Error(`visual semantic profile has unsupported classification dimension ${dimension}`);
  }
  if (!draft) {
    const artifactIds = new Set(document.classifications.artifactClasses.map((entry) => entry.id));
    if (!artifactIds.has(document.artifactClass.id)) throw new Error('visual semantic profile artifactClass must also appear in classifications.artifactClasses');
  }

  validateWholeImage(document.wholeImage, { draft });
  validatePortableStyle(document.portableStyle, { draft });
  validateTargetFit(document.targetFit, { draft });
  validateRecipeSelections(document.recipes, { draft, recipes });
  validateAmbiguities(document.ambiguities, { knownImageIds });
  validateCounterEvidence(document.counterEvidence, { knownImageIds });
  validateRightsReview(document.rightsReview, { draft });
  if (taxonomy) validateVisualTaxonomy(taxonomy);
  if (recipes) {
    if (!taxonomy) throw new Error('visual semantic profile recipe validation requires taxonomy');
    validateVisualRecipeCatalog(recipes, taxonomy);
  }
  return document;
}

export function semanticProfileForStyleDna(document) {
  validateVisualSemanticProfile(document);
  return {
    profile: document.profile,
    analysisDigest: normalizeDigest(document.analysisDigest),
    artifactClass: { ...document.artifactClass },
    classifications: Object.fromEntries(VISUAL_DIMENSIONS.map((dimension) => [dimension, document.classifications[dimension].map((entry) => ({
      id: entry.id,
      confidence: entry.confidence,
      rationale: entry.rationale,
    }))])),
    wholeImage: { ...document.wholeImage },
    portableStyle: {
      name: document.portableStyle.name,
      summary: document.portableStyle.summary,
      signatureMechanisms: [...document.portableStyle.signatureMechanisms],
      exclusions: [...document.portableStyle.exclusions],
    },
    targetFit: Object.fromEntries(VISUAL_TARGETS.map((target) => [target, {
      status: document.targetFit[target].status,
      rationale: document.targetFit[target].rationale,
      portableMechanisms: [...document.targetFit[target].portableMechanisms],
      constraints: [...document.targetFit[target].constraints],
    }])),
    recipes: Object.fromEntries(VISUAL_TARGETS.map((target) => [target, [...document.recipes[target]]])),
    ambiguities: document.ambiguities.map((item) => ({ ...item, alternatives: [...item.alternatives] })),
    counterEvidence: document.counterEvidence.map((item) => ({ ...item, evidence: item.evidence.map((entry) => cloneEvidence(entry)) })),
  };
}

function validateArtifactClass(value, { draft, knownImageIds, taxonomy }) {
  assertObject(value, 'visual semantic profile artifactClass');
  if (draft && value.id === '') {
    if (value.confidence !== 0 || value.rationale !== '' || !Array.isArray(value.evidence) || value.evidence.length !== 0) throw new Error('draft artifactClass placeholder is invalid');
    return;
  }
  assertSlug(value.id, 'visual semantic profile artifactClass.id');
  if (taxonomy && !new Set(taxonomy.dimensions.artifactClasses.map((entry) => entry.id)).has(value.id)) throw new Error(`unknown artifact class ${value.id}`);
  validateConfidence(value.confidence, 'visual semantic profile artifactClass.confidence');
  cleanText(value.rationale, 'visual semantic profile artifactClass.rationale');
  validateEvidence(value.evidence, 'visual semantic profile artifactClass.evidence', { minimum: 1, knownImageIds });
}

function validateClassificationItems(items, dimension, { minimum, known, knownImageIds }) {
  if (!Array.isArray(items) || items.length < minimum || items.length > 32) throw new Error(`visual semantic profile classifications.${dimension} requires ${minimum}-32 items`);
  const ids = new Set();
  for (const item of items) {
    assertObject(item, `visual semantic profile classifications.${dimension} item`);
    assertSlug(item.id, `visual semantic profile classifications.${dimension}.id`);
    if (ids.has(item.id)) throw new Error(`duplicate visual semantic profile classification ${dimension}.${item.id}`);
    ids.add(item.id);
    if (known && !known.has(item.id)) throw new Error(`unknown visual semantic profile classification ${dimension}.${item.id}`);
    validateConfidence(item.confidence, `visual semantic profile classification ${dimension}.${item.id} confidence`);
    cleanText(item.rationale, `visual semantic profile classification ${dimension}.${item.id} rationale`);
    validateEvidence(item.evidence, `visual semantic profile classification ${dimension}.${item.id} evidence`, { minimum: 1, knownImageIds });
  }
}

function requiredClassificationCount(dimension, document) {
  if (['outputCategories', 'visualStyles', 'techniques', 'artifactClasses', 'keywordFamilies'].includes(dimension)) return 1;
  if (dimension === 'gameAssetTypes') {
    const artifact = document.artifactClass?.id ?? '';
    return artifact.startsWith('game-') ? 1 : 0;
  }
  return 0;
}

function validateWholeImage(value, { draft }) {
  assertObject(value, 'visual semantic profile wholeImage');
  for (const key of ['sourceReading', 'focalHierarchy', 'compositionLogic', 'narrativeIntent', 'styleExpression']) {
    if (draft && value[key] === '') continue;
    cleanText(value[key], `visual semantic profile wholeImage.${key}`);
  }
}

function validatePortableStyle(value, { draft }) {
  assertObject(value, 'visual semantic profile portableStyle');
  cleanText(value.name, 'visual semantic profile portableStyle.name');
  if (!(draft && value.summary === '')) cleanText(value.summary, 'visual semantic profile portableStyle.summary');
  validateTextArray(value.signatureMechanisms, 'visual semantic profile portableStyle.signatureMechanisms', draft ? 0 : 3, 24);
  validateTextArray(value.exclusions, 'visual semantic profile portableStyle.exclusions', draft ? 0 : 1, 24);
}

function validateTargetFit(value, { draft }) {
  assertObject(value, 'visual semantic profile targetFit');
  for (const target of VISUAL_TARGETS) {
    const fit = value[target];
    assertObject(fit, `visual semantic profile targetFit.${target}`);
    if (!(draft ? DRAFT_FIT_STATUSES : FIT_STATUSES).has(fit.status)) throw new Error(`visual semantic profile targetFit.${target}.status is invalid`);
    if (!draft && fit.status === 'unsupported') throw new Error(`reviewed visual semantic profile must define a transferable ${target} adaptation`);
    if (!(draft && fit.rationale === '')) cleanText(fit.rationale, `visual semantic profile targetFit.${target}.rationale`);
    validateTextArray(fit.portableMechanisms, `visual semantic profile targetFit.${target}.portableMechanisms`, draft ? 0 : 1, 24);
    validateTextArray(fit.constraints, `visual semantic profile targetFit.${target}.constraints`, draft ? 0 : 1, 24);
  }
  for (const target of Object.keys(value)) if (!TARGET_SET.has(target)) throw new Error(`visual semantic profile has unsupported targetFit ${target}`);
}

function validateRecipeSelections(value, { draft, recipes }) {
  assertObject(value, 'visual semantic profile recipes');
  const byId = recipes ? new Map(recipes.recipes.map((recipe) => [recipe.id, recipe])) : null;
  for (const target of VISUAL_TARGETS) {
    const ids = value[target];
    if (!Array.isArray(ids) || ids.length < (draft ? 0 : 1) || ids.length > 8 || new Set(ids).size !== ids.length) throw new Error(`visual semantic profile recipes.${target} requires ${draft ? 0 : 1}-8 unique ids`);
    for (const id of ids) {
      assertSlug(id, `visual semantic profile recipes.${target} id`);
      if (byId && (!byId.has(id) || !byId.get(id).targets.includes(target))) throw new Error(`visual semantic profile recipe ${id} does not support ${target}`);
    }
  }
  for (const target of Object.keys(value)) if (!TARGET_SET.has(target)) throw new Error(`visual semantic profile has unsupported recipe target ${target}`);
}

function validateAmbiguities(items) {
  if (!Array.isArray(items) || items.length > 32) throw new Error('visual semantic profile ambiguities must be an array of at most 32 items');
  for (const item of items) {
    assertObject(item, 'visual semantic profile ambiguity');
    cleanText(item.question, 'visual semantic profile ambiguity.question');
    validateTextArray(item.alternatives, 'visual semantic profile ambiguity.alternatives', 2, 8);
    cleanText(item.resolution, 'visual semantic profile ambiguity.resolution');
    cleanText(item.impact, 'visual semantic profile ambiguity.impact');
  }
}

function validateCounterEvidence(items, { knownImageIds }) {
  if (!Array.isArray(items) || items.length > 64) throw new Error('visual semantic profile counterEvidence must be an array of at most 64 items');
  for (const item of items) {
    assertObject(item, 'visual semantic profile counterEvidence item');
    cleanText(item.claim, 'visual semantic profile counterEvidence.claim');
    cleanText(item.effect, 'visual semantic profile counterEvidence.effect');
    validateEvidence(item.evidence, 'visual semantic profile counterEvidence.evidence', { minimum: 1, knownImageIds });
  }
}

function validateRightsReview(value, { draft }) {
  assertObject(value, 'visual semantic profile rightsReview');
  for (const key of ['contentIdentitySeparated', 'artistBrandRemoved', 'trademarkProductCopyRemoved', 'privacyReviewed']) {
    if (typeof value[key] !== 'boolean') throw new Error(`visual semantic profile rightsReview.${key} must be boolean`);
    if (!draft && value[key] !== true) throw new Error(`visual semantic profile rightsReview.${key} must pass before synthesis`);
  }
  if (!(draft && value.reviewer === '')) cleanText(value.reviewer, 'visual semantic profile rightsReview.reviewer');
  if (!(draft && value.notes === '')) cleanText(value.notes, 'visual semantic profile rightsReview.notes');
}

function validateEvidence(items, label, { minimum, knownImageIds }) {
  if (!Array.isArray(items) || items.length < minimum || items.length > 32) throw new Error(`${label} requires ${minimum}-32 items`);
  for (const item of items) {
    assertObject(item, `${label} item`);
    if (!Array.isArray(item.imageIds) || item.imageIds.length === 0 || item.imageIds.length > 128 || new Set(item.imageIds).size !== item.imageIds.length) throw new Error(`${label}.imageIds must contain 1-128 unique ids`);
    for (const id of item.imageIds) {
      assertSlug(id, `${label}.imageIds id`);
      if (knownImageIds && !knownImageIds.has(id)) throw new Error(`${label} references unknown image ${id}`);
    }
    if (!validRegion(item.region)) throw new Error(`${label}.region is invalid`);
    cleanText(item.detail, `${label}.detail`);
  }
}

function dimensionSets(taxonomy) {
  return Object.fromEntries(VISUAL_DIMENSIONS.map((dimension) => [dimension, new Set(taxonomy.dimensions[dimension].map((entry) => entry.id))]));
}

function cloneEvidence(value) {
  return { ...value, imageIds: [...value.imageIds], region: typeof value.region === 'object' ? { ...value.region } : value.region };
}

function validateTextArray(items, label, minimum, maximum) {
  if (!Array.isArray(items) || items.length < minimum || items.length > maximum) throw new Error(`${label} requires ${minimum}-${maximum} items`);
  for (const item of items) cleanText(item, `${label} item`);
}

function validateConfidence(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error(`${label} must be between 0 and 1`);
}

function validRegion(region) {
  if (typeof region === 'string') return ['full', 'foreground', 'midground', 'background'].includes(region);
  if (!region || typeof region !== 'object' || Array.isArray(region)) return false;
  return ['x', 'y', 'width', 'height'].every((key) => typeof region[key] === 'number' && region[key] >= 0 && region[key] <= 1)
    && region.width > 0 && region.height > 0 && region.x + region.width <= 1.000001 && region.y + region.height <= 1.000001;
}

function digestText(value) {
  const sorted = sortValue(value);
  return sha256(JSON.stringify(sorted));
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function normalizeDigest(value) {
  return String(value ?? '').replace(/^sha256:/, '').toLocaleLowerCase('en-US');
}

function validateDigest(value, label) {
  const digest = normalizeDigest(value);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error(`${label} must be a SHA-256 digest`);
  return digest;
}

function assertStyle(value, label) {
  assertObject(value, `${label} style`);
  assertSlug(value.id, `${label} style.id`);
  cleanText(value.name, `${label} style.name`);
  cleanText(value.description, `${label} style.description`);
}

function assertSlug(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) throw new Error(`${label} must be kebab-case`);
}

function cleanText(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4000 || /[\0\r]/.test(value)) throw new Error(`${label} must be non-empty text no longer than 4000 characters`);
  return value.trim();
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortValue(value[key])]));
}
