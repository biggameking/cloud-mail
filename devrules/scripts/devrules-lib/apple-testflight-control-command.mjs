import fs from 'node:fs/promises';
import path from 'node:path';

import { auditPhysicalDeviceReceipt } from './apple-physical-device-receipt.mjs';
import {
  approveTestFlightCandidate,
  auditTestFlightState,
  createTestFlightState,
  prepareTestFlightBuild,
  promoteTestFlightBuild,
  recordTestFlightDistribution,
  recordTestFlightQa,
  testFlightCandidateId,
} from './apple-testflight-control-state.mjs';
import {
  DEFAULT_TESTFLIGHT_STATE_PATH,
  assertReleaseWorktreeClean,
  collectGitDelta,
  collectMaterialEvidence,
  readJsonInput,
  readTestFlightState,
  resolveGitCommit,
  resolveTestFlightRepoPath,
  writeTestFlightState,
} from './apple-testflight-control-repository.mjs';
import {
  renderTestFlightControl,
  writeTestFlightControl,
} from './apple-testflight-control-render.mjs';

export async function runAppleTestFlightControlCommand(action, options = {}) {
  if (!options.repo) throw new Error('apple testflight requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const statePath = String(options.state || DEFAULT_TESTFLIGHT_STATE_PATH);
  if (action === 'init-current') return initialize(repo, statePath, options);
  const { state, resolved } = await readTestFlightState(repo, statePath);
  if (action === 'status') return statusResult(repo, resolved.normalized, state);
  if (action === 'render') {
    const files = renderTestFlightControl(state);
    if (options.apply === true) await writeTestFlightControl(repo, files);
    return result(action, options, resolved.normalized, files);
  }
  if (action === 'audit') {
    const stage = String(options.stage || 'registry');
    let materialCache = [];
    if (state.releaseCandidates.length) {
      materialCache = await collectMaterialEvidence(repo, state.releaseCandidates.at(-1).materialRefs);
    }
    const audit = auditTestFlightState(state, () => materialCache, stage);
    return { schemaVersion: 1, command: `apple testflight ${action}`, status: audit.ok ? 'passed' : 'blocked', repo, ...audit };
  }
  if (action === 'record-qa' && options.receipt && options.input) {
    throw new Error('record-qa accepts exactly one of --input or --receipt');
  }
  const receiptInput = action === 'record-qa' && options.receipt
    ? await qaInputFromPhysicalReceipt(repo, state, options)
    : null;
  const input = receiptInput?.input ?? await readJsonInput(options.input);
  let details = {};
  if (action === 'prepare-build') {
    assertReleaseWorktreeClean(repo);
    const previous = state.builds.at(-1);
    const fromRef = previous.source.comparisonCommit || previous.source.commit;
    const evidence = collectGitDelta(repo, fromRef, input.sourceCommit || 'HEAD');
    const build = prepareTestFlightBuild(state, input, evidence);
    details = { buildNumber: build.buildNumber };
  } else if (action === 'record-distribution') {
    const build = recordTestFlightDistribution(state, input);
    details = { buildNumber: build.buildNumber, distributionStatus: build.distribution.status };
  } else if (action === 'record-qa') {
    const build = recordTestFlightQa(state, input);
    details = {
      buildNumber: build.buildNumber,
      qaStatus: build.qa.status,
      ...(receiptInput ? { receiptPath: receiptInput.receiptPath } : {}),
    };
  } else if (action === 'promote') {
    const evidence = await collectMaterialEvidence(repo, input.materialRefs ?? []);
    const candidate = promoteTestFlightBuild(state, input, evidence);
    details = { candidateId: candidate.candidateId, fingerprint: candidate.materialFingerprint };
  } else if (action === 'approve') {
    const candidate = state.releaseCandidates.at(-1);
    if (!candidate || candidate.candidateId !== input.candidateId) {
      throw new Error('Only the latest exact release candidate may receive approval');
    }
    const currentMaterials = await collectMaterialEvidence(repo, candidate.materialRefs);
    const preApprovalAudit = auditTestFlightState(state, () => currentMaterials, 'candidate');
    if (!preApprovalAudit.ok) throw new Error(preApprovalAudit.errors.join('; '));
    const approved = approveTestFlightCandidate(state, input);
    details = { candidateId: approved.candidateId, candidateStatus: approved.status };
  } else {
    throw new Error(`Unknown apple testflight action: ${action}`);
  }
  const files = renderTestFlightControl(state);
  if (options.apply === true) {
    await writeTestFlightState(resolved, state);
    await writeTestFlightControl(repo, files);
  }
  return { ...result(action, options, resolved.normalized, files), ...details };
}

export function appleTestFlightControlCommandFailed(action, result) {
  return action === 'audit' && result.status !== 'passed';
}

export function renderAppleTestFlightControlResult(data) {
  const lines = [`Apple TestFlight ${data.command.split(' ').at(-1)}: ${data.status}`];
  if (data.statePath) lines.push(`State: ${data.statePath}`);
  if (data.buildNumber) lines.push(`Build: ${data.buildNumber}`);
  if (data.candidateId) lines.push(`Candidate: ${data.candidateId}`);
  if (data.applied === false && data.status === 'dry-run') lines.push('Dry-run only; add --apply to write.');
  for (const error of data.errors ?? []) lines.push(`- ${error}`);
  return lines.join('\n');
}

async function initialize(repo, statePath, options) {
  const resolved = await resolveTestFlightRepoPath(repo, statePath, { label: 'TestFlight state' });
  if (resolved.exists) throw new Error(`TestFlight state already exists: ${resolved.normalized}`);
  const input = await readJsonInput(options.input);
  const baseline = input.baseline ?? {};
  const comparisonRef = baseline.comparisonCommit || baseline.sourceCommit || 'HEAD';
  const state = createTestFlightState({
    ...input,
    baseline: {
      ...baseline,
      sourceCommit: baseline.sourceCommit ? resolveGitCommit(repo, baseline.sourceCommit) : null,
      comparisonCommit: resolveGitCommit(repo, comparisonRef),
    },
  });
  const files = renderTestFlightControl(state);
  if (options.apply === true) {
    await writeTestFlightState(resolved, state);
    await writeTestFlightControl(repo, files);
  }
  return {
    ...result('init-current', options, resolved.normalized, files),
    firstManagedBuild: state.policy.firstManagedBuild,
  };
}

function statusResult(repo, statePath, state) {
  return {
    schemaVersion: 1,
    command: 'apple testflight status',
    status: 'observed',
    repo,
    statePath,
    firstManagedBuild: state.policy.firstManagedBuild,
    latestBuild: state.builds.at(-1),
    releaseCandidates: state.releaseCandidates,
  };
}

function result(action, options, statePath, files) {
  return {
    schemaVersion: 1,
    command: `apple testflight ${action}`,
    status: options.apply === true ? 'applied' : 'dry-run',
    applied: options.apply === true,
    statePath,
    generatedFiles: [...files.keys()],
  };
}

async function qaInputFromPhysicalReceipt(repo, state, options) {
  const resolved = await resolveTestFlightRepoPath(repo, String(options.receipt), {
    label: 'physical-device receipt',
    mustExist: true,
    file: true,
  });
  const receipt = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
  const audit = auditPhysicalDeviceReceipt(receipt, {
    stage: 'candidate',
    receiptRef: resolved.normalized,
  });
  if (!audit.ok) {
    throw new Error(
      `Physical-device receipt is blocked: ${audit.errors.map((item) => `[${item.code}] ${item.message}`).join('; ')}`,
    );
  }
  const candidate = receipt.candidate;
  const build = state.builds.find((item) => item.buildNumber === Number(candidate.buildNumber));
  if (!build) throw new Error(`Physical-device receipt references unknown Build ${candidate.buildNumber}`);
  const expectedCandidateId = testFlightCandidateId(state, build);
  const bindings = [
    ['candidateId', candidate.candidateId, expectedCandidateId],
    ['platform', String(candidate.platform).toLowerCase(), String(state.app.platform).toLowerCase()],
    ['marketingVersion', candidate.marketingVersion, build.marketingVersion],
    ['sourceCommit', candidate.sourceCommit, build.source.commit],
    ['appleBuildId', candidate.appleBuildId, build.distribution.appleBuildId],
    ['ipaSha256', candidate.ipaSha256, build.distribution.ipaSha256],
    ['bundleId', candidate.bundleId, state.app.bundleId],
  ];
  if (state.app.teamId) bindings.push(['teamId', candidate.teamId, state.app.teamId]);
  const mismatch = bindings.find(([, actual, expected]) => actual !== expected);
  if (mismatch) {
    const [field] = mismatch;
    throw new Error(`Physical-device receipt ${field} does not match the managed TestFlight Build`);
  }
  const expectedDistribution = build.distribution.status === 'external-testing'
    ? 'testflight-external'
    : 'testflight-internal';
  if (candidate.distribution !== expectedDistribution) {
    throw new Error('Physical-device receipt distribution does not match TestFlight readback');
  }
  return { input: audit.consumers.testFlightQa, receiptPath: resolved.normalized };
}
