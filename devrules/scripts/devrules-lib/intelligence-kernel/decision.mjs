import {
  ACTIVATION_LEVELS, AUTONOMY_MODES, DECISION_TYPES, DIGEST,
  INTELLIGENCE_KERNEL_SCHEMA_VERSION, SAFE_ID, array, assertIntelligencePublicSafe, booleanValue, datetime,
  enumValue, exact, fail, numberValue, optional, string, stringArray,
  validateUnknown,
} from './contract-core.mjs';
import { assertFeatureProposal, assertSystemSnapshot } from './proposal-snapshot.mjs';

function validateOption(value, contractPath) {
  exact(value, ['id', 'type', 'summary', 'advantages', 'disadvantages', 'complexity', 'reversibility', 'expectedOutcomes', 'owner'], ['id', 'type', 'summary', 'advantages', 'disadvantages', 'complexity', 'reversibility', 'expectedOutcomes'], contractPath);
  string(value.id, `${contractPath}.id`, { pattern: SAFE_ID, max: 160 });
  enumValue(value.type, DECISION_TYPES, `${contractPath}.type`);
  string(value.summary, `${contractPath}.summary`, { max: 2000 });
  stringArray(value.advantages, `${contractPath}.advantages`, { max: 64, unique: true, itemMax: 1000 });
  stringArray(value.disadvantages, `${contractPath}.disadvantages`, { max: 64, unique: true, itemMax: 1000 });
  enumValue(value.complexity, ['none', 'low', 'medium', 'high', 'systemic'], `${contractPath}.complexity`);
  enumValue(value.reversibility, ['immediate', 'bounded', 'migration-required', 'irreversible'], `${contractPath}.reversibility`);
  stringArray(value.expectedOutcomes, `${contractPath}.expectedOutcomes`, { max: 64, unique: true, itemMax: 1000 });
  optional(value.owner, () => string(value.owner, `${contractPath}.owner`, { max: 500 }));
}

function validateGate(value, contractPath) {
  exact(value, ['id', 'status', 'reason', 'evidenceRefs'], ['id', 'status', 'reason', 'evidenceRefs'], contractPath);
  string(value.id, `${contractPath}.id`, { pattern: SAFE_ID, max: 160 });
  enumValue(value.status, ['pass', 'fail', 'unknown', 'not-applicable'], `${contractPath}.status`);
  string(value.reason, `${contractPath}.reason`, { max: 2000 });
  stringArray(value.evidenceRefs, `${contractPath}.evidenceRefs`, { max: 64, unique: true, itemMax: 1000 });
}

export function assertDecisionPacket(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'decisionId', 'createdAt', 'engineVersion', 'policyVersion',
    'activationLevel', 'autonomyMode', 'proposal', 'systemSnapshot',
    'problemAssessment', 'overlapAnalysis', 'options', 'hardGates', 'decision',
    'routing', 'validationContract', 'opportunityLift', 'learningHooks',
    'unknowns', 'packetDigest',
  ], [
    'schemaVersion', 'decisionId', 'createdAt', 'engineVersion', 'policyVersion',
    'activationLevel', 'autonomyMode', 'proposal', 'systemSnapshot',
    'problemAssessment', 'overlapAnalysis', 'options', 'hardGates', 'decision',
    'routing', 'validationContract', 'opportunityLift', 'learningHooks',
    'unknowns',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_KERNEL_SCHEMA_VERSION) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.decisionId, `${contractPath}.decisionId`, { pattern: SAFE_ID, max: 160 });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  string(value.engineVersion, `${contractPath}.engineVersion`, { max: 100 });
  string(value.policyVersion, `${contractPath}.policyVersion`, { max: 100 });
  enumValue(value.activationLevel, ACTIVATION_LEVELS, `${contractPath}.activationLevel`);
  enumValue(value.autonomyMode, AUTONOMY_MODES, `${contractPath}.autonomyMode`);
  assertFeatureProposal(value.proposal, `${contractPath}.proposal`);
  assertSystemSnapshot(value.systemSnapshot, `${contractPath}.systemSnapshot`);

  exact(value.problemAssessment, ['realProblem', 'rootCause', 'frequency', 'impact', 'evidenceSufficient', 'rationale'], ['realProblem', 'rootCause', 'frequency', 'impact', 'evidenceSufficient', 'rationale'], `${contractPath}.problemAssessment`);
  booleanValue(value.problemAssessment.realProblem, `${contractPath}.problemAssessment.realProblem`);
  string(value.problemAssessment.rootCause, `${contractPath}.problemAssessment.rootCause`, { max: 3000 });
  enumValue(value.problemAssessment.frequency, ['unknown', 'one-off', 'recurring', 'systemic'], `${contractPath}.problemAssessment.frequency`);
  enumValue(value.problemAssessment.impact, ['low', 'medium', 'high', 'critical'], `${contractPath}.problemAssessment.impact`);
  booleanValue(value.problemAssessment.evidenceSufficient, `${contractPath}.problemAssessment.evidenceSufficient`);
  string(value.problemAssessment.rationale, `${contractPath}.problemAssessment.rationale`, { max: 3000 });

  exact(value.overlapAnalysis, ['exactMatches', 'partialMatches', 'adjacentMatches', 'ownerConflicts', 'capabilityGap'], ['exactMatches', 'partialMatches', 'adjacentMatches', 'ownerConflicts', 'capabilityGap'], `${contractPath}.overlapAnalysis`);
  for (const field of ['exactMatches', 'partialMatches', 'adjacentMatches', 'ownerConflicts']) {
    stringArray(value.overlapAnalysis[field], `${contractPath}.overlapAnalysis.${field}`, { max: 256, unique: true, itemMax: 500 });
  }
  booleanValue(value.overlapAnalysis.capabilityGap, `${contractPath}.overlapAnalysis.capabilityGap`);

  array(value.options, `${contractPath}.options`, { min: 1, max: 32, unique: true })
    .forEach((entry, index) => validateOption(entry, `${contractPath}.options[${index}]`));
  array(value.hardGates, `${contractPath}.hardGates`, { min: 1, max: 64, unique: true })
    .forEach((entry, index) => validateGate(entry, `${contractPath}.hardGates[${index}]`));

  exact(value.decision, ['type', 'selectedOptionId', 'rationale', 'confidence', 'dissentingView', 'reopenConditions', 'humanOverrideRequired'], ['type', 'selectedOptionId', 'rationale', 'confidence', 'dissentingView', 'reopenConditions', 'humanOverrideRequired'], `${contractPath}.decision`);
  enumValue(value.decision.type, DECISION_TYPES, `${contractPath}.decision.type`);
  string(value.decision.selectedOptionId, `${contractPath}.decision.selectedOptionId`, { pattern: SAFE_ID, max: 160 });
  if (!value.options.some((option) => option.id === value.decision.selectedOptionId && option.type === value.decision.type)) {
    fail('selected-option-mismatch', `${contractPath}.decision.selectedOptionId`);
  }
  string(value.decision.rationale, `${contractPath}.decision.rationale`, { max: 4000 });
  numberValue(value.decision.confidence, `${contractPath}.decision.confidence`);
  string(value.decision.dissentingView, `${contractPath}.decision.dissentingView`, { max: 3000, allowEmpty: true });
  stringArray(value.decision.reopenConditions, `${contractPath}.decision.reopenConditions`, { max: 64, unique: true, itemMax: 1000 });
  booleanValue(value.decision.humanOverrideRequired, `${contractPath}.decision.humanOverrideRequired`);

  exact(value.routing, ['owner', 'workflow', 'domainExperts', 'prerequisites'], ['owner', 'workflow', 'domainExperts', 'prerequisites'], `${contractPath}.routing`);
  string(value.routing.owner, `${contractPath}.routing.owner`, { max: 500, allowEmpty: value.decision.type === 'NO_ACTION' });
  string(value.routing.workflow, `${contractPath}.routing.workflow`, { max: 500, allowEmpty: true });
  stringArray(value.routing.domainExperts, `${contractPath}.routing.domainExperts`, { max: 64, unique: true, itemMax: 500 });
  stringArray(value.routing.prerequisites, `${contractPath}.routing.prerequisites`, { max: 64, unique: true, itemMax: 1000 });

  exact(value.validationContract, ['expectedOutcomes', 'successIndicators', 'failureThresholds', 'observationWindow', 'observationOwner', 'rollbackPlan'], ['expectedOutcomes', 'successIndicators', 'failureThresholds', 'observationWindow', 'observationOwner', 'rollbackPlan'], `${contractPath}.validationContract`);
  stringArray(value.validationContract.expectedOutcomes, `${contractPath}.validationContract.expectedOutcomes`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  stringArray(value.validationContract.successIndicators, `${contractPath}.validationContract.successIndicators`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  stringArray(value.validationContract.failureThresholds, `${contractPath}.validationContract.failureThresholds`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  string(value.validationContract.observationWindow, `${contractPath}.validationContract.observationWindow`, { max: 500 });
  string(value.validationContract.observationOwner, `${contractPath}.validationContract.observationOwner`, { max: 500 });
  string(value.validationContract.rollbackPlan, `${contractPath}.validationContract.rollbackPlan`, { max: 3000 });

  exact(value.opportunityLift, ['status', 'recommendation', 'additionalValue', 'addedScope', 'addedCost', 'risk'], ['status', 'recommendation', 'additionalValue', 'addedScope', 'addedCost', 'risk'], `${contractPath}.opportunityLift`);
  enumValue(value.opportunityLift.status, ['none', 'optional', 'recommended', 'required'], `${contractPath}.opportunityLift.status`);
  for (const field of ['recommendation', 'additionalValue', 'addedScope', 'addedCost', 'risk']) {
    string(value.opportunityLift[field], `${contractPath}.opportunityLift.${field}`, { max: 3000, allowEmpty: true });
  }

  exact(value.learningHooks, ['experienceEpisodeExpected', 'retrospectiveTriggers', 'promotionCandidate'], ['experienceEpisodeExpected', 'retrospectiveTriggers', 'promotionCandidate'], `${contractPath}.learningHooks`);
  booleanValue(value.learningHooks.experienceEpisodeExpected, `${contractPath}.learningHooks.experienceEpisodeExpected`);
  stringArray(value.learningHooks.retrospectiveTriggers, `${contractPath}.learningHooks.retrospectiveTriggers`, { max: 64, unique: true, itemMax: 1000 });
  booleanValue(value.learningHooks.promotionCandidate, `${contractPath}.learningHooks.promotionCandidate`);

  array(value.unknowns, `${contractPath}.unknowns`, { max: 256, unique: true })
    .forEach((entry, index) => validateUnknown(entry, `${contractPath}.unknowns[${index}]`));
  optional(value.packetDigest, () => string(value.packetDigest, `${contractPath}.packetDigest`, { pattern: DIGEST, max: 71 }));

  const blockingGate = value.hardGates.some((gate) => gate.status === 'fail' || (gate.status === 'unknown' && ['L2', 'L3'].includes(value.activationLevel)));
  if (blockingGate && !['DEFER_MISSING_EVIDENCE', 'REJECT_LOW_VALUE', 'CLARIFY_OR_REFRAME', 'NO_ACTION'].includes(value.decision.type)) {
    fail('blocking-gate-bypassed', `${contractPath}.decision.type`);
  }
  if (value.decision.type === 'CREATE_NEW_CAPABILITY' && !value.overlapAnalysis.capabilityGap) {
    fail('new-capability-without-gap', `${contractPath}.overlapAnalysis.capabilityGap`);
  }
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}
