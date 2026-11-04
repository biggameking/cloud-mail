import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  inspectImage as inspectAppleImage,
  resolveRepoPath as resolveAppleRepoPath,
} from './apple-app-store-launch.mjs';
import { captureGapEntries, EVIDENCE_STATUSES, findMissingCapturePageIds } from './apple-app-store-creative-capture.mjs';

const RECORD_TYPE = 'apple-app-store-product-page-creative';
const REQUIRED_REVIEW_ROLES = [
  'creative-director',
  'product-marketer',
  'visual-designer',
  'product-truth',
  'rights-release',
];
const COPY_STATUSES = ['draft', 'in-review', 'approved'];
const COPY_ALIGNMENT_MODEL = ['painPoint', 'scenario', 'userNeed', 'shippedFeature', 'proofSurface', 'headline', 'subhead'];
const SCREENSHOT_FORBIDDEN_DECORATIONS = ['black-frame', 'left-accent-bar', 'redundant-page-number'];

function issue(issues, code, field, message, severity = 'error') {
  issues.push({ code, path: field, message, severity });
}

function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()) : [];
}

function object(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function duplicateValues(values) {
  const seen = new Set();
  const duplicate = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicate.add(value);
    seen.add(value);
  }
  return [...duplicate];
}

function isIsoDate(value) {
  return nonEmpty(value) && Number.isFinite(Date.parse(value));
}

function allowedDimension(allowed, width, height) {
  return Array.isArray(allowed)
    && allowed.some((entry) => Array.isArray(entry) && entry[0] === width && entry[1] === height);
}

function checkReferences(issues, ids, known, field, label) {
  if (!ids.length) issue(issues, 'missing-reference', field, `${label} requires at least one evidence reference`);
  for (const id of ids) {
    if (!known.has(id)) issue(issues, 'unknown-reference', field, `${label} references unknown ID ${id}`);
  }
}

function validatePolicy(plan, issues, previewPlanned) {
  const snapshot = object(plan.policySnapshot);
  if (!isIsoDate(snapshot.checkedAt)) issue(issues, 'policy-date', 'policySnapshot.checkedAt', 'record a current Apple policy check date');
  if (!isIsoDate(snapshot.validUntil)) issue(issues, 'policy-validity', 'policySnapshot.validUntil', 'record the policy validity window');
  if (isIsoDate(snapshot.validUntil) && Date.parse(snapshot.validUntil) < Date.now()) issue(issues, 'policy-expired', 'policySnapshot.validUntil', 'refresh the first-party Apple policy snapshot before continuing');
  const sources = Array.isArray(snapshot.sources) ? snapshot.sources : [];
  const kinds = new Set();
  for (const [index, source] of sources.entries()) {
    const item = object(source);
    if (!nonEmpty(item.id)) issue(issues, 'policy-source-id', `policySnapshot.sources[${index}].id`, 'policy source requires an ID');
    if (!nonEmpty(item.kind)) issue(issues, 'policy-source-kind', `policySnapshot.sources[${index}].kind`, 'policy source requires a semantic kind');
    if (nonEmpty(item.kind)) kinds.add(item.kind);
    if (!nonEmpty(item.url) || !/^https:\/\/developer\.apple\.com\//.test(item.url)) {
      issue(issues, 'policy-source-authority', `policySnapshot.sources[${index}].url`, 'use a first-party developer.apple.com policy source');
    }
  }
  for (const required of ['screenshot-specifications', 'product-page-guidance', 'app-review-guidelines']) {
    if (!kinds.has(required)) issue(issues, 'policy-source-missing', 'policySnapshot.sources', `missing ${required} policy source`);
  }
  if (previewPlanned && !kinds.has('app-preview-specifications')) {
    issue(issues, 'policy-preview-source-missing', 'policySnapshot.sources', 'planned preview requires the App Preview specification source');
  }

  const screenshot = object(snapshot.screenshots);
  if (!Number.isInteger(screenshot.minimumCount) || screenshot.minimumCount < 1) issue(issues, 'screenshot-minimum', 'policySnapshot.screenshots.minimumCount', 'minimum screenshot count must be a positive integer');
  if (!Number.isInteger(screenshot.maximumCount) || screenshot.maximumCount < screenshot.minimumCount) issue(issues, 'screenshot-maximum', 'policySnapshot.screenshots.maximumCount', 'maximum screenshot count must be at least the minimum');
  if (!Array.isArray(screenshot.allowedDimensions) || !screenshot.allowedDimensions.length) issue(issues, 'screenshot-dimensions', 'policySnapshot.screenshots.allowedDimensions', 'record current allowed screenshot dimensions');
  if (screenshot.alphaAllowed !== false) issue(issues, 'screenshot-alpha-policy', 'policySnapshot.screenshots.alphaAllowed', 'App Store creative must fail closed on alpha');
}

function validateTruth(plan, issues) {
  const truth = object(plan.productTruth);
  const sources = Array.isArray(truth.sources) ? truth.sources : [];
  const sourceIds = strings(sources.map((entry) => object(entry).id));
  if (!sources.length) issue(issues, 'truth-source-missing', 'productTruth.sources', 'audit code, tests, docs, and runtime evidence before composing');
  for (const duplicate of duplicateValues(sourceIds)) issue(issues, 'truth-source-duplicate', 'productTruth.sources', `duplicate truth source ${duplicate}`);
  for (const [index, source] of sources.entries()) {
    const item = object(source);
    if (!['code', 'test', 'documentation', 'runtime'].includes(item.kind)) issue(issues, 'truth-source-kind', `productTruth.sources[${index}].kind`, 'truth source kind must be code, test, documentation, or runtime');
    if (!nonEmpty(item.ref)) issue(issues, 'truth-source-ref', `productTruth.sources[${index}].ref`, 'truth source requires a repository-relative path, symbol, or capture reference');
  }

  const claims = Array.isArray(truth.claims) ? truth.claims : [];
  const claimIds = strings(claims.map((entry) => object(entry).id));
  if (!claims.length) issue(issues, 'claim-missing', 'productTruth.claims', 'campaign requires at least one shipped claim');
  for (const duplicate of duplicateValues(claimIds)) issue(issues, 'claim-duplicate', 'productTruth.claims', `duplicate claim ${duplicate}`);
  const knownSources = new Set(sourceIds);
  for (const [index, claim] of claims.entries()) {
    const item = object(claim);
    if (!nonEmpty(item.text) || !nonEmpty(item.userOutcome) || !nonEmpty(item.shippedMechanism)) issue(issues, 'claim-definition', `productTruth.claims[${index}]`, 'claim requires text, userOutcome, and shippedMechanism');
    if (item.status !== 'shipped') issue(issues, 'claim-not-shipped', `productTruth.claims[${index}].status`, 'only shipped claims may enter the campaign');
    if (!['free', 'paid', 'conditional'].includes(item.availability)) issue(issues, 'claim-availability', `productTruth.claims[${index}].availability`, 'claim availability must be free, paid, or conditional');
    checkReferences(issues, strings(item.evidenceRefs), knownSources, `productTruth.claims[${index}].evidenceRefs`, `claim ${item.id || index}`);
    if (!nonEmpty(item.visualProof)) issue(issues, 'claim-visual-proof', `productTruth.claims[${index}].visualProof`, 'describe the still or motion proof before storyboarding');
  }
  return { sourceIds, claimIds };
}

function validateReferences(plan, issues) {
  const references = Array.isArray(plan.references) ? plan.references : [];
  const ids = strings(references.map((entry) => object(entry).id));
  for (const duplicate of duplicateValues(ids)) issue(issues, 'reference-duplicate', 'references', `duplicate visual reference ${duplicate}`);
  for (const [index, reference] of references.entries()) {
    const item = object(reference);
    if (!nonEmpty(item.sourceRef)) issue(issues, 'reference-source', `references[${index}].sourceRef`, 'reference requires a stable source');
    if (!strings(item.observations).length || !strings(item.portableRules).length) issue(issues, 'reference-analysis', `references[${index}]`, 'analyze each reference separately and extract portable rules');
    if (!nonEmpty(item.rightsUse) || !['study-only', 'licensed-asset', 'public-domain', 'owned'].includes(item.rightsUse)) issue(issues, 'reference-rights', `references[${index}].rightsUse`, 'record whether the reference is study-only, licensed, public-domain, or owned');
  }
  return ids;
}

function validateAssets(plan, issues, claimIds) {
  const assets = Array.isArray(plan.assets) ? plan.assets : [];
  const ids = strings(assets.map((entry) => object(entry).id));
  const knownClaims = new Set(claimIds);
  for (const duplicate of duplicateValues(ids)) issue(issues, 'asset-duplicate', 'assets', `duplicate asset ${duplicate}`);
  for (const [index, asset] of assets.entries()) {
    const item = object(asset);
    const field = `assets[${index}]`;
    if (!['app-capture', 'user-provided', 'generated-input', 'generated-decoration', 'public-domain', 'licensed'].includes(item.sourceType)) issue(issues, 'asset-source-type', `${field}.sourceType`, 'asset sourceType is unsupported');
    if (!['hero', 'ui-proof', 'support', 'decoration'].includes(item.role)) issue(issues, 'asset-role', `${field}.role`, 'asset role must be hero, ui-proof, support, or decoration');
    if (!nonEmpty(item.sourceRef)) issue(issues, 'asset-source-ref', `${field}.sourceRef`, 'asset requires a path or provenance reference');
    if (!nonEmpty(item.rightsStatus) || !['owned', 'licensed', 'public-domain', 'generated', 'app-output'].includes(item.rightsStatus)) issue(issues, 'asset-rights', `${field}.rightsStatus`, 'record a usable rights status');
    if (item.generatedProductUI !== false) issue(issues, 'generated-product-ui', `${field}.generatedProductUI`, 'generated or repaired product UI is prohibited');
    for (const claimId of strings(item.claimIds)) if (!knownClaims.has(claimId)) issue(issues, 'asset-claim', `${field}.claimIds`, `unknown claim ${claimId}`);
    const fitness = object(item.fitness);
    for (const key of ['thumbnailAttractive', 'causalFit', 'distinct', 'privacySafe', 'currentBaseline']) {
      if (fitness[key] !== true) issue(issues, 'asset-fitness', `${field}.fitness.${key}`, `${key} must pass before composition`);
    }
    if (!nonEmpty(fitness.reviewNote)) issue(issues, 'asset-fitness-note', `${field}.fitness.reviewNote`, 'asset fitness needs a concrete review note');
    if (['generated-input', 'generated-decoration'].includes(item.sourceType)) {
      if (!nonEmpty(item.generationRef)) issue(issues, 'asset-generation-ref', `${field}.generationRef`, 'generated asset requires model/prompt manifest reference');
      if (item.sourceType === 'generated-input' && !nonEmpty(item.realAppRecaptureRef)) issue(issues, 'generated-input-recapture', `${field}.realAppRecaptureRef`, 'generated input must be imported and recaptured from the real app before proving output');
    }
  }
  return ids;
}

function validateCopy(plan, issues) {
  const copy = object(plan.copy);
  if (!Object.keys(copy).length) return null;
  if (!nonEmpty(copy.sourceLocale)) issue(issues, 'copy-source-locale', 'copy.sourceLocale', 'copy contract requires an explicit source locale');
  if (!COPY_STATUSES.includes(copy.status)) issue(issues, 'copy-status', 'copy.status', `copy status must be one of ${COPY_STATUSES.join(', ')}`);
  const confirmedStoryIds = strings(copy.confirmedStoryIds);
  if (!Array.isArray(copy.confirmedStoryIds) || confirmedStoryIds.length !== copy.confirmedStoryIds.length) issue(issues, 'copy-matrix-ids', 'copy.confirmedStoryIds', 'copy contract requires an ordered array of stable confirmed story IDs; its length defines the campaign page count');
  for (const duplicate of duplicateValues(confirmedStoryIds)) issue(issues, 'copy-story-duplicate', 'copy.confirmedStoryIds', `duplicate confirmed story ${duplicate}`);
  if (copy.status === 'approved' && !confirmedStoryIds.length) issue(issues, 'copy-matrix-missing', 'copy.confirmedStoryIds', 'approved copy requires at least one confirmed story row');
  if (JSON.stringify(copy.alignmentModel) !== JSON.stringify(COPY_ALIGNMENT_MODEL)) issue(issues, 'copy-alignment-model', 'copy.alignmentModel', 'copy alignment must be painPoint -> scenario -> userNeed -> shippedFeature -> proofSurface -> headline -> subhead');

  const approval = object(copy.approval);
  if (!['pending', 'approved'].includes(approval.copy)) issue(issues, 'copy-approval', 'copy.approval.copy', 'copy approval must be pending or approved');
  if (!['blocked', 'pending', 'approved'].includes(approval.sourceLocaleCreative)) issue(issues, 'source-locale-approval', 'copy.approval.sourceLocaleCreative', 'source-locale creative approval must be blocked, pending, or approved');
  if (!['blocked', 'pending', 'approved'].includes(approval.localizedCreative)) issue(issues, 'localized-creative-approval', 'copy.approval.localizedCreative', 'localized creative approval must be blocked, pending, or approved');
  if (copy.status === 'approved' && approval.copy !== 'approved') issue(issues, 'copy-approval-required', 'copy.approval.copy', 'approved copy status requires explicit copy approval');
  if (copy.status !== 'approved' || approval.copy !== 'approved') issue(issues, 'copy-not-approved', 'copy', 'source-locale rendering requires an explicitly approved copy matrix');
  if (approval.sourceLocaleCreative === 'approved' && approval.copy !== 'approved') issue(issues, 'creative-before-copy', 'copy.approval.sourceLocaleCreative', 'source-locale creative cannot be approved before copy approval');
  if (approval.localizedCreative === 'approved' && approval.sourceLocaleCreative !== 'approved') issue(issues, 'localized-before-source-approval', 'copy.approval.localizedCreative', 'localized creative cannot be approved before source-locale creative approval');

  const localization = object(copy.localization);
  if (localization.mode !== 'source-locale-first') issue(issues, 'localization-mode', 'copy.localization.mode', 'localization must run source-locale-first');
  if (!nonEmpty(localization.sourceLocale)) issue(issues, 'localization-source-locale', 'copy.localization.sourceLocale', 'localization must repeat the source locale');
  if (nonEmpty(copy.sourceLocale) && nonEmpty(localization.sourceLocale) && copy.sourceLocale !== localization.sourceLocale) issue(issues, 'localization-source-locale-mismatch', 'copy.localization.sourceLocale', 'localization sourceLocale must match copy.sourceLocale');
  if (!Array.isArray(localization.targetLocales) || localization.targetLocales.some((locale) => !nonEmpty(locale))) issue(issues, 'localization-target-locales', 'copy.localization.targetLocales', 'targetLocales must be a list of non-empty locale identifiers');
  if (localization.rawUiPolicy !== 'strict-locale-match') issue(issues, 'localization-ui-policy', 'copy.localization.rawUiPolicy', 'raw UI policy must be strict-locale-match');

  const campaignLocale = object(plan.campaign).locale;
  if (nonEmpty(campaignLocale) && nonEmpty(copy.sourceLocale) && campaignLocale !== copy.sourceLocale && approval.sourceLocaleCreative !== 'approved') issue(issues, 'localized-before-source-approval', 'campaign.locale', 'a target-locale campaign is blocked until source-locale creative is approved');
  return { copy, approval, campaignLocale, confirmedStoryIds };
}

function validateStoryboard(plan, issues, claimIds, assetIds, copyContract, allowCaptureGaps = false) {
  const storyboard = object(plan.storyboard);
  const pages = Array.isArray(storyboard.pages) ? storyboard.pages : [];
  const pageIds = strings(pages.map((entry) => object(entry).id));
  const pageCount = pages.length;
  if (copyContract && copyContract.confirmedStoryIds.length > 0 && JSON.stringify(pageIds) !== JSON.stringify(copyContract.confirmedStoryIds)) issue(issues, 'copy-storyboard-parity', 'storyboard.pages', 'confirmed copy story IDs must exactly match storyboard page IDs in order; page count is derived from the confirmed matrix, not fixed to 6 or 8');
  const screenshotPolicy = object(object(plan.policySnapshot).screenshots);
  if (Number.isInteger(screenshotPolicy.minimumCount) && pageCount < screenshotPolicy.minimumCount) issue(issues, 'page-count-minimum', 'storyboard.pages', 'page count is below the current Apple minimum');
  if (Number.isInteger(screenshotPolicy.maximumCount) && pageCount > screenshotPolicy.maximumCount) issue(issues, 'page-count-maximum', 'storyboard.pages', 'page count exceeds the current Apple maximum');
  const recommended = Array.isArray(storyboard.recommendedPageRange) ? storyboard.recommendedPageRange : [];
  if (recommended.length === 2 && (pageCount < recommended[0] || pageCount > recommended[1])) issue(issues, 'page-count-story', 'storyboard.pages', `page count ${pageCount} is outside the campaign's recommended ${recommended[0]}–${recommended[1]} range; retain only with a written justification`, 'warning');
  for (const duplicate of duplicateValues(pageIds)) issue(issues, 'page-duplicate', 'storyboard.pages', `duplicate page ${duplicate}`);

  const contract = object(storyboard.firstThreeContract);
  const contractIds = [contract.whatItIsPageId, contract.whatItDoesPageId, contract.whyCarePageId];
  if (pageCount >= 3 && contractIds.some((id, index) => id !== pageIds[index])) issue(issues, 'first-three-order', 'storyboard.firstThreeContract', 'first three must be ordered what-it-is, what-it-does, and why-care');
  if (new Set(contractIds).size !== 3 || contractIds.some((id) => !pageIds.includes(id))) issue(issues, 'first-three-contract', 'storyboard.firstThreeContract', 'first-three contract must name three distinct real pages');

  const knownClaims = new Set(claimIds);
  const knownAssets = new Set(assetIds);
  const compositions = [];
  const heroUsage = new Map();
  for (const [index, page] of pages.entries()) {
    const item = object(page);
    const field = `storyboard.pages[${index}]`;
    if (item.order !== index + 1) issue(issues, 'page-order', `${field}.order`, 'page order must be sequential and match array order');
    for (const key of ['conversionJob', 'headline', 'visualInference', 'composition']) if (!nonEmpty(item[key])) issue(issues, 'page-definition', `${field}.${key}`, `${key} is required`);
    if (copyContract) {
      for (const key of ['painPoint', 'scenario', 'userNeed', 'shippedFeature', 'proofSurface', 'headline', 'subhead']) if (!nonEmpty(item[key])) issue(issues, 'copy-page-field', `${field}.${key}`, `${key} is required by the copy alignment contract`);
      if (!COPY_STATUSES.includes(item.copyStatus)) issue(issues, 'copy-page-status', `${field}.copyStatus`, `copyStatus must be one of ${COPY_STATUSES.join(', ')}`);
      if (!EVIDENCE_STATUSES.includes(item.evidenceStatus)) issue(issues, 'copy-evidence-status', `${field}.evidenceStatus`, `evidenceStatus must be one of ${EVIDENCE_STATUSES.join(', ')}`);
      const captures = Array.isArray(item.captureEvidence) ? item.captureEvidence : [];
      if (!allowCaptureGaps && ['ready', 'candidate-bound'].includes(item.evidenceStatus) && !captures.length) issue(issues, 'copy-capture-evidence', `${field}.captureEvidence`, 'ready or candidate-bound evidence requires at least one locale-tagged real capture');
      for (const [captureIndex, capture] of captures.entries()) {
        if (allowCaptureGaps && !['ready', 'candidate-bound'].includes(item.evidenceStatus)) continue;
        const captureItem = object(capture);
        const captureField = `${field}.captureEvidence[${captureIndex}]`;
        for (const key of ['ref', 'locale', 'appUiLocale', 'systemUiLocale', 'buildRef', 'deviceRef', 'proofSurface', 'featureState']) if (!nonEmpty(captureItem[key])) issue(issues, 'copy-capture-field', `${captureField}.${key}`, `${key} is required for current, feature-specific capture evidence`);
        if (captureItem.screenCoverage !== 'complete-screen') issue(issues, 'copy-capture-screen-incomplete', `${captureField}.screenCoverage`, 'raw evidence must be a complete app/system screen; poster layout may crop only after this evidence is accepted');
        if (nonEmpty(captureItem.proofSurface) && nonEmpty(item.proofSurface) && captureItem.proofSurface !== item.proofSurface) issue(issues, 'copy-proof-surface-mismatch', `${captureField}.proofSurface`, 'capture proofSurface must match the storyboard page proofSurface; do not substitute a generic settings screen for the claimed feature');
        const baselineCommit = object(plan.campaign).baseline?.sourceCommit;
        if (nonEmpty(baselineCommit) && nonEmpty(captureItem.buildRef) && captureItem.buildRef !== baselineCommit) issue(issues, 'copy-capture-baseline-mismatch', `${captureField}.buildRef`, 'capture buildRef must match the campaign baseline sourceCommit; recapture after installing the current product revision');
        if (copyContract.copy.localization?.rawUiPolicy === 'strict-locale-match') {
          if (nonEmpty(captureItem.locale) && nonEmpty(copyContract.campaignLocale) && captureItem.locale !== copyContract.campaignLocale) issue(issues, 'copy-locale-mismatch', `${captureField}.locale`, `capture locale ${captureItem.locale} does not match campaign locale ${copyContract.campaignLocale}`);
          if (nonEmpty(captureItem.appUiLocale) && nonEmpty(captureItem.locale) && captureItem.appUiLocale !== captureItem.locale) issue(issues, 'copy-locale-mismatch', `${captureField}.appUiLocale`, 'app UI locale must match capture locale');
          if (nonEmpty(captureItem.systemUiLocale) && nonEmpty(captureItem.locale) && captureItem.systemUiLocale !== captureItem.locale) issue(issues, 'copy-locale-mismatch', `${captureField}.systemUiLocale`, 'system UI locale must match capture locale');
        }
      }
      if (copyContract.copy.status === 'approved' && item.copyStatus !== 'approved') issue(issues, 'copy-page-approval', `${field}.copyStatus`, 'approved campaign copy requires every page copyStatus to be approved');
    }
    compositions.push(item.composition);
    const pageClaims = strings(item.claimIds);
    if (pageClaims.length !== 1) issue(issues, 'page-single-claim', `${field}.claimIds`, 'each page must have exactly one primary claim');
    for (const claimId of pageClaims) if (!knownClaims.has(claimId)) issue(issues, 'page-claim', `${field}.claimIds`, `unknown claim ${claimId}`);
    const heroes = strings(item.heroAssetIds);
    if (!heroes.length) issue(issues, 'page-hero', `${field}.heroAssetIds`, 'each page requires a hero asset');
    for (const assetId of heroes) {
      if (!knownAssets.has(assetId)) issue(issues, 'page-asset', `${field}.heroAssetIds`, `unknown asset ${assetId}`);
      heroUsage.set(assetId, (heroUsage.get(assetId) || 0) + 1);
    }
    const fitness = object(item.heroFitness);
    for (const key of ['attractiveAtThumbnail', 'claimVisibleWithoutCopy', 'distinct', 'coherentDevice', 'causalFit']) {
      if (fitness[key] !== true) issue(issues, 'hero-fitness', `${field}.heroFitness.${key}`, `${key} must pass before rendering`);
    }
    if (!nonEmpty(fitness.reviewNote)) issue(issues, 'hero-fitness-note', `${field}.heroFitness.reviewNote`, 'hero fitness requires a concrete review note');
    if (item.phoneTreatment === 'device' && !nonEmpty(item.deviceCoherenceRule)) issue(issues, 'device-coherence', `${field}.deviceCoherenceRule`, 'device treatment requires a complete-shell/crop rule');
  }
  if (pageCount >= 6 && new Set(compositions).size < 3) issue(issues, 'composition-diversity', 'storyboard.pages', 'a 6+ page deck requires at least three composition grammars');
  const maximumAdjacent = object(plan.visualSystem).maximumAdjacentSameComposition;
  if (Number.isInteger(maximumAdjacent) && maximumAdjacent > 0) {
    let run = 1;
    for (let index = 1; index < compositions.length; index += 1) {
      run = compositions[index] === compositions[index - 1] ? run + 1 : 1;
      if (run > maximumAdjacent) issue(issues, 'composition-adjacency', `storyboard.pages[${index}].composition`, `composition repeats more than ${maximumAdjacent} adjacent pages`);
    }
  }
  for (const [assetId, count] of heroUsage) {
    if (count > 1) {
      const justified = pages.every((page) => !strings(object(page).heroAssetIds).includes(assetId) || nonEmpty(object(page).assetReuseJustification));
      if (!justified) issue(issues, 'hero-reuse', 'storyboard.pages', `hero ${assetId} is reused without a per-page conversion justification`, 'warning');
    }
  }
  return pageIds;
}
function validateVisualSystem(plan, issues, pageIds) {
  const visual = object(plan.visualSystem);
  const referenceBar = strings(visual.referenceBarPageIds);
  if (!referenceBar.length || referenceBar.some((id) => !pageIds.includes(id))) issue(issues, 'reference-bar', 'visualSystem.referenceBarPageIds', 'select one or two real campaign pages as the visual quality bar');
  const typography = object(visual.typography);
  if (!nonEmpty(typography.displayFamily) || !Array.isArray(typography.headlineSizeRange) || typography.headlineSizeRange.length !== 2) issue(issues, 'visual-typography', 'visualSystem.typography', 'define display typography and headline size range');
  const color = object(visual.color);
  if (!strings(color.palette).length || !nonEmpty(color.contrastRule)) issue(issues, 'visual-color', 'visualSystem.color', 'define a campaign palette and contrast rule');
  const grid = object(visual.grid);
  if (!nonEmpty(grid.headlineZone) || !nonEmpty(grid.heroZone) || !nonEmpty(grid.footerPolicy)) issue(issues, 'visual-grid', 'visualSystem.grid', 'define headline, hero, and footer zones');
  const device = object(visual.device);
  if (!nonEmpty(device.shellRule) || !nonEmpty(device.cropRule)) issue(issues, 'visual-device', 'visualSystem.device', 'define coherent device shell and crop rules');
  if (strings(visual.compositionGrammar).length < 3) issue(issues, 'visual-composition-grammar', 'visualSystem.compositionGrammar', 'define at least three permitted composition grammars');

  const screenshotTreatment = object(visual.screenshotTreatment);
  if (Object.keys(screenshotTreatment).length) {
    if (screenshotTreatment.mode !== 'screenshot-led') issue(issues, 'screenshot-treatment-mode', 'visualSystem.screenshotTreatment.mode', 'screenshot treatment mode must be screenshot-led');
    if (screenshotTreatment.outerCanvas !== 'square') issue(issues, 'screenshot-treatment-canvas', 'visualSystem.screenshotTreatment.outerCanvas', 'the submitted poster canvas must remain square; round only the embedded product UI or use a complete device shell');
    const coverage = screenshotTreatment.rawUiCoverageRange;
    if (!Array.isArray(coverage) || coverage.length !== 2 || coverage.some((value) => typeof value !== 'number' || value < 0 || value > 1) || coverage[0] >= coverage[1]) issue(issues, 'screenshot-treatment-coverage', 'visualSystem.screenshotTreatment.rawUiCoverageRange', 'raw UI coverage must be an increasing 0–1 range, typically around 0.6–0.8');
    if (!['rounded-screen', 'complete-device-shell', 'rounded-screen-or-complete-device-shell', 'intentional-full-bleed'].includes(screenshotTreatment.screenTreatment)) issue(issues, 'screenshot-treatment-corners', 'visualSystem.screenshotTreatment.screenTreatment', 'choose rounded screen corners, a complete device shell, or an intentional full-bleed treatment');
    if (screenshotTreatment.localeGate !== 'strict-locale-match') issue(issues, 'screenshot-treatment-locale', 'visualSystem.screenshotTreatment.localeGate', 'localized screenshots require strict-locale-match');
    const forbidden = new Set(strings(screenshotTreatment.forbiddenDecorations));
    for (const decoration of SCREENSHOT_FORBIDDEN_DECORATIONS) if (!forbidden.has(decoration)) issue(issues, 'screenshot-treatment-decoration', 'visualSystem.screenshotTreatment.forbiddenDecorations', `forbid ${decoration} in the reusable screenshot base`);
  }
}

async function fileHash(filePath) {
  return crypto.createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

async function validateEvidencePaths(repo, refs, issues, field) {
  for (const [index, relativePath] of strings(refs).entries()) {
    await resolveAppleRepoPath(repo, relativePath, {
      label: 'visual review evidence',
      mustExist: true,
      file: true,
    }).catch((error) => issue(issues, 'review-evidence-missing', `${field}[${index}]`, error.message));
  }
}

async function validateOutputFile(repo, value, issues, field, options = {}) {
  const item = object(value);
  if (!nonEmpty(item.path)) {
    issue(issues, 'output-path', `${field}.path`, 'output requires a repository-relative path');
    return null;
  }
  const resolved = await resolveAppleRepoPath(repo, item.path, {
    label: 'creative output',
    mustExist: true,
    file: true,
  }).catch((error) => {
    issue(issues, 'output-missing', `${field}.path`, error.message);
    return null;
  });
  if (!resolved) {
    return null;
  }
  const target = resolved.target;
  const actualHash = await fileHash(target);
  if (!/^[a-f0-9]{64}$/.test(item.sha256 || '') || item.sha256 !== actualHash) issue(issues, 'output-hash', `${field}.sha256`, `SHA-256 does not match ${item.path}`);
  if (options.image) {
    const info = await inspectAppleImage(target);
    if (info.format === 'unknown') issue(issues, 'output-image-format', `${field}.path`, `cannot read supported image metadata for ${item.path}`);
    else {
      if (strings(options.formats).length && !strings(options.formats).includes(info.format) && !(info.format === 'jpeg' && strings(options.formats).some((format) => format === 'jpg' || format === 'jpeg'))) issue(issues, 'output-image-format', `${field}.path`, `${info.format} is not in the current policy snapshot`);
      if (Array.isArray(options.allowedDimensions) && options.allowedDimensions.length && !allowedDimension(options.allowedDimensions, info.width, info.height)) issue(issues, 'output-image-dimensions', `${field}.path`, `${info.width}x${info.height} is not in the current policy snapshot`);
      if (options.alphaAllowed === false && info.hasAlpha) issue(issues, 'output-image-alpha', `${field}.path`, 'image contains an alpha channel');
    }
  }
  return { target, actualHash };
}

async function validateFinal(plan, repo, issues, pageIds, previewPlanned) {
  const pages = Array.isArray(object(plan.storyboard).pages) ? object(plan.storyboard).pages : [];
  for (const [index, page] of pages.entries()) {
    const item = object(page);
    const field = `storyboard.pages[${index}]`;
    if (!['ready', 'candidate-bound'].includes(item.evidenceStatus)) issue(issues, 'page-evidence-not-ready', `${field}.evidenceStatus`, 'final campaign output requires current capture evidence to be ready or candidate-bound');
    if (!Array.isArray(item.captureEvidence) || !item.captureEvidence.length) issue(issues, 'page-capture-missing', `${field}.captureEvidence`, 'final campaign output requires at least one locale-tagged real capture for every page');
    for (const [captureIndex, capture] of (Array.isArray(item.captureEvidence) ? item.captureEvidence : []).entries()) {
      await validateEvidencePaths(repo, [object(capture).ref], issues, `${field}.captureEvidence[${captureIndex}].ref`);
    }
  }
  const review = object(plan.review);
  const rounds = Array.isArray(review.selfCritiqueRounds) ? review.selfCritiqueRounds : [];
  if (!rounds.length) issue(issues, 'self-critique-missing', 'review.selfCritiqueRounds', 'complete at least one critique-and-repair round before owner review');
  for (const [index, round] of rounds.entries()) {
    const item = object(round);
    if (!isIsoDate(item.reviewedAt) || !strings(item.findings).length || !strings(item.changes).length || !strings(item.evidenceRefs).length) issue(issues, 'self-critique-evidence', `review.selfCritiqueRounds[${index}]`, 'critique round requires date, findings, changes, and visual evidence');
    await validateEvidencePaths(repo, item.evidenceRefs, issues, `review.selfCritiqueRounds[${index}].evidenceRefs`);
  }
  const surfaces = object(review.surfaces);
  for (const key of ['fullSize', 'thumbnail', 'contactSheet']) {
    const surface = object(surfaces[key]);
    if (surface.status !== 'passed' || !strings(surface.evidenceRefs).length) issue(issues, 'review-surface', `review.surfaces.${key}`, `${key} review must pass with evidence`);
    await validateEvidencePaths(repo, surface.evidenceRefs, issues, `review.surfaces.${key}.evidenceRefs`);
  }
  const roles = new Set(strings(review.roles));
  for (const role of REQUIRED_REVIEW_ROLES) if (!roles.has(role)) issue(issues, 'review-role', 'review.roles', `missing ${role} review`);
  if (previewPlanned && !roles.has('motion-director')) issue(issues, 'review-role-motion', 'review.roles', 'planned preview requires motion-director review');

  const outputs = object(plan.outputs);
  const posters = Array.isArray(outputs.posters) ? outputs.posters : [];
  if (posters.length !== pageIds.length) issue(issues, 'poster-count', 'outputs.posters', 'poster output count must match storyboard page count');
  const screenshot = object(object(plan.policySnapshot).screenshots);
  const posterByPage = new Map();
  for (const [index, poster] of posters.entries()) {
    const item = object(poster);
    if (!pageIds.includes(item.pageId)) issue(issues, 'poster-page', `outputs.posters[${index}].pageId`, 'poster must bind to a storyboard page');
    if (posterByPage.has(item.pageId)) issue(issues, 'poster-page-duplicate', `outputs.posters[${index}].pageId`, `duplicate output for page ${item.pageId}`);
    posterByPage.set(item.pageId, item);
    await validateOutputFile(repo, item, issues, `outputs.posters[${index}]`, {
      image: true,
      formats: screenshot.formats,
      allowedDimensions: screenshot.allowedDimensions,
      alphaAllowed: screenshot.alphaAllowed,
    });
  }
  for (const pageId of pageIds) if (!posterByPage.has(pageId)) issue(issues, 'poster-page-missing', 'outputs.posters', `missing poster for ${pageId}`);

  await validateOutputFile(repo, outputs.contactSheet, issues, 'outputs.contactSheet', { image: true });
  await validateOutputFile(repo, outputs.thumbnailSheet, issues, 'outputs.thumbnailSheet', { image: true });
  for (const key of ['provenanceManifest', 'generationManifest', 'visualAuditReport', 'reproducibilityReceipt']) {
    const relative = outputs[key];
    if (!nonEmpty(relative)) issue(issues, 'output-evidence-path', `outputs.${key}`, `${key} path is required`);
    else await validateOutputFile(repo, { path: relative, sha256: object(outputs.hashes)[key] }, issues, `outputs.${key}`);
  }

  const accepted = Array.isArray(object(plan.freeze).acceptedPages) ? object(plan.freeze).acceptedPages : [];
  for (const [index, frozen] of accepted.entries()) {
    const item = object(frozen);
    const poster = posterByPage.get(item.pageId);
    if (!poster) issue(issues, 'freeze-page', `freeze.acceptedPages[${index}].pageId`, 'frozen page must have a poster output');
    else if (item.sha256 !== poster.sha256) issue(issues, 'freeze-hash', `freeze.acceptedPages[${index}].sha256`, 'frozen hash no longer matches the accepted poster');
  }

  if (previewPlanned) {
    const preview = object(plan.appPreview);
    const policy = object(object(plan.policySnapshot).preview);
    if (!Number.isFinite(preview.durationSeconds) || preview.durationSeconds < policy.minimumDurationSeconds || preview.durationSeconds > policy.maximumDurationSeconds) issue(issues, 'preview-duration', 'appPreview.durationSeconds', 'preview duration is outside the current policy snapshot');
    if (!allowedDimension(policy.allowedDimensions, preview.width, preview.height)) issue(issues, 'preview-dimensions', 'appPreview', 'preview dimensions are outside the current policy snapshot');
    if (!Number.isFinite(preview.framesPerSecond) || preview.framesPerSecond > policy.maximumFramesPerSecond) issue(issues, 'preview-fps', 'appPreview.framesPerSecond', 'preview frame rate exceeds the current policy snapshot');
    if (preview.footagePolicy !== 'real-app-capture-only') issue(issues, 'preview-footage-policy', 'appPreview.footagePolicy', 'product footage must come from real app capture');
    const shots = Array.isArray(preview.shots) ? preview.shots : [];
    if (!shots.length) issue(issues, 'preview-shots', 'appPreview.shots', 'planned preview requires a shot ledger');
    for (const [index, shot] of shots.entries()) {
      const item = object(shot);
      if (!nonEmpty(item.sourceCaptureRef) || typeof item.realAppMotion !== 'boolean' || !nonEmpty(item.editorialMotion) || !Number.isFinite(item.durationSeconds)) issue(issues, 'preview-shot-evidence', `appPreview.shots[${index}]`, 'shot requires capture source, real-app-motion flag, editorial motion, and duration');
    }
    await validateOutputFile(repo, preview.output, issues, 'appPreview.output');
    await validateOutputFile(repo, object(preview.output).verification, issues, 'appPreview.output.verification');
  }
}

export async function auditCreativePlan(plan, options = {}) {
  const stage = options.stage || 'preflight';
  if (!['capture', 'preflight', 'final'].includes(stage)) throw new Error(`unsupported creative audit stage: ${stage}`);
  const repo = path.resolve(options.repo || '.');
  const issues = [];
  if (plan.schemaVersion !== 1) issue(issues, 'schema-version', 'schemaVersion', 'schemaVersion must be 1');
  if (plan.recordType !== RECORD_TYPE) issue(issues, 'record-type', 'recordType', `recordType must be ${RECORD_TYPE}`);
  const boundaries = object(plan.boundaries);
  if (boundaries.localOnly !== true || boundaries.providerMutation !== false) issue(issues, 'provider-boundary', 'boundaries', 'creative production must remain localOnly=true and providerMutation=false');
  if (boundaries.generatedProductUIAllowed !== false) issue(issues, 'generated-ui-boundary', 'boundaries.generatedProductUIAllowed', 'generated product UI must remain prohibited');

  const preview = object(plan.appPreview);
  const previewPlanned = preview.status !== 'not-planned';
  validatePolicy(plan, issues, previewPlanned);
  const { claimIds } = validateTruth(plan, issues);
  validateReferences(plan, issues);
  const assetIds = validateAssets(plan, issues, claimIds);
  const copyContract = validateCopy(plan, issues);
  const pageIds = validateStoryboard(plan, issues, claimIds, assetIds, copyContract, stage === 'capture');
  const missingCapturePageIds = stage === 'capture' && copyContract ? await findMissingCapturePageIds(plan, repo) : new Set();
  const captureGaps = captureGapEntries(plan, pageIds, { missingPageIds: missingCapturePageIds });
  validateVisualSystem(plan, issues, pageIds);
  if (stage === 'final') await validateFinal(plan, repo, issues, pageIds, previewPlanned);

  const errors = issues.filter((entry) => entry.severity === 'error');
  const warnings = issues.filter((entry) => entry.severity === 'warning');
  const status = errors.length ? 'failed' : stage === 'capture' && captureGaps.length ? 'capture-needed' : 'passed';
  return {
    schemaVersion: 1,
    recordType: 'apple-app-store-product-page-creative-audit',
    stage,
    status,
    summary: { errors: errors.length, warnings: warnings.length, pages: pageIds.length, captureGaps: captureGaps.length },
    issues,
    captureGaps,
    boundaries: { localOnly: boundaries.localOnly === true, providerMutation: boundaries.providerMutation === true },
  };
}

export function renderCreativeAuditMarkdown(plan, audit) {
  const lines = [
    '# App Store Product Page Creative Audit',
    '',
    `- Campaign: ${object(plan.campaign).id || 'unknown'}`,
    `- Stage: ${audit.stage}`,
    `- Status: ${audit.status}`,
    `- Pages: ${audit.summary.pages}`,
    `- Capture gaps: ${audit.summary.captureGaps || 0}`,
    `- Errors: ${audit.summary.errors}`,
    `- Warnings: ${audit.summary.warnings}`,
    '- Local only: true',
    '- Provider mutation: false',
    '',
  ];
  if (audit.captureGaps?.length) {
    lines.push('## Capture queue', '');
    for (const gap of audit.captureGaps) lines.push(`- Page ${gap.order} (${gap.pageId}) — ${gap.evidenceStatus}; locale=${gap.locale || 'unknown'}; device=${gap.deviceClass || 'unknown'}; ${gap.action}`);
    lines.push('');
  }
  if (!audit.issues.length && !audit.captureGaps?.length) lines.push('All selected creative gates passed.', '');
  else if (audit.issues.length) {
    lines.push('## Findings', '');
    for (const item of audit.issues) lines.push(`- [${item.severity}] ${item.code} — ${item.path}: ${item.message}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}
