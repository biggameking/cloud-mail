import {
  DESIGN_HUB_CONTRACT_KINDS,
  DESIGN_HUB_IMPLEMENTED_CAPABILITIES,
  DESIGN_HUB_PLANNED_CAPABILITIES,
  DesignHubContractError,
  assertDesignHubPublicSafe,
  canonicalDesignHubValue,
  designHubDigest,
  designHubJson,
  validateDesignHubContract as validateBaseDesignHubContract,
} from './contract.mjs';
import { discoverDesignHubAuthorities } from './authority-discovery.mjs';
import { discoverDesignIntentAuthorities } from './authority-discovery-v2.mjs';
import {
  designHubSourceInspect,
  designHubSourceList,
  loadDesignHubSourceRegistry,
} from './source-registry.mjs';
import {
  applyDesignHubSession,
  loadDesignHubStoragePolicy,
  planDesignHubSession,
  publicDesignHubSessionPlan,
} from './session.mjs';
import {
  DESIGN_INTENT_CONTRACT_KINDS,
  DESIGN_INTENT_IMPLEMENTED_CAPABILITIES,
  DESIGN_INTENT_DEFERRED_CAPABILITIES,
  validateDesignIntentContract,
} from './intent-contract.mjs';
import {
  compileDesignIntent,
  inspectDesignHubBrief,
} from './intent.mjs';
import {
  DESIGN_KNOWLEDGE_CAPABILITY,
  DESIGN_KNOWLEDGE_CONTRACT_KINDS,
  DesignKnowledgeContractError,
  validateDesignKnowledgeContract,
} from './knowledge-contract.mjs';
import {
  designKnowledgeRegistryStatus,
  loadDesignKnowledgeRegistry,
} from './knowledge-registry.mjs';
import {
  retrieveDesignKnowledge,
  retrieveDesignKnowledgeFromLoaded,
} from './retrieval.mjs';
import {
  auditDesignHubSourceFreshness,
  planDesignHubSourceReview,
} from './source-governance.mjs';
import { createCleanRoomAuthorBrief } from './clean-room.mjs';
import {
  DESIGN_DIRECTION_CAPABILITY,
  DESIGN_DIRECTION_CONTRACT_KINDS,
  DIRECTION_AXIS_KEYS,
  DesignDirectionContractError,
  validateDesignDirectionContract,
} from './direction-contract.mjs';
import {
  compileDirectionCandidates,
  createDirectionRetryPlan,
} from './directions.mjs';
import {
  applyDirectionCandidateWorkspace,
  cleanDirectionCandidateWorkspace,
  directionWorkspacePlanDigest,
  planDirectionCandidateWorkspace,
} from './candidate-workspace.mjs';
import { renderDirectionReviewBoard } from './review-board.mjs';
import {
  CRITICAL_VETO_CLASSES,
  CRITIC_ROLE_IDS,
  CRITIQUE_DIMENSIONS,
  DESIGN_CRITIQUE_CAPABILITY,
  DESIGN_PAIRWISE_CAPABILITY,
  DESIGN_REVIEW_CONTRACT_KINDS,
  DesignReviewContractError,
  validateDesignReviewContract,
} from './critique-contract.mjs';
import {
  compileEvidenceBoundCritique,
  createRepairCyclePlan,
} from './critique.mjs';
import {
  createBlindPairwiseBoard,
  recordPairwiseDecision,
  rejectBothRequiredChanges,
} from './pairwise.mjs';
import { renderBlindPairwiseReviewBoard } from './blind-review-board.mjs';
import {
  applyDesignReviewWorkspace,
  cleanDesignReviewWorkspace,
  planDesignReviewWorkspace,
} from './review-workspace.mjs';
import {
  ADAPTER_CAPABILITIES,
  ADAPTER_KINDS,
  ADAPTER_PREREQUISITES,
  ADAPTER_TARGETS,
  DESIGN_ADAPTER_CONTRACT_KINDS,
  DESIGN_PROJECT_COMPILATION_CAPABILITY,
  DesignAdapterContractError,
  validateDesignAdapterContract,
} from './adapter-contract.mjs';
import {
  designProductionAdapterInspect,
  designProductionAdapterList,
  loadDesignProductionAdapterRegistry,
} from './adapter-registry.mjs';
import {
  discoverProjectAdapterSnapshot,
  inspectProjectAdapterSnapshot,
} from './project-native-adapter.mjs';
import { compileProjectImplementationPlan } from './project-compilation.mjs';

export const DESIGN_HUB_ALL_CONTRACT_KINDS = Object.freeze([
  ...DESIGN_HUB_CONTRACT_KINDS,
  ...DESIGN_INTENT_CONTRACT_KINDS,
  ...DESIGN_KNOWLEDGE_CONTRACT_KINDS,
  ...DESIGN_DIRECTION_CONTRACT_KINDS,
  ...DESIGN_REVIEW_CONTRACT_KINDS,
  ...DESIGN_ADAPTER_CONTRACT_KINDS,
]);

export function validateDesignHubContract(kind, value) {
  if (DESIGN_HUB_CONTRACT_KINDS.includes(kind)) {
    return validateBaseDesignHubContract(kind, value);
  }
  if (DESIGN_INTENT_CONTRACT_KINDS.includes(kind)) {
    return validateDesignIntentContract(kind, value);
  }
  if (DESIGN_KNOWLEDGE_CONTRACT_KINDS.includes(kind)) {
    return validateDesignKnowledgeContract(kind, value);
  }
  if (DESIGN_DIRECTION_CONTRACT_KINDS.includes(kind)) {
    return validateDesignDirectionContract(kind, value);
  }
  if (DESIGN_REVIEW_CONTRACT_KINDS.includes(kind)) {
    return validateDesignReviewContract(kind, value);
  }
  if (DESIGN_ADAPTER_CONTRACT_KINDS.includes(kind)) {
    return validateDesignAdapterContract(kind, value);
  }
  throw new DesignHubContractError('unknown-contract-kind', '$kind');
}

export {
  DESIGN_HUB_CONTRACT_KINDS,
  DESIGN_HUB_IMPLEMENTED_CAPABILITIES,
  DESIGN_HUB_PLANNED_CAPABILITIES,
  DESIGN_INTENT_CONTRACT_KINDS,
  DESIGN_INTENT_IMPLEMENTED_CAPABILITIES,
  DESIGN_INTENT_DEFERRED_CAPABILITIES,
  DESIGN_KNOWLEDGE_CAPABILITY,
  DESIGN_KNOWLEDGE_CONTRACT_KINDS,
  DESIGN_DIRECTION_CAPABILITY,
  DESIGN_DIRECTION_CONTRACT_KINDS,
  DIRECTION_AXIS_KEYS,
  DESIGN_CRITIQUE_CAPABILITY,
  DESIGN_PAIRWISE_CAPABILITY,
  DESIGN_REVIEW_CONTRACT_KINDS,
  CRITIC_ROLE_IDS,
  CRITIQUE_DIMENSIONS,
  CRITICAL_VETO_CLASSES,
  DESIGN_PROJECT_COMPILATION_CAPABILITY,
  DESIGN_ADAPTER_CONTRACT_KINDS,
  ADAPTER_TARGETS,
  ADAPTER_KINDS,
  ADAPTER_CAPABILITIES,
  ADAPTER_PREREQUISITES,
  DesignHubContractError,
  DesignKnowledgeContractError,
  DesignDirectionContractError,
  DesignReviewContractError,
  DesignAdapterContractError,
  applyDesignHubSession,
  applyDirectionCandidateWorkspace,
  applyDesignReviewWorkspace,
  assertDesignHubPublicSafe,
  auditDesignHubSourceFreshness,
  canonicalDesignHubValue,
  cleanDirectionCandidateWorkspace,
  cleanDesignReviewWorkspace,
  compileDesignIntent,
  compileDirectionCandidates,
  compileEvidenceBoundCritique,
  compileProjectImplementationPlan,
  createBlindPairwiseBoard,
  createCleanRoomAuthorBrief,
  createDirectionRetryPlan,
  createRepairCyclePlan,
  designHubDigest,
  designHubJson,
  designHubSourceInspect,
  designHubSourceList,
  designKnowledgeRegistryStatus,
  designProductionAdapterInspect,
  designProductionAdapterList,
  directionWorkspacePlanDigest,
  discoverDesignHubAuthorities,
  discoverDesignIntentAuthorities,
  discoverProjectAdapterSnapshot,
  inspectDesignHubBrief,
  inspectProjectAdapterSnapshot,
  loadDesignHubSourceRegistry,
  loadDesignHubStoragePolicy,
  loadDesignKnowledgeRegistry,
  loadDesignProductionAdapterRegistry,
  planDesignHubSession,
  planDesignHubSourceReview,
  planDirectionCandidateWorkspace,
  planDesignReviewWorkspace,
  publicDesignHubSessionPlan,
  recordPairwiseDecision,
  rejectBothRequiredChanges,
  renderBlindPairwiseReviewBoard,
  renderDirectionReviewBoard,
  retrieveDesignKnowledge,
  retrieveDesignKnowledgeFromLoaded,
  validateDesignIntentContract,
  validateDesignKnowledgeContract,
  validateDesignDirectionContract,
  validateDesignReviewContract,
  validateDesignAdapterContract,
};

export async function designHubStatus(templateRoot, repoPath) {
  const [sources, storage, discovery, knowledge, adapters] = await Promise.all([
    loadDesignHubSourceRegistry(templateRoot),
    loadDesignHubStoragePolicy(templateRoot),
    discoverDesignHubAuthorities(repoPath),
    designKnowledgeRegistryStatus(templateRoot),
    loadDesignProductionAdapterRegistry(templateRoot),
  ]);
  const implementedCapabilities = [...new Set([
    ...DESIGN_INTENT_IMPLEMENTED_CAPABILITIES,
    DESIGN_KNOWLEDGE_CAPABILITY,
    DESIGN_DIRECTION_CAPABILITY,
    DESIGN_CRITIQUE_CAPABILITY,
    DESIGN_PAIRWISE_CAPABILITY,
    DESIGN_PROJECT_COMPILATION_CAPABILITY,
  ])];
  const implementedLater = new Set([
    DESIGN_KNOWLEDGE_CAPABILITY,
    DESIGN_DIRECTION_CAPABILITY,
    DESIGN_CRITIQUE_CAPABILITY,
    DESIGN_PAIRWISE_CAPABILITY,
    DESIGN_PROJECT_COMPILATION_CAPABILITY,
  ]);
  const plannedCapabilities = DESIGN_INTENT_DEFERRED_CAPABILITIES
    .filter((identity) => !implementedLater.has(identity));
  const result = {
    schemaVersion: 6,
    command: 'design-hub status',
    status: discovery.status === 'conflict' ? 'blocked' : 'ready',
    phase: 5,
    implementedCapabilities,
    plannedCapabilities,
    sources: {
      rightsMode: sources.registry.defaultRightsMode,
      sourceCount: sources.atlas.sources.length,
      registryDigest: sources.registryDigest,
      atlasDigest: sources.atlasDigest,
      ingestionAllowed: false,
      phase: 0,
    },
    storage: {
      reportRoot: storage.projectReports.root,
      reportMode: storage.projectReports.mode,
      defaultWriteMode: storage.writes.defaultMode,
      applyFlag: storage.writes.applyFlag,
      background: storage.writes.background,
      authorityPromotion: 'forbidden',
      sessionBundleCompatibility: 'phase-0-contract-bundle',
      directionWorkspace: '<device-private>/design-hub/candidates',
      reviewWorkspace: '<device-private>/design-hub/reviews',
      projectCompilationWorkspace: 'none-plan-only',
    },
    intent: {
      compiler: 'deterministic-read-only',
      command: 'devrules design-hub intent compile',
      projectWrites: false,
      productFactInference: false,
      directionGeneration: false,
    },
    knowledge: {
      capability: knowledge.capability,
      registryDigest: knowledge.registryDigest,
      ontologyDigest: knowledge.ontologyDigest,
      catalogCount: knowledge.catalogCount,
      deterministic: true,
      network: 'forbidden',
      sourceByteIngestion: false,
      projectAuthorityFirst: true,
      projectPrivateOutput: 'local-caller-only',
    },
    directions: {
      capability: DESIGN_DIRECTION_CAPABILITY,
      command: 'devrules design-hub-direction compile',
      compiler: 'deterministic-unselected',
      allowedModes: ['open'],
      allowedRisks: ['high', 'flagship'],
      candidateCount: [2, 3],
      requiredDiversity: {
        minimumAxes: 3,
        requiredAxis: 'macrostructure',
      },
      workspace: '<device-private>/design-hub/candidates',
      projectWrites: false,
      authorityPromotion: 'forbidden',
      selection: 'candidate-observation-available-phase-4',
      critique: true,
    },
    review: {
      capabilities: [DESIGN_CRITIQUE_CAPABILITY, DESIGN_PAIRWISE_CAPABILITY],
      command: 'devrules design-hub-review',
      criticRoles: CRITIC_ROLE_IDS.length,
      scalarScore: 'forbidden',
      criticalVeto: 'non-overridable',
      contradiction: 'preserve',
      visualUnavailable: 'not-observed',
      pairwiseChoices: ['A', 'B', 'tie', 'reject-both'],
      preferencePersistence: 'forbidden-phase-4',
      promotion: 'candidate-observation-only',
      workspace: '<device-private>/design-hub/reviews',
      projectWrites: false,
      preferenceWrites: false,
      authorityPromotion: 'forbidden',
    },
    adapters: {
      capability: DESIGN_PROJECT_COMPILATION_CAPABILITY,
      command: 'devrules design-hub adapter',
      registryDigest: adapters.registryDigest,
      sourceAtlasDigest: adapters.sourceAtlasDigest,
      adapterCount: adapters.registry.adapterCount,
      selection: adapters.registry.defaultPolicy.selection,
      structuredSourcePriority: adapters.registry.defaultPolicy.structuredSourcePriority,
      externalAdoption: adapters.registry.defaultPolicy.externalAdoption,
      projectNativePlanOnly: true,
      dependencyInstalls: false,
      externalExecution: false,
      network: false,
      projectWrites: false,
      productionUiWrites: false,
      authorityPromotion: 'forbidden',
      localRuntimeValidation: 'deferred',
    },
    project: discovery,
    limitations: [
      'no-persistent-preference-learning',
      'no-production-adapter-execution',
      'no-project-authority-write',
      'no-production-ui-write',
      'no-portfolio-evolution',
    ],
  };
  assertDesignHubPublicSafe(result);
  return result;
}
