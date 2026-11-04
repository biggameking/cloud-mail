#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contrastRatio } from './design-lib/colors.mjs';
import { inspectImageBuffer } from './design-lib/image-file-inspection.mjs';
import { validateStyle } from './design-lib/style-library.mjs';
import { canonicalDigest, validateStyleDna } from './design-lib/style-dna.mjs';
import { validateVisualSemanticProfile } from './design-lib/visual-semantic-profile.mjs';
import { loadVisualKnowledge } from './design-lib/visual-knowledge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const casesRoot = path.join(repoRoot, 'design-hub/evaluation', 'image-style-cases');
const visualKnowledge = loadVisualKnowledge(path.join(repoRoot, 'design-hub/knowledge'), { includeCorpus: false });
const VERDICTS = new Set(['pass', 'partial', 'fail']);
const GAME_PRODUCTION_AXES = [
  'medium',
  'composition',
  'color',
  'lineShape',
  'lighting',
  'depth',
  'textureMaterial',
  'camera',
  'silhouette',
  'gameplayReadability',
  'worldbuilding',
  'assetProduction',
  'subjectPreservation',
  'negativeConstraints',
  'contentLeakage',
  'identityLeakage',
];

export function evaluateCase(caseRoot, { document } = {}) {
  const resolvedCaseRoot = path.resolve(caseRoot);
  const caseFile = path.join(resolvedCaseRoot, 'case.json');
  const value = document ?? readJson(caseFile);
  const gates = [];
  let analysis;
  let semanticProfile;
  let styleDna;
  let styleValidation;

  gate(gates, 'case-contract', () => {
    assert(value?.schemaVersion === 1, 'case schemaVersion must be 1');
    assert(value?.format === 'devrules-image-style-evaluation-case', 'case format is invalid');
    assertSlug(value?.id, 'case id');
    assert(value.name && typeof value.name === 'string', 'case name is required');
    assert(['draft', 'accepted', 'rejected'].includes(value.status), 'case status is invalid');
    assert(value.acceptance?.aggregateNumericScoreAllowed === false, 'aggregate numeric scoring must remain disabled');
    assert(!Object.hasOwn(value, 'score'), 'case must not contain an aggregate score');
    return { id: value.id, status: value.status, scoring: 'named-gates-only' };
  });

  gate(gates, 'rights-and-community-evidence', () => {
    assert(value.rights?.mode === 'original', 'committed visual assets must be original for this case');
    assert(value.rights?.thirdPartyBytesIncluded === false, 'case must explicitly exclude third-party bytes');
    const researchPath = resolveContained(resolvedCaseRoot, value.rights?.researchRecord, 'rights.researchRecord');
    const research = readJson(researchPath);
    assert(research.format === 'devrules-image-style-community-study', 'community research format is invalid');
    assert(research.rights?.thirdPartyBytesIncluded === false, 'community research unexpectedly includes third-party bytes');
    assert(Array.isArray(research.rights?.retainedThirdPartyFiles) && research.rights.retainedThirdPartyFiles.length === 0, 'community research retained third-party files');
    assert(Array.isArray(research.openSourceSystems) && research.openSourceSystems.length >= 5, 'community research requires multiple established open-source systems');
    assert(Array.isArray(research.communityObservations) && research.communityObservations.length >= 2, 'community research requires AI-image and UI-community observations');
    const civitai = research.communityObservations.find((entry) => entry.source === 'Civitai Images API');
    assert(civitai?.sampleCount >= 100, 'Civitai study sample is too small');
    assert(Array.isArray(civitai.sampledItems) && civitai.sampledItems.length >= 3, 'near-duplicate community sample evidence is missing');
    return { research: slash(path.relative(repoRoot, researchPath)), openSourceSystems: research.openSourceSystems.length, communitySources: research.communityObservations.length, thirdPartyBytesIncluded: false };
  });

  gate(gates, 'reference-assets', () => {
    assert(Array.isArray(value.references) && value.references.length >= 2, 'case requires at least two references');
    const ids = new Set();
    const families = new Set();
    const hashes = new Set();
    for (const reference of value.references) {
      assertSlug(reference.id, 'reference id');
      assertSlug(reference.evidenceFamily, `reference ${reference.id} evidenceFamily`);
      assert(!ids.has(reference.id), `duplicate reference id: ${reference.id}`);
      assert(!hashes.has(reference.sha256), `duplicate reference bytes: ${reference.id}`);
      ids.add(reference.id);
      families.add(reference.evidenceFamily);
      hashes.add(reference.sha256);
      validateImageAsset(resolvedCaseRoot, reference, `reference ${reference.id}`);
      assert(reference.contentBoundary && typeof reference.contentBoundary === 'string', `reference ${reference.id} contentBoundary is required`);
    }
    assert(families.size >= 2, 'reference set must contain at least two independent evidence families');
    return { images: value.references.length, evidenceFamilies: families.size };
  });

  gate(gates, 'style-pack', () => {
    assert(value.style?.id === value.id, 'style id must match case id');
    const styleRoot = resolveContained(repoRoot, value.style?.root, 'style.root');
    styleValidation = validateStyle(styleRoot, { expectedId: value.style.id });
    assert(styleValidation.valid, `style pack is invalid: ${styleValidation.errors.join('; ')}`);
    assert(styleValidation.metadata?.capabilities?.imageStyleReconstruction === 'devrules-style-dna@2', 'style pack lacks semantic image reconstruction capability');
    assert(styleValidation.metadata?.capabilities?.visualSemanticProfile === 'devrules-visual-semantic-profile@1', 'style pack lacks macro semantic capability');
    assert(styleValidation.metadata?.capabilities?.imageGeneration === 'devrules-style-prompt@2', 'style pack lacks image prompt capability');
    assert(styleValidation.metadata?.capabilities?.uiGeneration === 'devrules-style-prompt@2', 'style pack lacks UI prompt capability');
    assert(styleValidation.metadata?.capabilities?.gameArtGeneration === 'devrules-style-prompt@2', 'style pack lacks game-art prompt capability');
    return { style: value.style.id, schemaVersion: styleValidation.schemaVersion, capabilities: styleValidation.metadata.capabilities };
  });

  gate(gates, 'pipeline-integrity', () => {
    const required = ['sourceManifest', 'analysis', 'semanticProfile', 'styleDna', 'imagePrompt', 'uiPrompt', 'gamePrompt', 'imagePromptRecipe', 'uiPromptRecipe', 'gamePromptRecipe'];
    for (const key of required) validateRepoArtifact(value.pipeline?.[key], `pipeline.${key}`);
    const analysisPath = resolveContained(repoRoot, value.pipeline.analysis.path, 'pipeline.analysis.path');
    const manifestPath = resolveContained(repoRoot, value.pipeline.sourceManifest.path, 'pipeline.sourceManifest.path');
    const semanticPath = resolveContained(repoRoot, value.pipeline.semanticProfile.path, 'pipeline.semanticProfile.path');
    const dnaPath = resolveContained(repoRoot, value.pipeline.styleDna.path, 'pipeline.styleDna.path');
    analysis = readJson(analysisPath);
    const sourceManifest = readJson(manifestPath);
    semanticProfile = readJson(semanticPath);
    styleDna = readJson(dnaPath);
    assert(canonicalDigest(analysis) === value.pipeline.analysis.canonicalDigest, 'analysis canonical digest is stale');
    assert(canonicalDigest(semanticProfile) === value.pipeline.semanticProfile.canonicalDigest, 'visual semantic profile canonical digest is stale');
    assert(canonicalDigest(styleDna) === value.pipeline.styleDna.canonicalDigest, 'Style DNA canonical digest is stale');
    assert(value.style.styleDnaDigest === value.pipeline.styleDna.canonicalDigest, 'case styleDnaDigest is stale');
    assert(value.style.semanticProfileDigest === value.pipeline.semanticProfile.canonicalDigest, 'case semanticProfileDigest is stale');
    validateVisualSemanticProfile(semanticProfile, {
      taxonomy: visualKnowledge.taxonomy,
      recipes: visualKnowledge.recipes,
      expectedStyle: analysis.style,
      expectedManifestDigest: canonicalDigest(sourceManifest),
      expectedAnalysisDigest: canonicalDigest(analysis),
      imageIds: analysis.images.map((image) => image.id),
    });
    validateStyleDna(styleDna);
    assert(styleDna.schemaVersion === 2, 'evaluation requires Style DNA v2');
    assert(styleDna.semantic.profileDigest === value.style.semanticProfileDigest, 'Style DNA semantic profile digest does not match case');
    assert(styleDna.id === value.style.id, 'Style DNA id does not match style');
    assert(styleDna.independenceClass === value.style.independenceClass, 'Style DNA independenceClass does not match case');
    assert(styleDna.source.evidenceFamilyCount === value.style.evidenceFamilyCount, 'Style DNA evidence family count does not match case');
    const supportEntries = [...Object.values(styleDna.axes), ...Object.values(styleDna.conditionalAxes)].flat();
    assert(supportEntries.length > 0, 'Style DNA has no transferable mechanisms');
    assert(supportEntries.every((entry) => entry.support?.unit === 'evidence-family'), 'Style DNA contains raw-file support instead of evidence-family support');
    return { styleDnaDigest: value.style.styleDnaDigest, semanticProfileDigest: value.style.semanticProfileDigest, artifactClass: semanticProfile.artifactClass.id, coreMechanisms: Object.values(styleDna.axes).flat().length, conditionalMechanisms: Object.values(styleDna.conditionalAxes).flat().length, evidenceFamilies: styleDna.source.evidenceFamilyCount };
  });

  gate(gates, 'prompt-boundary-and-triple-compilation', () => {
    assert(analysis, 'analysis must load before prompt audit');
    const imagePrompt = readText(resolveContained(repoRoot, value.pipeline.imagePrompt.path, 'pipeline.imagePrompt.path'));
    const uiPrompt = readText(resolveContained(repoRoot, value.pipeline.uiPrompt.path, 'pipeline.uiPrompt.path'));
    const gamePrompt = readText(resolveContained(repoRoot, value.pipeline.gamePrompt.path, 'pipeline.gamePrompt.path'));
    const prompts = [imagePrompt, uiPrompt, gamePrompt];
    for (const phrase of value.promptAudit?.requiredPhrases ?? []) {
      assert(prompts.every((prompt) => includesFolded(prompt, phrase)), `required prompt phrase is missing: ${phrase}`);
    }
    const boundaryTerms = [...(analysis.boundaryTerms?.content ?? []), ...(analysis.boundaryTerms?.identity ?? [])];
    const declared = new Set((value.promptAudit?.forbiddenBoundaryTerms ?? []).map(fold));
    for (const term of boundaryTerms) assert(declared.has(fold(term)), `prompt audit omits source boundary term: ${term}`);
    for (const term of value.promptAudit?.forbiddenBoundaryTerms ?? []) {
      assert(prompts.every((prompt) => !includesFolded(prompt, term)), `generated prompt leaked source boundary term: ${term}`);
    }
    assert(imagePrompt.includes('target: image') && imagePrompt.includes('{{subject}}'), 'image compiler output is incomplete');
    assert(uiPrompt.includes('target: ui') && uiPrompt.includes('{{product}}') && uiPrompt.includes('{{surface}}'), 'UI compiler output is incomplete');
    assert(gamePrompt.includes('target: game-art') && gamePrompt.includes('{{gameplay_purpose}}') && gamePrompt.includes('{{camera}}') && gamePrompt.includes('Macro semantic interpretation'), 'game-art compiler output is incomplete');
    return { targets: ['image', 'ui', 'game-art'], auditedBoundaryTerms: boundaryTerms.length };
  });

  gate(gates, 'image-round-trip-assets', () => {
    const iterations = value.imageRoundTrip?.iterations;
    assert(Array.isArray(iterations) && iterations.length >= 2, 'image round-trip requires at least two iterations');
    const hashes = new Set(value.references.map((item) => item.sha256));
    for (const iteration of iterations) {
      validateImageAsset(resolvedCaseRoot, iteration, `image iteration ${iteration.id}`);
      assert(!hashes.has(iteration.sha256), `image iteration ${iteration.id} duplicates a reference or prior iteration`);
      hashes.add(iteration.sha256);
    }
    resolveContained(resolvedCaseRoot, value.imageRoundTrip.promptReceipt, 'imageRoundTrip.promptReceipt');
    return { iterations: iterations.length, uniqueAssets: hashes.size };
  });

  gate(gates, 'image-round-trip-review', () => {
    const requiredAxes = validateAxisNames(value.imageRoundTrip?.requiredAxes, 'imageRoundTrip.requiredAxes');
    const iterations = value.imageRoundTrip.iterations;
    const accepted = iterations.filter((entry) => entry.status === 'accepted');
    const diagnostic = iterations.filter((entry) => entry.status === 'needs-refinement' || entry.status === 'rejected');
    assert(accepted.length >= value.acceptance.requiredAcceptedImageIterations, 'accepted image iteration count is below the gate');
    assert(diagnostic.length >= value.acceptance.requiredRejectedDiagnosticIterations, 'rejected diagnostic iteration count is below the gate');
    for (const iteration of iterations) validateStructuredReview(iteration.review, requiredAxes, `image iteration ${iteration.id}`);
    for (const iteration of accepted) assert(requiredAxes.every((axis) => iteration.review.axes[axis].verdict === 'pass'), `accepted image iteration ${iteration.id} has a non-pass axis`);
    for (const iteration of diagnostic) assert(requiredAxes.some((axis) => iteration.review.axes[axis].verdict !== 'pass'), `diagnostic image iteration ${iteration.id} does not record the reason for rejection`);
    return { accepted: accepted.map((entry) => entry.id), diagnostics: diagnostic.map((entry) => entry.id), requiredAxes };
  });

  gate(gates, 'game-round-trip-assets-and-production-contract', () => {
    const roundTrip = value.gameRoundTrip;
    assertObject(roundTrip, 'gameRoundTrip');
    for (const field of ['subject', 'assetRole', 'gameplayPurpose', 'camera', 'deliverable']) {
      assert(typeof roundTrip[field] === 'string' && roundTrip[field].trim().length >= 24, `gameRoundTrip.${field} requires a concrete production contract`);
    }
    const iterations = roundTrip.iterations;
    const minimumIterations = value.acceptance.requiredAcceptedGameIterations + value.acceptance.requiredRejectedGameDiagnosticIterations;
    assert(Array.isArray(iterations) && iterations.length >= minimumIterations, `game round-trip requires at least ${minimumIterations} iterations`);
    const hashes = new Set([
      ...value.references.map((item) => item.sha256),
      ...value.imageRoundTrip.iterations.map((item) => item.sha256),
    ]);
    for (const iteration of iterations) {
      assertSlug(iteration.id, 'game iteration id');
      assert(['accepted', 'needs-refinement', 'rejected'].includes(iteration.status), `game iteration ${iteration.id} has an invalid status`);
      validateImageAsset(resolvedCaseRoot, iteration, `game iteration ${iteration.id}`);
      assert(!hashes.has(iteration.sha256), `game iteration ${iteration.id} duplicates a reference, image iteration, or prior game iteration`);
      hashes.add(iteration.sha256);
    }
    const receiptPath = resolveContained(resolvedCaseRoot, roundTrip.promptReceipt, 'gameRoundTrip.promptReceipt');
    const receipt = readText(receiptPath);
    for (let index = 0; index < iterations.length; index += 1) {
      assert(receipt.includes(`## Round ${index + 1}`), `game prompt receipt omits round ${index + 1}`);
    }
    assert(includesFolded(receipt, roundTrip.subject), 'game prompt receipt omits the declared subject');
    return {
      iterations: iterations.length,
      uniqueAssets: hashes.size,
      assetRole: roundTrip.assetRole,
      deliverable: roundTrip.deliverable,
      promptReceipt: slash(path.relative(repoRoot, receiptPath)),
    };
  });

  gate(gates, 'game-round-trip-review-and-production-readiness', () => {
    const requiredAxes = validateAxisNames(value.gameRoundTrip?.requiredAxes, 'gameRoundTrip.requiredAxes');
    const missingProductionAxes = GAME_PRODUCTION_AXES.filter((axis) => !requiredAxes.includes(axis));
    assert(missingProductionAxes.length === 0, `game review omits production axes: ${missingProductionAxes.join(', ')}`);
    const iterations = value.gameRoundTrip.iterations;
    const accepted = iterations.filter((entry) => entry.status === 'accepted');
    const diagnostic = iterations.filter((entry) => entry.status === 'needs-refinement' || entry.status === 'rejected');
    assert(accepted.length >= value.acceptance.requiredAcceptedGameIterations, 'accepted game iteration count is below the gate');
    assert(diagnostic.length >= value.acceptance.requiredRejectedGameDiagnosticIterations, 'game diagnostic iteration count is below the gate');
    for (const iteration of iterations) validateStructuredReview(iteration.review, requiredAxes, `game iteration ${iteration.id}`);
    for (const iteration of accepted) {
      assert(requiredAxes.every((axis) => iteration.review.axes[axis].verdict === 'pass'), `accepted game iteration ${iteration.id} has a non-pass axis`);
      const aspectRatio = iteration.width / iteration.height;
      assert(Math.abs(aspectRatio - (16 / 9)) <= 0.02, `accepted game iteration ${iteration.id} is not a production-ready 16:9 keyframe`);
    }
    for (const iteration of diagnostic) {
      assert(requiredAxes.some((axis) => iteration.review.axes[axis].verdict !== 'pass'), `diagnostic game iteration ${iteration.id} does not record the reason for rejection`);
    }
    return {
      accepted: accepted.map((entry) => entry.id),
      diagnostics: diagnostic.map((entry) => entry.id),
      requiredAxes,
      productionAxesEnforced: GAME_PRODUCTION_AXES,
    };
  });

  gate(gates, 'ui-render-assets-and-responsive-evidence', () => {
    validateRepoArtifact(value.uiRoundTrip?.preview, 'uiRoundTrip.preview');
    const screenshots = value.uiRoundTrip?.screenshots;
    assert(Array.isArray(screenshots), 'uiRoundTrip.screenshots is required');
    const requiredViewports = new Set(value.acceptance.requiredUiViewports);
    for (const screenshot of screenshots) {
      validateImageAsset(resolvedCaseRoot, screenshot, `UI screenshot ${screenshot.id}`);
      assert(screenshot.viewport?.width === screenshot.width && screenshot.viewport?.height === screenshot.height, `UI screenshot ${screenshot.id} dimensions do not match viewport`);
      assert(screenshot.browserEvidence?.scrollWidth <= screenshot.viewport.width, `UI screenshot ${screenshot.id} has horizontal overflow`);
      requiredViewports.delete(screenshot.id);
    }
    assert(requiredViewports.size === 0, `missing UI viewports: ${[...requiredViewports].join(', ')}`);
    const wide = screenshots.find((entry) => entry.id === 'wide');
    const narrow = screenshots.find((entry) => entry.id === 'narrow');
    assert(wide?.browserEvidence?.consoleErrors === 0, 'wide UI browser run recorded console errors');
    assert(narrow?.browserEvidence?.titleFontSize === '42px', 'narrow display type correction is missing');
    assert(narrow.browserEvidence.primaryPageBottom <= narrow.viewport.height, 'narrow primary action is outside the initial viewport');
    assert(narrow.browserEvidence.focusVisibleOnPrimary === true, 'narrow primary action lacks visible focus evidence');
    assert(Array.isArray(narrow.browserEvidence.buttonTabIndexes) && narrow.browserEvidence.buttonTabIndexes.every((value) => value === 0), 'button tab order is not natural');
    assert(narrow.browserEvidence.reducedMotionRule === true, 'browser evidence does not contain reduced-motion support');
    return { viewports: screenshots.map((entry) => ({ id: entry.id, width: entry.width, height: entry.height, overflow: false })), focusVisible: true, reducedMotion: true };
  });

  gate(gates, 'ui-accessibility-contrast-and-motion', () => {
    assert(styleValidation?.metadata, 'style metadata must load before UI accessibility audit');
    const tokenPath = resolveContained(resolveContained(repoRoot, value.style.root, 'style.root'), styleValidation.metadata.files.resolvedTokens, 'style files.resolvedTokens');
    const tokens = readJson(tokenPath);
    const ratios = [];
    for (const pair of value.uiRoundTrip?.contrastPairs ?? []) {
      const foreground = dtcgColor(tokens.colors?.[pair.foreground], `colors.${pair.foreground}`);
      const background = dtcgColor(tokens.colors?.[pair.background], `colors.${pair.background}`);
      const ratio = contrastRatio(foreground, background);
      assert(ratio !== null && ratio >= pair.minimum, `contrast ${pair.foreground}/${pair.background} is ${ratio?.toFixed(2) ?? 'unavailable'}; requires ${pair.minimum}`);
      ratios.push({ pair: `${pair.foreground}/${pair.background}`, ratio: Number(ratio.toFixed(2)), minimum: pair.minimum });
    }
    assert(ratios.length >= 6, 'UI acceptance requires at least six semantic contrast pairs');
    assert(tokens.motion?.none?.$value?.value === 0 && tokens.motion.none.$value.unit === 'ms', 'motion.none must be 0ms');
    const previewCss = readText(resolveContained(resolveContained(repoRoot, value.style.root, 'style.root'), styleValidation.metadata.files.previewCss, 'style files.previewCss'));
    assert(previewCss.includes('@media (prefers-reduced-motion: reduce)'), 'generated preview CSS lacks reduced-motion handling');
    return { ratios, motionNone: '0ms' };
  });

  gate(gates, 'ui-structured-review', () => {
    const requiredAxes = validateAxisNames(value.uiRoundTrip?.requiredAxes, 'uiRoundTrip.requiredAxes');
    validateStructuredReview(value.uiRoundTrip?.review, requiredAxes, 'UI round-trip');
    assert(requiredAxes.every((axis) => value.uiRoundTrip.review.axes[axis].verdict === 'pass'), 'UI round-trip has a non-pass axis');
    return { requiredAxes };
  });

  gate(gates, 'final-acceptance', () => {
    const priorFailures = gates.filter((entry) => entry.status === 'fail');
    assert(priorFailures.length === 0, `prior gates failed: ${priorFailures.map((entry) => entry.id).join(', ')}`);
    assert(value.status === 'accepted', 'case is not marked accepted');
    return { status: 'accepted' };
  });

  const failures = gates.filter((entry) => entry.status === 'fail');
  return {
    schemaVersion: 1,
    format: 'devrules-image-style-evaluation-result',
    case: value.id ?? path.basename(resolvedCaseRoot),
    status: failures.length === 0 ? 'accepted' : 'rejected',
    gates,
    summary: { passed: gates.length - failures.length, failed: failures.length },
  };
}

function main(argv) {
  const options = parseArgs(argv);
  const caseIds = options.caseId ? [options.caseId] : loadCatalogCaseIds();
  const results = caseIds.map((caseId) => evaluateCase(resolveContained(casesRoot, caseId, 'case id')));
  const failed = results.filter((result) => result.status !== 'accepted');
  const output = {
    schemaVersion: 1,
    format: 'devrules-image-style-evaluation-run',
    status: failed.length === 0 ? 'accepted' : 'rejected',
    cases: results,
    summary: { accepted: results.length - failed.length, rejected: failed.length },
  };
  process.stdout.write(options.json ? `${JSON.stringify(output, null, 2)}\n` : renderText(output));
  if (failed.length > 0) process.exitCode = 1;
}

function parseArgs(argv) {
  const options = { json: false, caseId: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') options.json = true;
    else if (arg === '--case') {
      options.caseId = argv[++index];
      assertSlug(options.caseId, '--case');
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: node scripts/design-image-style-evaluation.mjs [--case <id>] [--json]\n');
      process.exit(0);
    } else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function loadCatalogCaseIds() {
  const catalog = readJson(path.join(casesRoot, 'catalog.json'));
  assert(catalog.schemaVersion === 1 && catalog.format === 'devrules-image-style-evaluation-catalog', 'evaluation catalog is invalid');
  assert(Array.isArray(catalog.cases) && catalog.cases.length > 0, 'evaluation catalog is empty');
  return catalog.cases.map((entry) => {
    assertSlug(entry.id, 'catalog case id');
    assert(entry.caseFile === `${entry.id}/case.json`, `catalog caseFile is stale for ${entry.id}`);
    return entry.id;
  });
}

function validateRepoArtifact(artifact, label) {
  assertObject(artifact, label);
  const file = resolveContained(repoRoot, artifact.path, `${label}.path`);
  assert(fs.statSync(file).isFile(), `${label} is not a file`);
  const digest = sha256(fs.readFileSync(file));
  assertDigest(artifact.sha256, `${label}.sha256`);
  assert(digest === artifact.sha256, `${label} sha256 is stale`);
  if (artifact.canonicalDigest !== undefined) {
    assertDigest(artifact.canonicalDigest, `${label}.canonicalDigest`);
    assert(canonicalDigest(readJson(file)) === artifact.canonicalDigest, `${label} canonical digest is stale`);
  }
  return file;
}

function validateImageAsset(root, asset, label) {
  assertObject(asset, label);
  const file = resolveContained(root, asset.path, `${label}.path`);
  const buffer = fs.readFileSync(file);
  assertDigest(asset.sha256, `${label}.sha256`);
  assert(sha256(buffer) === asset.sha256, `${label} sha256 is stale`);
  const inspected = inspectImageBuffer(buffer, file);
  assert(inspected.format === asset.format, `${label} format is stale`);
  assert(inspected.width === asset.width && inspected.height === asset.height, `${label} dimensions are stale`);
  assert(inspected.warnings.length === 0, `${label} has inspection warnings: ${inspected.warnings.map((entry) => entry.code).join(', ')}`);
  return inspected;
}

function validateStructuredReview(review, requiredAxes, label) {
  assertObject(review, `${label}.review`);
  assert(review.reviewer === 'native-vision-structured', `${label} reviewer must be native-vision-structured`);
  assertObject(review.axes, `${label}.review.axes`);
  for (const axis of requiredAxes) {
    const result = review.axes[axis];
    assertObject(result, `${label}.review.axes.${axis}`);
    assert(VERDICTS.has(result.verdict), `${label} axis ${axis} has an invalid verdict`);
    assert(typeof result.evidence === 'string' && result.evidence.trim().length >= 24, `${label} axis ${axis} requires concrete evidence`);
  }
}

function validateAxisNames(value, label) {
  assert(Array.isArray(value) && value.length > 0, `${label} is required`);
  const axes = new Set();
  for (const axis of value) {
    assert(typeof axis === 'string' && /^[a-z][A-Za-z]+$/.test(axis), `${label} contains an invalid axis`);
    assert(!axes.has(axis), `${label} contains duplicate axis ${axis}`);
    axes.add(axis);
  }
  return [...axes];
}

function dtcgColor(token, label) {
  const value = token?.$value;
  assert(value?.colorSpace === 'srgb', `${label} must be an sRGB DTCG color`);
  assert(Array.isArray(value.components) && value.components.length === 3, `${label} requires three sRGB components`);
  assert(value.components.every((component) => Number.isFinite(component) && component >= 0 && component <= 1), `${label} components must be in 0..1`);
  return { r: value.components[0] * 255, g: value.components[1] * 255, b: value.components[2] * 255, a: Number.isFinite(value.alpha) ? value.alpha : 1 };
}

function resolveContained(root, relative, label) {
  assert(typeof relative === 'string' && relative.length > 0, `${label} is required`);
  assert(!path.isAbsolute(relative), `${label} must be relative`);
  const base = path.resolve(root);
  const resolved = path.resolve(base, relative);
  const relation = path.relative(base, resolved);
  assert(relation !== '..' && !relation.startsWith(`..${path.sep}`) && !path.isAbsolute(relation), `${label} escapes its root`);
  assert(fs.existsSync(resolved), `${label} does not exist: ${slash(path.relative(repoRoot, resolved))}`);
  const realBase = fs.realpathSync(base);
  const realResolved = fs.realpathSync(resolved);
  const realRelation = path.relative(realBase, realResolved);
  assert(realRelation !== '..' && !realRelation.startsWith(`..${path.sep}`) && !path.isAbsolute(realRelation), `${label} resolves outside its root`);
  return realResolved;
}

function gate(target, id, check) {
  try {
    target.push({ id, status: 'pass', evidence: check() ?? null });
  } catch (error) {
    target.push({ id, status: 'fail', error: error instanceof Error ? error.message : String(error) });
  }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`cannot read JSON ${slash(path.relative(repoRoot, file))}: ${error.message}`); }
}

function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function includesFolded(text, phrase) {
  return fold(text).includes(fold(phrase));
}

function fold(value) {
  return String(value).normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim();
}

function assertDigest(value, label) {
  assert(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value), `${label} must be a lowercase sha256 digest`);
}

function assertSlug(value, label) {
  assert(typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), `${label} must be a lowercase slug`);
}

function assertObject(value, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function slash(value) {
  return value.split(path.sep).join('/');
}

function renderText(output) {
  const lines = [`[design-image-style-evaluation] ${output.status.toUpperCase()}`];
  for (const result of output.cases) {
    lines.push(`  ${result.case}: ${result.status} (${result.summary.passed} passed, ${result.summary.failed} failed)`);
    for (const failure of result.gates.filter((entry) => entry.status === 'fail')) lines.push(`    - ${failure.id}: ${failure.error}`);
  }
  return `${lines.join('\n')}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    process.stderr.write(`[design-image-style-evaluation] ERROR: ${error.message}\n`);
    process.exitCode = 1;
  }
}
