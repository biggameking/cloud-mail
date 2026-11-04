import { designHubDigest } from './contract.mjs';
import { validateDesignKnowledgeContract } from './knowledge-contract.mjs';

export function normalized(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function idSegment(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown';
}

export function tokens(value) {
  const text = normalized(value);
  if (!text) return [];
  const words = text.split(' ').filter(Boolean);
  const cjk = [...text.replace(/[^\p{Script=Han}]/gu, '')];
  const grams = cjk.flatMap((char, index) => (
    index + 1 < cjk.length ? [char, `${char}${cjk[index + 1]}`] : [char]
  ));
  return [...new Set([...words, ...grams])];
}

function textValues(value) {
  if (value == null) return [];
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return [String(value)];
  }
  if (Array.isArray(value)) return value.flatMap(textValues);
  if (typeof value === 'object') return Object.values(value).flatMap(textValues);
  return [];
}

function mechanismValues(value, prefix = 'capability') {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap((entry) => mechanismValues(entry, prefix));
  if (typeof value === 'object') {
    return Object.entries(value).flatMap(([key, entry]) => {
      if (entry === false || entry == null) return [];
      if (entry === true) return [`${prefix}:${idSegment(key)}`];
      if (typeof entry === 'string' || typeof entry === 'number') {
        return [`${prefix}:${idSegment(key)}=${String(entry)}`];
      }
      return [`${prefix}:${idSegment(key)}`, ...mechanismValues(entry, `${prefix}.${idSegment(key)}`)];
    });
  }
  return [String(value)];
}

export function unique(values) {
  return [...new Set(values
    .filter((value) => String(value || '').trim())
    .map((value) => String(value).trim()))];
}

function label(record) {
  return record?.labels?.en || record?.name || record?.title || record?.id || 'Untitled mechanism';
}

function summary(record) {
  return record?.description
    || record?.summary
    || record?.useWhen
    || record?.portableStyle?.summary
    || record?.rightsNotes
    || '';
}

function recordDigest(record) {
  return designHubDigest(record);
}

function currentStatus(status) {
  return status || 'current';
}

function dispositionFor(entry) {
  if (entry.owner === 'project-authority') return 'project-authority';
  if (entry.status === 'canonical-standard') return 'canonical-standard';
  if (entry.status === 'research-only') return 'research-only';
  if (entry.status === 'benchmark-only') return 'benchmark-only';
  if (entry.status === 'review-required') return 'review-required';
  if (entry.rightsMode === 'original') return 'original';
  return 'reference-only';
}

function targetFit(record, target) {
  const fit = record?.targetFit?.[target];
  if (fit?.status === 'supported') return 'direct';
  if (fit?.status === 'conditional') return 'conditional';
  if (fit?.status === 'unsupported') return 'unsupported';
  const targets = record?.targets || record?.outputCategories || [];
  if (targets.includes(target)) return 'direct';
  if (target === 'ui' && targets.includes('image')) return 'conditional';
  return targets.length ? 'conditional' : 'context-bound';
}

function adapterRisk(record, kind, sourceStatus) {
  if (sourceStatus === 'blocked') return 'prohibited';
  if (kind === 'source-metadata'
    || sourceStatus === 'research-only'
    || sourceStatus === 'benchmark-only') {
    return 'review-required';
  }
  if (record?.targetFit
    && Object.values(record.targetFit).some((item) => item?.status === 'conditional')) {
    return 'low';
  }
  return 'none';
}

function makeEntry({
  definition,
  digest,
  record,
  kind,
  id,
  owner,
  rightsMode,
  status,
  fit,
  notFor,
  mechanisms,
  targetFitValue,
  adapterRiskValue,
  search,
  reviewAfter = '',
}) {
  return {
    id,
    kind,
    owner,
    catalogId: definition.id,
    title: label(record),
    summary: summary(record) || label(record),
    status: currentStatus(status),
    rightsMode,
    fit: unique(fit),
    notFor: unique(notFor),
    mechanisms: unique(mechanisms),
    targetFit: targetFitValue,
    adapterRisk: adapterRiskValue,
    provenance: {
      path: definition.path,
      digest,
      recordDigest: recordDigest(record),
    },
    sourceDisposition: '',
    searchText: normalized(unique([
      label(record),
      summary(record),
      ...textValues(search),
    ]).join(' ')),
    reviewAfter,
    priority: definition.priority,
  };
}

function normalizeTaxonomy(definition, value, digest, target) {
  const results = [];
  for (const [dimension, records] of Object.entries(value.dimensions || {})) {
    const dimensionId = idSegment(dimension);
    for (const record of records || []) {
      results.push(makeEntry({
        definition,
        digest,
        record,
        kind: 'taxonomy',
        id: `taxonomy-${dimensionId}-${idSegment(record.id)}`,
        owner: 'design-knowledge',
        rightsMode: definition.rightsMode,
        status: definition.status,
        fit: [...definition.fit, target],
        notFor: definition.notFor,
        mechanisms: [`${dimensionId}:${idSegment(record.id)}`],
        targetFitValue: 'context-bound',
        adapterRiskValue: 'none',
        search: [record.labels, record.aliases, dimension],
      }));
    }
  }
  return results;
}

function normalizeRecipes(definition, value, digest, target) {
  return (value.recipes || []).map((record) => makeEntry({
    definition,
    digest,
    record,
    kind: 'recipe',
    id: `recipe-${idSegment(record.id)}`,
    owner: 'design-knowledge',
    rightsMode: definition.rightsMode,
    status: definition.status,
    fit: [...definition.fit, record.useWhen, ...(record.targets || [])],
    notFor: [...definition.notFor, record.avoidWhen],
    mechanisms: [record.id, ...(record.structure || []), ...(record.artDirection || [])],
    targetFitValue: targetFit(record, target),
    adapterRiskValue: 'none',
    search: [
      record.labels,
      record.family,
      record.targets,
      record.outputCategories,
      record.sceneContexts,
      record.requiredInputs,
      record.optionalInputs,
    ],
  }));
}

function normalizePresets(definition, value, digest, target) {
  return (value.presets || []).map((record) => makeEntry({
    definition,
    digest,
    record,
    kind: 'style-preset',
    id: `preset-${idSegment(record.id)}`,
    owner: 'design-knowledge',
    rightsMode: definition.rightsMode,
    status: definition.status,
    fit: [...definition.fit, ...(record.suitableFor || [])],
    notFor: [...definition.notFor, ...(record.avoidFor || [])],
    mechanisms: [
      record.id,
      ...((record.portableStyle?.mechanisms || []).map((item) => item.id)),
    ],
    targetFitValue: targetFit(record, target),
    adapterRiskValue: adapterRisk(record, 'style-preset', definition.status),
    search: [record.labels, record.aliases, record.classifications, record.portableStyle],
  }));
}

function normalizeStyles(definition, value, digest, target) {
  return (value.styles || []).map((record) => makeEntry({
    definition,
    digest,
    record,
    kind: 'design-pack',
    id: `design-pack-${idSegment(record.id)}`,
    owner: 'design-styles',
    rightsMode: record.rightsMode || definition.rightsMode,
    status: record.status || definition.status,
    fit: [...definition.fit, ...(record.suitableFor || [])],
    notFor: [...definition.notFor, ...(record.notFor || [])],
    mechanisms: [
      `pack:${idSegment(record.id)}`,
      ...(record.tags || []),
      ...mechanismValues(record.capabilities),
    ],
    targetFitValue: target === 'ui' ? 'direct' : 'conditional',
    adapterRiskValue: 'none',
    search: [
      record.name,
      record.description,
      record.tags,
      record.suitableFor,
      record.notFor,
      record.capabilities,
    ],
  }));
}

function normalizeExperiences(definition, value, digest, target) {
  return (value.experiences || []).map((record) => makeEntry({
    definition,
    digest,
    record,
    kind: 'experience-pack',
    id: `experience-pack-${idSegment(record.id)}`,
    owner: 'experience-packs',
    rightsMode: record.rightsMode || definition.rightsMode,
    status: record.status || definition.status,
    fit: [...definition.fit, ...(record.suitableFor || [])],
    notFor: [...definition.notFor, ...(record.notFor || [])],
    mechanisms: [`experience:${idSegment(record.id)}`, ...(record.tags || [])],
    targetFitValue: ['ui', 'interaction', 'motion', 'general'].includes(target)
      ? 'direct'
      : 'conditional',
    adapterRiskValue: 'none',
    search: [
      record.name,
      record.description,
      record.layout,
      record.tags,
      record.platforms,
      record.suitableFor,
      record.notFor,
    ],
  }));
}

function normalizeSources(definition, value, digest) {
  return (value.sources || []).map((record) => makeEntry({
    definition,
    digest,
    record,
    kind: 'source-metadata',
    id: `source-${idSegment(record.id)}`,
    owner: record.status === 'canonical-standard'
      ? 'canonical-standard'
      : record.status,
    rightsMode: definition.rightsMode,
    status: record.status,
    fit: [...definition.fit, ...(record.useFor || [])],
    notFor: [...definition.notFor, ...(record.notFor || [])],
    mechanisms: [],
    targetFitValue: 'metadata-only',
    adapterRiskValue: adapterRisk(record, 'source-metadata', record.status),
    search: [
      record.name,
      record.category,
      record.useFor,
      record.notFor,
      record.integrationMode,
      record.priority,
    ],
    reviewAfter: record.reviewAfter,
  }));
}

export function normalizeCatalog(catalog, target) {
  const { definition, value, digest } = catalog;
  const normalizers = {
    taxonomy: normalizeTaxonomy,
    recipes: normalizeRecipes,
    'style-presets': normalizePresets,
    'design-styles': normalizeStyles,
    'experience-packs': normalizeExperiences,
    'source-atlas': normalizeSources,
  };
  const fn = normalizers[definition.normalizer];
  if (!fn) {
    throw new Error(`Design Hub knowledge normalizer is unsupported: ${definition.normalizer}`);
  }
  return fn(definition, value, digest, target).map((entry) => ({
    ...entry,
    sourceDisposition: dispositionFor(entry),
  }));
}

export function projectEntries(projectContext, query) {
  if (!projectContext) return [];
  validateDesignKnowledgeContract('project-knowledge-context', projectContext);
  if (projectContext.projectRef !== query.context.projectRef
    || projectContext.authorityDigest !== query.context.authorityDigest
    || (query.context.intentDigest
      && projectContext.intentDigest !== query.context.intentDigest)) {
    throw new Error('Design Hub project knowledge binding is stale');
  }
  return projectContext.mechanisms.map((record) => ({
    id: `project-${idSegment(record.id)}`,
    kind: 'project-mechanism',
    owner: 'project-authority',
    catalogId: 'project-authority',
    title: record.title,
    summary: record.description,
    status: 'current',
    rightsMode: 'project-private',
    fit: [...record.fit],
    notFor: [...record.notFor],
    mechanisms: [record.id, ...record.tags],
    targetFit: 'context-bound',
    adapterRisk: 'none',
    provenance: {
      path: record.sourcePath,
      digest: record.digest,
      recordDigest: recordDigest(record),
    },
    sourceDisposition: 'project-authority',
    searchText: normalized([
      record.title,
      record.description,
      ...record.fit,
      ...record.notFor,
      ...record.tags,
    ].join(' ')),
    reviewAfter: '',
    priority: 1000,
  }));
}
