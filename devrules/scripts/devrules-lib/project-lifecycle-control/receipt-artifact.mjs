import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { RECEIPT_STATUSES } from './constants.mjs';
import { classifyEvents } from './scanner.mjs';

export const MAX_ARTIFACT_BYTES = 16 * 1024 * 1024;

function runGit(repo, args) {
  const result = spawnSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  return { ok: result.status === 0, stdout: String(result.stdout || '') };
}

export function sourceCommitCompatibility(repo, artifactCommit, currentCommit) {
  if (!artifactCommit || !currentCommit) return { compatible: true, mode: 'bound-at-import', changedPaths: [] };
  if (artifactCommit === currentCommit) return { compatible: true, mode: 'exact', changedPaths: [] };
  const ancestor = runGit(repo, ['merge-base', '--is-ancestor', artifactCommit, currentCommit]);
  if (!ancestor.ok) return { compatible: false, mode: 'not-ancestor', changedPaths: [] };
  const diff = runGit(repo, ['diff', '--name-only', '-z', `${artifactCommit}..${currentCommit}`]);
  if (!diff.ok) return { compatible: false, mode: 'diff-unavailable', changedPaths: [] };
  const changedPaths = diff.stdout.split('\0').filter(Boolean).map((item) => item.replace(/\\/g, '/'));
  const events = classifyEvents(changedPaths);
  const compatible = events.every((event) => event === 'control_plane_evidence_changed');
  return {
    compatible,
    mode: compatible ? 'ancestor-with-control-plane-only-diff' : 'product-inputs-changed',
    changedPaths,
    events,
  };
}

export function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

export function artifactStatus(value, capabilityId) {
  if (value?.recordType === 'devrules-release-assurance-receipt') {
    return RECEIPT_STATUSES.has(value.status) ? value.status : 'blocked';
  }
  if (value?.recordType === 'apple-app-review-risk-receipt') {
    return ['passed', 'failed'].includes(value.status) ? value.status : 'blocked';
  }
  if (value?.recordType === 'ios-physical-device-test-receipt') {
    return value.outcome === 'passed' ? 'passed' : value.outcome === 'failed' ? 'failed' : 'blocked';
  }
  if (value?.recordType === 'apple-app-store-launch-audit') {
    if (capabilityId === 'apple.submission-ready') {
      return value.stage?.stage === 'submission' && value.stage?.ready === true ? 'passed' : 'blocked';
    }
    return value.stage?.ready === true ? 'passed' : 'blocked';
  }
  if (RECEIPT_STATUSES.has(value?.status)) return value.status;
  if (value?.outcome === 'passed') return 'passed';
  if (value?.outcome === 'failed') return 'failed';
  return '';
}

export function artifactSourceCommit(value) {
  return String(
    value?.candidate?.sourceCommit
    || value?.release?.sourceCommit
    || value?.release?.source?.commit
    || value?.sourceCommit
    || '',
  );
}

export function validateSpecializedArtifact(value, capability, status) {
  const errors = [];
  const recordType = value?.recordType || '';
  if (!capability.acceptedArtifactRecordTypes.includes(recordType)) {
    errors.push(`${capability.id}: artifact recordType ${recordType || 'missing'} is not accepted`);
  }
  const requiredTrack = {
    'product.acceptance': 'product-acceptance',
    'repository.full-audit': 'full-repository-audit',
    'apple.aso': 'aso',
  }[capability.id];
  if (requiredTrack && value?.track !== requiredTrack) {
    errors.push(`${capability.id}: assurance artifact track must be ${requiredTrack}`);
  }
  if (status === 'passed') {
    if (recordType === 'devrules-release-assurance-receipt' && value?.status !== 'passed') {
      errors.push(`${capability.id}: assurance receipt is not passed`);
    }
    if (recordType === 'apple-app-review-risk-receipt' && value?.status !== 'passed') {
      errors.push(`${capability.id}: App Review risk receipt is not passed`);
    }
    if (recordType === 'ios-physical-device-test-receipt' && value?.outcome !== 'passed') {
      errors.push(`${capability.id}: physical-device receipt is not passed`);
    }
    if (recordType === 'apple-app-store-launch-audit') {
      if (capability.id === 'apple.submission-ready' && !(value?.stage?.stage === 'submission' && value.stage?.ready === true)) {
        errors.push('apple.submission-ready: launch audit is not a ready submission-stage audit');
      }
    }
  }
  return errors;
}
