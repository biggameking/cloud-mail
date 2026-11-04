#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  preflightUiActivationBoundary,
  preflightUiApprovalBoundary,
  preflightUiContractInputBoundary,
  preflightUiEvidenceInputBoundary,
  validateSemanticEvidenceBoundary,
  validateUiClassificationBoundary,
  validateUiContractInputBoundary,
} from './work-product-boundary-gates.mjs';
import { uiClassificationDigest } from './work-product.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const graph = {
  nodes: [
    { id: 'surface.user', label: 'Workspace', route: '/workspace' },
    { id: 'surface.ops', label: 'Operations', route: '/operations' },
    { id: 'surface.dev', label: 'Developer portal', route: '/developer' },
  ],
};
const codes = (errors) => new Set(errors.map(({ code }) => code));

function workProduct(overrides = {}) {
  return {
    kind: 'product_increment',
    prototypeFocus: [],
    maturity: 'evaluable',
    exposure: 'internal',
    dataMode: 'fixture',
    classificationBasis: 'explicit',
    revisionReason: '',
    ...overrides,
  };
}

function surfacePolicy(surfaceId = 'surface.user', overrides = {}) {
  return {
    surfaceId,
    lane: 'product',
    audiences: ['business_user'],
    technicalDetailPolicy: 'hidden',
    exposure: 'internal',
    dataMode: 'fixture',
    visibleProductObjects: ['task', 'result'],
    hiddenImplementationConcepts: ['api-route', 'database-identifier'],
    classificationBasis: 'explicit',
    revisionReason: '',
    ...overrides,
  };
}

function rawInput(overrides = {}) {
  return {
    schemaVersion: 1,
    taskId: 'boundary-gate',
    objective: 'Help a user complete the workspace task.',
    userRole: 'business user',
    primaryTask: 'Complete the task.',
    scope: { surfaceIds: ['surface.user'], sourcePaths: [] },
    workProduct: workProduct(),
    surfacePolicies: [surfacePolicy()],
    completionClaim: {
      requested: 'affected_surface_runtime_verified',
      rationale: '',
    },
    ...overrides,
  };
}

function compiledContract(overrides = {}) {
  const value = {
    ...rawInput(),
    classificationSchemaVersion: 1,
    classificationEnforcement: 'enforced',
    ...overrides,
  };
  value.classificationDigest = uiClassificationDigest(value);
  return value;
}

function runtimeIdentity(overrides = {}) {
  return {
    target: 'web:fixture',
    sourceRevision: 'fixture-revision',
    artifactIdentity: 'bundle:fixture',
    processIdentity: 'process:fixture',
    instanceIdentity: 'instance:fixture',
    launchState: 'fresh-launch',
    captureSource: 'fixture-browser',
    staleInstanceCheck: 'passed',
    restartCheck: 'passed',
    ...overrides,
  };
}

function semanticEvidence(overrides = {}) {
  return {
    runtime: runtimeIdentity(),
    observations: [{
      dimension: 'semantic',
      result: 'pass',
      surfaceIds: ['surface.user'],
      evidence: 'artifacts/user-semantic.json',
    }],
    semanticChecks: [{
      surfaceId: 'surface.user',
      result: 'pass',
      evidenceRefs: ['artifacts/user-semantic.json'],
    }],
    ...overrides,
  };
}

assert.deepEqual(validateUiContractInputBoundary(rawInput(), graph), []);

const duplicatePolicies = rawInput({
  surfacePolicies: [surfacePolicy(), surfacePolicy()],
});
assert(codes(validateUiContractInputBoundary(duplicatePolicies, graph)).has('ui_surface_policy_duplicate'));

const missingPolicy = rawInput({
  scope: { surfaceIds: ['surface.user', 'surface.ops'], sourcePaths: [] },
  surfacePolicies: [surfacePolicy()],
});
assert(codes(validateUiContractInputBoundary(missingPolicy, graph)).has('ui_surface_policy_input_missing'));

const outsideScope = rawInput({
  surfacePolicies: [surfacePolicy(), surfacePolicy('surface.ops')],
});
assert(codes(validateUiContractInputBoundary(outsideScope, graph)).has('ui_surface_policy_outside_scope'));

const incompletePolicy = rawInput({
  surfacePolicies: [{ surfaceId: 'surface.user' }],
});
const incompleteCodes = codes(validateUiContractInputBoundary(incompletePolicy, graph));
assert(incompleteCodes.has('ui_surface_policy_input_incomplete'));
assert(incompleteCodes.has('ui_surface_policy_array_input_invalid'));

const unsupportedSchema = rawInput({ schemaVersion: 2 });
assert(codes(validateUiContractInputBoundary(unsupportedSchema, graph))
  .has('unsupported_ui_task_contract_input_schema'));

const incompleteWorkProduct = rawInput({
  workProduct: { kind: 'product_increment' },
});
assert(codes(validateUiContractInputBoundary(incompleteWorkProduct, graph))
  .has('ui_work_product_input_incomplete'));

const current = compiledContract();
assert.deepEqual(validateUiClassificationBoundary(current, graph), []);

const tampered = structuredClone(current);
tampered.surfacePolicies[0].technicalDetailPolicy = 'progressive_disclosure';
assert(codes(validateUiClassificationBoundary(tampered, graph)).has('stale_ui_classification_digest'));

const technicalInference = compiledContract({
  objective: 'Benchmark API throughput and integration feasibility.',
  primaryTask: 'Validate latency and architecture.',
  workProduct: workProduct({ classificationBasis: 'inferred' }),
});
technicalInference.classificationDigest = uiClassificationDigest(technicalInference);
assert(codes(validateUiClassificationBoundary(technicalInference, graph))
  .has('ui_inferred_technical_task_requires_explicit_classification'));

const inferredDeveloperTool = compiledContract({
  scope: { surfaceIds: ['surface.dev'], sourcePaths: [] },
  surfacePolicies: [surfacePolicy('surface.dev', {
    lane: 'developer_tooling',
    audiences: ['developer'],
    technicalDetailPolicy: 'primary',
    classificationBasis: 'inferred',
  })],
});
inferredDeveloperTool.classificationDigest = uiClassificationDigest(inferredDeveloperTool);
assert(codes(validateUiClassificationBoundary(inferredDeveloperTool, graph))
  .has('ui_inferred_developer_tooling_requires_explicit_policy'));

const exposedDeveloperTool = compiledContract({
  scope: { surfaceIds: ['surface.dev'], sourcePaths: [] },
  workProduct: workProduct({ exposure: 'public' }),
  surfacePolicies: [surfacePolicy('surface.dev', {
    lane: 'developer_tooling',
    audiences: ['developer'],
    technicalDetailPolicy: 'primary',
    exposure: 'public',
    classificationBasis: 'explicit',
  })],
});
exposedDeveloperTool.classificationDigest = uiClassificationDigest(exposedDeveloperTool);
assert(codes(validateUiClassificationBoundary(exposedDeveloperTool, graph))
  .has('ui_developer_tooling_exposure_invalid'));

const publicDeveloperProduct = compiledContract({
  scope: { surfaceIds: ['surface.dev'], sourcePaths: [] },
  workProduct: workProduct({ exposure: 'public' }),
  surfacePolicies: [surfacePolicy('surface.dev', {
    lane: 'product',
    audiences: ['developer'],
    technicalDetailPolicy: 'primary',
    exposure: 'public',
    classificationBasis: 'explicit',
  })],
});
publicDeveloperProduct.classificationDigest = uiClassificationDigest(publicDeveloperProduct);
assert.deepEqual(validateUiClassificationBoundary(publicDeveloperProduct, graph), []);

assert.deepEqual(validateSemanticEvidenceBoundary(semanticEvidence(), current), []);

const missingRuntimeIdentity = semanticEvidence({ runtime: { target: 'web:fixture' } });
assert(codes(validateSemanticEvidenceBoundary(missingRuntimeIdentity, current))
  .has('semantic_runtime_identity_incomplete'));

const twoSurfaceContract = compiledContract({
  scope: { surfaceIds: ['surface.user', 'surface.ops'], sourcePaths: [] },
  surfacePolicies: [
    surfacePolicy(),
    surfacePolicy('surface.ops', {
      lane: 'operations',
      audiences: ['operator'],
      technicalDetailPolicy: 'progressive_disclosure',
    }),
  ],
});
twoSurfaceContract.classificationDigest = uiClassificationDigest(twoSurfaceContract);
const crossSurfaceReuse = semanticEvidence({
  semanticChecks: [{
    surfaceId: 'surface.ops',
    result: 'pass',
    evidenceRefs: ['artifacts/user-semantic.json'],
  }],
});
assert(codes(validateSemanticEvidenceBoundary(crossSurfaceReuse, twoSurfaceContract))
  .has('ui_semantic_evidence_surface_mismatch'));

const duplicatedArtifactScope = semanticEvidence({
  observations: [
    {
      dimension: 'semantic',
      result: 'pass',
      surfaceIds: ['surface.user'],
      evidence: 'artifacts/reused-semantic.json',
    },
    {
      dimension: 'semantic',
      result: 'pass',
      surfaceIds: ['surface.ops'],
      evidence: 'artifacts/reused-semantic.json',
    },
  ],
  semanticChecks: [
    {
      surfaceId: 'surface.user',
      result: 'pass',
      evidenceRefs: ['artifacts/reused-semantic.json'],
    },
    {
      surfaceId: 'surface.ops',
      result: 'pass',
      evidenceRefs: ['artifacts/reused-semantic.json'],
    },
  ],
});
assert(codes(validateSemanticEvidenceBoundary(duplicatedArtifactScope, twoSurfaceContract))
  .has('ui_semantic_evidence_reused_across_surfaces'));

const explicitSharedObservation = semanticEvidence({
  observations: [{
    dimension: 'semantic',
    result: 'pass',
    surfaceIds: ['surface.user', 'surface.ops'],
    evidence: 'artifacts/shared-semantic.json',
  }],
  semanticChecks: [
    {
      surfaceId: 'surface.user',
      result: 'pass',
      evidenceRefs: ['artifacts/shared-semantic.json'],
    },
    {
      surfaceId: 'surface.ops',
      result: 'pass',
      evidenceRefs: ['artifacts/shared-semantic.json'],
    },
  ],
});
assert.deepEqual(
  validateSemanticEvidenceBoundary(explicitSharedObservation, twoSurfaceContract),
  [],
);

assert.deepEqual(
  validateUiContractInputBoundary({ schemaVersion: 1, taskId: 'legacy' }, graph),
  [],
);
assert.deepEqual(
  validateUiClassificationBoundary({ schemaVersion: 1, taskId: 'legacy' }, graph),
  [],
);

const fixtureRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-ui-boundary-gates-'));
try {
  const config = {
    taskContractReport: 'devrules/reports/ui/task-contract.json',
    runtimeEvidenceReport: 'devrules/reports/ui/runtime-evidence.json',
  };
  await fs.writeFile(
    path.join(fixtureRoot, 'contract-input.json'),
    JSON.stringify(duplicatePolicies),
  );
  const contractInputPreflight = await preflightUiContractInputBoundary(
    fixtureRoot,
    graph,
    { input: 'contract-input.json' },
  );
  assert(codes(contractInputPreflight.errors).has('ui_surface_policy_duplicate'));

  await fs.mkdir(path.join(fixtureRoot, 'devrules/reports/ui'), { recursive: true });
  await fs.writeFile(
    path.join(fixtureRoot, config.taskContractReport),
    JSON.stringify(current),
  );
  assert.deepEqual(
    (await preflightUiActivationBoundary(fixtureRoot, config, graph)).errors,
    [],
  );

  const persistedTamper = structuredClone(current);
  persistedTamper.surfacePolicies[0].technicalDetailPolicy = 'progressive_disclosure';
  await fs.writeFile(
    path.join(fixtureRoot, config.taskContractReport),
    JSON.stringify(persistedTamper),
  );
  assert(codes(
    (await preflightUiActivationBoundary(fixtureRoot, config, graph)).errors,
  ).has('stale_ui_classification_digest'));

  await fs.writeFile(
    path.join(fixtureRoot, config.taskContractReport),
    JSON.stringify(twoSurfaceContract),
  );
  await fs.writeFile(
    path.join(fixtureRoot, 'evidence-input.json'),
    JSON.stringify(crossSurfaceReuse),
  );
  assert(codes(
    (await preflightUiEvidenceInputBoundary(
      fixtureRoot,
      config,
      graph,
      { input: 'evidence-input.json' },
    )).errors,
  ).has('ui_semantic_evidence_surface_mismatch'));

  await fs.writeFile(
    path.join(fixtureRoot, config.runtimeEvidenceReport),
    JSON.stringify(crossSurfaceReuse),
  );
  assert(codes(
    (await preflightUiApprovalBoundary(fixtureRoot, config, graph)).errors,
  ).has('ui_semantic_evidence_surface_mismatch'));
} finally {
  await fs.rm(fixtureRoot, { recursive: true, force: true });
}

const engine = await fs.readFile(path.join(root, 'scripts/devrules-lib/ui/engine.mjs'), 'utf8');
assert.match(engine, /preflightUiContractInputBoundary/);
assert.match(engine, /preflightUiActivationBoundary/);
assert.match(engine, /preflightUiEvidenceInputBoundary/);
assert.match(engine, /preflightUiApprovalBoundary/);
assert.match(engine, /preflightUiRuntimeAuditBoundary/);
assert.match(engine, /blocked_by_work_product_boundary/);

process.stdout.write('ui work-product boundary gates selftest: PASS\n');
