import { semanticProfileForStyleDna, validateVisualSemanticProfile } from './visual-semantic-profile.mjs';
import { normalizeNegativeConstraints } from './style-dna-contract.mjs';
import { STYLE_DNA_FORMAT, STYLE_DNA_PROFILE, STYLE_DNA_PROFILE_V2, STYLE_AXES, STYLE_TARGETS, DEFAULT_POLICY, validateStyleObservation, validateStyleDna, canonicalDigest, stableStringify, cleanText, normalizeDigest, styleTargetsForVersion, styleAxesForVersion, compareText, round } from './style-dna-contract.mjs';

export { STYLE_DNA_PROFILE, STYLE_DNA_PROFILE_V2, STYLE_OBSERVATION_FORMAT, STYLE_OBSERVATION_PROFILE_V2, STYLE_DNA_FORMAT, LEGACY_STYLE_AXES, STYLE_AXES, STYLE_TARGETS, validateStyleObservation, validateStyleDna, canonicalDigest, stableStringify } from './style-dna-contract.mjs';

export function synthesizeStyleDna(document, { semanticProfile = null, taxonomy = null, recipes = null } = {}) {
  const observation = validateStyleObservation(document);
  const version = semanticProfile ? 2 : 1;
  if (version === 2 && observation.schemaVersion !== 2) throw new Error('Style DNA v2 requires a version 2 image style observation');
  if (version === 1 && observation.schemaVersion !== 1) throw new Error('a version 2 image style observation requires a reviewed visual semantic profile');
  if (semanticProfile) {
    validateVisualSemanticProfile(semanticProfile, {
      taxonomy,
      recipes,
      expectedStyle: observation.style,
      expectedManifestDigest: observation.sourceManifestDigest,
      expectedAnalysisDigest: canonicalDigest(observation),
      imageIds: observation.images.map((image) => image.id),
    });
  }
  const targetsForVersion = styleTargetsForVersion(version);
  const images = [...observation.images].sort((left, right) => compareText(left.id, right.id));
  const evidenceFamilies = collectEvidenceFamilies(images);
  const policy = { ...DEFAULT_POLICY, ...(observation.consensusPolicy ?? {}) };
  const requiredCount = Math.max(policy.minimumSupportCount, Math.ceil(evidenceFamilies.length * policy.minimumSupportRatio));
  const groups = collectClaimGroups(images);
  const axes = emptyAxes(version);
  const conditionalAxes = emptyAxes(version);
  const insufficientConsensus = [];
  const nonPortable = [];

  for (const image of images) {
    for (const claim of image.claims) {
      if (claim.portability === 'core' || claim.portability === 'conditional') continue;
      nonPortable.push({ imageId: image.id, evidenceFamily: evidenceFamilyId(image), axis: claim.axis, key: claim.key, portability: claim.portability });
    }
  }

  for (const group of [...groups.values()].sort(compareGroups)) {
    const coreClaims = selectFamilyRepresentatives(group.claims.filter((item) => item.claim.portability === 'core'));
    const portableClaims = selectFamilyRepresentatives(group.claims.filter((item) => item.claim.portability === 'core' || item.claim.portability === 'conditional'));
    let status;
    let selected;
    if (qualifies(coreClaims, requiredCount, policy.minimumMeanConfidence)) {
      status = 'core';
      selected = coreClaims;
    } else if (qualifies(portableClaims, requiredCount, policy.minimumMeanConfidence)) {
      status = 'conditional';
      selected = portableClaims;
    } else {
      insufficientConsensus.push(consensusSummary(group.axis, group.key, portableClaims, evidenceFamilies.length));
      continue;
    }

    const targets = targetsForVersion.filter((target) => selected.filter((item) => item.claim.targets.includes(target)).length >= requiredCount);
    if (targets.length === 0) {
      insufficientConsensus.push({ ...consensusSummary(group.axis, group.key, selected, evidenceFamilies.length), reason: 'no target reached consensus' });
      continue;
    }
    const entry = makeDnaEntry(group, selected, targets, evidenceFamilies.length, status);
    assertBoundaryTerms(entry, observation.boundaryTerms);
    (status === 'core' ? axes : conditionalAxes)[group.axis].push(entry);
  }

  const dna = {
    schemaVersion: version,
    format: STYLE_DNA_FORMAT,
    profile: version === 1 ? STYLE_DNA_PROFILE : STYLE_DNA_PROFILE_V2,
    id: observation.style.id,
    name: observation.style.name,
    description: observation.style.description,
    evidenceClass: images.length === 1 ? 'single-reference' : 'multi-image-consensus',
    independenceClass: evidenceFamilies.length === 1 ? 'single-family' : 'multi-family',
    source: {
      manifestDigest: normalizeDigest(observation.sourceManifestDigest),
      imageCount: images.length,
      imageIds: images.map((image) => image.id),
      evidenceFamilyCount: evidenceFamilies.length,
      evidenceFamilies,
    },
    consensusPolicy: { ...policy, effectiveMinimumSupportCount: requiredCount },
    axes,
    conditionalAxes,
    negativeConstraints: normalizeNegativeConstraints(observation.negativeConstraints ?? [], version),
    exclusions: {
      nonPortable: nonPortable.sort(compareExclusions),
      insufficientConsensus,
    },
  };
  if (version === 2) {
    dna.source.analysisDigest = canonicalDigest(observation);
    const semantic = semanticProfileForStyleDna(semanticProfile);
    dna.semantic = { profileDigest: canonicalDigest(semanticProfile), ...semantic };
    assertSemanticBoundaryTerms(dna.semantic, observation.boundaryTerms);
  }
  validateStyleDna(dna);
  return dna;
}

function collectClaimGroups(images) {
  const groups = new Map();
  for (const image of images) {
    for (const claim of image.claims) {
      const identity = `${claim.axis}\0${claim.key}`;
      const group = groups.get(identity) ?? { axis: claim.axis, key: claim.key, claims: [] };
      group.claims.push({ imageId: image.id, evidenceFamily: evidenceFamilyId(image), claim });
      groups.set(identity, group);
    }
  }
  return groups;
}

function collectEvidenceFamilies(images) {
  const families = new Map();
  for (const image of images) {
    const id = evidenceFamilyId(image);
    const imageIds = families.get(id) ?? [];
    imageIds.push(image.id);
    families.set(id, imageIds);
  }
  return [...families.entries()]
    .map(([id, imageIds]) => ({ id, imageIds: imageIds.sort(compareText) }))
    .sort((left, right) => compareText(left.id, right.id));
}

function evidenceFamilyId(image) {
  return image.evidenceFamily ?? image.id;
}

function selectFamilyRepresentatives(items) {
  const selected = new Map();
  for (const item of items) {
    const current = selected.get(item.evidenceFamily);
    if (!current || compareFamilyRepresentative(item, current) < 0) selected.set(item.evidenceFamily, item);
  }
  return [...selected.values()].sort((left, right) => compareText(left.evidenceFamily, right.evidenceFamily) || compareText(left.imageId, right.imageId));
}

function compareFamilyRepresentative(left, right) {
  return right.claim.confidence - left.claim.confidence
    || portabilityRank(left.claim.portability) - portabilityRank(right.claim.portability)
    || compareText(left.imageId, right.imageId)
    || compareText(stableStringify(left.claim), stableStringify(right.claim));
}

function portabilityRank(value) {
  return value === 'core' ? 0 : value === 'conditional' ? 1 : 2;
}

function makeDnaEntry(group, selected, targets, imageCount, status) {
  const confidences = selected.map((item) => item.claim.confidence);
  const evidenceRefs = selected.flatMap((item) => item.claim.evidence.map((evidence, index) => ({
    imageId: item.imageId,
    evidenceFamily: item.evidenceFamily,
    evidenceIndex: index + 1,
    region: evidence.region,
    detail: evidence.detail,
  }))).sort(compareEvidence);
  return {
    key: group.key,
    observation: chooseText(selected, 'description'),
    portableMechanism: chooseText(selected, 'mechanism'),
    targets,
    status,
    confidence: {
      mean: round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length),
      minimum: round(Math.min(...confidences)),
    },
    support: {
      count: selected.length,
      total: imageCount,
      ratio: round(selected.length / imageCount),
      unit: 'evidence-family',
    },
    evidenceRefs,
  };
}

function qualifies(items, requiredCount, minimumMeanConfidence) {
  if (items.length < requiredCount) return false;
  return items.reduce((sum, item) => sum + item.claim.confidence, 0) / items.length >= minimumMeanConfidence;
}

function consensusSummary(axis, key, claims, total) {
  const confidence = claims.length ? claims.reduce((sum, item) => sum + item.claim.confidence, 0) / claims.length : 0;
  return { axis, key, support: { count: claims.length, total, ratio: round(claims.length / total), unit: 'evidence-family' }, meanConfidence: round(confidence), reason: 'support or confidence below policy' };
}

function chooseText(items, field) {
  const variants = new Map();
  for (const item of items) {
    const value = cleanText(item.claim[field], `${field} for ${item.claim.key}`);
    const record = variants.get(value) ?? { value, count: 0, confidence: 0 };
    record.count += 1;
    record.confidence += item.claim.confidence;
    variants.set(value, record);
  }
  return [...variants.values()].sort((left, right) => right.count - left.count || right.confidence - left.confidence || compareText(left.value, right.value))[0].value;
}

function assertSemanticBoundaryTerms(semantic, boundaryTerms = {}) {
  const targetText = STYLE_TARGETS.flatMap((target) => [
    semantic.targetFit[target].rationale,
    ...semantic.targetFit[target].portableMechanisms,
    ...semantic.targetFit[target].constraints,
  ]);
  const text = [
    semantic.portableStyle.name,
    semantic.portableStyle.summary,
    ...semantic.portableStyle.signatureMechanisms,
    ...semantic.portableStyle.exclusions,
    ...targetText,
  ].join('\n');
  for (const category of ['content', 'identity']) {
    for (const term of boundaryTerms[category] ?? []) {
      if (containsTerm(text, term)) throw new Error(`visual semantic profile portable fields contain declared ${category} term: ${term}`);
    }
  }
}

function assertBoundaryTerms(entry, boundaryTerms = {}) {
  const text = `${entry.observation}\n${entry.portableMechanism}`;
  for (const category of ['content', 'identity']) {
    for (const term of boundaryTerms[category] ?? []) {
      if (containsTerm(text, term)) throw new Error(`portable claim ${entry.key} contains declared ${category} term: ${term}`);
    }
  }
}

function containsTerm(text, term) {
  const source = String(text).toLocaleLowerCase('en-US');
  const needle = String(term).trim().toLocaleLowerCase('en-US');
  if (!needle) return false;
  if (/^[a-z0-9_-]+$/i.test(needle)) return new RegExp(`(^|[^a-z0-9_-])${escapeRegExp(needle)}([^a-z0-9_-]|$)`, 'i').test(source);
  return source.includes(needle);
}

function emptyAxes(version = 1) {
  return Object.fromEntries(styleAxesForVersion(version).map((axis) => [axis, []]));
}

function compareGroups(left, right) {
  return STYLE_AXES.indexOf(left.axis) - STYLE_AXES.indexOf(right.axis) || compareText(left.key, right.key);
}

function compareExclusions(left, right) {
  return compareText(left.imageId, right.imageId) || STYLE_AXES.indexOf(left.axis) - STYLE_AXES.indexOf(right.axis) || compareText(left.key, right.key);
}

function compareEvidence(left, right) {
  return compareText(left.imageId, right.imageId) || left.evidenceIndex - right.evidenceIndex || compareText(left.detail, right.detail);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
