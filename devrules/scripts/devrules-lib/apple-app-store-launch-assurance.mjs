import fs from 'node:fs/promises';

import { auditPhysicalDeviceReceipt } from './apple-physical-device-receipt.mjs';
import { auditTestFlightState } from './apple-testflight-control-state.mjs';
import {
  collectMaterialEvidence,
  readTestFlightState,
  resolveTestFlightRepoPath,
} from './apple-testflight-control-repository.mjs';
import {
  validateAssuranceReceipt,
  validateAssuranceReceiptEvidence,
} from './release-assurance.mjs';

const TRACK_GATES = {
  'product-acceptance': 'G1',
  aso: 'G3',
  'full-repository-audit': 'G7',
};

export async function inspectLaunchAssurance(repo, plan) {
  const expected = {
    candidateId: plan.release?.candidateId || '',
    sourceCommit: plan.release?.source?.commit || '',
    marketingVersion: String(plan.release?.marketingVersion || ''),
    buildNumber: String(plan.release?.buildNumber || ''),
  };
  const tracks = {};
  for (const track of Object.keys(TRACK_GATES)) {
    tracks[track] = await inspectTrackReceipt(repo, expected, track);
  }
  const testFlight = await inspectTestFlight(repo, expected);
  return {
    schemaVersion: 1,
    recordType: 'apple-launch-assurance-inspection',
    status: [
      ...Object.values(tracks).map((item) => item.status),
      testFlight.status,
    ].every((status) => status === 'verified') ? 'verified' : 'blocked',
    expected,
    tracks,
    testFlight,
  };
}

export function appendLaunchAssuranceIssues(inspection, _stage, issues) {
  for (const [track, gate] of Object.entries(TRACK_GATES)) {
    const item = inspection?.tracks?.[track];
    if (item?.status !== 'verified') {
      issues.push({
        gate,
        code: `ASSURANCE_${track.toUpperCase().replaceAll('-', '_')}`,
        message: `${track} receipt is ${item?.status || 'missing'}: ${(item?.issues || []).join('; ') || 'candidate-bound receipt required'}`,
        state: item?.status === 'stale' ? 'stale' : 'blocked',
        location: item?.path || '',
      });
    }
  }
  const testFlightStatus = inspection?.testFlight?.status;
  const testFlightIssues = inspection?.testFlight?.issues;
  if (testFlightStatus !== 'verified') {
    issues.push({
      gate: 'G8',
      code: 'ASSURANCE_TESTFLIGHT_PHYSICAL',
      message: `TestFlight and physical-device evidence is ${testFlightStatus || 'missing'}: ${(testFlightIssues || []).join('; ') || 'candidate-bound TestFlight state and exact-build device receipt required'}`,
      state: testFlightStatus === 'stale' ? 'stale' : 'blocked',
      location: inspection?.testFlight?.statePath || 'docs/testflight/state.json',
    });
  }
}

export function selectLaunchAssuranceFingerprintInput(inspection) {
  return {
    tracks: Object.fromEntries(Object.entries(inspection?.tracks || {}).map(([track, item]) => [
      track,
      {
        status: item.status || 'missing',
        path: item.path || '',
        fingerprint: item.receipt?.fingerprint || '',
      },
    ])),
    testFlight: {
      status: inspection?.testFlight?.status || 'missing',
      statePath: inspection?.testFlight?.statePath || 'docs/testflight/state.json',
      candidate: inspection?.testFlight?.candidate
        ? {
          candidateId: inspection.testFlight.candidate.candidateId,
          sourceCommit: inspection.testFlight.candidate.sourceCommit,
          buildNumber: inspection.testFlight.candidate.buildNumber,
          materialFingerprint: inspection.testFlight.candidate.materialFingerprint,
          buildEvidenceFingerprint: inspection.testFlight.candidate.buildEvidenceFingerprint,
        }
        : null,
      physical: {
        status: inspection?.testFlight?.physical?.status || 'missing',
        receipts: (inspection?.testFlight?.physical?.receipts || [])
          .map((item) => ({ path: item.path, fingerprint: item.fingerprint }))
          .sort((a, b) => a.path.localeCompare(b.path)),
      },
    },
  };
}

async function inspectTrackReceipt(repo, expected, track) {
  const relative = `docs/app-store/releases/${expected.candidateId}/assurance/${track}-receipt.json`;
  try {
    const resolved = await resolveTestFlightRepoPath(repo, relative, {
      label: `${track} receipt`,
      mustExist: true,
      file: true,
    });
    const receipt = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
    const validation = validateAssuranceReceipt(receipt, { ...expected, track });
    const evidenceValidation = await validateAssuranceReceiptEvidence(repo, receipt);
    const issues = [...validation.errors, ...evidenceValidation.errors];
    return {
      status: issues.length ? 'stale' : 'verified',
      path: resolved.normalized,
      receipt,
      issues,
    };
  } catch (error) {
    return { status: 'missing', path: relative, receipt: null, issues: [error.message] };
  }
}

async function inspectTestFlight(repo, expected) {
  const statePath = 'docs/testflight/state.json';
  try {
    const { state, resolved } = await readTestFlightState(repo, statePath);
    const candidate = state.releaseCandidates?.at(-1);
    const materialEvidence = candidate
      ? await collectMaterialEvidence(repo, candidate.materialRefs || [])
      : [];
    const candidateAudit = auditTestFlightState(state, () => materialEvidence, 'candidate');
    const submissionAudit = auditTestFlightState(state, () => materialEvidence, 'submission');
    const issues = [...candidateAudit.errors];
    if (!candidate) issues.push('no formal TestFlight release candidate exists');
    else {
      for (const [field, actual, wanted] of [
        ['candidateId', candidate.candidateId, expected.candidateId],
        ['sourceCommit', candidate.sourceCommit, expected.sourceCommit],
        ['marketingVersion', candidate.releaseVersion, expected.marketingVersion],
        ['buildNumber', String(candidate.buildNumber), expected.buildNumber],
      ]) {
        if (String(actual || '') !== String(wanted || '')) issues.push(`${field} does not match the launch candidate`);
      }
    }
    const build = candidate
      ? state.builds?.find((item) => Number(item.buildNumber) === Number(candidate.buildNumber))
      : null;
    const physical = await inspectPhysicalEvidence(repo, build, expected);
    issues.push(...physical.issues);
    const submissionIssues = [...issues, ...submissionAudit.errors];
    return {
      status: issues.length ? 'stale' : 'verified',
      submissionStatus: submissionIssues.length ? 'stale' : 'verified',
      statePath: resolved.normalized,
      candidate: candidate || null,
      candidateAudit,
      submissionAudit,
      physical,
      issues,
      submissionIssues,
    };
  } catch (error) {
    return {
      status: 'missing',
      submissionStatus: 'missing',
      statePath,
      candidate: null,
      physical: { status: 'missing', receipts: [], issues: [] },
      issues: [error.message],
      submissionIssues: [error.message],
    };
  }
}

async function inspectPhysicalEvidence(repo, build, expected) {
  const references = [...new Set(
    (build?.qa?.tests || [])
      .map((test) => String(test.evidence || '').split('#')[0])
      .filter(Boolean),
  )];
  const receipts = [];
  const issues = [];
  for (const reference of references) {
    try {
      const resolved = await resolveTestFlightRepoPath(repo, reference, {
        label: 'physical-device receipt',
        mustExist: true,
        file: true,
      });
      const bytes = await fs.readFile(resolved.target, 'utf8');
      let value;
      try {
        value = JSON.parse(bytes);
      } catch {
        continue;
      }
      if (value.recordType !== 'ios-physical-device-test-receipt') continue;
      const audit = auditPhysicalDeviceReceipt(value, {
        stage: 'candidate',
        receiptRef: resolved.normalized,
      });
      if (!audit.ok) {
        issues.push(...audit.errors.map((item) => `${reference}: ${item.message}`));
        continue;
      }
      const candidate = value.candidate || {};
      for (const [field, actual, wanted] of [
        ['candidateId', candidate.candidateId, expected.candidateId],
        ['sourceCommit', candidate.sourceCommit, expected.sourceCommit],
        ['marketingVersion', candidate.marketingVersion, expected.marketingVersion],
        ['buildNumber', String(candidate.buildNumber), expected.buildNumber],
      ]) {
        if (String(actual || '') !== String(wanted || '')) issues.push(`${reference}: ${field} does not match the launch candidate`);
      }
      receipts.push({ path: resolved.normalized, fingerprint: audit.receiptFingerprint });
    } catch (error) {
      issues.push(`${reference}: ${error.message}`);
    }
  }
  if (!receipts.length) issues.push('no passing exact-build physical-device receipt is imported into TestFlight QA');
  return { status: issues.length ? 'blocked' : 'verified', receipts, issues };
}
