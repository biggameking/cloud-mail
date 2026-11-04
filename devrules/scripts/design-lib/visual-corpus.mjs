import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { inspectImageBuffer } from './image-file-inspection.mjs';
import { stableStringify, validateVisualReferenceCorpus, validateVisualTaxonomy } from './visual-knowledge.mjs';

const MAX_CASES = 5000;
const MAX_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 1024 * 1024 * 1024;
const SOURCE_ID = 'awesome-gpt-image-2';
const SOURCE_URL = 'https://github.com/freestylefly/awesome-gpt-image-2';

export function buildAwesomeGptImage2Corpus({ sourceRoot, revision, taxonomy }) {
  validateVisualTaxonomy(taxonomy);
  assertRevision(revision);
  const root = requireDirectory(sourceRoot);
  const casesPath = containedRegularFile(root, 'data/cases.json');
  const libraryPath = containedRegularFile(root, 'data/style-library.json');
  const rawCases = readJson(casesPath, 'awesome-gpt-image-2 cases');
  const rawLibrary = readJson(libraryPath, 'awesome-gpt-image-2 style library');
  assert(Array.isArray(rawCases.cases), 'awesome-gpt-image-2 cases.json requires cases');
  assert(rawCases.cases.length > 0 && rawCases.cases.length <= MAX_CASES, `awesome-gpt-image-2 corpus must contain 1-${MAX_CASES} cases`);
  assert(Number.isInteger(rawCases.totalCases), 'awesome-gpt-image-2 totalCases is invalid');
  assert(Array.isArray(rawLibrary.templates), 'awesome-gpt-image-2 style library requires templates');
  const mapping = taxonomy.externalMappings?.[SOURCE_ID];
  assert(mapping, `visual taxonomy lacks ${SOURCE_ID} external mappings`);
  const knownKeywords = taxonomy.dimensions.keywordFamilies;
  const records = [];
  const caseIds = new Set();
  let totalImageBytes = 0;
  for (const raw of [...rawCases.cases].sort((left, right) => left.id - right.id)) {
    assertObject(raw, 'awesome-gpt-image-2 case');
    assert(Number.isInteger(raw.id) && raw.id > 0, 'awesome-gpt-image-2 case id is invalid');
    assert(!caseIds.has(raw.id), `duplicate awesome-gpt-image-2 case id ${raw.id}`);
    caseIds.add(raw.id);
    const outputCategory = mapping.categories[raw.category];
    assert(outputCategory, `unmapped awesome-gpt-image-2 category ${raw.category}`);
    assert(Array.isArray(raw.styles), `awesome-gpt-image-2 case ${raw.id} styles are invalid`);
    assert(Array.isArray(raw.scenes), `awesome-gpt-image-2 case ${raw.id} scenes are invalid`);
    const relatedOutputCategories = new Set();
    const visualStyles = new Set();
    for (const label of raw.styles) {
      const target = mapping.styleLabels[label];
      assert(target, `unmapped awesome-gpt-image-2 style label ${label}`);
      (target.dimension === 'visualStyles' ? visualStyles : relatedOutputCategories).add(target.id);
    }
    relatedOutputCategories.delete(outputCategory);
    const sceneContexts = [...new Set(raw.scenes.map((scene) => {
      const id = mapping.scenes[scene];
      assert(id, `unmapped awesome-gpt-image-2 scene label ${scene}`);
      return id;
    }))].sort();
    assert(typeof raw.prompt === 'string' && raw.prompt.trim(), `awesome-gpt-image-2 case ${raw.id} prompt is missing`);
    const imagePath = resolveCaseImage(root, raw.image, raw.id);
    const stat = fs.lstatSync(imagePath);
    assert(stat.isFile() && !stat.isSymbolicLink(), `awesome-gpt-image-2 case ${raw.id} image must be a regular file`);
    assert(stat.size <= MAX_IMAGE_BYTES, `awesome-gpt-image-2 case ${raw.id} image exceeds ${MAX_IMAGE_BYTES} bytes`);
    totalImageBytes += stat.size;
    assert(totalImageBytes <= MAX_TOTAL_IMAGE_BYTES, `awesome-gpt-image-2 images exceed ${MAX_TOTAL_IMAGE_BYTES} total bytes`);
    const imageBuffer = fs.readFileSync(imagePath);
    const inspectedImage = inspectImageBuffer(imageBuffer, imagePath);
    assert(inspectedImage.warnings.length === 0, `awesome-gpt-image-2 case ${raw.id} image has inspection warnings`);
    const imageDigest = sha256(imageBuffer);
    const promptDigest = sha256(raw.prompt);
    const sourceUrl = sanitizeUrl(raw.sourceUrl);
    const sourceFamilyDigest = sha256(sourceUrl || 'missing-source');
    const recordDigest = sha256(stableStringify({
      id: raw.id,
      category: raw.category,
      styles: raw.styles,
      scenes: raw.scenes,
      sourceUrl,
      imageDigest,
      imageFormat: inspectedImage.format,
      imageWidth: inspectedImage.width,
      imageHeight: inspectedImage.height,
      promptDigest,
    }));
    records.push({
      id: `case-${String(raw.id).padStart(4, '0')}`,
      sourceCaseId: raw.id,
      outputCategory,
      relatedOutputCategories: [...relatedOutputCategories].sort(),
      visualStyles: [...visualStyles].sort(),
      sceneContexts,
      keywordFamilies: detectKeywordFamilies(raw.prompt, knownKeywords),
      imageDigest,
      imageFormat: inspectedImage.format,
      imageWidth: inspectedImage.width,
      imageHeight: inspectedImage.height,
      promptDigest,
      recordDigest,
      imageFamily: `image-${imageDigest.slice(0, 20)}`,
      promptFamily: `prompt-${promptDigest.slice(0, 20)}`,
      sourceFamily: `source-${sourceFamilyDigest.slice(0, 20)}`,
      sourceUrl,
      promptLength: [...raw.prompt].length,
    });
  }
  const expectedTemplates = rawLibrary.templates.map((template) => {
    assertObject(template, 'awesome-gpt-image-2 template');
    assertSlug(template.id, 'awesome-gpt-image-2 template id');
    assert(Array.isArray(template.exampleCases), `awesome-gpt-image-2 template ${template.id} exampleCases are invalid`);
    for (const id of template.exampleCases) assert(caseIds.has(id), `awesome-gpt-image-2 template ${template.id} references missing case ${id}`);
    return { id: template.id, exampleCaseIds: [...template.exampleCases].sort((left, right) => left - right) };
  }).sort((left, right) => left.id.localeCompare(right.id));
  const presentIds = [...caseIds].sort((left, right) => left - right);
  const missingCaseIds = [];
  for (let id = presentIds[0]; id <= presentIds.at(-1); id += 1) if (!caseIds.has(id)) missingCaseIds.push(id);
  const imageFamilies = familySummary(records, 'imageDigest');
  const promptFamilies = familySummary(records, 'promptDigest');
  const sourceFamilies = familySummary(records, 'sourceUrl', { includeEmpty: true });
  const document = {
    schemaVersion: 1,
    format: 'devrules-visual-reference-corpus',
    profile: 'devrules-visual-corpus@1',
    source: {
      id: SOURCE_ID,
      url: SOURCE_URL,
      revision,
      casesDigest: sha256(fs.readFileSync(casesPath)),
      styleLibraryDigest: sha256(fs.readFileSync(libraryPath)),
      declaredCaseCount: rawCases.totalCases,
      actualCaseCount: records.length,
      caseIdRange: { minimum: presentIds[0], maximum: presentIds.at(-1), missing: missingCaseIds },
      declaredCategories: Array.isArray(rawCases.categories) ? rawCases.categories.length : 0,
      declaredStyles: Array.isArray(rawCases.styles) ? rawCases.styles.length : 0,
      declaredScenes: Array.isArray(rawCases.scenes) ? rawCases.scenes.length : 0,
      declaredTemplates: rawLibrary.templates.length,
    },
    rights: {
      mode: 'reference-only',
      repositoryLicense: 'MIT for repository-authored code and structure; third-party community materials retain their own rights',
      rawPromptBytesIncluded: false,
      rawImageBytesIncluded: false,
      sourceIdentityIncluded: false,
      reusableFields: ['normalized taxonomy ids', 'source case id', 'sanitized public source URL', 'content digests', 'duplicate-family ids', 'bounded prompt length'],
    },
    safety: {
      sourceExecution: false,
      sourceMutation: false,
      symlinksFollowed: false,
      localPathsIncluded: false,
      generatedDeterministically: true,
    },
    templates: expectedTemplates,
    summary: {
      caseCount: records.length,
      categoryCounts: countBy(records.map((record) => record.outputCategory)),
      uniqueImageDigests: imageFamilies.unique,
      duplicateImageGroups: imageFamilies.duplicateGroups,
      duplicateImageRecords: imageFamilies.duplicateRecords,
      uniquePromptDigests: promptFamilies.unique,
      duplicatePromptGroups: promptFamilies.duplicateGroups,
      duplicatePromptRecords: promptFamilies.duplicateRecords,
      uniqueSourceFamilies: sourceFamilies.unique,
      duplicateSourceGroups: sourceFamilies.duplicateGroups,
      duplicateSourceRecords: sourceFamilies.duplicateRecords,
      missingSourceUrls: records.filter((record) => !record.sourceUrl).length,
      totalInspectedImageBytes: totalImageBytes,
    },
    records,
  };
  validateVisualReferenceCorpus(document, taxonomy);
  return document;
}

export function writeVisualCorpus({ document, output, apply }) {
  const file = path.resolve(output);
  const content = `${JSON.stringify(document, null, 2)}\n`;
  const result = { status: apply ? 'written' : 'planned', output: file, sha256: sha256(content), bytes: Buffer.byteLength(content) };
  if (!apply) return result;
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== content) {
    const current = readJson(file, 'existing visual corpus output');
    if (current.format !== 'devrules-visual-reference-corpus' || current.source?.id !== document.source.id) {
      throw new Error(`visual corpus output is owned by another artifact: ${file}`);
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temporary, content, 'utf8');
  fs.renameSync(temporary, file);
  return result;
}

function detectKeywordFamilies(prompt, families) {
  const normalized = normalize(prompt);
  return families.filter((family) => [family.id, family.labels.en, family.labels.zh, ...family.aliases]
    .map(normalize)
    .some((term) => term.length >= 3 && normalized.includes(term)))
    .map((family) => family.id)
    .sort();
}

function resolveCaseImage(root, rawPath, caseId) {
  assert(typeof rawPath === 'string' && rawPath, `awesome-gpt-image-2 case ${caseId} image path is missing`);
  const basename = path.basename(rawPath);
  assert(basename === rawPath.replace(/^.*[\\/]/, ''), `awesome-gpt-image-2 case ${caseId} image path is unsafe`);
  return containedRegularFile(root, path.join('data', 'images', basename));
}

function familySummary(records, key, { includeEmpty = false } = {}) {
  const counts = new Map();
  for (const record of records) {
    const value = record[key];
    if (!includeEmpty && !value) continue;
    counts.set(value || '<missing>', (counts.get(value || '<missing>') ?? 0) + 1);
  }
  const duplicates = [...counts.values()].filter((count) => count > 1);
  return { unique: counts.size, duplicateGroups: duplicates.length, duplicateRecords: duplicates.reduce((sum, count) => sum + count, 0) };
}

function sanitizeUrl(value) {
  if (!value) return '';
  let url;
  try { url = new URL(value); }
  catch { return ''; }
  if (!['http:', 'https:'].includes(url.protocol)) return '';
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.toString();
}

function containedRegularFile(root, relative) {
  assert(typeof relative === 'string' && relative && !path.isAbsolute(relative), 'visual corpus source path must be relative');
  const base = path.resolve(root);
  const file = path.resolve(base, relative);
  const relation = path.relative(base, file);
  assert(relation !== '..' && !relation.startsWith(`..${path.sep}`) && !path.isAbsolute(relation), `visual corpus source path escapes root: ${relative}`);
  assert(fs.existsSync(file), `visual corpus source file does not exist: ${relative}`);
  const stat = fs.lstatSync(file);
  assert(stat.isFile() && !stat.isSymbolicLink(), `visual corpus source must be a regular non-symlink file: ${relative}`);
  const realBase = fs.realpathSync(base);
  const realFile = fs.realpathSync(file);
  const realRelation = path.relative(realBase, realFile);
  assert(realRelation !== '..' && !realRelation.startsWith(`..${path.sep}`) && !path.isAbsolute(realRelation), `visual corpus source resolves outside root: ${relative}`);
  return realFile;
}

function requireDirectory(value) {
  const root = path.resolve(String(value || ''));
  assert(fs.existsSync(root), `visual corpus source does not exist: ${value}`);
  const stat = fs.lstatSync(root);
  assert(stat.isDirectory() && !stat.isSymbolicLink(), 'visual corpus source must be a regular non-symlink directory');
  return fs.realpathSync(root);
}

function countBy(values) {
  const counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right)));
}

function normalize(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('en-US').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function assertRevision(value) {
  assert(typeof value === 'string' && /^[a-f0-9]{40}$/.test(value), 'visual corpus revision must be an exact lowercase Git commit SHA');
}

function assertSlug(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), `${label} must be kebab-case`);
}

function assertObject(value, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`invalid ${label}: ${error.message}`); }
}
