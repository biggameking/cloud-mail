import fs from 'node:fs/promises';

import { RECEIPT_STATUSES } from './constants.mjs';
import { nowIso, nonEmpty, sha256, stableFingerprint } from './format.mjs';
import { resolveRepositoryPath } from './safe-files.mjs';
import {
  MAX_ARTIFACT_BYTES,
  artifactSourceCommit,
  artifactStatus,
  inside,
  sourceCommitCompatibility,
  validateSpecializedArtifact,
} from './receipt-artifact.mjs';

export function createAdoptionReceipt(snapshot, registryFingerprint) {
  const recordedAt = nowIso();
  const payload = {
    schemaVersion: 1,
    recordType: 'project-lifecycle-capability-receipt',
    capabilityId: 'project.adoption',
    receiptType: 'project-lifecycle-adoption-receipt',
    status: 'passed',
    producer: {
      owner: 'project-lifecycle-control-plane',
      workflow: 'workflows/project-lifecycle-control-plane.md',
      command: 'adopt',
    },
    binding: {
      repositoryIdentity: snapshot.repository.remoteIdentity || snapshot.repository.canonicalRoot,
      sourceCommit: snapshot.source.headCommit,
      sourceFingerprint: snapshot.source.sourceFingerprint,
      lastReconciledSourceFingerprint: snapshot.source.sourceFingerprint,
      snapshotFingerprint: snapshot.snapshotFingerprint,
      registryFingerprint,
    },
    evidence: {
      kind: 'repository-scan',
      inventoryDigest: snapshot.inventory.digest,
      inventoryTruncated: snapshot.inventory.truncated,
      gitAvailable: snapshot.repository.gitAvailable,
    },
    rationale: 'The repository was read without modifying project-owned files and was classified without treating file presence as completion evidence.',
    recordedAt,
    stale: false,
  };
  payload.id = stableFingerprint({
    capabilityId: payload.capabilityId,
    status: payload.status,
    producer: payload.producer,
    binding: payload.binding,
    evidence: payload.evidence,
  });
  return payload;
}

export async function importCapabilityReceipt({
  repo,
  stateRoot,
  artifactPath,
  capability,
  snapshot,
  requestedStatus = '',
  rationale = '',
  decisionRef = '',
  producerCommand = '',
}) {
  const resolved = await resolveRepositoryPath(repo, artifactPath, {
    label: 'receipt artifact',
    mustExist: true,
    file: true,
  });
  if (inside(stateRoot, resolved.target)) {
    throw new Error('receipt artifact cannot be the lifecycle state, dispatch, decision, handoff, or receipt ledger itself');
  }
  const stat = await fs.lstat(resolved.target);
  if (stat.size > MAX_ARTIFACT_BYTES) throw new Error(`receipt artifact exceeds ${MAX_ARTIFACT_BYTES} bytes`);
  const bytes = await fs.readFile(resolved.target);
  let value;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    throw new Error(`receipt artifact must be JSON: ${error.message}`);
  }
  const derivedStatus = artifactStatus(value, capability.id);
  const status = requestedStatus || derivedStatus;
  if (!RECEIPT_STATUSES.has(status)) throw new Error(`receipt status is invalid or cannot be derived: ${status || 'missing'}`);
  if (requestedStatus && derivedStatus && requestedStatus !== derivedStatus) {
    throw new Error(`requested status ${requestedStatus} contradicts artifact outcome ${derivedStatus}`);
  }
  if (status === 'not_applicable' && (!nonEmpty(rationale) || !nonEmpty(decisionRef))) {
    throw new Error('not_applicable requires both rationale and decisionRef');
  }
  const specializedErrors = validateSpecializedArtifact(value, capability, status);
  if (specializedErrors.length) throw new Error(specializedErrors.join('; '));

  const artifactCommit = artifactSourceCommit(value);
  const currentCommit = snapshot.source.headCommit || '';
  const sourceCompatibility = sourceCommitCompatibility(repo, artifactCommit, currentCommit);
  const sourceCommitMatches = sourceCompatibility.compatible;
  const artifactSha256 = sha256(bytes);
  const receipt = {
    schemaVersion: 1,
    recordType: 'project-lifecycle-capability-receipt',
    capabilityId: capability.id,
    receiptType: capability.receiptType,
    status,
    producer: {
      owner: capability.owner,
      workflow: capability.workflow,
      command: producerCommand,
      artifactRecordType: value.recordType || '',
    },
    binding: {
      repositoryIdentity: snapshot.repository.remoteIdentity || snapshot.repository.canonicalRoot,
      sourceCommit: artifactCommit || currentCommit,
      sourceCommitMatchesAtImport: sourceCommitMatches,
      sourceCompatibilityMode: sourceCompatibility.mode,
      sourceCompatibilityEvents: sourceCompatibility.events || [],
      sourceFingerprint: snapshot.source.sourceFingerprint,
      lastReconciledSourceFingerprint: sourceCommitMatches ? snapshot.source.sourceFingerprint : '',
      snapshotFingerprint: snapshot.snapshotFingerprint,
      candidateId: String(value?.candidate?.candidateId || value?.release?.candidateId || ''),
      marketingVersion: String(value?.candidate?.marketingVersion || value?.release?.marketingVersion || ''),
      buildNumber: String(value?.candidate?.buildNumber || value?.release?.buildNumber || ''),
    },
    artifact: {
      path: resolved.normalized,
      sha256: artifactSha256,
      bytes: bytes.length,
    },
    rationale,
    decisionRef,
    limitations: Array.isArray(value?.limitations) ? value.limitations : [],
    contradictions: Array.isArray(value?.contradictions) ? value.contradictions : [],
    recordedAt: nowIso(),
    stale: !sourceCommitMatches,
    invalidationReasons: sourceCommitMatches ? [] : ['artifact source commit does not match the current repository commit'],
  };
  receipt.id = stableFingerprint({
    capabilityId: receipt.capabilityId,
    status: receipt.status,
    producer: receipt.producer,
    binding: receipt.binding,
    artifact: receipt.artifact,
    rationale: receipt.rationale,
    decisionRef: receipt.decisionRef,
  });
  return receipt;
}
