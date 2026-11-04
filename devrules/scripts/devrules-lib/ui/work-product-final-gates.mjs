import { deriveUiClaimCeiling } from './work-product.mjs';
import { validateUiFinalContractBoundary } from './work-product-final-contract.mjs';
import { validateUiFinalEvidenceBoundary } from './work-product-final-evidence.mjs';
import {
  blocker,
  conservativeClaimCeiling,
  dedupe,
} from './work-product-final-support.mjs';

export { validateUiFinalContractBoundary };
export { validateUiFinalEvidenceBoundary };

export function validateUiFinalBoundary(contract, evidence, options = {}) {
  return dedupe([
    ...validateUiFinalContractBoundary(contract),
    ...validateUiFinalEvidenceBoundary(evidence, contract, options),
  ]);
}

export function deriveCurrentUiClaimCeiling(contract, evidence, options = {}) {
  const boundaryErrors = validateUiFinalBoundary(contract, evidence, {
    requireCoverage: options.requireCoverage === true,
  });
  if (boundaryErrors.length) return conservativeClaimCeiling(contract, boundaryErrors);
  try {
    return deriveUiClaimCeiling(contract, evidence, {
      approvalReady: options.approvalReady === true,
    });
  } catch {
    return conservativeClaimCeiling(contract, [blocker(
      'ui_claim_ceiling_derivation_failed',
      'The current UI completion-claim ceiling could not be derived safely from malformed boundary input.',
    )]);
  }
}
