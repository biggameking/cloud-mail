import assert from 'node:assert/strict';
import {
  deriveCurrentUiClaimCeiling,
  validateUiFinalContractBoundary,
} from './work-product-final-gates.mjs';
import { codes, contract, evidence, policy } from './work-product-final-test-fixtures.mjs';

export function runFinalContractCases() {
  assert.deepEqual(validateUiFinalContractBoundary(contract()), []);

  const inferredPrototype = contract({
    objective: 'Build a demo prototype.',
    workProduct: {
      kind: 'prototype',
      prototypeFocus: ['implementation'],
      maturity: 'evaluable',
      exposure: 'internal',
      dataMode: 'fixture',
      classificationBasis: 'inferred',
    },
    completionClaim: {
      requested: 'technical_prototype_validated',
      rationale: 'Technical validation only.',
    },
  });
  assert(codes(validateUiFinalContractBoundary(inferredPrototype))
    .has('ui_prototype_intent_requires_authoritative_classification'));

  const prototypeMisclassifiedAsProduct = contract({
    objective: 'Build a product prototype to validate onboarding.',
    workProduct: { ...contract().workProduct, classificationBasis: 'explicit' },
  });
  assert(codes(validateUiFinalContractBoundary(prototypeMisclassifiedAsProduct))
    .has('ui_prototype_intent_kind_mismatch'));

  const prototypePromotion = contract({
    objective: 'Promote the approved prototype into a production product increment.',
  });
  assert(!codes(validateUiFinalContractBoundary(prototypePromotion))
    .has('ui_prototype_intent_kind_mismatch'));

  const inferredPublic = contract({
    workProduct: {
      ...contract().workProduct,
      exposure: 'public',
      classificationBasis: 'inferred',
    },
    surfacePolicies: [policy({ exposure: 'public', classificationBasis: 'inferred' })],
  });
  const publicCodes = codes(validateUiFinalContractBoundary(inferredPublic));
  assert(publicCodes.has('ui_external_work_product_requires_authoritative_classification'));
  assert(publicCodes.has('ui_external_surface_requires_authoritative_classification'));

  const overexposedSurface = contract({ surfacePolicies: [policy({ exposure: 'public' })] });
  assert(codes(validateUiFinalContractBoundary(overexposedSurface))
    .has('ui_surface_exposure_exceeds_work_product'));

  const highWithTemplateRationale = contract({
    workProduct: {
      ...contract().workProduct,
      maturity: 'production',
      dataMode: 'live',
    },
    completionClaim: {
      requested: 'production_surface_verified',
      rationale: 'Request only the strongest claim justified by the declared work-product maturity and current runtime evidence.',
    },
  });
  assert(codes(validateUiFinalContractBoundary(highWithTemplateRationale))
    .has('ui_high_maturity_claim_rationale_missing'));

  const highWithInferredPolicy = contract({
    workProduct: { ...contract().workProduct, maturity: 'release_candidate' },
    surfacePolicies: [policy({ classificationBasis: 'inferred' })],
    completionClaim: {
      requested: 'release_candidate_surface_verified',
      rationale: 'Current affected-surface evidence supports this bounded release-candidate claim.',
    },
  });
  assert(codes(validateUiFinalContractBoundary(highWithInferredPolicy))
    .has('ui_high_maturity_surface_requires_authoritative_policy'));

  const malformedContract = contract({
    workProduct: 'product_increment',
    surfacePolicies: { surfaceId: 'surface.user' },
    completionClaim: [],
  });
  const malformedCodes = codes(validateUiFinalContractBoundary(malformedContract));
  assert(malformedCodes.has('ui_final_work_product_shape_invalid'));
  assert(malformedCodes.has('ui_final_surface_policies_shape_invalid'));
  assert(malformedCodes.has('ui_final_completion_claim_shape_invalid'));
  assert.equal(deriveCurrentUiClaimCeiling(malformedContract, evidence(), {
    approvalReady: true,
    requireCoverage: true,
  }).maximum, 'implementation_progress');

  assert.equal(
    deriveCurrentUiClaimCeiling({ schemaVersion: 1 }, null, { approvalReady: true }).maximum,
    'affected_surface_runtime_verified',
  );
}
