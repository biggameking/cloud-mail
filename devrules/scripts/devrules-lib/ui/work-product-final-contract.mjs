import {
  EXTERNAL_EXPOSURE,
  HIGH_MATURITY,
  PROTOTYPE_INTENT,
  PROTOTYPE_TRANSITION,
  TRUSTED_BASIS,
  blocker,
  dedupe,
  exposureRank,
  isClassifiedBoundary,
  isRecord,
  resolvedNarrative,
} from './work-product-final-support.mjs';

export function validateUiFinalContractBoundary(contract) {
  if (!isClassifiedBoundary(contract)) return [];
  if (!isRecord(contract)) {
    return [blocker(
      'ui_final_contract_shape_invalid',
      'Classified UI final validation requires an object task contract.',
    )];
  }

  const errors = [];
  const workProduct = isRecord(contract.workProduct) ? contract.workProduct : {};
  const policies = Array.isArray(contract.surfacePolicies) ? contract.surfacePolicies : [];
  const completionClaim = isRecord(contract.completionClaim) ? contract.completionClaim : {};

  if (!isRecord(contract.workProduct)) {
    errors.push(blocker(
      'ui_final_work_product_shape_invalid',
      'Classified UI final validation requires a workProduct object.',
    ));
  }
  if (!Array.isArray(contract.surfacePolicies)) {
    errors.push(blocker(
      'ui_final_surface_policies_shape_invalid',
      'Classified UI final validation requires a surfacePolicies array.',
    ));
  }
  if (!isRecord(contract.completionClaim)) {
    errors.push(blocker(
      'ui_final_completion_claim_shape_invalid',
      'Classified UI final validation requires a completionClaim object.',
    ));
  }

  const taskText = `${contract.objective || ''} ${contract.primaryTask || ''}`;
  const requestsPrototype = PROTOTYPE_INTENT.test(taskText)
    && !PROTOTYPE_TRANSITION.test(taskText);
  if (requestsPrototype && workProduct.kind !== 'prototype') {
    errors.push(blocker(
      'ui_prototype_intent_kind_mismatch',
      'A task explicitly requesting a prototype, technical validation, PoC, spike, mockup, wireframe, or validation demo cannot be classified as a product increment.',
    ));
  }
  if (requestsPrototype && !TRUSTED_BASIS.has(workProduct.classificationBasis)) {
    errors.push(blocker(
      'ui_prototype_intent_requires_authoritative_classification',
      'Explicit prototype intent requires an explicit or inherited work-product kind and prototype focus instead of inference.',
    ));
  }
  if (HIGH_MATURITY.has(workProduct.maturity)
    && !TRUSTED_BASIS.has(workProduct.classificationBasis)) {
    errors.push(blocker(
      'ui_high_maturity_requires_authoritative_classification',
      'Release-candidate and production UI maturity require explicit or inherited work-product classification.',
    ));
  }
  if (EXTERNAL_EXPOSURE.has(workProduct.exposure)
    && !TRUSTED_BASIS.has(workProduct.classificationBasis)) {
    errors.push(blocker(
      'ui_external_work_product_requires_authoritative_classification',
      'Restricted-external and public UI exposure require explicit or inherited work-product classification.',
    ));
  }

  const requested = String(completionClaim.requested || '').trim();
  if (/^(?:release_candidate|production)_surface_verified$/.test(requested)
    && !resolvedNarrative(completionClaim.rationale, { claimRationale: true })) {
    errors.push(blocker(
      'ui_high_maturity_claim_rationale_missing',
      'Release-candidate and production UI claims require a concrete, non-template rationale tied to the current affected surfaces and evidence.',
    ));
  }

  for (const [index, policy] of policies.entries()) {
    if (!isRecord(policy)) {
      errors.push(blocker(
        'ui_final_surface_policy_shape_invalid',
        `surfacePolicies[${index}] must be an object.`,
      ));
      continue;
    }
    const surfaceId = String(policy.surfaceId || '').trim();
    if (exposureRank(policy.exposure) > exposureRank(workProduct.exposure)) {
      errors.push(blocker(
        'ui_surface_exposure_exceeds_work_product',
        `Surface ${surfaceId || '<unknown>'} cannot be more externally exposed than the classified work product.`,
        {
          surfaceIds: surfaceId ? [surfaceId] : [],
          workProductExposure: workProduct.exposure || '',
          surfaceExposure: policy.exposure || '',
        },
      ));
    }
    if (policy.technicalDetailPolicy === 'primary'
      && !TRUSTED_BASIS.has(policy.classificationBasis)) {
      errors.push(blocker(
        'ui_primary_technical_policy_requires_authoritative_classification',
        `Surface ${surfaceId || '<unknown>'} cannot make technical detail primary through inferred or unresolved classification.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
    if (EXTERNAL_EXPOSURE.has(policy.exposure)
      && !TRUSTED_BASIS.has(policy.classificationBasis)) {
      errors.push(blocker(
        'ui_external_surface_requires_authoritative_classification',
        `Surface ${surfaceId || '<unknown>'} requires explicit or inherited classification before restricted-external or public exposure.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
    if (HIGH_MATURITY.has(workProduct.maturity)
      && !TRUSTED_BASIS.has(policy.classificationBasis)) {
      errors.push(blocker(
        'ui_high_maturity_surface_requires_authoritative_policy',
        `Surface ${surfaceId || '<unknown>'} requires an explicit or inherited audience and technical-detail policy before a high-maturity claim.`,
        { surfaceIds: surfaceId ? [surfaceId] : [] },
      ));
    }
  }
  return dedupe(errors);
}
