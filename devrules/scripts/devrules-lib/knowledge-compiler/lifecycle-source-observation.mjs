import { assertSourceSet, digestObject, stableClone, stableJson } from './contract.mjs';
import { validatePrivateCatalogEntry } from './private-catalog.mjs';
import { STABLE_ID, SECRET, PRIVATE_PATH, exact, digest } from './lifecycle-observation-primitives.mjs';

const DRIFT_FIELDS = new Set([
  'schemaVersion',
  'recordType',
  'entryId',
  'entryDigest',
  'expectedSourceSetId',
  'observedSourceSetId',
  'sourceSnapshotDigest',
  'status',
  'sourceSetIdentityChanged',
  'contentDigestSetChanged',
  'missingSourceIds',
  'addedSourceIds',
  'policyChangedSourceIds',
  'mutateEntry',
  'deleteSource',
  'renderCandidate',
  'promote',
  'observationDigest',
]);

export function buildSourceSnapshot(sourceSet) {
  assertSourceSet(sourceSet);
  const withoutDigest = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-source-snapshot',
    sourceSetId: sourceSet.sourceSetId,
    sources: sourceSet.sources
      .map((source) => ({
        sourceId: source.sourceId,
        contentDigest: source.contentDigest,
        rightsClass: source.rightsClass,
        confidentialityClass: source.confidentialityClass,
        egressPolicy: source.egressPolicy,
        status: source.status,
      }))
      .sort((left, right) => left.sourceId.localeCompare(right.sourceId)),
    authority: {
      readRawContent: false,
      mutateEntry: false,
      deleteSource: false,
      renderCandidate: false,
      promote: false,
    },
  };
  return Object.freeze(stableClone({
    ...withoutDigest,
    snapshotDigest: digestObject(withoutDigest),
  }));
}

export function compareObservedSourceSet(entry, observedSourceSet) {
  const entryIssues = validatePrivateCatalogEntry(entry);
  if (entryIssues.length) throw new Error(`invalid private entry:\n- ${entryIssues.join('\n- ')}`);
  const snapshot = buildSourceSnapshot(observedSourceSet);
  const expectedIds = new Set(entry.sourcePolicies.map((policy) => policy.sourceId));
  const observedIds = new Set(snapshot.sources.map((source) => source.sourceId));
  const missingSourceIds = [...expectedIds].filter((sourceId) => !observedIds.has(sourceId)).sort();
  const addedSourceIds = [...observedIds].filter((sourceId) => !expectedIds.has(sourceId)).sort();
  const observedById = new Map(snapshot.sources.map((source) => [source.sourceId, source]));
  const policyChangedSourceIds = entry.sourcePolicies
    .filter((policy) => {
      const current = observedById.get(policy.sourceId);
      if (!current) return false;
      return stableJson({
        rightsClass: policy.rightsClass,
        confidentialityClass: policy.confidentialityClass,
        egressPolicy: policy.egressPolicy,
      }) !== stableJson({
        rightsClass: current.rightsClass,
        confidentialityClass: current.confidentialityClass,
        egressPolicy: current.egressPolicy,
      });
    })
    .map((policy) => policy.sourceId)
    .sort();
  const expectedDigestSet = [...entry.sourceDigests].sort();
  const observedDigestSet = [...new Set(snapshot.sources.map((source) => source.contentDigest))].sort();
  const contentDigestSetChanged = stableJson(expectedDigestSet) !== stableJson(observedDigestSet);
  const status = (
    observedSourceSet.sourceSetId !== entry.sourceSetId
    || missingSourceIds.length
    || addedSourceIds.length
    || policyChangedSourceIds.length
    || contentDigestSetChanged
  ) ? 'drift-detected' : 'unchanged';
  const withoutDigest = {
    schemaVersion: 1,
    recordType: 'devrules-knowledge-source-drift-observation',
    entryId: entry.entryId,
    entryDigest: entry.recordDigest,
    expectedSourceSetId: entry.sourceSetId,
    observedSourceSetId: observedSourceSet.sourceSetId,
    sourceSnapshotDigest: snapshot.snapshotDigest,
    status,
    sourceSetIdentityChanged: observedSourceSet.sourceSetId !== entry.sourceSetId,
    contentDigestSetChanged,
    missingSourceIds,
    addedSourceIds,
    policyChangedSourceIds,
    mutateEntry: false,
    deleteSource: false,
    renderCandidate: false,
    promote: false,
  };
  const observation = {
    ...withoutDigest,
    observationDigest: digestObject(withoutDigest),
  };
  const issues = validateSourceDriftObservation(observation);
  if (issues.length) throw new Error(`invalid source drift observation:\n- ${issues.join('\n- ')}`);
  return Object.freeze(stableClone(observation));
}

function sourceIdList(value, label, issues) {
  if (
    !Array.isArray(value)
    || value.length > 256
    || new Set(value).size !== value.length
    || value.some((entry) => typeof entry !== 'string' || !STABLE_ID.test(entry))
  ) {
    issues.push(`${label} must be a bounded unique source-id list`);
    return;
  }
  if (stableJson(value) !== stableJson([...value].sort())) issues.push(`${label} must be sorted`);
}

export function validateSourceDriftObservation(value) {
  const issues = [];
  if (!exact(value, DRIFT_FIELDS, 'driftObservation', issues)) return issues;
  if (value.schemaVersion !== 1) issues.push('driftObservation.schemaVersion is unsupported');
  if (value.recordType !== 'devrules-knowledge-source-drift-observation') {
    issues.push('driftObservation.recordType is unsupported');
  }
  for (const key of ['entryId', 'expectedSourceSetId', 'observedSourceSetId']) {
    if (typeof value[key] !== 'string' || !STABLE_ID.test(value[key])) issues.push(`driftObservation.${key} is invalid`);
  }
  for (const key of ['entryDigest', 'sourceSnapshotDigest']) {
    digest(value[key], `driftObservation.${key}`, issues);
  }
  if (!['unchanged', 'drift-detected'].includes(value.status)) {
    issues.push('driftObservation.status is unsupported');
  }
  for (const key of [
    'sourceSetIdentityChanged', 'contentDigestSetChanged', 'mutateEntry',
    'deleteSource', 'renderCandidate', 'promote',
  ]) {
    if (typeof value[key] !== 'boolean') issues.push(`driftObservation.${key} must be boolean`);
  }
  for (const key of ['mutateEntry', 'deleteSource', 'renderCandidate', 'promote']) {
    if (value[key] !== false) issues.push(`driftObservation.${key} must be false`);
  }
  sourceIdList(value.missingSourceIds, 'driftObservation.missingSourceIds', issues);
  sourceIdList(value.addedSourceIds, 'driftObservation.addedSourceIds', issues);
  sourceIdList(value.policyChangedSourceIds, 'driftObservation.policyChangedSourceIds', issues);
  const changed = value.sourceSetIdentityChanged
    || value.contentDigestSetChanged
    || value.missingSourceIds?.length > 0
    || value.addedSourceIds?.length > 0
    || value.policyChangedSourceIds?.length > 0;
  if ((value.status === 'drift-detected') !== Boolean(changed)) {
    issues.push('driftObservation.status does not match its change flags');
  }
  const semantic = stableClone(value);
  delete semantic.observationDigest;
  if (value.observationDigest !== digestObject(semantic)) {
    issues.push('driftObservation.observationDigest is stale or invalid');
  }
  const serialized = JSON.stringify(value);
  if (SECRET.test(serialized) || PRIVATE_PATH.test(serialized)) {
    issues.push('driftObservation contains secret or private-path data');
  }
  return [...new Set(issues)];
}
