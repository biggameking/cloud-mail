import crypto from 'node:crypto';
import { VISUAL_SEMANTIC_PROFILE } from './visual-semantic-profile.mjs';

export const STYLE_DNA_PROFILE = 'devrules-style-dna@1';
export const STYLE_DNA_PROFILE_V2 = 'devrules-style-dna@2';
export const STYLE_OBSERVATION_FORMAT = 'devrules-image-style-observation';
export const STYLE_OBSERVATION_PROFILE_V2 = 'devrules-image-style-observation@2';
export const STYLE_DNA_FORMAT = 'devrules-style-dna';
export const LEGACY_STYLE_AXES = Object.freeze([
  'medium',
  'composition',
  'color',
  'lineShape',
  'lighting',
  'depth',
  'textureMaterial',
  'typography',
  'imagery',
  'motion',
  'uiLayout',
  'uiComponents',
]);
export const STYLE_AXES = Object.freeze([
  ...LEGACY_STYLE_AXES,
  'camera',
  'silhouette',
  'worldbuilding',
  'gameplayReadability',
  'assetProduction',
  'rendering',
]);
export const STYLE_TARGETS = Object.freeze(['image', 'ui', 'game-art']);

const AXIS_SET = new Set(STYLE_AXES);
const LEGACY_AXIS_SET = new Set(LEGACY_STYLE_AXES);
const PORTABILITY = new Set(['core', 'conditional', 'content', 'identity', 'unknown']);
const TARGETS = new Set(STYLE_TARGETS);
const LEGACY_TARGETS = new Set(['image', 'ui']);
export const DEFAULT_POLICY = Object.freeze({ minimumSupportRatio: 0.6, minimumSupportCount: 1, minimumMeanConfidence: 0.65 });

export function validateStyleObservation(document, { allowDraft = false } = {}) {
  assertObject(document, 'style observation');
  if (![1, 2].includes(document.schemaVersion) || document.format !== STYLE_OBSERVATION_FORMAT) throw new Error(`style observation requires schemaVersion 1 or 2 and format ${STYLE_OBSERVATION_FORMAT}`);
  if (document.schemaVersion === 2 && document.profile !== STYLE_OBSERVATION_PROFILE_V2) throw new Error(`style observation v2 requires profile ${STYLE_OBSERVATION_PROFILE_V2}`);
  if (document.schemaVersion === 1 && document.profile !== undefined) throw new Error('style observation v1 must not declare a v2 profile');
  if (!['draft', 'reviewed'].includes(document.status)) throw new Error('style observation status must be draft or reviewed');
  if (document.status === 'draft' && !allowDraft) throw new Error('style observation must be reviewed before synthesis');
  assertStyleIdentity(document.style, 'style observation');
  normalizeDigest(document.sourceManifestDigest);
  validatePolicy(document.consensusPolicy ?? {});
  validateBoundaryTerms(document.boundaryTerms ?? {});
  normalizeNegativeConstraints(document.negativeConstraints ?? [], document.schemaVersion);
  if (!Array.isArray(document.images) || document.images.length === 0 || document.images.length > 128) {
    throw new Error('style observation requires 1-128 images');
  }
  const imageIds = new Set();
  for (const image of document.images) {
    assertObject(image, 'style observation image');
    assertSlug(image.id, 'image id');
    if (imageIds.has(image.id)) throw new Error(`duplicate image id: ${image.id}`);
    imageIds.add(image.id);
    if (image.evidenceFamily !== undefined) assertSlug(image.evidenceFamily, `image ${image.id} evidenceFamily`);
    const minimumClaims = document.status === 'draft' && allowDraft ? 0 : 1;
    if (!Array.isArray(image.claims) || image.claims.length < minimumClaims || image.claims.length > 256) {
      throw new Error(`image ${image.id} requires ${minimumClaims}-256 claims`);
    }
    const claimKeys = new Set();
    for (const claim of image.claims) {
      validateClaim(claim, image.id, document.schemaVersion);
      const identity = `${claim.axis}:${claim.key}`;
      if (claimKeys.has(identity)) throw new Error(`image ${image.id} has duplicate claim ${identity}`);
      claimKeys.add(identity);
    }
  }
  return document;
}

export function validateStyleDna(document) {
  assertObject(document, 'Style DNA');
  if (![1, 2].includes(document.schemaVersion) || document.format !== STYLE_DNA_FORMAT) throw new Error(`Style DNA requires schemaVersion 1 or 2 and format ${STYLE_DNA_FORMAT}`);
  const expectedProfile = document.schemaVersion === 1 ? STYLE_DNA_PROFILE : STYLE_DNA_PROFILE_V2;
  if (document.profile !== expectedProfile) throw new Error(`Style DNA schemaVersion ${document.schemaVersion} requires profile ${expectedProfile}`);
  const axes = styleAxesForVersion(document.schemaVersion);
  const targets = styleTargetsForVersion(document.schemaVersion);
  assertStyleIdentity(document, 'Style DNA');
  if (!['single-reference', 'multi-image-consensus'].includes(document.evidenceClass)) throw new Error('Style DNA evidenceClass is invalid');
  if (document.independenceClass !== undefined && !['single-family', 'multi-family'].includes(document.independenceClass)) throw new Error('Style DNA independenceClass is invalid');
  assertObject(document.source, 'Style DNA source');
  normalizeDigest(document.source.manifestDigest);
  if (document.schemaVersion === 2) normalizeDigest(document.source.analysisDigest);
  else if (document.source.analysisDigest !== undefined) throw new Error('Style DNA v1 must not contain source.analysisDigest');
  if (!Number.isInteger(document.source.imageCount) || document.source.imageCount < 1 || document.source.imageCount > 128) throw new Error('Style DNA source.imageCount is invalid');
  if (!Array.isArray(document.source.imageIds) || document.source.imageIds.length !== document.source.imageCount) throw new Error('Style DNA source.imageIds must match imageCount');
  const imageIds = new Set();
  for (const imageId of document.source.imageIds) {
    assertSlug(imageId, 'Style DNA source image id');
    if (imageIds.has(imageId)) throw new Error(`Style DNA source has duplicate image id ${imageId}`);
    imageIds.add(imageId);
  }
  if ((document.source.imageCount === 1) !== (document.evidenceClass === 'single-reference')) throw new Error('Style DNA evidenceClass does not match imageCount');
  const evidenceFamilies = validateDnaEvidenceFamilies(document.source);
  if (document.independenceClass !== undefined && (evidenceFamilies.length === 1) !== (document.independenceClass === 'single-family')) throw new Error('Style DNA independenceClass does not match evidence families');
  validatePolicy(document.consensusPolicy ?? {}, { synthesized: true });
  const effectiveCount = Math.max(document.consensusPolicy.minimumSupportCount, Math.ceil(evidenceFamilies.length * document.consensusPolicy.minimumSupportRatio));
  if (document.consensusPolicy.effectiveMinimumSupportCount !== effectiveCount) throw new Error('Style DNA effectiveMinimumSupportCount is stale');
  validateAxisMap(document.axes, 'Style DNA axes', 'core', document.source, document.consensusPolicy, evidenceFamilies.length, { axes, targets });
  validateAxisMap(document.conditionalAxes, 'Style DNA conditionalAxes', 'conditional', document.source, document.consensusPolicy, evidenceFamilies.length, { axes, targets });
  normalizeNegativeConstraints(document.negativeConstraints ?? [], document.schemaVersion);
  assertObject(document.exclusions, 'Style DNA exclusions');
  if (!Array.isArray(document.exclusions.nonPortable) || !Array.isArray(document.exclusions.insufficientConsensus)) throw new Error('Style DNA exclusions are invalid');
  if (document.schemaVersion === 2) validateDnaSemantic(document.semantic, document.source);
  else if (document.semantic !== undefined) throw new Error('Style DNA v1 must not contain semantic profile data');
  return document;
}

export function canonicalDigest(value) {
  return crypto.createHash('sha256').update(stableStringify(value)).digest('hex');
}

export function stableStringify(value, space = 0) {
  const normalized = sortValue(value);
  return JSON.stringify(normalized, null, space);
}

function validateClaim(claim, imageId, version) {
  assertObject(claim, `claim in ${imageId}`);
  const axes = version === 1 ? LEGACY_AXIS_SET : AXIS_SET;
  const targets = version === 1 ? LEGACY_TARGETS : TARGETS;
  if (!axes.has(claim.axis)) throw new Error(`claim ${claim.key ?? '<missing>'} has unsupported axis ${claim.axis}`);
  assertSlug(claim.key, 'claim key');
  cleanText(claim.description, `claim ${claim.key} description`);
  cleanText(claim.mechanism, `claim ${claim.key} mechanism`);
  if (!PORTABILITY.has(claim.portability)) throw new Error(`claim ${claim.key} portability is invalid`);
  if (typeof claim.confidence !== 'number' || !Number.isFinite(claim.confidence) || claim.confidence < 0 || claim.confidence > 1) throw new Error(`claim ${claim.key} confidence must be between 0 and 1`);
  if (!Array.isArray(claim.targets) || claim.targets.length === 0 || new Set(claim.targets).size !== claim.targets.length || claim.targets.some((target) => !targets.has(target))) throw new Error(`claim ${claim.key} targets are invalid for observation v${version}`);
  if (!Array.isArray(claim.evidence) || claim.evidence.length === 0 || claim.evidence.length > 16) throw new Error(`claim ${claim.key} requires 1-16 evidence references`);
  for (const evidence of claim.evidence) {
    assertObject(evidence, `evidence for ${claim.key}`);
    if (!validRegion(evidence.region)) throw new Error(`claim ${claim.key} evidence region is invalid`);
    cleanText(evidence.detail, `claim ${claim.key} evidence detail`);
  }
}

function validateAxisMap(axisMap, label, expectedStatus, source, policy, supportTotal, { axes, targets }) {
  assertObject(axisMap, label);
  const axisSet = new Set(axes);
  const targetSet = new Set(targets);
  const families = source.evidenceFamilies ?? source.imageIds.map((id) => ({ id, imageIds: [id] }));
  const familyByImage = new Map(families.flatMap((family) => family.imageIds.map((id) => [id, family.id])));
  for (const axis of axes) {
    if (!Array.isArray(axisMap[axis])) throw new Error(`${label}.${axis} must be an array`);
    const keys = new Set();
    for (const entry of axisMap[axis]) {
      assertObject(entry, `${label}.${axis} entry`);
      assertSlug(entry.key, `${label}.${axis} key`);
      if (keys.has(entry.key)) throw new Error(`${label}.${axis} has duplicate key ${entry.key}`);
      keys.add(entry.key);
      if (entry.status !== expectedStatus) throw new Error(`${label}.${axis}.${entry.key} status must be ${expectedStatus}`);
      cleanText(entry.observation, `${entry.key} observation`);
      cleanText(entry.portableMechanism, `${entry.key} portableMechanism`);
      if (!Array.isArray(entry.targets) || entry.targets.length === 0 || new Set(entry.targets).size !== entry.targets.length || entry.targets.some((target) => !targetSet.has(target))) throw new Error(`${entry.key} targets are invalid`);
      if (!entry.confidence || !Number.isFinite(entry.confidence.mean) || !Number.isFinite(entry.confidence.minimum)
        || entry.confidence.mean < 0 || entry.confidence.mean > 1 || entry.confidence.minimum < 0
        || entry.confidence.minimum > entry.confidence.mean) throw new Error(`${entry.key} confidence is invalid`);
      if (!entry.support || !Number.isInteger(entry.support.count) || !Number.isInteger(entry.support.total) || entry.support.count < 1 || entry.support.count > entry.support.total) throw new Error(`${entry.key} support is invalid`);
      if (entry.support.unit !== undefined && entry.support.unit !== 'evidence-family') throw new Error(`${entry.key} support unit is invalid`);
      if (entry.support.total !== supportTotal || entry.support.count < policy.effectiveMinimumSupportCount || entry.confidence.mean < policy.minimumMeanConfidence || entry.support.ratio !== round(entry.support.count / entry.support.total)) throw new Error(`${entry.key} support or confidence does not satisfy Style DNA policy`);
      if (!Array.isArray(entry.evidenceRefs) || entry.evidenceRefs.length === 0) throw new Error(`${entry.key} evidenceRefs are required`);
      const supportedFamilies = new Set();
      for (const evidence of entry.evidenceRefs) {
        assertObject(evidence, `${entry.key} evidence reference`);
        const family = familyByImage.get(evidence.imageId);
        if (!family) throw new Error(`${entry.key} evidenceRefs contain an unknown image id`);
        if (evidence.evidenceFamily !== undefined && evidence.evidenceFamily !== family) throw new Error(`${entry.key} evidence family does not match its image`);
        supportedFamilies.add(family);
      }
      if (supportedFamilies.size !== entry.support.count) throw new Error(`${entry.key} support count does not match independent evidence families`);
    }
  }
  for (const key of Object.keys(axisMap)) if (!axisSet.has(key)) throw new Error(`${label} has unsupported axis ${key}`);
}

function validateDnaEvidenceFamilies(source) {
  if (source.evidenceFamilyCount === undefined && source.evidenceFamilies === undefined) {
    return source.imageIds.map((id) => ({ id, imageIds: [id] }));
  }
  if (!Number.isInteger(source.evidenceFamilyCount) || source.evidenceFamilyCount < 1 || source.evidenceFamilyCount > source.imageCount) throw new Error('Style DNA source.evidenceFamilyCount is invalid');
  if (!Array.isArray(source.evidenceFamilies) || source.evidenceFamilies.length !== source.evidenceFamilyCount) throw new Error('Style DNA source.evidenceFamilies must match evidenceFamilyCount');
  const familyIds = new Set();
  const assignedImages = new Set();
  for (const family of source.evidenceFamilies) {
    assertObject(family, 'Style DNA evidence family');
    assertSlug(family.id, 'Style DNA evidence family id');
    if (familyIds.has(family.id)) throw new Error(`Style DNA source has duplicate evidence family ${family.id}`);
    familyIds.add(family.id);
    if (!Array.isArray(family.imageIds) || family.imageIds.length < 1) throw new Error(`Style DNA evidence family ${family.id} requires imageIds`);
    for (const imageId of family.imageIds) {
      if (!source.imageIds.includes(imageId)) throw new Error(`Style DNA evidence family ${family.id} contains unknown image ${imageId}`);
      if (assignedImages.has(imageId)) throw new Error(`Style DNA image ${imageId} belongs to multiple evidence families`);
      assignedImages.add(imageId);
    }
  }
  if (assignedImages.size !== source.imageCount) throw new Error('Style DNA evidence families must assign every image exactly once');
  return source.evidenceFamilies;
}

function validatePolicy(policy, { synthesized = false } = {}) {
  assertObject(policy, 'consensusPolicy');
  const ratio = policy.minimumSupportRatio ?? DEFAULT_POLICY.minimumSupportRatio;
  const count = policy.minimumSupportCount ?? DEFAULT_POLICY.minimumSupportCount;
  const confidence = policy.minimumMeanConfidence ?? DEFAULT_POLICY.minimumMeanConfidence;
  if (!Number.isFinite(ratio) || ratio <= 0.5 || ratio > 1) throw new Error('consensusPolicy.minimumSupportRatio must be greater than 0.5 and at most 1');
  if (!Number.isInteger(count) || count < 1 || count > 128) throw new Error('consensusPolicy.minimumSupportCount must be 1-128');
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) throw new Error('consensusPolicy.minimumMeanConfidence must be between 0 and 1');
  if (synthesized && (!Number.isInteger(policy.effectiveMinimumSupportCount) || policy.effectiveMinimumSupportCount < count)) throw new Error('Style DNA consensusPolicy requires effectiveMinimumSupportCount');
}

export function normalizeNegativeConstraints(items, version = 1) {
  if (!Array.isArray(items) || items.length > 128) throw new Error('negativeConstraints must be an array of at most 128 items');
  const targets = version === 1 ? LEGACY_TARGETS : TARGETS;
  const keys = new Set();
  return items.map((item) => {
    assertObject(item, 'negative constraint');
    assertSlug(item.key, 'negative constraint key');
    if (keys.has(item.key)) throw new Error(`duplicate negative constraint: ${item.key}`);
    keys.add(item.key);
    const description = cleanText(item.description, `negative constraint ${item.key}`);
    if (!Array.isArray(item.targets) || item.targets.length === 0 || item.targets.some((target) => !targets.has(target))) throw new Error(`negative constraint ${item.key} targets are invalid for schemaVersion ${version}`);
    return { key: item.key, description, targets: [...new Set(item.targets)].sort(compareText) };
  }).sort((left, right) => compareText(left.key, right.key));
}

function validateBoundaryTerms(boundaryTerms) {
  assertObject(boundaryTerms, 'boundaryTerms');
  for (const key of ['content', 'identity']) {
    const terms = boundaryTerms[key] ?? [];
    if (!Array.isArray(terms) || terms.length > 256) throw new Error(`boundaryTerms.${key} must be an array of at most 256 terms`);
    for (const term of terms) cleanText(term, `boundaryTerms.${key} term`);
  }
}

function validateDnaSemantic(value, source) {
  assertObject(value, 'Style DNA semantic');
  if (value.profile !== VISUAL_SEMANTIC_PROFILE) throw new Error(`Style DNA semantic.profile must be ${VISUAL_SEMANTIC_PROFILE}`);
  normalizeDigest(value.profileDigest);
  if (normalizeDigest(value.analysisDigest) !== normalizeDigest(source.analysisDigest)) throw new Error('Style DNA semantic analysisDigest does not match source.analysisDigest');
  assertObject(value.artifactClass, 'Style DNA semantic artifactClass');
  assertSlug(value.artifactClass.id, 'Style DNA semantic artifactClass.id');
  if (typeof value.artifactClass.confidence !== 'number' || value.artifactClass.confidence < 0 || value.artifactClass.confidence > 1) throw new Error('Style DNA semantic artifactClass.confidence is invalid');
  assertObject(value.classifications, 'Style DNA semantic classifications');
  for (const dimension of ['outputCategories', 'visualStyles', 'techniques', 'sceneContexts', 'moodIntents', 'artifactClasses', 'gameAssetTypes', 'keywordFamilies']) {
    const items = value.classifications[dimension];
    if (!Array.isArray(items)) throw new Error(`Style DNA semantic classifications.${dimension} must be an array`);
    for (const item of items) {
      assertObject(item, `Style DNA semantic classifications.${dimension} item`);
      assertSlug(item.id, `Style DNA semantic classifications.${dimension}.id`);
      if (typeof item.confidence !== 'number' || item.confidence < 0 || item.confidence > 1) throw new Error(`Style DNA semantic classifications.${dimension}.${item.id} confidence is invalid`);
      cleanText(item.rationale, `Style DNA semantic classifications.${dimension}.${item.id} rationale`);
    }
  }
  assertObject(value.wholeImage, 'Style DNA semantic wholeImage');
  for (const key of ['sourceReading', 'focalHierarchy', 'compositionLogic', 'narrativeIntent', 'styleExpression']) cleanText(value.wholeImage[key], `Style DNA semantic wholeImage.${key}`);
  assertObject(value.portableStyle, 'Style DNA semantic portableStyle');
  cleanText(value.portableStyle.name, 'Style DNA semantic portableStyle.name');
  cleanText(value.portableStyle.summary, 'Style DNA semantic portableStyle.summary');
  validateTextItems(value.portableStyle.signatureMechanisms, 'Style DNA semantic portableStyle.signatureMechanisms', 3, 24);
  validateTextItems(value.portableStyle.exclusions, 'Style DNA semantic portableStyle.exclusions', 1, 24);
  assertObject(value.targetFit, 'Style DNA semantic targetFit');
  assertObject(value.recipes, 'Style DNA semantic recipes');
  for (const target of STYLE_TARGETS) {
    const fit = value.targetFit[target];
    assertObject(fit, `Style DNA semantic targetFit.${target}`);
    if (!['primary', 'supported', 'conditional'].includes(fit.status)) throw new Error(`Style DNA semantic targetFit.${target}.status is invalid`);
    cleanText(fit.rationale, `Style DNA semantic targetFit.${target}.rationale`);
    validateTextItems(fit.portableMechanisms, `Style DNA semantic targetFit.${target}.portableMechanisms`, 1, 24);
    validateTextItems(fit.constraints, `Style DNA semantic targetFit.${target}.constraints`, 1, 24);
    if (!Array.isArray(value.recipes[target]) || value.recipes[target].length === 0 || value.recipes[target].some((id) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))) throw new Error(`Style DNA semantic recipes.${target} is invalid`);
  }
  if (!Array.isArray(value.ambiguities) || !Array.isArray(value.counterEvidence)) throw new Error('Style DNA semantic ambiguity evidence is invalid');
}

function validRegion(region) {
  if (typeof region === 'string') return ['full', 'foreground', 'midground', 'background'].includes(region);
  if (!region || typeof region !== 'object' || Array.isArray(region)) return false;
  return ['x', 'y', 'width', 'height'].every((key) => typeof region[key] === 'number' && region[key] >= 0 && region[key] <= 1)
    && region.width > 0 && region.height > 0 && region.x + region.width <= 1.000001 && region.y + region.height <= 1.000001;
}

function assertStyleIdentity(style, label) {
  assertObject(style, `${label} style identity`);
  assertSlug(style.id, `${label} id`);
  cleanText(style.name, `${label} name`);
  cleanText(style.description, `${label} description`);
}

export function normalizeDigest(value) {
  const digest = String(value ?? '').replace(/^sha256:/, '').toLocaleLowerCase('en-US');
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('sourceManifestDigest must be a SHA-256 digest');
  return digest;
}

function assertSlug(value, label) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value ?? '')) throw new Error(`${label} must be kebab-case`);
}

export function cleanText(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000 || /[\0\r]/.test(value)) throw new Error(`${label} must be non-empty text no longer than 2000 characters`);
  return value.trim();
}

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
}

export function styleAxesForVersion(version) {
  return version === 1 ? LEGACY_STYLE_AXES : STYLE_AXES;
}

export function styleTargetsForVersion(version) {
  return version === 1 ? [...LEGACY_TARGETS] : STYLE_TARGETS;
}

function validateTextItems(items, label, minimum, maximum) {
  if (!Array.isArray(items) || items.length < minimum || items.length > maximum) throw new Error(`${label} requires ${minimum}-${maximum} items`);
  for (const item of items) cleanText(item, `${label} item`);
}

function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort(compareText).map((key) => [key, sortValue(value[key])]));
}

export function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function round(value) {
  return Number(value.toFixed(4));
}
