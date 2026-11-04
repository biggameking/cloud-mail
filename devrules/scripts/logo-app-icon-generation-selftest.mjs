#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { auditLogoAppIconAuthority } from './logo-app-icon-authority-audit.mjs';
import { validateLogoAppIconProvenance } from './devrules-lib/logo-app-icon-provenance.mjs';
import { compileLogoIpMascotPlan } from './devrules-lib/logo-ip-mascot-prompt.mjs';

const root = path.resolve(import.meta.dirname, '..');
const rule = await fs.readFile(path.join(root, 'rules', 'logo-app-icon-generation.md'), 'utf8');
const workflow = await fs.readFile(path.join(root, 'workflows', 'logo-app-icon-generation.md'), 'utf8');
const productLifecycle = (await fs.readFile(path.join(root, 'workflows', 'product-development-lifecycle.md'), 'utf8'))
  + (await fs.readFile(path.join(root, 'workflows', 'product-lifecycle-phase-profiles.md'), 'utf8'));
const brief = await fs.readFile(path.join(root, 'templates', 'design', 'logo-app-icon-brief.md'), 'utf8');
const identityFramework = await fs.readFile(path.join(root, 'templates', 'design', 'product-identity-reasoning.md'), 'utf8');
const mascotProfile = await fs.readFile(path.join(root, 'templates', 'design', 'logo-ip-mascot-profile.md'), 'utf8');
const mascotPlan = JSON.parse(await fs.readFile(path.join(root, 'templates', 'design', 'logo-ip-mascot-plan.template.json'), 'utf8'));
const mascotLicense = await fs.readFile(path.join(root, 'templates', 'design', 'logo-ip-mascot-profile.MIT.txt'), 'utf8');
assert.match(rule, /Product\/software[\s\S]*Game/);
assert.match(rule, /creativeSourceCount/);
assert.match(rule, /programmatic shape assembly/);
assert.match(rule, /Active Identity Authority And Reopening/);
assert.match(rule, /Outer-Boundary Contract/);
assert.match(rule, /Universal App-Icon Invariants/);
assert.match(rule, /Anti-reference handling/);
assert.match(rule, /Bounded polish gate/);
assert.match(rule, /Downstream Artifact And Preview Boundary/);
assert.match(rule, /Alpha And Edge Integrity/);
assert.match(rule, /Canvas, editor, thumbnail/);
assert.match(rule, /exact saved standalone path/);
assert.match(rule, /Unexpected partial transparency/);
assert.match(rule, /square export canvas is not automatically the icon's visible outer shape/);
assert.match(rule, /deterministic crop, translation, alpha-mask, resize/);
assert.match(rule, /Optional IP Mascot Profile/);
assert.match(workflow, /product-software[\s\S]*game/);
assert.match(workflow, /image-model editing/);
assert.match(workflow, /Authority Reset Before Generation/);
assert.match(workflow, /logo-app-icon-authority-audit\.mjs/);
assert.match(workflow, /boundary contract/);
assert.match(workflow, /contrasting background/);
assert.match(workflow, /logo-ip-mascot-prompt\.mjs/);
assert.match(workflow, /raw-integrity gate/);
assert.match(workflow, /Selected-base polish pass/);
assert.match(workflow, /Canvas\/editor\/preview/);
assert.match(workflow, /Final artifact readback gate/);
assert.match(workflow, /actual saved output/);
assert.match(workflow, /alpha\/edge gate/);
assert.match(productLifecycle, /brand work through[\s\S]*logo-app-icon-generation\.md/);
assert.match(brief, /Product\/software branch[\s\S]*Game branch/);
assert.match(brief, /Optional IP mascot profile/);
assert.match(brief, /Authority Lifecycle \(mandatory\)/);
assert.match(brief, /ARCHIVE ONLY \/ NOT ACTIVE AUTHORITY/);
assert.match(brief, /Geometry \/ boundary contract/);
assert.match(brief, /Reference-role ledger/);
assert.match(brief, /Hard artifact prohibitions/);
assert.match(brief, /Canvas\/editor\/preview artifact/);
assert.match(brief, /Final standalone artifact path and SHA-256 readback/);
assert.match(brief, /Final saved-output readback/);
assert.match(brief, /Alpha \/ edge integrity contract/);
assert.match(identityFramework, /product truth[\s\S]*visual mechanism[\s\S]*memory hook/i);
assert.match(identityFramework, /standalone candidates[\s\S]*presentation-only board/i);
assert.match(identityFramework, /Resolve the product surface[\s\S]*rounded-rectangle icon[\s\S]*simplicity budget/i);
assert.match(identityFramework, /Calibrate against mature sibling identities without importing complexity[\s\S]*Flat geometry is allowed/i);
assert.match(workflow, /current product UI may be a strong visual authority[\s\S]*own silhouette/i);
assert.match(workflow, /Resolve the product surface[\s\S]*rounded-rectangle icon[\s\S]*Clarity and small-size recall/i);
assert.match(workflow, /small reference-calibration note[\s\S]*clear icon/i);
assert.match(rule, /existing UI is a visual-DNA reference only[\s\S]*status glyph/i);
assert.match(rule, /Surface Contract: App Icon Is Not A Bare Logo[\s\S]*one dominant silhouette/i);
assert.match(rule, /Active User Constraint And Authority Conflict[\s\S]*stale project descriptions[\s\S]*re-approves/i);
assert.match(rule, /clarity, memorability, and optical balance/i);
assert.match(rule, /product-specific core idea[\s\S]*substitution test[\s\S]*Generic/);
assert.match(rule, /Concept Before Geometry[\s\S]*generic glyph[\s\S]*hard-code a guessed letterform/i);
assert.match(rule, /Raw Candidate Integrity Gate[\s\S]*stray pixels[\s\S]*white mattes[\s\S]*32 px and 64 px/i);
assert.match(rule, /Visible Generation Stop Condition[\s\S]*one independent generation call at a time[\s\S]*stop the current run/i);
assert.match(identityFramework, /substitution test[\s\S]*Generic/);
assert.match(identityFramework, /Current user constraints outrank stale project recipes[\s\S]*old project briefs[\s\S]*re-approves/i);
assert.match(identityFramework, /Universal identity gates/);
assert.match(identityFramework, /anti-references in the rejection\/evidence role only/);
assert.match(identityFramework, /one\s+candidate per call[\s\S]*first hard failure/i);
assert.match(workflow, /product-specific ownership[\s\S]*same shape/);
assert.match(workflow, /one candidate per call[\s\S]*stop the current generation run/i);
assert.match(brief, /Primary product surface[\s\S]*App Icon composition[\s\S]*simplicity budget/i);
assert.match(mascotProfile, /acb834c717bcd0a487c49732d08397ba280d690b/);
assert.match(mascotProfile, /32 × 32/);
assert.match(mascotLicense, /Copyright \(c\) 2026 s1dashu/);

const compiledMascots = compileLogoIpMascotPlan(mascotPlan);
assert.equal(compiledMascots.status, 'pass');
assert.equal(compiledMascots.candidateCount, 6);
assert.equal(compiledMascots.productContext, mascotPlan.productContext);
assert.deepEqual(compiledMascots.candidates.map((candidate) => candidate.label), ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
assert.deepEqual(compiledMascots.candidates.slice(0, 2).map((candidate) => candidate.corner), ['lower-left', 'lower-right']);
assert.deepEqual(compiledMascots.candidates[0].characterColors, ['warm sand', 'deep ink blue']);
assert.equal(compiledMascots.candidates[0].semanticColorCount, 3);
for (const candidate of compiledMascots.candidates) {
  assert.doesNotMatch(candidate.prompt, /\b(?:logo|brand|app icon|icon asset)\b/i);
  assert.match(candidate.prompt, /32 × 32/);
  assert.match(candidate.prompt, /semantic color families/);
}
const invalidMascotPlan = structuredClone(mascotPlan);
invalidMascotPlan.cornerSequence = ['center'];
assert.equal(compileLogoIpMascotPlan(invalidMascotPlan).status, 'blocked');
assert.match(compileLogoIpMascotPlan(invalidMascotPlan).issues.map((issue) => issue.path).join('\n'), /cornerSequence/);

const hash = 'a'.repeat(64);
const derivativeHash = 'b'.repeat(64);
function validRecord(productType = 'product-software') {
  return {
    schemaVersion: 1,
    recordType: 'devrules-logo-app-icon-provenance',
    productType,
    assetFamily: 'coordinated-family',
    selectedMaster: {
      path: 'assets/brand/master.png', sha256: hash, origin: 'image-generation-model', creativeSourceCount: 1,
      generationCapability: 'host-image-generation', promptReference: 'docs/brand/prompt-record.md', parentSha256: null,
      rightsNotes: 'original generation with no unlicensed source assets',
    },
    design: {
      coreIdea: 'one clear orbit', memoryHook: 'broken ring silhouette', crossPlatformCoreShape: true,
      gameFeatureSignal: productType === 'game' ? 'time-loop mechanic' : null,
    },
    boundaryContract: {
      exportCanvas: 'square 1024x1024', outerSilhouette: 'full-bleed rounded rectangle',
      outerBoundaryMode: 'full-bleed', innerContainer: 'none',
      outsideSilhouette: 'same-surface with explicit corner treatment',
      platformMask: 'separate OS mask preview', proofReference: 'contrasting-background-1-to-1.png',
    },
    derivatives: [{
      path: 'assets/brand/final.svg', sha256: derivativeHash, sourceSha256: hash,
      operations: ['faithful-vector-trace', 'platform-format-export'], target: 'brand-master',
    }],
    quality: {
      singleCoreIdea: true, silhouetteDistinct: true, negativeSpaceIntentional: true, opticalBalance: true,
      smallSizeRecognition: true, shortExposureMemorable: true, monochromeValid: true, contrastValid: true,
      exactLettering: true, differentiated: true, platformPackagingCurrent: true, realExportsInspected: true,
      productSoftwareRestrainedDetail: productType === 'product-software' ? true : null,
      gameFocalHierarchy: productType === 'game' ? true : null,
      gameSmallSizeFeatureSignal: productType === 'game' ? true : null,
    },
  };
}

assert.equal(validateLogoAppIconProvenance(validRecord()).valid, true);
assert.equal(validateLogoAppIconProvenance(validRecord('game')).valid, true);
const missingBoundaryContract = validRecord();
delete missingBoundaryContract.boundaryContract;
assert.match(validateLogoAppIconProvenance(missingBoundaryContract).issues.map((issue) => issue.path).join('\n'), /boundaryContract/);
const composite = validRecord();
composite.selectedMaster.creativeSourceCount = 2;
assert.match(validateLogoAppIconProvenance(composite).issues.map((issue) => issue.message).join('\n'), /creative compositing is prohibited/);
const disallowedOperation = validRecord();
disallowedOperation.derivatives[0].operations = ['collage'];
assert.match(validateLogoAppIconProvenance(disallowedOperation).issues.map((issue) => issue.message).join('\n'), /not an allowed technical derivation/);
const wrongMaster = validRecord();
wrongMaster.derivatives[0].sourceSha256 = 'c'.repeat(64);
assert.match(validateLogoAppIconProvenance(wrongMaster).issues.map((issue) => issue.message).join('\n'), /must equal the selected master/);
const softwareWithoutRestraint = validRecord();
softwareWithoutRestraint.quality.productSoftwareRestrainedDetail = false;
assert.match(validateLogoAppIconProvenance(softwareWithoutRestraint).issues.map((issue) => issue.path).join('\n'), /productSoftwareRestrainedDetail/);
const gameWithoutSignal = validRecord('game');
gameWithoutSignal.design.gameFeatureSignal = '';
assert.match(validateLogoAppIconProvenance(gameWithoutSignal).issues.map((issue) => issue.path).join('\n'), /gameFeatureSignal/);

const reopenedBrief = '# Logo / App Icon Brief\n\n'
  + '- Lifecycle status: reopened\n'
  + '- Current authority path: docs/brand/app-icon/README.md\n'
  + '- Historical record path: docs/brand/app-icon/GENERATION-LOG.md\n'
  + '- Current selected master: none\n'
  + '- Active prompt/reference paths only: docs/brand/ui-reference.md\n'
  + '## Contract\n'
  + '- Anti-reference: rejected fuzzy pixel example\n'
  + '- Geometry / boundary contract: full-bleed rounded rectangle\n'
  + '- Canvas/editor/preview boundary: presentation-only; never a source, parent, or asset\n'
  + '- Final artifact readback: exact saved output path and SHA-256 were checked\n'
  + '- Alpha / edge integrity: no unexpected partial transparency, soft-mask erosion, or background removal\n'
  + '- Raw integrity: no fuzzy eraser-like pixels or matte\n';
assert.equal(auditLogoAppIconAuthority({
  briefText: reopenedBrief,
  historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
}).valid, true);
const activeAntiReference = reopenedBrief.replace(
  'docs/brand/ui-reference.md',
  'docs/brand/anti-reference-fuzzy.png',
);
assert.match(
  auditLogoAppIconAuthority({
    briefText: activeAntiReference,
    historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
  }).issues.map((issue) => issue.path).join('\n'),
  /Active prompt\/reference paths only/,
);
const missingHardGate = reopenedBrief.replace('full-bleed rounded rectangle', 'rounded rectangle');
assert.match(
  auditLogoAppIconAuthority({
    briefText: missingHardGate,
    historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
  }).issues.map((issue) => issue.path).join('\n'),
  /App-icon hard gates/,
);
const staleAuthority = reopenedBrief.replace(
  'docs/brand/app-icon/README.md',
  'docs/brand/app-icon/GENERATION-LOG.md',
);
assert.match(auditLogoAppIconAuthority({
  briefText: staleAuthority,
  historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
}).issues.map((issue) => issue.message).join('\n'), /must not point/);
const reopenedWithMaster = reopenedBrief.replace('Current selected master: none', 'Current selected master: approved');
assert.match(auditLogoAppIconAuthority({
  briefText: reopenedWithMaster,
  historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
}).issues.map((issue) => issue.path).join('\n'), /Current selected master/);
const staleReferenceList = reopenedBrief.replace(
  'docs/brand/ui-reference.md',
  'docs/brand/app-icon/GENERATION-LOG.md',
);
assert.match(auditLogoAppIconAuthority({
  briefText: staleReferenceList,
  historyText: 'ARCHIVE ONLY / NOT ACTIVE AUTHORITY',
}).issues.map((issue) => issue.path).join('\n'), /Active prompt\/reference paths only/);
assert.match(auditLogoAppIconAuthority({
  briefText: reopenedBrief,
  historyText: 'old notes without a lifecycle marker',
}).issues.map((issue) => issue.path).join('\n'), /history/);

console.log('Logo/App Icon generation self-test passed.');
