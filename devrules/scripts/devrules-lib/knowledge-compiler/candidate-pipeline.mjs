import {
  assertExtractionRecord,
  assertKnowledgeIr,
  assertPlannerOutput,
  assertSkillPlan,
  assertSourceSet,
  digestObject,
  stableClone,
} from './contract.mjs';
import { renderPrivateCandidateBundle } from './candidate-renderer.mjs';

const CANDIDATE_OUTCOMES = new Set([
  'PRIVATE_SOURCE_BOUND_CANDIDATE',
  'GENERALIZED_OPERATIONAL_CANDIDATE',
  'HYBRID_CANDIDATE',
]);
const AUTHORIZATION_FIELDS = new Set([
  'schemaVersion',
  'state',
  'plannerPlanId',
  'sourceSetId',
  'skillPlanId',
  'knowledgeIrId',
  'extractionId',
  'evidenceRefs',
]);
const EVIDENCE_REF = /^(?:receipt|review|test|artifact|user|repo):[A-Za-z0-9._:/#@-]+$/;

function assertRenderAuthorization(
  value,
  {
    plannerOutput,
    sourceSet,
    extractionRecord,
    knowledgeIr,
    skillPlan,
  },
) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('renderAuthorization must be an object');
  }
  for (const key of Object.keys(value)) {
    if (!AUTHORIZATION_FIELDS.has(key)) {
      throw new Error(`renderAuthorization.${key} is not allowed`);
    }
  }
  if (value.schemaVersion !== 1 || value.state !== 'authorized') {
    throw new Error('renderAuthorization must be an authorized v1 record');
  }
  if (value.plannerPlanId !== plannerOutput.planId) {
    throw new Error('renderAuthorization.plannerPlanId mismatch');
  }
  if (value.sourceSetId !== sourceSet.sourceSetId) {
    throw new Error('renderAuthorization.sourceSetId mismatch');
  }
  if (value.skillPlanId !== skillPlan.planId) {
    throw new Error('renderAuthorization.skillPlanId mismatch');
  }
  if (value.knowledgeIrId !== knowledgeIr.irId) {
    throw new Error('renderAuthorization.knowledgeIrId mismatch');
  }
  if (extractionRecord && value.extractionId !== extractionRecord.extractionId) {
    throw new Error('renderAuthorization.extractionId mismatch');
  }
  if (!extractionRecord && value.extractionId !== undefined) {
    throw new Error('renderAuthorization.extractionId must be absent without an extraction record');
  }
  if (
    !Array.isArray(value.evidenceRefs)
    || value.evidenceRefs.length < 1
    || value.evidenceRefs.length > 32
    || new Set(value.evidenceRefs).size !== value.evidenceRefs.length
    || value.evidenceRefs.some((entry) => typeof entry !== 'string' || !EVIDENCE_REF.test(entry))
  ) throw new Error('renderAuthorization.evidenceRefs is invalid');
}

function assertP2Boundary(plannerOutput, skillPlan) {
  if (plannerOutput.status !== 'ready') throw new Error('plannerOutput must be ready');
  if (!CANDIDATE_OUTCOMES.has(plannerOutput.selectedOutcome)) {
    throw new Error('plannerOutput does not select a new candidate outcome');
  }
  if (plannerOutput.selectedOutcome !== skillPlan.formationOutcome) {
    throw new Error('plannerOutput and Skill plan formation outcomes differ');
  }
  if (plannerOutput.selectedCandidateClass !== skillPlan.candidateClass) {
    throw new Error('plannerOutput and Skill plan candidate classes differ');
  }
  if (
    plannerOutput.providerExecutionAuthorized !== false
    || plannerOutput.candidateRenderingAuthorized !== false
    || plannerOutput.promotionAuthorized !== false
    || plannerOutput.projectionAuthorized !== false
    || plannerOutput.publicationAuthorized !== false
  ) throw new Error('plannerOutput exceeds the accepted P2 authority boundary');
  if (
    plannerOutput.stateOwner?.selected !== true
    || plannerOutput.stateOwner?.writable !== true
    || !['device-private', 'project-local'].includes(plannerOutput.stateOwner?.kind)
  ) throw new Error('plannerOutput lacks an explicit writable private state owner');
  if (!plannerOutput.allowedDestinations.includes(`output:${skillPlan.targetLane}`)) {
    throw new Error('Skill plan target lane is not allowed by plannerOutput');
  }
}

export function planPrivateCandidate({
  plannerOutput,
  sourceSet,
  extractionRecord = null,
  knowledgeIr,
  skillPlan,
  renderAuthorization,
  identity,
  securityDecision,
  rightsDecision,
} = {}) {
  assertPlannerOutput(plannerOutput);
  assertSourceSet(sourceSet);
  if (extractionRecord !== null) assertExtractionRecord(extractionRecord);
  assertKnowledgeIr(knowledgeIr);
  assertSkillPlan(skillPlan);
  assertP2Boundary(plannerOutput, skillPlan);
  assertRenderAuthorization(renderAuthorization, {
    plannerOutput,
    sourceSet,
    extractionRecord,
    knowledgeIr,
    skillPlan,
  });

  const bundle = renderPrivateCandidateBundle({
    sourceSet,
    extractionRecord,
    knowledgeIr,
    skillPlan,
    identity,
    securityDecision,
    rightsDecision,
  });
  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-render-plan',
    plannerPlanId: plannerOutput.planId,
    sourceSetId: sourceSet.sourceSetId,
    extractionId: extractionRecord?.extractionId || null,
    skillPlanId: skillPlan.planId,
    knowledgeIrId: knowledgeIr.irId,
    evidenceRefs: [...renderAuthorization.evidenceRefs].sort(),
    bundleId: bundle.bundleId,
    candidateId: bundle.candidatePackage.candidateId,
    nextTransition: 'private-candidate-materialization-review',
    authority: {
      filesystemWrite: false,
      install: false,
      updateExistingSkill: false,
      mutateCatalog: false,
      promote: false,
      project: false,
      publish: false,
      network: false,
      credentials: false,
      globalMutation: false,
      productionWrite: false,
    },
  };
  return Object.freeze({
    ...stableClone(withoutId),
    planId: digestObject(withoutId),
    bundle,
  });
}
