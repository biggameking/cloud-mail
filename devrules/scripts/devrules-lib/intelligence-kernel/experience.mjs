import {
  EXPERIENCE_STATES, INTELLIGENCE_KERNEL_SCHEMA_VERSION, SAFE_ID, array, assertIntelligencePublicSafe,
  datetime, enumValue, exact, fail, numberValue, string, stringArray,
  validateEvidenceRef,
} from './contract-core.mjs';

export function assertExperienceEpisode(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'episodeId', 'createdAt', 'state', 'sourceDecisionId',
    'contextSnapshotId', 'originalProblem', 'selectedOption', 'expectedOutcomes',
    'actualOutcomes', 'unexpectedEffects', 'userCorrection', 'regressionOrRework',
    'causalAssessment', 'reusableLesson', 'confidenceBefore', 'confidenceAfter',
    'evidence', 'promotionRecommendation', 'applicability', 'counterexamples',
  ], [
    'schemaVersion', 'episodeId', 'createdAt', 'state', 'sourceDecisionId',
    'contextSnapshotId', 'originalProblem', 'selectedOption', 'expectedOutcomes',
    'actualOutcomes', 'unexpectedEffects', 'userCorrection', 'regressionOrRework',
    'causalAssessment', 'reusableLesson', 'confidenceBefore', 'confidenceAfter',
    'evidence', 'promotionRecommendation', 'applicability', 'counterexamples',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_KERNEL_SCHEMA_VERSION) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.episodeId, `${contractPath}.episodeId`, { pattern: SAFE_ID, max: 160 });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  enumValue(value.state, EXPERIENCE_STATES, `${contractPath}.state`);
  string(value.sourceDecisionId, `${contractPath}.sourceDecisionId`, { pattern: SAFE_ID, max: 160 });
  string(value.contextSnapshotId, `${contractPath}.contextSnapshotId`, { pattern: SAFE_ID, max: 160 });
  string(value.originalProblem, `${contractPath}.originalProblem`, { max: 4000 });
  string(value.selectedOption, `${contractPath}.selectedOption`, { max: 3000 });
  stringArray(value.expectedOutcomes, `${contractPath}.expectedOutcomes`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  stringArray(value.actualOutcomes, `${contractPath}.actualOutcomes`, { max: 64, unique: true, itemMax: 1000 });
  stringArray(value.unexpectedEffects, `${contractPath}.unexpectedEffects`, { max: 64, unique: true, itemMax: 1000 });
  string(value.userCorrection, `${contractPath}.userCorrection`, { max: 3000, allowEmpty: true });
  string(value.regressionOrRework, `${contractPath}.regressionOrRework`, { max: 3000, allowEmpty: true });
  string(value.causalAssessment, `${contractPath}.causalAssessment`, { max: 4000 });
  string(value.reusableLesson, `${contractPath}.reusableLesson`, { max: 4000, allowEmpty: true });
  numberValue(value.confidenceBefore, `${contractPath}.confidenceBefore`);
  numberValue(value.confidenceAfter, `${contractPath}.confidenceAfter`);
  array(value.evidence, `${contractPath}.evidence`, { max: 512, unique: true })
    .forEach((entry, index) => validateEvidenceRef(entry, `${contractPath}.evidence[${index}]`));
  enumValue(value.promotionRecommendation, ['none', 'observe-more', 'candidate', 'promote', 'reject', 'supersede'], `${contractPath}.promotionRecommendation`);
  stringArray(value.applicability, `${contractPath}.applicability`, { max: 64, unique: true, itemMax: 1000 });
  stringArray(value.counterexamples, `${contractPath}.counterexamples`, { max: 64, unique: true, itemMax: 1000 });

  const verifiedState = ['outcome-verified', 'pattern-candidate', 'promotion-proposed', 'promoted'];
  if (verifiedState.includes(value.state) && value.actualOutcomes.length === 0) {
    fail('verified-experience-without-outcome', `${contractPath}.actualOutcomes`);
  }
  if (['promotion-proposed', 'promoted'].includes(value.state) && value.evidence.length < 2) {
    fail('promotion-with-insufficient-evidence', `${contractPath}.evidence`);
  }
  if (value.state === 'promoted' && value.promotionRecommendation !== 'promote') {
    fail('promoted-state-mismatch', `${contractPath}.promotionRecommendation`);
  }
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}
