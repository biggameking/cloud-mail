import {
  assertExtractionRecord,
  assertKnowledgeIr,
  assertSkillPlan,
  assertSourceSet,
  stableJson,
} from './contract.mjs';
import {
  CANDIDATE_OUTCOMES,
  KNOWN_RIGHTS_LANES,
  PRIVATE_CANDIDATE_FILES,
  PUBLIC_SOURCE_RIGHTS,
} from './candidate-constants.mjs';
import {
  assertBoundedLine,
  assertObject,
} from './candidate-helpers.mjs';

const SAFE_SKILL_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

export function validateCandidateIdentity(identity) {
  assertObject(identity, 'identity', new Set(['skillId', 'displayName', 'description']));
  assertBoundedLine(identity.skillId, 'identity.skillId', 64);
  if (!SAFE_SKILL_ID.test(identity.skillId)) {
    throw new Error('identity.skillId is not a safe Skill slug');
  }
  assertBoundedLine(identity.displayName, 'identity.displayName', 160);
  assertBoundedLine(identity.description, 'identity.description', 500);
  return identity;
}

export function validateSecurityDecision(value) {
  assertObject(
    value,
    'securityDecision',
    new Set(['state', 'findings', 'generatedExecutableReviewed']),
  );
  if (!['pass', 'fail', 'unknown'].includes(value.state)) {
    throw new Error('securityDecision.state is invalid');
  }
  if (!Array.isArray(value.findings) || value.findings.length > 64) {
    throw new Error('securityDecision.findings is invalid');
  }
  value.findings.forEach((entry, index) => {
    assertBoundedLine(entry, `securityDecision.findings[${index}]`, 1000);
  });
  if (typeof value.generatedExecutableReviewed !== 'boolean') {
    throw new Error('securityDecision.generatedExecutableReviewed must be boolean');
  }
  return value;
}

export function validateRightsDecision(value, sourceSet) {
  assertObject(value, 'rightsDecision', new Set(['state', 'allowedLanes', 'findings']));
  if (!['pass', 'fail', 'unknown'].includes(value.state)) {
    throw new Error('rightsDecision.state is invalid');
  }
  if (!Array.isArray(value.findings) || value.findings.length > 64) {
    throw new Error('rightsDecision.findings is invalid');
  }
  value.findings.forEach((entry, index) => {
    assertBoundedLine(entry, `rightsDecision.findings[${index}]`, 1000);
  });
  if (
    !Array.isArray(value.allowedLanes)
    || value.allowedLanes.length > KNOWN_RIGHTS_LANES.size
    || new Set(value.allowedLanes).size !== value.allowedLanes.length
  ) throw new Error('rightsDecision.allowedLanes is invalid');

  for (const [index, lane] of value.allowedLanes.entries()) {
    assertBoundedLine(lane, `rightsDecision.allowedLanes[${index}]`, 120);
    if (!KNOWN_RIGHTS_LANES.has(lane)) {
      throw new Error(`rightsDecision.allowedLanes contains unknown lane ${lane}`);
    }
  }
  if (!value.allowedLanes.includes('private-candidate')) {
    throw new Error('rightsDecision must retain the private-candidate lane');
  }
  if (value.state !== 'pass' && value.allowedLanes.includes('public-review-required')) {
    throw new Error('public review requires a passing rights decision');
  }
  if (value.allowedLanes.includes('public-review-required')) {
    for (const source of sourceSet.sources) {
      if (
        !PUBLIC_SOURCE_RIGHTS.has(source.rightsClass)
        || source.confidentialityClass !== 'public'
        || source.egressPolicy === 'blocked'
        || source.egressPolicy === 'local-only'
      ) {
        throw new Error(`source ${source.sourceId} is not eligible for public review`);
      }
    }
  }
  return value;
}

export function assertSourceAndIrAlignment(sourceSet, knowledgeIr) {
  assertSourceSet(sourceSet);
  assertKnowledgeIr(knowledgeIr);
  const sourceIds = [...sourceSet.sources.map((source) => source.sourceId)].sort();
  const irSourceIds = [...knowledgeIr.sourceIds].sort();
  if (stableJson(sourceIds) !== stableJson(irSourceIds)) {
    throw new Error('sourceSet.sources must exactly match knowledgeIr.sourceIds');
  }
  for (const source of sourceSet.sources) {
    if (source.status !== 'ready') {
      throw new Error(`source ${source.sourceId} is not ready for candidate rendering`);
    }
  }
}

export function assertExtractionAlignment(extractionRecord, knowledgeIr) {
  if (extractionRecord === undefined || extractionRecord === null) return;
  assertExtractionRecord(extractionRecord);
  if (['failed', 'blocked'].includes(extractionRecord.status)) {
    throw new Error('failed or blocked extraction cannot support a candidate');
  }
  const processed = new Set(extractionRecord.processedSourceIds);
  for (const sourceId of knowledgeIr.sourceIds) {
    if (!processed.has(sourceId)) {
      throw new Error(`Knowledge IR source was not processed by extraction: ${sourceId}`);
    }
  }
}

export function assertPlanMatchesIr(knowledgeIr, skillPlan) {
  assertKnowledgeIr(knowledgeIr);
  assertSkillPlan(skillPlan);
  if (!CANDIDATE_OUTCOMES.has(skillPlan.formationOutcome)) {
    throw new Error('Skill plan does not describe a new private candidate');
  }
  if (skillPlan.sourceBound !== knowledgeIr.governance.sourceBound) {
    throw new Error('skillPlan.sourceBound must match knowledgeIr.governance.sourceBound');
  }
  if (
    skillPlan.formationOutcome === 'PRIVATE_SOURCE_BOUND_CANDIDATE'
    && skillPlan.sourceBound !== true
  ) throw new Error('PRIVATE_SOURCE_BOUND_CANDIDATE must remain source-bound');
  if (
    skillPlan.formationOutcome === 'GENERALIZED_OPERATIONAL_CANDIDATE'
    && skillPlan.sourceBound !== false
  ) throw new Error('GENERALIZED_OPERATIONAL_CANDIDATE must not remain source-bound');

  const irTasks = new Set(knowledgeIr.operationalization.targetTasks);
  const irTriggers = new Set(knowledgeIr.operationalization.triggers);
  for (const task of skillPlan.targetTasks) {
    if (!irTasks.has(task)) {
      throw new Error(`skillPlan target task is absent from Knowledge IR: ${task}`);
    }
  }
  for (const trigger of skillPlan.triggers) {
    if (!irTriggers.has(trigger)) {
      throw new Error(`skillPlan trigger is absent from Knowledge IR: ${trigger}`);
    }
  }
  const planned = [...skillPlan.files].sort((a, b) => a.localeCompare(b));
  const expected = [...PRIVATE_CANDIDATE_FILES].sort((a, b) => a.localeCompare(b));
  if (stableJson(planned) !== stableJson(expected)) {
    throw new Error('skillPlan.files must equal the complete private candidate file contract');
  }
}
