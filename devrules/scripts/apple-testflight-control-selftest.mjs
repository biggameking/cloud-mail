#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  appleTestFlightControlCommandFailed,
  runAppleTestFlightControlCommand,
} from './devrules-lib/apple-testflight-control-command.mjs';
import {
  createTestFlightState,
  promoteTestFlightBuild,
} from './devrules-lib/apple-testflight-control-state.mjs';
import { inspectLaunchAssurance } from './devrules-lib/apple-app-store-launch-assurance.mjs';
import {
  ASSURANCE_TRACKS,
  auditAssurancePlan,
  canonicalJson,
  createAssurancePlan,
} from './devrules-lib/release-assurance.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-testflight-'));
const inputs = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-testflight-inputs-'));

try {
  await initializeRepository();
  const baselineCommit = git(['rev-parse', 'HEAD']);
  const initInput = await input('init.json', {
    app: {
      name: 'Fixture App',
      platform: 'iOS',
      candidateIdPrefix: 'fixture-ios',
      bundleId: 'com.example.fixture',
      appStoreConnectAppId: 'fixture-app-id',
      teamId: 'FIXTURETEAM',
      internalGroup: 'Internal QA',
      externalGroup: 'External QA',
    },
    baseline: {
      marketingVersion: '1.0.0',
      buildNumber: 19,
      sourceCommit: baselineCommit,
      comparisonCommit: baselineCommit,
      distributionStatus: 'internal-testing',
      qaStatus: 'pending',
      appleBuildId: 'apple-build-19',
      ipaSha256: '1'.repeat(64),
    },
  });
  let result = await command('init-current', initInput, false);
  assert.equal(result.status, 'dry-run');
  await assert.rejects(fs.access(path.join(root, 'docs/testflight/state.json')));
  result = await command('init-current', initInput, true);
  assert.equal(result.firstManagedBuild, 19);
  assert.match(await fs.readFile(path.join(root, 'docs/testflight/INDEX.zh-CN.md'), 'utf8'), /1\.0\.0 \(19\)/);
  await assert.rejects(command('init-current', initInput, true), /already exists/);

  const legacyState = createTestFlightState({
    app: {
      name: 'Legacy Fixture',
      platform: 'iOS',
      bundleId: 'com.example.legacy',
      internalGroup: 'Internal QA',
    },
    baseline: {
      marketingVersion: '1.0.0',
      buildNumber: 19,
      sourceCommit: baselineCommit,
      comparisonCommit: baselineCommit,
      distributionStatus: 'internal-testing',
      qaStatus: 'passed',
      appleBuildId: 'legacy-build-19',
      ipaSha256: '9'.repeat(64),
    },
  });
  delete legacyState.app.candidateIdPrefix;
  const legacyCandidate = promoteTestFlightBuild(legacyState, {
    buildNumber: 19,
    releaseVersion: '1.0.0',
    releaseNotes: ['Legacy fallback'],
    selectionAuthority: {
      confirmedBy: 'user',
      confirmedAt: '2026-07-29T04:00:00.000Z',
      evidenceRef: 'conversation://legacy-candidate',
    },
  }, {});
  assert.equal(legacyCandidate.candidateId, 'ios-1.0.0-19');

  await fs.writeFile(path.join(root, 'Feature.swift'), 'let fixed = true\n', 'utf8');
  git(['add', 'Feature.swift']);
  git(['commit', '-m', 'fix: device QA regression']);
  const buildCommit = git(['rev-parse', 'HEAD']);
  const prepareInput = await input('prepare.json', {
    marketingVersion: '1.0.0',
    buildNumber: 20,
    sourceCommit: buildCommit,
    summary: '修复真机回归并验证核心路径。',
    changes: [{
      id: 'FIX-DEVICE',
      category: 'Bug 修复',
      summary: '修复真机状态刷新。',
      userVisible: true,
      paths: ['Feature.swift'],
    }],
    tests: [{
      id: 'FOCUS-DEVICE',
      title: '真机状态刷新',
      priority: 'P0',
      steps: ['升级到 Build 20', '执行刷新路径'],
      expected: '状态立即刷新。',
    }],
  });
  result = await command('prepare-build', prepareInput, true);
  assert.equal(result.buildNumber, 20);

  const distributionInput = await input('distribution.json', {
    buildNumber: 20,
    status: 'internal-testing',
    appleBuildId: 'apple-build-20',
    ipaSha256: '2'.repeat(64),
    readbackAt: '2026-07-29T03:00:00.000Z',
  });
  await command('record-distribution', distributionInput, true);
  const expectedCandidateId = 'fixture-ios-1.0.0-20';
  const receiptPath = 'docs/testflight/device-sessions/build-20.json';
  await fs.mkdir(path.join(root, path.dirname(receiptPath)), { recursive: true });
  await fs.writeFile(path.join(root, receiptPath), `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'ios-physical-device-test-receipt',
    sessionId: 'fixture-build-20',
    candidate: {
      candidateId: expectedCandidateId,
      platform: 'ios',
      marketingVersion: '1.0.0',
      buildNumber: '20',
      sourceCommit: buildCommit,
      appleBuildId: 'apple-build-20',
      ipaSha256: '2'.repeat(64),
      distribution: 'testflight-internal',
      bundleId: 'com.example.fixture',
      teamId: 'FIXTURETEAM',
    },
    product: { deploymentTarget: '17.0', requiredDeviceClasses: ['iphone'] },
    device: {
      logicalRef: 'fixture-phone',
      model: 'Fixture Phone',
      deviceClass: 'iphone',
      osVersion: '18.0',
      connection: 'usb',
      containsPersonalData: false,
    },
    support: {
      toolchain: {
        minimumDeviceOs: '15.0',
        checkedAt: '2026-07-30T00:00:00.000Z',
        source: 'https://developer.apple.com/xcode/system-requirements',
      },
      testFlight: {
        minimumDeviceOs: '16.0',
        checkedAt: '2026-07-30T00:00:00.000Z',
        source: 'https://apps.apple.com/app/testflight/id899247664',
      },
      mirroring: {
        minimumDeviceOs: '18.0',
        checkedAt: '2026-07-30T00:00:00.000Z',
        source: 'https://support.apple.com/120421',
      },
    },
    session: {
      lane: 'testflight-mirroring',
      unattendedRequested: true,
      macSleepPolicy: 'bounded-caffeinate',
      phoneLockPolicy: 'locked-for-mirroring',
      mirroringAuth: 'authenticate-automatically',
      bootstrap: {
        testFlightInstalled: { status: 'passed', evidence: 'fixture://testflight' },
        mirroringPaired: { status: 'passed', evidence: 'fixture://mirroring' },
      },
      completedAt: '2026-07-30T01:00:00.000Z',
    },
    tests: [
      { id: 'FOCUS-DEVICE', status: 'passed', evidence: 'fixture://focus' },
      { id: 'SMOKE-LAUNCH', status: 'passed', evidence: 'fixture://smoke' },
    ],
    defects: [],
    outcome: 'passed',
  }, null, 2)}\n`, 'utf8');
  result = await runAppleTestFlightControlCommand('record-qa', {
    repo: root,
    receipt: receiptPath,
    apply: true,
  });
  assert.equal(result.qaStatus, 'passed');
  assert.equal(result.receiptPath, receiptPath);
  const ordinaryQaEvidence = 'docs/testflight/logs/smoke-build-20.txt';
  await fs.mkdir(path.join(root, path.dirname(ordinaryQaEvidence)), { recursive: true });
  await fs.writeFile(path.join(root, ordinaryQaEvidence), 'ordinary smoke log\n', 'utf8');
  const ordinaryQaInput = await input('ordinary-qa.json', {
    buildNumber: 20,
    results: [{
      testId: 'SMOKE-LAUNCH',
      status: 'passed',
      device: 'Fixture Phone',
      os: '18.0',
      evidence: ordinaryQaEvidence,
      notes: 'Ordinary QA evidence is not a physical-device receipt.',
    }],
  });
  result = await command('record-qa', ordinaryQaInput, true);
  assert.equal(result.qaStatus, 'passed');

  await fs.mkdir(path.join(root, 'docs/app-store'), { recursive: true });
  await fs.writeFile(path.join(root, 'docs/app-store/metadata.md'), 'fixture metadata\n', 'utf8');
  git(['add', 'docs/app-store/metadata.md']);
  git(['commit', '-m', 'docs: add release material']);
  const authority = (evidenceRef) => ({
    confirmedBy: 'user',
    confirmedAt: '2026-07-29T05:00:00.000Z',
    evidenceRef,
  });
  const invalidPromotion = await input('invalid-promotion.json', {
    buildNumber: 20,
    releaseVersion: '1.0.1',
    releaseNotes: ['Wrong version'],
    selectionAuthority: authority('conversation://invalid'),
  });
  await assert.rejects(command('promote', invalidPromotion, true), /cannot be promoted/);
  const invalidCandidateIdPromotion = await input('invalid-candidate-id-promotion.json', {
    candidateId: 'Fixture iOS 1.0.0 20',
    buildNumber: 20,
    releaseVersion: '1.0.0',
    releaseNotes: ['Invalid candidate ID'],
    selectionAuthority: authority('conversation://invalid-candidate-id'),
  });
  await assert.rejects(command('promote', invalidCandidateIdPromotion, true), /candidateId/);
  const promoteInput = await input('promote.json', {
    candidateId: expectedCandidateId,
    buildNumber: 20,
    releaseVersion: '1.0.0',
    releaseNotes: ['修复真机状态刷新。'],
    knownLimitations: [],
    materialRefs: ['docs/app-store/metadata.md'],
    selectionAuthority: authority('conversation://candidate'),
  });
  result = await command('promote', promoteInput, true);
  const candidateId = result.candidateId;
  assert.equal(candidateId, expectedCandidateId);
  await writeAssuranceReceipts(candidateId, buildCommit);
  const launchAssuranceBeforeStandaloneApproval = await inspectLaunchAssurance(root, {
    release: {
      candidateId,
      marketingVersion: '1.0.0',
      buildNumber: '20',
      source: { commit: buildCommit },
    },
  });
  assert.equal(launchAssuranceBeforeStandaloneApproval.status, 'verified');
  assert.equal(launchAssuranceBeforeStandaloneApproval.testFlight.submissionStatus, 'stale');
  const staleMaterialsApproval = await input('approve-stale-materials.json', {
    candidateId,
    gate: 'materials',
    authority: authority('conversation://stale-materials'),
  });
  await fs.writeFile(path.join(root, 'docs/app-store/metadata.md'), 'changed before approval\n', 'utf8');
  await assert.rejects(command('approve', staleMaterialsApproval, true), /materials changed/);
  await fs.writeFile(path.join(root, 'docs/app-store/metadata.md'), 'fixture metadata\n', 'utf8');
  for (const gate of ['materials', 'review-submission']) {
    const approval = await input(`approve-${gate}.json`, {
      candidateId,
      gate,
      authority: authority(`conversation://${gate}`),
    });
    await command('approve', approval, true);
  }
  const missingReadback = await input('approve-release-invalid.json', {
    candidateId,
    gate: 'store-release',
    authority: authority('conversation://release-invalid'),
  });
  await assert.rejects(command('approve', missingReadback, true), /provider readback/);
  const releaseApproval = await input('approve-release.json', {
    candidateId,
    gate: 'store-release',
    authority: authority('conversation://release'),
    providerReadback: {
      status: 'approved',
      buildNumber: 20,
      checkedAt: '2026-07-29T06:00:00.000Z',
    },
  });
  await command('approve', releaseApproval, true);
  result = await runAppleTestFlightControlCommand('audit', { repo: root, stage: 'release' });
  assert.equal(result.status, 'passed');
  assert.equal(appleTestFlightControlCommandFailed('audit', result), false);
  const launchAssurance = await inspectLaunchAssurance(root, {
    release: {
      candidateId,
      marketingVersion: '1.0.0',
      buildNumber: '20',
      source: { commit: buildCommit },
    },
  });
  assert.equal(launchAssurance.status, 'verified', JSON.stringify(launchAssurance, null, 2));
  assert.equal(launchAssurance.testFlight.submissionStatus, 'verified');
  assert.equal(launchAssurance.testFlight.physical.receipts.length, 1);
  assert.match(
    await fs.readFile(path.join(root, `docs/app-store/releases/${candidateId}/release-review.zh-CN.md`), 'utf8'),
    /store-release \| 已确认/,
  );

  await fs.writeFile(path.join(root, 'docs/app-store/metadata.md'), 'changed after approval\n', 'utf8');
  result = await runAppleTestFlightControlCommand('audit', { repo: root, stage: 'release' });
  assert.equal(result.status, 'blocked');
  assert.equal(appleTestFlightControlCommandFailed('audit', result), true);
  console.log('Apple TestFlight release control self-test passed.');
} finally {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(inputs, { recursive: true, force: true });
}

async function writeAssuranceReceipts(candidateId, sourceCommit) {
  for (const track of Object.keys(ASSURANCE_TRACKS)) {
    const plan = createAssurancePlan({
      track,
      candidateId,
      sourceCommit,
      displayName: 'Fixture App',
    });
    plan.candidate.marketingVersion = '1.0.0';
    plan.candidate.buildNumber = '20';
    plan.evidence = [];
    const specs = new Map(ASSURANCE_TRACKS[track].requiredItems.map((entry) => [entry[0], entry]));
    for (const item of plan.items) {
      const [, , methods] = specs.get(item.id);
      const evidenceId = `E-${item.id}`;
      const reference = `docs/evidence/${track}-${item.id.toLowerCase()}.txt`;
      const content = `claim=${item.id}\ncandidate=${candidateId}\nsource=${sourceCommit}\noutcome=observed\n`;
      await fs.mkdir(path.dirname(path.join(root, reference)), { recursive: true });
      await fs.writeFile(path.join(root, reference), content);
      plan.evidence.push({
        id: evidenceId,
        type: 'raw-output',
        reference,
        sha256: createHash('sha256').update(content).digest('hex'),
        status: 'candidate',
        result: 'passed',
        method: methods[0],
        claimIds: [item.id],
        scope: `exact candidate ${item.id} boundary`,
        candidateId,
        sourceCommit,
        checkedAt: '2026-07-30',
        validUntil: '',
        limitations: [],
        contradictions: [],
      });
      item.status = 'passed';
      item.acceptanceCriterion = `${item.id} has a candidate-bound observed result`;
      item.observedOutcome = `${item.id} passed through ${methods[0]}`;
      item.evidenceRefs = [evidenceId];
    }
    const assurance = await auditAssurancePlan(plan, { repo: root, today: '2026-07-30' });
    assert.equal(assurance.ok, true);
    const receipt = path.join(root, `docs/app-store/releases/${candidateId}/assurance/${track}-receipt.json`);
    await fs.mkdir(path.dirname(receipt), { recursive: true });
    await fs.writeFile(receipt, canonicalJson(assurance.receipt));
  }
}

async function initializeRepository() {
  await fs.writeFile(path.join(root, 'App.swift'), 'let baseline = true\n', 'utf8');
  git(['init']);
  git(['config', 'user.email', 'selftest@example.invalid']);
  git(['config', 'user.name', 'Self Test']);
  git(['add', '.']);
  git(['commit', '-m', 'baseline']);
}

async function input(name, value) {
  const file = path.join(inputs, name);
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return file;
}

async function command(action, inputPath, apply) {
  return runAppleTestFlightControlCommand(action, {
    repo: root,
    input: inputPath,
    apply,
  });
}

function git(args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  }).trim();
}
