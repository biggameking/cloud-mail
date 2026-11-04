const SHA256_RE = /^[a-f0-9]{64}$/i;
const ALLOWED_OPERATIONS = new Set([
  'crop',
  'optical-centering',
  'alpha-boundary-mask',
  'resize',
  'color-mode-conversion',
  'color-profile-conversion',
  'transparent-safe-area-padding',
  'background-removal',
  'faithful-vector-trace',
  'platform-layer-separation',
  'platform-mask-preview',
  'platform-format-export',
]);
const REQUIRED_QUALITY = [
  'singleCoreIdea',
  'silhouetteDistinct',
  'negativeSpaceIntentional',
  'opticalBalance',
  'smallSizeRecognition',
  'shortExposureMemorable',
  'monochromeValid',
  'contrastValid',
  'exactLettering',
  'differentiated',
  'platformPackagingCurrent',
  'realExportsInspected',
];

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0 && !/replace-with/i.test(value);
}

function addIssue(issues, path, message) {
  issues.push({ path, message });
}

function validateHash(issues, path, value) {
  if (!SHA256_RE.test(String(value || ''))) addIssue(issues, path, 'must be a 64-character SHA-256 digest');
}

export function validateLogoAppIconProvenance(record) {
  const issues = [];
  if (!isRecord(record)) return { valid: false, issues: [{ path: '$', message: 'must be a JSON object' }] };
  if (record.schemaVersion !== 1) addIssue(issues, 'schemaVersion', 'must equal 1');
  if (record.recordType !== 'devrules-logo-app-icon-provenance') addIssue(issues, 'recordType', 'must equal devrules-logo-app-icon-provenance');
  if (!['product-software', 'game'].includes(record.productType)) addIssue(issues, 'productType', 'must be product-software or game');
  if (!['logo', 'app-icon', 'coordinated-family'].includes(record.assetFamily)) addIssue(issues, 'assetFamily', 'must be logo, app-icon, or coordinated-family');

  const master = record.selectedMaster;
  if (!isRecord(master)) addIssue(issues, 'selectedMaster', 'must be an object');
  else {
    if (!nonEmpty(master.path)) addIssue(issues, 'selectedMaster.path', 'must name the project-relative generated master');
    validateHash(issues, 'selectedMaster.sha256', master.sha256);
    if (master.origin !== 'image-generation-model') addIssue(issues, 'selectedMaster.origin', 'must equal image-generation-model');
    if (master.creativeSourceCount !== 1) addIssue(issues, 'selectedMaster.creativeSourceCount', 'must equal 1; creative compositing is prohibited');
    if (!nonEmpty(master.generationCapability)) addIssue(issues, 'selectedMaster.generationCapability', 'must identify the host generation capability');
    if (!nonEmpty(master.promptReference)) addIssue(issues, 'selectedMaster.promptReference', 'must reference the project-authorized prompt record');
    if (master.parentSha256 !== null && master.parentSha256 !== undefined) validateHash(issues, 'selectedMaster.parentSha256', master.parentSha256);
    if (!nonEmpty(master.rightsNotes)) addIssue(issues, 'selectedMaster.rightsNotes', 'must record source/rights provenance');
  }

  const design = record.design;
  if (!isRecord(design)) addIssue(issues, 'design', 'must be an object');
  else {
    if (!nonEmpty(design.coreIdea)) addIssue(issues, 'design.coreIdea', 'must state one core idea');
    if (!nonEmpty(design.memoryHook)) addIssue(issues, 'design.memoryHook', 'must state one memory hook');
    if (record.productType === 'product-software' && design.crossPlatformCoreShape !== true) addIssue(issues, 'design.crossPlatformCoreShape', 'must equal true for product/software');
    if (record.productType === 'game' && !nonEmpty(design.gameFeatureSignal)) addIssue(issues, 'design.gameFeatureSignal', 'must identify the game genre/world/mechanic/character/artifact signal');
  }

  if (['app-icon', 'coordinated-family'].includes(record.assetFamily)) {
    const boundary = record.boundaryContract;
    if (!isRecord(boundary)) addIssue(issues, 'boundaryContract', 'must record the canvas, outer silhouette, inner container, platform mask, safe-area/outside-silhouette treatment, and visual proof');
    else {
      for (const key of ['exportCanvas', 'outerSilhouette', 'outerBoundaryMode', 'innerContainer', 'outsideSilhouette', 'platformMask', 'proofReference']) {
        if (!nonEmpty(boundary[key])) addIssue(issues, `boundaryContract.${key}`, 'must be recorded before app-icon acceptance');
      }
    }
  }

  if (!Array.isArray(record.derivatives) || record.derivatives.length === 0) addIssue(issues, 'derivatives', 'must contain final deliverables');
  else {
    const paths = new Set();
    record.derivatives.forEach((asset, index) => {
      const base = `derivatives[${index}]`;
      if (!isRecord(asset)) return addIssue(issues, base, 'must be an object');
      if (!nonEmpty(asset.path)) addIssue(issues, `${base}.path`, 'must name a project-relative final asset');
      if (paths.has(asset.path)) addIssue(issues, `${base}.path`, 'must not be duplicated');
      paths.add(asset.path);
      validateHash(issues, `${base}.sha256`, asset.sha256);
      validateHash(issues, `${base}.sourceSha256`, asset.sourceSha256);
      if (master?.sha256 && asset.sourceSha256 !== master.sha256) addIssue(issues, `${base}.sourceSha256`, 'must equal the selected master SHA-256');
      if (!Array.isArray(asset.operations)) addIssue(issues, `${base}.operations`, 'must be an array');
      else asset.operations.forEach((operation, operationIndex) => {
        if (!ALLOWED_OPERATIONS.has(operation)) addIssue(issues, `${base}.operations[${operationIndex}]`, `operation ${operation} is not an allowed technical derivation`);
      });
      if (!nonEmpty(asset.target)) addIssue(issues, `${base}.target`, 'must identify the output role or platform target');
    });
  }

  const quality = record.quality;
  if (!isRecord(quality)) addIssue(issues, 'quality', 'must be an object');
  else {
    for (const key of REQUIRED_QUALITY) if (quality[key] !== true) addIssue(issues, `quality.${key}`, 'must equal true before final acceptance');
    if (record.productType === 'product-software' && quality.productSoftwareRestrainedDetail !== true) {
      addIssue(issues, 'quality.productSoftwareRestrainedDetail', 'must equal true for product/software');
    }
    if (record.productType === 'game') {
      if (quality.gameFocalHierarchy !== true) addIssue(issues, 'quality.gameFocalHierarchy', 'must equal true for a game mark');
      if (quality.gameSmallSizeFeatureSignal !== true) addIssue(issues, 'quality.gameSmallSizeFeatureSignal', 'must equal true for a game mark');
    }
  }
  return { valid: issues.length === 0, issues, allowedOperations: [...ALLOWED_OPERATIONS] };
}
