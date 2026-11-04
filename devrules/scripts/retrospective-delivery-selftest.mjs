#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildRetrospectiveDeliveryReceipt,
  readRetrospectiveFleetDeliveries,
  validateRetrospectiveDeliveryReceipt,
  writeRetrospectiveDeliveryReceipt,
} from './devrules-lib/retrospective-delivery.mjs';
import {
  renderRetrospectiveReport,
  retrospectiveReportSelection,
} from './devrules-lib/retrospective-report.mjs';

function candidate(overrides = {}) {
  return {
    category: 'repeated-manual-work',
    theme: 'automation',
    owner: 'script-workflow-or-template',
    currentPeriodCount: 1,
    familyCount: 1,
    projectCount: 1,
    absorption: { action: 'optimize' },
    recommendation: 'private recommendation with /Users/example/private-project',
    rationale: 'Bearer abcdefghijklmnopqrstuvwxyz',
    evidence: [{ excerpt: 'sk-privateexample0123456789' }],
    ...overrides,
  };
}

function report(generatedAt, candidates) {
  return {
    generatedAt,
    period: {
      start: '2026-08-22T00:00:00.000Z',
      end: generatedAt,
    },
    coverage: {
      complete: true,
      quality: { status: 'pass' },
    },
    candidates,
  };
}

async function main() {
  const decidedCandidate = candidate({
    candidateId: 'candidate-decided',
    category: 'user-correction',
    theme: 'design',
    owner: 'agent-rule-or-workflow',
    familyCount: 3,
    decisionAt: '2026-08-20T00:00:00.000Z',
    effectiveness: { assessment: 'no-recurrence-observed' },
    recommendation: 'adopted proposal must not be repeated',
    rationale: 'adopted rationale must not be repeated',
  });
  const duplicatePendingCandidate = candidate({
    candidateId: 'candidate-duplicate-pending',
    category: 'user-correction',
    theme: 'browser',
    owner: 'agent-rule-or-workflow',
    familyCount: 3,
    recommendation: 'adopted proposal must not be repeated',
    rationale: 'adopted rationale must not be repeated',
  });
  const pendingCandidate = candidate({
    candidateId: 'candidate-pending',
    category: 'scope-feedback',
    theme: 'scope',
    recommendation: 'fresh pending proposal',
    rationale: 'fresh pending rationale',
  });
  const reportInput = report('2026-08-29T01:00:00.000Z', [
    decidedCandidate,
    duplicatePendingCandidate,
    pendingCandidate,
  ]);
  const selection = retrospectiveReportSelection(reportInput.candidates);
  assert.deepEqual(selection.routine, []);
  assert.deepEqual(selection.important.map((item) => item.candidateId), ['candidate-pending']);
  const renderedReport = renderRetrospectiveReport(reportInput);
  assert.doesNotMatch(renderedReport, /adopted proposal|adopted rationale|浏览器执行边界/);
  assert.match(renderedReport, /fresh pending proposal/);
  assert.match(renderedReport, /不要在没有新证据时扩大改动范围/);
  assert.match(renderedReport, /已观察 1 项历史决策/);

  const receipt = buildRetrospectiveDeliveryReceipt({
    deviceId: 'mac-m3',
    report: reportInput,
  });

  assert.equal(validateRetrospectiveDeliveryReceipt(receipt).status, 'pass');
  assert.deepEqual(receipt.summary, {
    activeSignals: 3,
    autonomousItems: 0,
    decisionItems: 1,
    effectivenessObserved: 1,
    improved: 1,
    recurred: 0,
    awaitingRuntime: 0,
    observingWindow: 0,
  });
  assert.deepEqual(receipt.suggestions.map((item) => item.authority), ['user']);
  const serialized = JSON.stringify(receipt);
  for (const forbidden of [
    '/Users/example', 'private-project', 'candidateId', 'evidence', 'sk-privateexample', 'Bearer ',
  ]) {
    assert.equal(serialized.includes(forbidden), false, `delivery receipt leaked ${forbidden}`);
  }

  const tampered = structuredClone(receipt);
  tampered.suggestions[0].proposal = 'tampered';
  assert.equal(validateRetrospectiveDeliveryReceipt(tampered).status, 'fail');
  const expanded = structuredClone(receipt);
  expanded.privateState = {};
  assert.equal(validateRetrospectiveDeliveryReceipt(expanded).status, 'fail');

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-delivery-'));
  try {
    const localDirectory = path.join(tempRoot, 'local');
    const sharedDirectory = path.join(tempRoot, 'shared');
    const written = await writeRetrospectiveDeliveryReceipt({
      receipt,
      localDirectory,
      sharedDirectory,
    });
    if (process.platform !== 'win32') {
      assert.equal((await fs.stat(localDirectory)).mode & 0o777, 0o700);
      assert.equal((await fs.stat(written.localPath)).mode & 0o777, 0o600);
      assert.equal((await fs.stat(written.sharedPath)).mode & 0o777, 0o600);
    }
    const misnamedReceipt = path.join(sharedDirectory, 'wrong-device.json');
    await fs.copyFile(written.sharedPath, misnamedReceipt);

    const firstFleet = await readRetrospectiveFleetDeliveries({
      registryContext: { knownDeviceIds: ['mac-m3', 'win-mini'] },
      localDirectory,
      sharedDirectory,
      now: '2026-08-29T02:00:00.000Z',
    });
    assert.equal(firstFleet.status, 'degraded');
    assert.equal(firstFleet.collection.invalidReceiptCount, 1);
    assert.deepEqual(firstFleet.counts, {
      known: 2,
      delivered: 1,
      current: 1,
      stale: 0,
      offline: 0,
      unknown: 1,
      unbound: 0,
    });
    assert.deepEqual(firstFleet.missingDeviceIds, ['win-mini']);
    await fs.rm(misnamedReceipt);

    const winReceipt = buildRetrospectiveDeliveryReceipt({
      deviceId: 'win-mini',
      report: report('2026-08-10T01:00:00.000Z', [candidate()]),
    });
    await writeRetrospectiveDeliveryReceipt({ receipt: winReceipt, localDirectory: sharedDirectory });
    const oldFleet = await readRetrospectiveFleetDeliveries({
      registryContext: { knownDeviceIds: ['mac-m3', 'win-mini'] },
      localDirectory,
      sharedDirectory,
      now: '2026-08-29T02:00:00.000Z',
    });
    assert.equal(oldFleet.counts.offline, 1);
    assert.equal(oldFleet.status, 'degraded');

    const unboundReceipt = buildRetrospectiveDeliveryReceipt({
      deviceId: 'runtime-device-extra',
      report: report('2026-08-29T01:30:00.000Z', [candidate()]),
    });
    await writeRetrospectiveDeliveryReceipt({ receipt: unboundReceipt, localDirectory: sharedDirectory });
    const unboundFleet = await readRetrospectiveFleetDeliveries({
      registryContext: { knownDeviceIds: ['mac-m3'] },
      localDirectory,
      sharedDirectory,
      now: '2026-08-29T02:00:00.000Z',
    });
    assert.equal(unboundFleet.status, 'pass');
    assert.equal(unboundFleet.counts.current, 1);
    assert.equal(unboundFleet.counts.unbound, 2);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }

  console.log('retrospective delivery self-test: PASS');
}

await main();
