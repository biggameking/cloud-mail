import {
  assertExtractionRecord,
  assertSourceSet,
  digestObject,
  stableClone,
} from '../contract.mjs';
import {
  ACQUISITION_AUTHORITY,
  validateAcquisitionRecord,
} from './contract.mjs';

const PROVIDER_ID = 'provider:existing-acquisition-records';
const PROVIDER_DIGEST = digestObject({
  adapter: 'knowledge-compiler-acquisition-compatibility',
  schemaVersion: 1,
  sourceOwnersRetained: true,
  network: false,
  rawContentEmbedded: false,
});

function assertRecords(records) {
  if (!Array.isArray(records) || records.length < 1 || records.length > 256) {
    throw new Error('records must contain between 1 and 256 entries');
  }
  const sourceIds = new Set();
  for (const [index, record] of records.entries()) {
    const issues = validateAcquisitionRecord(record);
    if (issues.length) {
      throw new Error(`records[${index}] is invalid:\n- ${issues.join('\n- ')}`);
    }
    if (sourceIds.has(record.sourceId)) throw new Error(`duplicate sourceId: ${record.sourceId}`);
    sourceIds.add(record.sourceId);
  }
}

function sourceSetId(records) {
  return `source-set:acquisition:${digestObject(records.map((record) => ({
    sourceId: record.sourceId,
    recordDigest: record.recordDigest,
  }))).slice(7, 31)}`;
}

function sourceSetSource(record) {
  return {
    sourceId: record.sourceId,
    contentDigest: record.contentDigest,
    mediaType: record.mediaType,
    acquisitionMethod: record.acquisitionMethod,
    rightsClass: record.rightsClass,
    confidentialityClass: record.confidentialityClass,
    egressPolicy: record.egressPolicy,
    status: record.status,
    portableRef: `acquisition-record:${record.recordDigest.slice(7, 31)}`,
    observedDate: record.retrievedAt.slice(0, 10),
  };
}

function extractionStatus(readyCount, totalCount) {
  if (readyCount === totalCount) return 'complete';
  if (readyCount > 0) return 'partial';
  return 'blocked';
}

export function toKnowledgeCompilerAcquisitionBundle(records) {
  assertRecords(records);
  const sorted = [...records].sort((left, right) => left.sourceId.localeCompare(right.sourceId));
  const sourceSet = {
    schemaVersion: 1,
    sourceSetId: sourceSetId(sorted),
    portable: true,
    rawBytesEmbedded: false,
    sources: sorted.map(sourceSetSource),
  };
  assertSourceSet(sourceSet);

  const ready = sorted.filter((record) => record.status === 'ready');
  const failed = sorted.filter((record) => record.status !== 'ready');
  const extractionWithoutId = {
    schemaVersion: 1,
    providerId: PROVIDER_ID,
    providerDigest: PROVIDER_DIGEST,
    requestedSourceIds: sorted.map((record) => record.sourceId),
    processedSourceIds: ready.map((record) => record.sourceId),
    failedSources: failed.map((record) => ({
      sourceId: record.sourceId,
      reason: `existing acquisition is ${record.status}: ${record.reasonCode || 'no reason code'}`,
    })),
    status: extractionStatus(ready.length, sorted.length),
    networkUsed: false,
    dependenciesInstalled: false,
    generatedContentExecuted: false,
    units: ready.map((record, ordinal) => ({
      unitId: `${record.sourceId}:acquired-document`,
      sourceId: record.sourceId,
      kind: 'document',
      ordinal,
      contentDigest: record.contentDigest,
      textRef: record.contentLocator,
      title: record.title,
    })),
    observations: {
      sanitizationFindings: [],
      mediaLoss: [],
      structureWarnings: failed.map((record) => (
        `${record.sourceId}: acquisition ${record.status} (${record.reasonCode || 'unknown'})`
      )),
    },
  };
  const extractionRecord = {
    ...extractionWithoutId,
    extractionId: digestObject(extractionWithoutId),
  };
  assertExtractionRecord(extractionRecord);

  const readiness = acquisitionReadiness(sorted);
  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-acquisition-compatibility-bundle',
    acquisitionRecordDigests: sorted.map((record) => record.recordDigest),
    sourceSet,
    extractionRecord,
    readiness,
    authority: { ...ACQUISITION_AUTHORITY },
  };
  return Object.freeze(stableClone({
    ...withoutId,
    bundleId: digestObject(withoutId),
  }));
}

export function acquisitionReadiness(records) {
  assertRecords(records);
  const readyCount = records.filter((record) => record.status === 'ready').length;
  const blockedSources = records
    .filter((record) => record.status !== 'ready')
    .map((record) => ({
      sourceId: record.sourceId,
      status: record.status,
      reasonCode: record.reasonCode,
    }));
  const rightsReviewSources = records
    .filter((record) => (
      record.rightsClass === 'unknown'
      || record.confidentialityClass !== 'public'
      || record.egressPolicy !== 'explicit-provider-only'
    ))
    .map((record) => record.sourceId);
  return {
    readyForP2Planning: readyCount === records.length,
    partialPlanningPossible: readyCount > 0 && readyCount < records.length,
    readySourceCount: readyCount,
    totalSourceCount: records.length,
    blockedSources,
    rightsReviewRequired: rightsReviewSources.length > 0,
    rightsReviewSources,
    selectedFormationOutcome: null,
    formationAuthority: 'P2-planner-only',
  };
}
