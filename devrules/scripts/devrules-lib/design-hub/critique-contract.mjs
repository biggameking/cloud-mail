import { assertDesignHubPublicSafe, designHubDigest } from './contract.mjs';
import { DESIGN_REVIEW_CONTRACT_KINDS, fail } from './critique-contract-primitives.mjs';
import {
  validateCandidateEvidenceBundle,
  validateCandidateEvidenceVerification,
} from './critique-contract-evidence.mjs';
import {
  validateCriticRegistry,
  validateCritiqueRequest,
  validateCriticObservationSet,
} from './critique-contract-observation.mjs';
import {
  validateEvidenceBoundCritiqueBundle,
  validateRepairCyclePlan,
  validateReviewWorkspaceReceipt,
} from './critique-contract-bundle.mjs';
import {
  validatePairwiseComparisonRequest,
  validateBlindPairwiseBoard,
  validatePairwiseDecisionInput,
  validatePairwiseDecisionReceipt,
} from './critique-contract-pairwise.mjs';

export {
  DESIGN_CRITIQUE_CAPABILITY,
  DESIGN_PAIRWISE_CAPABILITY,
  DESIGN_REVIEW_CONTRACT_KINDS,
  CRITIC_ROLE_IDS,
  CRITIQUE_DIMENSIONS,
  CRITICAL_VETO_CLASSES,
  DesignReviewContractError,
} from './critique-contract-primitives.mjs';

const VALIDATORS = Object.freeze({
  'critic-registry': validateCriticRegistry,
  'candidate-evidence-bundle': validateCandidateEvidenceBundle,
  'candidate-evidence-verification': validateCandidateEvidenceVerification,
  'critique-request': validateCritiqueRequest,
  'critic-observation-set': validateCriticObservationSet,
  'evidence-bound-critique-bundle': validateEvidenceBoundCritiqueBundle,
  'pairwise-comparison-request': validatePairwiseComparisonRequest,
  'blind-pairwise-board': validateBlindPairwiseBoard,
  'pairwise-decision-input': validatePairwiseDecisionInput,
  'pairwise-decision-receipt': validatePairwiseDecisionReceipt,
  'repair-cycle-plan': validateRepairCyclePlan,
  'review-workspace-receipt': validateReviewWorkspaceReceipt,
});

export function validateDesignReviewContract(kind, value) {
  if (!DESIGN_REVIEW_CONTRACT_KINDS.includes(kind)) {
    fail('unknown-contract-kind', '$kind');
  }
  assertDesignHubPublicSafe(value);
  VALIDATORS[kind](value);
  return {
    schemaVersion: 1,
    status: 'valid',
    kind,
    digest: designHubDigest(value),
  };
}
