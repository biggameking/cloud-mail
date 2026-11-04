#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import {
  appleAppStoreCreativeCommandFailed,
  runAppleAppStoreCreativeCommand,
} from './devrules-lib/apple-app-store-creative-command.mjs';
import { auditCreativePlan } from './devrules-lib/apple-app-store-creative-plan.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';

const TEMPLATE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])));
  return Buffer.concat([length, typeBuffer, data, checksum]);
}

function fixturePng(width, height, alpha = false) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = alpha ? 6 : 2;
  const row = Buffer.alloc(1 + width * (alpha ? 4 : 3), 128);
  row[0] = 0;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    pngChunk('IHDR', header),
    pngChunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function write(root, relative, content) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content);
  return target;
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

async function initRepo(root) {
  await fs.mkdir(root, { recursive: true });
  await runGit(root, ['init', '--initial-branch=main']);
  await runGit(root, ['config', 'user.name', 'devrules selftest']);
  await runGit(root, ['config', 'user.email', 'devrules@example.invalid']);
  await write(root, 'README.md', '# Fixture\n');
  await runGit(root, ['add', 'README.md']);
  await runGit(root, ['commit', '-m', 'chore: fixture']);
}

function basePlan() {
  const copyRows = [
    ['Reduce scattered work', 'When information lives in too many places', 'Keep the important context together', 'A single record-based workspace', 'Overview shows the real product home and its records', 'Keep the important work together', 'Bring the details you need into one focused place.'],
    ['Rigid tools do not fit every workflow', 'When a new project needs a different kind of record', 'Shape the system around the work', 'Custom collections, fields, and rules', 'The real collection builder shows editable structure', 'Shape the system around your work', 'Create the collections and fields that fit each workflow.'],
    ['Important details are hard to find', 'When a record list grows beyond a quick scan', 'Find and update the right record quickly', 'Search, tags, filters, and editable records', 'The real records screen shows list management controls', 'Find the record that matters', 'Search, filter, tag, and update details without losing context.'],
    ['Related information stays disconnected', 'When one record depends on another', 'See the full context in one place', 'Typed relationships between records', 'The real relationships view shows linked records', 'Keep every relationship in view', 'Link related records so the full picture stays connected.'],
    ['One view cannot answer every question', 'When the same data needs different perspectives', 'Choose the view that matches the question', 'Focused views, dashboards, and charts', 'The real chart-management screen shows a data visualization', 'See your data your way', 'Build a view around the question you want to answer.'],
    ['Small data issues become expensive later', 'When missing or inconsistent details accumulate', 'Catch problems before they spread', 'Data-quality checks and settings', 'The real settings screen shows product configuration and quality controls', 'Keep your data ready to trust', 'Spot missing details and inconsistencies before they become blockers.'],
  ];
  const pages = Array.from({ length: 6 }, (_, index) => {
    const page = index + 1;
    return {
      id: `page-${page}`,
      order: page,
      conversionJob: `conversion job ${page}`,
      support: '',
      painPoint: copyRows[index][0],
      scenario: copyRows[index][1],
      userNeed: copyRows[index][2],
      shippedFeature: copyRows[index][3],
      proofSurface: copyRows[index][4],
      headline: copyRows[index][5],
      subhead: copyRows[index][6],
      copyStatus: 'approved',
      evidenceStatus: 'ready',
      captureEvidence: [{
        ref: `captures/hero-${index + 1}.png`, locale: 'en-US', appUiLocale: 'en-US', systemUiLocale: 'en-US',
        buildRef: 'fixture', deviceRef: 'fixture-device', screenCoverage: 'complete-screen',
        proofSurface: copyRows[index][4], featureState: `feature state ${page}`,
      }],
      claimIds: [`claim-${page}`],
      heroAssetIds: [`asset-${page}`],
      visualInference: `visible proof ${page}`,
      composition: ['full-bleed', 'complete-device', 'ordered-frames'][index % 3],
      phoneTreatment: index % 3 === 1 ? 'device' : 'full-bleed',
      deviceCoherenceRule: index % 3 === 1 ? 'complete shell and screen remain visible' : '',
      heroFitness: {
        attractiveAtThumbnail: true,
        claimVisibleWithoutCopy: true,
        distinct: true,
        coherentDevice: true,
        causalFit: true,
        reviewNote: `hero ${page} proves its one promise`,
      },
    };
  });
  return {
    schemaVersion: 1,
    recordType: 'apple-app-store-product-page-creative',
    project: { id: 'fixture', displayName: 'Fixture', repository: '.' },
    campaign: { id: 'fixture-en-us', locale: 'en-US', deviceClass: 'iphone-6.9', intent: 'default-product-page', baseline: { kind: 'candidate', sourceCommit: 'fixture', capturedAt: '2026-08-01' } },
    boundaries: { localOnly: true, providerMutation: false, generatedProductUIAllowed: false },
    policySnapshot: {
      checkedAt: '2026-08-01',
      validUntil: '2099-08-01',
      sources: [
        { id: 'screenshots', kind: 'screenshot-specifications', url: 'https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/' },
        { id: 'page', kind: 'product-page-guidance', url: 'https://developer.apple.com/app-store/product-page/' },
        { id: 'review', kind: 'app-review-guidelines', url: 'https://developer.apple.com/app-store/review/guidelines/' },
      ],
      screenshots: { minimumCount: 1, maximumCount: 10, allowedDimensions: [[2, 3]], formats: ['png'], alphaAllowed: false },
      preview: { minimumDurationSeconds: 15, maximumDurationSeconds: 30, maximumFramesPerSecond: 30, allowedDimensions: [[886, 1920]], formats: ['mov', 'mp4'] },
    },
    productTruth: {
      sources: Array.from({ length: 6 }, (_, index) => ({ id: `truth-${index + 1}`, kind: index === 5 ? 'runtime' : 'code', ref: `Sources/Feature${index + 1}.swift` })),
      claims: Array.from({ length: 6 }, (_, index) => ({ id: `claim-${index + 1}`, text: `Shipped claim ${index + 1}`, userOutcome: `User outcome ${index + 1}`, shippedMechanism: `Implemented mechanism ${index + 1}`, status: 'shipped', availability: index === 5 ? 'paid' : 'free', evidenceRefs: [`truth-${index + 1}`], visualProof: `Real app state ${index + 1}` })),
    },
    copy: {
      sourceLocale: 'en-US',
      status: 'approved',
      confirmedStoryIds: pages.map((page) => page.id),
      alignmentModel: ['painPoint', 'scenario', 'userNeed', 'shippedFeature', 'proofSurface', 'headline', 'subhead'],
      approval: { copy: 'approved', sourceLocaleCreative: 'pending', localizedCreative: 'blocked' },
      localization: { mode: 'source-locale-first', sourceLocale: 'en-US', targetLocales: ['de-DE'], rawUiPolicy: 'strict-locale-match' },
    },
    references: [{ id: 'reference-1', sourceRef: 'references/category-page.png', observations: ['large headline', 'single hero'], portableRules: ['one promise per page'], rightsUse: 'study-only' }],
    assets: Array.from({ length: 6 }, (_, index) => ({ id: `asset-${index + 1}`, sourceType: 'app-capture', role: 'hero', sourceRef: `captures/hero-${index + 1}.png`, rightsStatus: 'app-output', generatedProductUI: false, claimIds: [`claim-${index + 1}`], fitness: { thumbnailAttractive: true, causalFit: true, distinct: true, privacySafe: true, currentBaseline: true, reviewNote: `recognizable and attractive hero ${index + 1}` } })),
    storyboard: { recommendedPageRange: [6, 8], firstThreeContract: { whatItIsPageId: 'page-1', whatItDoesPageId: 'page-2', whyCarePageId: 'page-3' }, pages },
    visualSystem: {
      referenceBarPageIds: ['page-1', 'page-2'],
      typography: { displayFamily: 'Fixture Display', supportFamily: 'Fixture Sans', headlineSizeRange: [120, 180], supportSizeRange: [42, 56] },
      color: { palette: ['#111111', '#ff6600', '#ffffff'], contrastRule: 'WCAG-readable and thumbnail-visible' },
      grid: { safeArea: { top: 120, side: 90 }, headlineZone: 'top third', heroZone: 'remaining two thirds', footerPolicy: 'omit unless essential' },
      device: { shellRule: 'complete shell when device is promised', cropRule: 'full bleed is intentional', perspectiveRule: 'tilt only as accent', shadowRule: 'one restrained shadow' },
      compositionGrammar: ['full-bleed', 'complete-device', 'ordered-frames'],
      maximumAdjacentSameComposition: 2,
      screenshotTreatment: {
        mode: 'screenshot-led',
        outerCanvas: 'square',
        rawUiCoverageRange: [0.6, 0.8],
        screenTreatment: 'rounded-screen-or-complete-device-shell',
        localeGate: 'strict-locale-match',
        forbiddenDecorations: ['black-frame', 'left-accent-bar', 'redundant-page-number'],
      },
    },
    appPreview: { status: 'not-planned', durationSeconds: 0, width: 0, height: 0, framesPerSecond: 0, footagePolicy: 'real-app-capture-only', shots: [], output: null },
    review: {
      selfCritiqueRounds: [{ reviewedAt: '2026-08-01', findings: ['page four was too dense'], changes: ['reduced page four to one hero'], evidenceRefs: ['reviews/contact-v1.png', 'reviews/contact-v2.png'] }],
      surfaces: {
        fullSize: { status: 'passed', evidenceRefs: ['reviews/full-size.md'] },
        thumbnail: { status: 'passed', evidenceRefs: ['reviews/thumbnail.png'] },
        contactSheet: { status: 'passed', evidenceRefs: ['reviews/contact.png'] },
      },
      roles: ['creative-director', 'product-marketer', 'visual-designer', 'product-truth', 'rights-release'],
    },
    outputs: { posters: [], contactSheet: null, thumbnailSheet: null, provenanceManifest: '', generationManifest: '', visualAuditReport: '', reproducibilityReceipt: '', hashes: {} },
    freeze: { acceptedPages: [] },
  };
}

async function attachOutputs(repo, plan) {
  const image = fixturePng(2, 3);
  for (const relative of [
    'reviews/contact-v1.png',
    'reviews/contact-v2.png',
    'reviews/full-size.md',
    'reviews/thumbnail.png',
    'reviews/contact.png',
  ]) await write(repo, relative, relative.endsWith('.png') ? image : Buffer.from('review evidence\n'));
  for (let index = 0; index < plan.storyboard.pages.length; index += 1) {
    await write(repo, `captures/hero-${index + 1}.png`, image);
  }
  for (let index = 0; index < plan.storyboard.pages.length; index += 1) {
    const relative = `output/page-${index + 1}.png`;
    await write(repo, relative, image);
    plan.outputs.posters.push({ pageId: `page-${index + 1}`, path: relative, sha256: sha256(image) });
  }
  const files = {
    contactSheet: 'output/contact-sheet.png',
    thumbnailSheet: 'output/thumbnail-sheet.png',
    provenanceManifest: 'output/provenance.json',
    generationManifest: 'output/generation.json',
    visualAuditReport: 'output/visual-audit.md',
    reproducibilityReceipt: 'output/reproducibility.json',
  };
  for (const [key, relative] of Object.entries(files)) {
    const content = key === 'contactSheet' || key === 'thumbnailSheet' ? image : Buffer.from(`${key}\n`, 'utf8');
    await write(repo, relative, content);
    if (key === 'contactSheet' || key === 'thumbnailSheet') plan.outputs[key] = { path: relative, sha256: sha256(content) };
    else {
      plan.outputs[key] = relative;
      plan.outputs.hashes[key] = sha256(content);
    }
  }
  plan.freeze.acceptedPages = plan.outputs.posters.slice(0, 2).map((poster) => ({ pageId: poster.pageId, sha256: poster.sha256 }));
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-apple-creative-'));
  try {
    await initRepo(root);

    const incomplete = basePlan();
    incomplete.storyboard.firstThreeContract.whatItIsPageId = 'page-2';
    incomplete.assets[0].generatedProductUI = true;
    incomplete.assets[1].sourceType = 'generated-input';
    const failedPreflight = await auditCreativePlan(incomplete, { repo: root, stage: 'preflight' });
    assert.equal(failedPreflight.status, 'failed');
    assert.ok(failedPreflight.issues.some((entry) => entry.code === 'first-three-order'));
    assert.ok(failedPreflight.issues.some((entry) => entry.code === 'generated-product-ui'));
    assert.ok(failedPreflight.issues.some((entry) => entry.code === 'generated-input-recapture'));

    const previewWithoutPolicy = basePlan();
    previewWithoutPolicy.appPreview.status = 'planned';
    const previewPreflight = await auditCreativePlan(previewWithoutPolicy, { repo: root, stage: 'preflight' });
    assert.ok(previewPreflight.issues.some((entry) => entry.code === 'policy-preview-source-missing'));

    const copyFailure = basePlan();
    copyFailure.storyboard.pages[0].subhead = '';
    const failedCopy = await auditCreativePlan(copyFailure, { repo: root, stage: 'preflight' });
    assert.ok(failedCopy.issues.some((entry) => entry.code === 'copy-page-field'));

    const copyParityFailure = basePlan();
    copyParityFailure.copy.confirmedStoryIds[1] = 'page-3';
    const failedCopyParity = await auditCreativePlan(copyParityFailure, { repo: root, stage: 'preflight' });
    assert.equal(failedCopyParity.status, 'failed');
    assert.ok(failedCopyParity.issues.some((entry) => entry.code === 'copy-storyboard-parity'));

    const variableCountPlan = basePlan();
    variableCountPlan.storyboard.pages = variableCountPlan.storyboard.pages.slice(0, 5);
    variableCountPlan.copy.confirmedStoryIds = variableCountPlan.copy.confirmedStoryIds.slice(0, 5);
    const variableCountPreflight = await auditCreativePlan(variableCountPlan, { repo: root, stage: 'preflight' });
    assert.equal(variableCountPreflight.status, 'passed', JSON.stringify(variableCountPreflight.issues, null, 2));

    const copyApprovalFailure = basePlan();
    copyApprovalFailure.copy.status = 'in-review';
    const failedCopyApproval = await auditCreativePlan(copyApprovalFailure, { repo: root, stage: 'preflight' });
    assert.equal(failedCopyApproval.status, 'failed');
    assert.ok(failedCopyApproval.issues.some((entry) => entry.code === 'copy-not-approved'));

    const localeFailure = basePlan();
    localeFailure.storyboard.pages[0].captureEvidence[0].appUiLocale = 'de-DE';
    const failedLocale = await auditCreativePlan(localeFailure, { repo: root, stage: 'preflight' });
    assert.ok(failedLocale.issues.some((entry) => entry.code === 'copy-locale-mismatch'));

    const captureEvidenceFailure = basePlan();
    captureEvidenceFailure.storyboard.pages[0].captureEvidence[0].screenCoverage = 'partial-screen';
    captureEvidenceFailure.storyboard.pages[0].captureEvidence[0].proofSurface = 'generic settings screen';
    const failedCaptureEvidence = await auditCreativePlan(captureEvidenceFailure, { repo: root, stage: 'preflight' });
    assert.ok(failedCaptureEvidence.issues.some((entry) => entry.code === 'copy-capture-screen-incomplete'));
    assert.ok(failedCaptureEvidence.issues.some((entry) => entry.code === 'copy-proof-surface-mismatch'));

    const treatmentFailure = basePlan();
    treatmentFailure.visualSystem.screenshotTreatment.screenTreatment = 'black-frame';
    treatmentFailure.visualSystem.screenshotTreatment.outerCanvas = 'rounded';
    const failedTreatment = await auditCreativePlan(treatmentFailure, { repo: root, stage: 'preflight' });
    assert.ok(failedTreatment.issues.some((entry) => entry.code === 'screenshot-treatment-corners'));
    assert.ok(failedTreatment.issues.some((entry) => entry.code === 'screenshot-treatment-canvas'));

    const legacyPlan = basePlan();
    delete legacyPlan.copy;
    delete legacyPlan.visualSystem.screenshotTreatment;
    const legacyPreflight = await auditCreativePlan(legacyPlan, { repo: root, stage: 'preflight' });
    assert.equal(legacyPreflight.status, 'passed');

    const plan = basePlan();
    const preflight = await auditCreativePlan(plan, { repo: root, stage: 'preflight' });
    assert.equal(preflight.status, 'passed');

    const captureImage = fixturePng(2, 3);
    for (let index = 0; index < plan.storyboard.pages.length; index += 1) {
      await write(root, `captures/hero-${index + 1}.png`, captureImage);
    }

    const capturePlan = basePlan();
    capturePlan.storyboard.pages[2].evidenceStatus = 'capture-needed';
    capturePlan.storyboard.pages[2].captureEvidence = [{ ref: 'captures/old-partial.png', locale: 'zh-Hans' }];
    const capture = await auditCreativePlan(capturePlan, { repo: root, stage: 'capture' });
    assert.equal(capture.status, 'capture-needed');
    assert.equal(capture.summary.errors, 0);
    assert.deepEqual(capture.captureGaps.map((gap) => gap.pageId), ['page-3']);
    assert.equal(appleAppStoreCreativeCommandFailed('audit', {
      status: 'capture-needed',
      audit: { stage: 'capture' },
    }), false, 'a capture gap is actionable work, not a failed capture-stage command');

    const missingCapturePlan = basePlan();
    missingCapturePlan.storyboard.pages[0].captureEvidence[0].ref = 'captures/not-current.png';
    const missingCapture = await auditCreativePlan(missingCapturePlan, { repo: root, stage: 'capture' });
    assert.equal(missingCapture.status, 'capture-needed');
    assert.equal(missingCapture.summary.errors, 0);
    assert.deepEqual(missingCapture.captureGaps.map((gap) => gap.pageId), ['page-1']);
    assert.match(missingCapture.captureGaps[0].action, /recapture/);

    const incompleteFinal = basePlan();
    incompleteFinal.storyboard.pages[3].evidenceStatus = 'capture-needed';
    incompleteFinal.storyboard.pages[3].captureEvidence = [];
    await attachOutputs(root, incompleteFinal);
    const failedFinalEvidence = await auditCreativePlan(incompleteFinal, { repo: root, stage: 'final' });
    assert.equal(failedFinalEvidence.status, 'failed');
    assert.ok(failedFinalEvidence.issues.some((entry) => entry.code === 'page-evidence-not-ready'));
    assert.ok(failedFinalEvidence.issues.some((entry) => entry.code === 'page-capture-missing'));

    await attachOutputs(root, plan);
    const final = await auditCreativePlan(plan, { repo: root, stage: 'final' });
    assert.equal(final.status, 'passed', JSON.stringify(final.issues, null, 2));

    const alphaImage = fixturePng(2, 3, true);
    await write(root, plan.outputs.posters[0].path, alphaImage);
    plan.outputs.posters[0].sha256 = sha256(alphaImage);
    plan.freeze.acceptedPages[0].sha256 = sha256(alphaImage);
    const alphaFailure = await auditCreativePlan(plan, { repo: root, stage: 'final' });
    assert.ok(alphaFailure.issues.some((entry) => entry.code === 'output-image-alpha'));
    const opaqueImage = fixturePng(2, 3);
    await write(root, plan.outputs.posters[0].path, opaqueImage);
    plan.outputs.posters[0].sha256 = sha256(opaqueImage);
    plan.freeze.acceptedPages[0].sha256 = sha256(opaqueImage);

    plan.freeze.acceptedPages[0].sha256 = '0'.repeat(64);
    const frozenDrift = await auditCreativePlan(plan, { repo: root, stage: 'final' });
    assert.ok(frozenDrift.issues.some((entry) => entry.code === 'freeze-hash'));

    const dryRun = await runAppleAppStoreCreativeCommand('init', { repo: root, campaign: 'command-fixture', templateRoot: TEMPLATE_ROOT });
    assert.equal(dryRun.status, 'dry-run');
    assert.equal(await fs.stat(path.join(root, dryRun.plan)).catch(() => null), null);
    const applied = await runAppleAppStoreCreativeCommand('init', { repo: root, campaign: 'command-fixture', templateRoot: TEMPLATE_ROOT, apply: true });
    assert.equal(applied.status, 'applied');
    const repeated = await runAppleAppStoreCreativeCommand('init', { repo: root, campaign: 'command-fixture', templateRoot: TEMPLATE_ROOT, apply: true });
    assert.equal(repeated.status, 'exists');
    const rendered = await runAppleAppStoreCreativeCommand('render', { repo: root, campaign: 'command-fixture', templateRoot: TEMPLATE_ROOT, apply: true, stage: 'preflight' });
    assert.equal(rendered.status, 'failed');
    assert.ok(await fs.stat(path.join(root, 'docs/app-store/creative/command-fixture/generated/creative-audit.json')));

    console.log('apple app store creative selftest: PASS');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

await main();
