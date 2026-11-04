#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  attachUiAgentContext,
  buildUiAgentContext,
  validateUiReadinessContract,
  validateUiReadinessEvidence,
} from './work-product-readiness.mjs';

import { uiClassificationDigest } from './work-product.mjs';
import { taskContractDigest } from './task-contract.mjs';

const codes = (errors) => new Set(errors.map(({ code }) => code));
const graph = { nodes: [
  { id: 'surface.user', label: 'Workspace', route: '/workspace', primaryTask: 'Finish the task' },
  { id: 'surface.api', label: 'API', route: '/developers', primaryTask: 'Integrate an endpoint' },
] };

function policy(overrides = {}) {
  return {
    surfaceId: 'surface.user',
    lane: 'product',
    audiences: ['business_user'],
    technicalDetailPolicy: 'hidden',
    exposure: 'internal',
    dataMode: 'fixture',
    visibleProductObjects: ['task', 'result'],
    hiddenImplementationConcepts: ['api-route', 'database-identifier'],
    classificationBasis: 'explicit',
    ...overrides,
  };
}

function contract(overrides = {}) {
  const value = {
    schemaVersion: 1,
    classificationSchemaVersion: 1,
    classificationEnforcement: 'enforced',
    taskId: 'readiness-test',
    objective: 'Help a business user finish a task and understand the result.',
    userRole: 'business user',
    primaryTask: 'Finish the task.',
    workProduct: {
      kind: 'product_increment',
      prototypeFocus: [],
      maturity: 'evaluable',
      exposure: 'internal',
      dataMode: 'fixture',
      classificationBasis: 'explicit',
    },
    scope: { surfaceIds: ['surface.user'], sourcePaths: [] },
    surfacePolicies: [policy()],
    completionClaim: {
      requested: 'affected_surface_runtime_verified',
      rationale: 'Bounded affected-surface verification.',
    },
    constraints: {
      mustPreserve: [], mustRemove: [], mustAdd: [], mustNot: [],
      mustChange: [], locked: [], terminology: [], productFacts: [],
    },
    informationArchitecture: {
      purpose: 'Help the user finish the task.',
      hierarchy: ['task', 'result'],
      primaryActions: ['continue'],
      secondaryActions: [],
    },
    targets: [{ states: ['default', 'error'] }],
    ...overrides,
  };
  value.classificationDigest = uiClassificationDigest(value);
  value.taskContractDigest = taskContractDigest(value);
  return value;
}

function semanticObservation(overrides = {}) {
  return {
    dimension: 'semantic',
    result: 'pass',
    surfaceIds: ['surface.user'],
    method: 'semantic_runtime_review',
    command: 'node scripts/review-product-semantics.mjs',
    evidence: 'artifacts/surface.user.semantic.json',
    basis: 'rendered_product_semantics non_live_data_disclosed',
    ...overrides,
  };
}

function semanticCheck(overrides = {}) {
  return {
    surfaceId: 'surface.user',
    result: 'pass',
    visibleTechnicalConcepts: [],
    recoveryPathApplicable: true,
    recoveryPathObserved: true,
    evidenceRefs: ['artifacts/surface.user.semantic.json'],
    notes: '',
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return {
    observations: [semanticObservation()],
    semanticChecks: [semanticCheck()],
    ...overrides,
  };
}

assert.deepEqual(validateUiReadinessContract(contract(), graph), []);

const missingIntent = contract({
  informationArchitecture: { purpose: '', hierarchy: [], primaryActions: [], secondaryActions: [] },
  surfacePolicies: [policy({ visibleProductObjects: [], hiddenImplementationConcepts: [] })],
});
const missingIntentCodes = codes(validateUiReadinessContract(missingIntent, graph));
assert(missingIntentCodes.has('ui_product_purpose_missing'));
assert(missingIntentCodes.has('ui_information_hierarchy_missing'));
assert(missingIntentCodes.has('ui_primary_action_missing'));
assert(missingIntentCodes.has('ui_visible_product_objects_missing'));
assert(missingIntentCodes.has('ui_hidden_implementation_boundary_missing'));


const unresolvedTemplate = contract({
  objective: 'replace-with-user-visible-outcome',
  userRole: 'replace-with-target-user-or-operator',
  primaryTask: 'replace-with-primary-user-task',
  informationArchitecture: {
    purpose: 'replace-with-surface-purpose-for-target-user',
    hierarchy: ['replace-with-user-visible-priority-order'],
    primaryActions: ['replace-with-primary-user-action'],
    secondaryActions: [],
  },
  surfacePolicies: [policy({
    visibleProductObjects: ['replace-with-user-recognizable-product-object'],
  })],
});
const unresolvedCodes = codes(validateUiReadinessContract(unresolvedTemplate, graph));
assert(unresolvedCodes.has('ui_user_visible_outcome_missing'));
assert(unresolvedCodes.has('ui_target_user_missing'));
assert(unresolvedCodes.has('ui_primary_user_task_missing'));
assert(unresolvedCodes.has('ui_product_purpose_missing'));
assert(unresolvedCodes.has('ui_information_hierarchy_missing'));
assert(unresolvedCodes.has('ui_primary_action_missing'));
assert(unresolvedCodes.has('ui_visible_product_objects_missing'));
const unresolvedContext = buildUiAgentContext(unresolvedTemplate, graph);
assert.equal(unresolvedContext.status, 'contract_needs_repair');
assert.equal(unresolvedContext.objective, '');
assert.equal(unresolvedContext.userRole, '');
assert.equal(unresolvedContext.primaryTask, '');

const technicalInference = contract({
  objective: 'Benchmark API throughput and database migration latency.',
  primaryTask: 'Validate integration feasibility.',
  workProduct: {
    ...contract().workProduct,
    classificationBasis: 'inferred',
  },
});
assert(codes(validateUiReadinessContract(technicalInference, graph))
  .has('ui_technical_task_lacks_user_outcome'));

const highMaturity = contract({
  workProduct: {
    ...contract().workProduct,
    maturity: 'release_candidate',
    classificationBasis: 'inferred',
  },
  surfacePolicies: [policy({ classificationBasis: 'inferred' })],
  completionClaim: { requested: 'release_candidate_surface_verified', rationale: '' },
});
const highCodes = codes(validateUiReadinessContract(highMaturity, graph));
assert(highCodes.has('ui_high_maturity_requires_authoritative_classification'));
assert(highCodes.has('ui_high_maturity_surface_requires_authoritative_policy'));
assert(highCodes.has('ui_high_maturity_claim_rationale_missing'));

assert.deepEqual(validateUiReadinessEvidence(evidence(), contract(), { requireCoverage: true }), []);

const screenshotOnly = evidence({
  observations: [semanticObservation({ method: 'rendered_capture', command: '', evidence: 'artifacts/page.png', basis: '' })],
});
const screenshotCodes = codes(validateUiReadinessEvidence(screenshotOnly, contract(), { requireCoverage: false }));
assert(screenshotCodes.has('ui_semantic_evidence_method_invalid'));
assert(screenshotCodes.has('ui_semantic_evidence_command_missing'));
assert(screenshotCodes.has('ui_semantic_structured_artifact_missing'));
assert(screenshotCodes.has('ui_semantic_evidence_basis_incomplete'));

const noDisclosure = evidence({
  observations: [semanticObservation({ basis: 'rendered_product_semantics' })],
});
assert(codes(validateUiReadinessEvidence(noDisclosure, contract(), { requireCoverage: true }))
  .has('ui_non_live_data_disclosure_unverified'));

const noRecovery = evidence({
  semanticChecks: [semanticCheck({ recoveryPathApplicable: true, recoveryPathObserved: false, notes: '' })],
});
assert(codes(validateUiReadinessEvidence(noRecovery, contract(), { requireCoverage: true }))
  .has('ui_recovery_path_unverified'));

const recoveryNotApplicable = evidence({
  observations: [semanticObservation({ basis: 'rendered_product_semantics non_live_data_not_rendered recovery_not_applicable' })],
  semanticChecks: [semanticCheck({ recoveryPathApplicable: false, recoveryPathObserved: false, notes: 'This read-only status surface has no recoverable action.' })],
});
assert.deepEqual(validateUiReadinessEvidence(recoveryNotApplicable, contract(), { requireCoverage: true }), []);
const contradictoryRecovery = evidence({
  observations: [semanticObservation({ basis: 'rendered_product_semantics non_live_data_not_rendered recovery_not_applicable' })],
  semanticChecks: [semanticCheck({ recoveryPathApplicable: false, recoveryPathObserved: true, notes: 'Contradictory fixture.' })],
});
assert(codes(validateUiReadinessEvidence(contradictoryRecovery, contract(), { requireCoverage: true }))
  .has('ui_recovery_path_evidence_contradiction'));

const explicitHiddenLeak = evidence({
  semanticChecks: [semanticCheck({ visibleTechnicalConcepts: ['POST /api/v1/import'] })],
});
assert(codes(validateUiReadinessEvidence(explicitHiddenLeak, contract(), { requireCoverage: true }))
  .has('ui_explicitly_hidden_technical_concept_visible'));


const taskIdentifierContract = contract({
  surfacePolicies: [policy({ hiddenImplementationConcepts: ['job-or-queue-name'] })],
});
const legitimateTaskIdentifier = evidence({
  semanticChecks: [semanticCheck({ visibleTechnicalConcepts: ['Task ID'] })],
});
assert.deepEqual(validateUiReadinessEvidence(legitimateTaskIdentifier, taskIdentifierContract, { requireCoverage: true }), []);
const internalTaskIdentifier = evidence({
  semanticChecks: [semanticCheck({ visibleTechnicalConcepts: ['Internal task ID'] })],
});
assert(codes(validateUiReadinessEvidence(internalTaskIdentifier, taskIdentifierContract, { requireCoverage: true }))
  .has('ui_explicitly_hidden_technical_concept_visible'));

const scopedTechnicalPolicy = contract({
  surfacePolicies: [policy({
    lane: 'operations',
    audiences: ['operator'],
    technicalDetailPolicy: 'progressive_disclosure',
    hiddenImplementationConcepts: ['api-route', 'raw-log-or-stack-trace', 'secret-or-credential'],
  })],
});
const ordinaryProductWords = evidence({
  semanticChecks: [semanticCheck({ visibleTechnicalConcepts: ['Travel route', 'Activity log', 'Password'] })],
});
assert.deepEqual(validateUiReadinessEvidence(ordinaryProductWords, scopedTechnicalPolicy, { requireCoverage: true }), []);

const liveContract = contract({
  workProduct: { ...contract().workProduct, dataMode: 'live' },
  surfacePolicies: [policy({ dataMode: 'live' })],
});
assert(codes(validateUiReadinessEvidence(evidence(), liveContract, { requireCoverage: true }))
  .has('ui_live_data_provenance_unverified'));
const liveEvidence = evidence({
  observations: [semanticObservation({ basis: 'rendered_product_semantics live_data_source_readback' })],
});
assert.deepEqual(validateUiReadinessEvidence(liveEvidence, liveContract, { requireCoverage: true }), []);

const releaseContract = contract({
  workProduct: { ...contract().workProduct, maturity: 'release_candidate' },
  completionClaim: { requested: 'release_candidate_surface_verified', rationale: 'Current bounded release-candidate evidence.' },
});
assert(codes(validateUiReadinessEvidence(evidence(), releaseContract, { requireCoverage: true }))
  .has('ui_high_maturity_performance_evidence_missing'));
const releaseEvidence = evidence({
  observations: [
    semanticObservation(),
    {
      dimension: 'performance',
      result: 'pass',
      surfaceIds: ['surface.user'],
      method: 'performance_run',
      command: 'npm run perf:ui',
      evidence: 'artifacts/surface.user.performance.json',
      basis: 'target_budget_pass',
    },
  ],
});
assert.deepEqual(validateUiReadinessEvidence(releaseEvidence, releaseContract, { requireCoverage: true }), []);

const context = buildUiAgentContext(contract(), graph);
assert.equal(context.status, 'ready_for_product_first_implementation');
assert.equal(context.surfaces[0].visibleProductObjects[0], 'result');
assert.match(context.engineeringBoundary.rule, /product model governs the UI/i);
assert.match(context.implementationInstruction, /before mapping them to backend implementation/i);
const attached = attachUiAgentContext({ planDigest: 'sha256:base', actions: [] }, contract(), graph);
assert.match(attached.agentContext.contextDigest, /^sha256:[a-f0-9]{64}$/);
assert.notEqual(attached.planDigest, 'sha256:base');


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const [engineSource, commandSource, readmeSource, taskTemplateText, evidenceTemplateText] = await Promise.all([
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/engine.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui-command.mjs'), 'utf8'),
  fs.readFile(path.join(root, 'scripts/devrules-lib/ui/README.md'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-task-contract.template.json'), 'utf8'),
  fs.readFile(path.join(root, 'templates/devrules/ui-runtime-evidence.template.json'), 'utf8'),
]);
const taskTemplate = JSON.parse(taskTemplateText);
const evidenceTemplate = JSON.parse(evidenceTemplateText);
assert.match(engineSource, /attachUiAgentContext/);
assert.match(engineSource, /validateUiReadinessContract/);
assert.match(engineSource, /validateUiReadinessEvidence/);
assert.match(engineSource, /runtime\.claimCeiling = deriveCurrentUiClaimCeiling/);
assert.match(engineSource, /claimCeiling: runtime\.claimCeiling/);
assert.match(commandSource, /claim ceiling:/);
assert.match(commandSource, /agent context:/);
assert.match(readmeSource, /Product-first Agent context/);
assert.match(taskTemplate.objective, /replace-with/);
assert(taskTemplate.surfacePolicies[0].visibleProductObjects.length > 0);
assert(taskTemplate.informationArchitecture.hierarchy.length > 0);
assert(taskTemplate.informationArchitecture.primaryActions.length > 0);
const semanticTemplate = evidenceTemplate.observations.find(({ dimension }) => dimension === 'semantic');
const performanceTemplate = evidenceTemplate.observations.find(({ dimension }) => dimension === 'performance');
assert.match(semanticTemplate.basis, /rendered_product_semantics/);
assert.equal(evidenceTemplate.semanticChecks[0].recoveryPathApplicable, true);
assert.equal(performanceTemplate.method, 'performance_run');
assert.match(performanceTemplate.basis, /target_budget_pass/);

process.stdout.write('ui work-product readiness selftest: PASS\n');
