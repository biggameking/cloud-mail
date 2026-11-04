import {
  CAPABILITY, COMMIT, DATETIME, DIGEST, INTELLIGENCE_KERNEL_SCHEMA_VERSION, SAFE_ID,
  array, assertIntelligencePublicSafe, datetime, enumValue, exact, fail, numberValue, object, optional, string,
  stringArray, validateEvidenceRef, validateUnknown,
} from './contract-core.mjs';

export function assertFeatureProposal(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'proposalId', 'createdAt', 'request', 'intent', 'problem',
    'constraints', 'nonGoals', 'evidence', 'expectedOutcomes', 'rollback', 'metadata',
  ], [
    'schemaVersion', 'proposalId', 'createdAt', 'request', 'intent', 'problem',
    'constraints', 'nonGoals', 'evidence', 'expectedOutcomes',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_KERNEL_SCHEMA_VERSION) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.proposalId, `${contractPath}.proposalId`, { pattern: SAFE_ID, max: 160 });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  string(value.request, `${contractPath}.request`, { max: 12000 });
  string(value.intent, `${contractPath}.intent`, { max: 4000 });
  string(value.problem, `${contractPath}.problem`, { max: 4000 });
  stringArray(value.constraints, `${contractPath}.constraints`, { unique: true, max: 128, itemMax: 1000 });
  stringArray(value.nonGoals, `${contractPath}.nonGoals`, { unique: true, max: 128, itemMax: 1000 });
  array(value.evidence, `${contractPath}.evidence`, { max: 256, unique: true })
    .forEach((entry, index) => validateEvidenceRef(entry, `${contractPath}.evidence[${index}]`));
  stringArray(value.expectedOutcomes, `${contractPath}.expectedOutcomes`, { min: 1, max: 64, unique: true, itemMax: 1000 });
  optional(value.rollback, () => string(value.rollback, `${contractPath}.rollback`, { max: 3000 }));
  optional(value.metadata, () => object(value.metadata, `${contractPath}.metadata`));
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}

export function assertSystemSnapshot(value, contractPath = '$') {
  exact(value, [
    'schemaVersion', 'snapshotId', 'createdAt', 'repository', 'commitSha',
    'authorityDigest', 'moduleDigest', 'ruleDigest', 'workflowDigest', 'workingTreeDigest',
    'relevantCapabilities', 'activeOwners', 'dependencies', 'healthSignals',
    'relatedDecisions', 'validatedExperience', 'evidence', 'staleSources',
    'conflicts', 'unknowns',
  ], [
    'schemaVersion', 'snapshotId', 'createdAt', 'repository', 'commitSha',
    'authorityDigest', 'moduleDigest', 'relevantCapabilities', 'activeOwners',
    'dependencies', 'healthSignals', 'relatedDecisions', 'validatedExperience',
    'evidence', 'staleSources', 'conflicts', 'unknowns',
  ], contractPath);
  if (value.schemaVersion !== INTELLIGENCE_KERNEL_SCHEMA_VERSION) fail('schema-version', `${contractPath}.schemaVersion`);
  string(value.snapshotId, `${contractPath}.snapshotId`, { pattern: SAFE_ID, max: 160 });
  datetime(value.createdAt, `${contractPath}.createdAt`);
  string(value.repository, `${contractPath}.repository`, { max: 500 });
  string(value.commitSha, `${contractPath}.commitSha`, { pattern: COMMIT, max: 64 });
  string(value.authorityDigest, `${contractPath}.authorityDigest`, { pattern: DIGEST, max: 71 });
  optional(value.workingTreeDigest, () => string(value.workingTreeDigest, `${contractPath}.workingTreeDigest`, { pattern: DIGEST, max: 71 }));
  string(value.moduleDigest, `${contractPath}.moduleDigest`, { pattern: DIGEST, max: 71 });
  optional(value.ruleDigest, () => string(value.ruleDigest, `${contractPath}.ruleDigest`, { pattern: DIGEST, max: 71 }));
  optional(value.workflowDigest, () => string(value.workflowDigest, `${contractPath}.workflowDigest`, { pattern: DIGEST, max: 71 }));
  array(value.relevantCapabilities, `${contractPath}.relevantCapabilities`, { max: 256, unique: true }).forEach((entry, index) => {
    exact(entry, ['id', 'moduleId', 'owner', 'match', 'score', 'summary'], ['id', 'moduleId', 'owner', 'match', 'score'], `${contractPath}.relevantCapabilities[${index}]`);
    string(entry.id, `${contractPath}.relevantCapabilities[${index}].id`, { pattern: CAPABILITY, max: 160 });
    string(entry.moduleId, `${contractPath}.relevantCapabilities[${index}].moduleId`, { pattern: SAFE_ID, max: 160 });
    string(entry.owner, `${contractPath}.relevantCapabilities[${index}].owner`, { max: 500 });
    enumValue(entry.match, ['exact', 'partial', 'adjacent', 'none'], `${contractPath}.relevantCapabilities[${index}].match`);
    numberValue(entry.score, `${contractPath}.relevantCapabilities[${index}].score`);
    optional(entry.summary, () => string(entry.summary, `${contractPath}.relevantCapabilities[${index}].summary`, { max: 1000 }));
  });
  stringArray(value.activeOwners, `${contractPath}.activeOwners`, { max: 256, unique: true, itemMax: 500 });
  stringArray(value.dependencies, `${contractPath}.dependencies`, { max: 256, unique: true, itemMax: 500 });
  stringArray(value.healthSignals, `${contractPath}.healthSignals`, { max: 256, unique: true, itemMax: 1000 });
  stringArray(value.relatedDecisions, `${contractPath}.relatedDecisions`, { max: 256, unique: true, itemMax: 500 });
  stringArray(value.validatedExperience, `${contractPath}.validatedExperience`, { max: 256, unique: true, itemMax: 500 });
  array(value.evidence, `${contractPath}.evidence`, { max: 512, unique: true })
    .forEach((entry, index) => validateEvidenceRef(entry, `${contractPath}.evidence[${index}]`));
  stringArray(value.staleSources, `${contractPath}.staleSources`, { max: 256, unique: true, itemMax: 1000 });
  stringArray(value.conflicts, `${contractPath}.conflicts`, { max: 256, unique: true, itemMax: 1000 });
  array(value.unknowns, `${contractPath}.unknowns`, { max: 256, unique: true })
    .forEach((entry, index) => validateUnknown(entry, `${contractPath}.unknowns[${index}]`));
  assertIntelligencePublicSafe(value, contractPath);
  return value;
}
