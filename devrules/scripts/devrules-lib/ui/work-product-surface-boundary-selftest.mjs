#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deriveUiClaimCeiling,
  isClassifiedUiContract,
  normalizeSemanticChecks,
  uiClassificationDigest,
  validateRequestedUiClaim,
  validateSemanticChecks,
  validateUiClassification,
  validateUiClassificationContinuity,
} from './work-product.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const graph = { nodes: [
  { id: 'surface.user' },
  { id: 'surface.ops' },
  { id: 'surface.dev' },
  { id: 'surface.api' },
] };
const codes = (errors) => new Set(errors.map(({ code }) => code));
const work = (overrides = {}) => ({
  kind: 'product_increment', prototypeFocus: [], maturity: 'evaluable',
  exposure: 'internal', dataMode: 'fixture', classificationBasis: 'explicit',
  revisionReason: '', ...overrides,
});
const policy = (overrides = {}) => ({
  surfaceId: 'surface.user', lane: 'product', audiences: ['business_user'],
  technicalDetailPolicy: 'hidden', exposure: 'internal', dataMode: 'fixture',
  visibleProductObjects: ['task', 'result'],
  hiddenImplementationConcepts: ['api-route', 'database-identifier', 'raw-log-or-stack-trace'],
  classificationBasis: 'explicit', revisionReason: '', ...overrides,
});
const contract = ({ taskId = 'task', workProduct = work(), surfacePolicies = [policy()], requested = 'affected_surface_runtime_verified' } = {}) => ({
  schemaVersion: 1, classificationSchemaVersion: 1, classificationEnforcement: 'enforced',
  taskId, scope: { surfaceIds: surfacePolicies.map(({ surfaceId }) => surfaceId) },
  workProduct, surfacePolicies, completionClaim: { requested, rationale: '' },
});
const observation = (surfaceId) => ({
  dimension: 'semantic', result: 'pass', surfaceIds: [surfaceId],
  evidence: `artifacts/${surfaceId}.semantic.json`,
});
const check = (surfacePolicy, overrides = {}) => ({
  surfaceId: surfacePolicy.surfaceId, result: 'pass', audiencesObserved: surfacePolicy.audiences,
  technicalDetailPolicyObserved: surfacePolicy.technicalDetailPolicy,
  visibleTechnicalConcepts: [], unjustifiedTechnicalConcepts: [], renderedDevelopmentMarkers: [],
  dataModeObserved: surfacePolicy.dataMode, primaryTaskUnderstandable: true,
  userLanguageObserved: true, recoveryPathApplicable: true, recoveryPathObserved: true,
  progressiveDisclosureObserved: false,
  technicalContentTaskRelevant: surfacePolicy.technicalDetailPolicy === 'primary',
  developerSurfaceIsolation: 'not_applicable',
  evidenceRefs: [`artifacts/${surfacePolicy.surfaceId}.semantic.json`], notes: '', ...overrides,
});

const technicalPrototype = contract({
  taskId: 'technical-prototype',
  workProduct: work({ kind: 'prototype', prototypeFocus: ['implementation'] }),
  requested: 'technical_prototype_validated',
});
assert(isClassifiedUiContract(technicalPrototype));
assert.deepEqual(validateUiClassification(technicalPrototype, graph, { surfaceIds: ['surface.user'] }), []);
assert.equal(deriveUiClaimCeiling(technicalPrototype, { semanticChecks: [{ surfaceId: 'surface.user', result: 'pass' }] }, { approvalReady: true }).maximum, 'technical_prototype_validated');
for (const requested of ['product_prototype_evaluable', 'production_surface_verified']) {
  const overclaim = structuredClone(technicalPrototype);
  overclaim.completionClaim.requested = requested;
  assert(codes(validateUiClassification(overclaim, graph, { surfaceIds: ['surface.user'] })).has('ui_completion_claim_conflicts_with_classification'));
}

const productPrototype = contract({
  taskId: 'product-prototype',
  workProduct: work({ kind: 'prototype', prototypeFocus: ['role', 'look_and_feel', 'implementation'] }),
  requested: 'product_prototype_evaluable',
});
assert.equal(deriveUiClaimCeiling(productPrototype, { semanticChecks: [{ surfaceId: 'surface.user', result: 'pass' }] }, { approvalReady: true }).maximum, 'product_prototype_evaluable');

const fixtureProduction = contract({
  taskId: 'fixture-production',
  workProduct: work({ maturity: 'production' }),
  requested: 'release_candidate_surface_verified',
});
assert.equal(deriveUiClaimCeiling(fixtureProduction, { semanticChecks: [{ surfaceId: 'surface.user', result: 'pass' }] }, { approvalReady: true }).maximum, 'release_candidate_surface_verified');
const liveProduction = structuredClone(fixtureProduction);
liveProduction.workProduct.dataMode = 'live';
liveProduction.surfacePolicies[0].dataMode = 'live';
liveProduction.completionClaim.requested = 'production_surface_verified';
assert.equal(deriveUiClaimCeiling(liveProduction, { semanticChecks: [{ surfaceId: 'surface.user', result: 'pass' }] }, { approvalReady: true }).maximum, 'production_surface_verified');
const noRuntime = deriveUiClaimCeiling(liveProduction, { semanticChecks: [] }, { approvalReady: false });
assert.equal(noRuntime.maximum, 'implementation_progress');
assert(codes(validateRequestedUiClaim(noRuntime)).has('ui_completion_claim_exceeds_evidence'));

const normalizedDefaultRecovery = normalizeSemanticChecks([{ surfaceId: 'surface.user' }]);
assert.equal(normalizedDefaultRecovery[0].recoveryPathApplicable, true);
const normalizedNoRecovery = normalizeSemanticChecks([{
  surfaceId: 'surface.user',
  recoveryPathApplicable: false,
}]);
assert.equal(normalizedNoRecovery[0].recoveryPathApplicable, false);

function semanticErrors(surfacePolicy, overrides = {}) {
  const current = contract({ taskId: surfacePolicy.surfaceId, surfacePolicies: [surfacePolicy] });
  return validateSemanticChecks(
    normalizeSemanticChecks([check(surfacePolicy, overrides)]), current,
    [observation(surfacePolicy.surfaceId)], { requireCoverage: true },
  );
}
assert.deepEqual(semanticErrors(policy()), []);
assert.deepEqual(semanticErrors(policy(), {
  recoveryPathApplicable: false,
  recoveryPathObserved: false,
}), []);
for (const [expected, overrides] of [
  ['ui_hidden_technical_detail_visible', { visibleTechnicalConcepts: ['POST /api/v1/import'] }],
  ['ui_unjustified_technical_detail_visible', { unjustifiedTechnicalConcepts: ['database table'] }],
  ['ui_rendered_development_marker_visible', { renderedDevelopmentMarkers: ['TODO', 'DEBUG MODE'] }],
  ['ui_runtime_data_mode_mismatch', { dataModeObserved: 'live' }],
]) assert(codes(semanticErrors(policy(), overrides)).has(expected));

const operations = policy({ surfaceId: 'surface.ops', lane: 'operations', audiences: ['operator'], technicalDetailPolicy: 'progressive_disclosure' });
assert.deepEqual(semanticErrors(operations, { visibleTechnicalConcepts: ['correlation id'], progressiveDisclosureObserved: true }), []);
assert(codes(semanticErrors(operations, { visibleTechnicalConcepts: ['correlation id'] })).has('ui_technical_detail_not_progressively_disclosed'));

const developer = policy({ surfaceId: 'surface.dev', lane: 'developer_tooling', audiences: ['developer'], technicalDetailPolicy: 'primary' });
assert(codes(semanticErrors(developer, { visibleTechnicalConcepts: ['request trace'], technicalContentTaskRelevant: true })).has('ui_developer_surface_not_isolated'));
assert.deepEqual(semanticErrors(developer, { visibleTechnicalConcepts: ['request trace'], technicalContentTaskRelevant: true, developerSurfaceIsolation: 'isolated' }), []);

const apiProduct = policy({ surfaceId: 'surface.api', lane: 'product', audiences: ['developer'], technicalDetailPolicy: 'primary', exposure: 'public' });
assert.deepEqual(semanticErrors(apiProduct, { visibleTechnicalConcepts: ['HTTP method', 'response schema'], technicalContentTaskRelevant: true }), []);

const previous = contract({ taskId: 'continuity' });
const changed = structuredClone(previous);
changed.workProduct.maturity = 'production';
changed.workProduct.dataMode = 'live';
changed.surfacePolicies[0].dataMode = 'live';
changed.completionClaim.requested = 'production_surface_verified';
assert(codes(validateUiClassificationContinuity(previous, changed)).has('ui_work_product_classification_rewritten'));
changed.workProduct.revisionReason = 'Live production gates completed.';
changed.surfacePolicies[0].revisionReason = 'Surface now renders live data.';
assert.deepEqual(validateUiClassificationContinuity(previous, changed), []);

const unresolved = contract({ workProduct: work({ classificationBasis: 'unresolved' }), surfacePolicies: [policy({ classificationBasis: 'unresolved' })], requested: 'implementation_progress' });
assert.equal(deriveUiClaimCeiling(unresolved, { semanticChecks: [{ surfaceId: 'surface.user', result: 'pass' }] }, { approvalReady: true }).maximum, 'implementation_progress');
assert.equal(deriveUiClaimCeiling({ schemaVersion: 1 }, null, { approvalReady: true }).mode, 'legacy_compatibility');
const digest = uiClassificationDigest(previous);
assert.match(digest, /^sha256:[0-9a-f]{64}$/);
previous.surfacePolicies[0].technicalDetailPolicy = 'progressive_disclosure';
assert.notEqual(digest, uiClassificationDigest(previous));

const [engine, graphAdapter, taskTemplateText, evidenceTemplateText, schemaText] = await Promise.all([
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/engine.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/surface-graph-classified.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-task-contract.template.json'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-runtime-evidence.template.json'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-task-contract.schema.json'), 'utf8'),
]);
assert.match(engine, /surface-graph-classified\.mjs/);
assert.match(engine, /task-contract-classified\.mjs/);
assert.match(engine, /evidence-classified\.mjs/);
assert.match(graphAdapter, /override\.surfacePolicySchemaVersion !== 1/);
assert.doesNotMatch(graphAdapter, /hasPolicyFields/);
const taskTemplate = JSON.parse(taskTemplateText);
const evidenceTemplate = JSON.parse(evidenceTemplateText);
const taskSchema = JSON.parse(schemaText);
assert(taskTemplate.workProduct && taskTemplate.surfacePolicies.length && taskTemplate.completionClaim);
assert(taskTemplate.acceptanceCriteria.some(({ evidenceDimensions }) => evidenceDimensions.includes('semantic')));
assert(evidenceTemplate.observations.some(({ dimension }) => dimension === 'semantic'));
assert(evidenceTemplate.semanticChecks.length);
assert.equal(evidenceTemplate.semanticChecks[0].recoveryPathApplicable, true);
assert.deepEqual(taskSchema.dependentRequired.workProduct, ['surfacePolicies', 'completionClaim']);
process.stdout.write('ui work-product and surface boundary selftest: PASS\n');
