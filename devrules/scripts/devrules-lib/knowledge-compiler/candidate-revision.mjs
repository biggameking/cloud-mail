import { digestObject, stableClone, stableJson } from './contract.mjs';
import { validatePrivateCandidateBundle } from './candidate-renderer.mjs';

function assertBundle(bundle, label) {
  const issues = validatePrivateCandidateBundle(bundle);
  if (issues.length) throw new Error(`${label} is invalid:\n- ${issues.join('\n- ')}`);
}

function jsonFile(bundle, filePath) {
  const file = bundle.files.find((entry) => entry.path === filePath);
  if (!file) throw new Error(`${filePath} is missing`);
  return JSON.parse(file.content);
}

export function comparePrivateCandidateBundles({ previous, current } = {}) {
  assertBundle(previous, 'previous bundle');
  assertBundle(current, 'current bundle');
  if (previous.identity.skillId !== current.identity.skillId) {
    throw new Error('candidate comparison requires the same skillId');
  }

  const previousFiles = new Map(previous.files.map((file) => [file.path, file.contentDigest]));
  const currentFiles = new Map(current.files.map((file) => [file.path, file.contentDigest]));
  const paths = [...new Set([...previousFiles.keys(), ...currentFiles.keys()])].sort();
  const changedFiles = paths.filter((filePath) => previousFiles.get(filePath) !== currentFiles.get(filePath));

  const previousCoverage = jsonFile(previous, 'coverage.json').units || [];
  const currentCoverage = jsonFile(current, 'coverage.json').units || [];
  const previousUnits = new Map(previousCoverage.map((entry) => [entry.unitId, entry]));
  const currentUnits = new Map(currentCoverage.map((entry) => [entry.unitId, entry]));
  const tombstones = [...previousUnits.keys()]
    .filter((unitId) => !currentUnits.has(unitId))
    .sort()
    .map((unitId) => ({
      unitId,
      previousContentDigest: previousUnits.get(unitId).contentDigest,
      reason: 'unit is absent from the current candidate revision; no deletion is authorized',
    }));
  const addedUnits = [...currentUnits.keys()].filter((unitId) => !previousUnits.has(unitId)).sort();
  const changedUnits = [...currentUnits.keys()]
    .filter((unitId) => (
      previousUnits.has(unitId)
      && stableJson(previousUnits.get(unitId)) !== stableJson(currentUnits.get(unitId))
    ))
    .sort();

  let disposition = 'candidate-revision';
  if (previous.bundleId === current.bundleId) disposition = 'no-op';
  else if (previous.candidatePackage.candidateId === current.candidatePackage.candidateId) {
    disposition = 'assessment-update';
  }

  const withoutId = {
    schemaVersion: 1,
    recordType: 'devrules-private-candidate-comparison',
    skillId: current.identity.skillId,
    previousBundleId: previous.bundleId,
    currentBundleId: current.bundleId,
    previousCandidateId: previous.candidatePackage.candidateId,
    currentCandidateId: current.candidatePackage.candidateId,
    disposition,
    changedFiles,
    addedUnits,
    changedUnits,
    tombstones,
    writeAuthorized: false,
    overwriteAuthorized: false,
    deleteAuthorized: false,
    lifecycleMutationAuthorized: false,
  };
  return Object.freeze(stableClone({
    ...withoutId,
    comparisonId: digestObject(withoutId),
  }));
}
