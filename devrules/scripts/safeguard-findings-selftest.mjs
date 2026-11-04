#!/usr/bin/env node
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

import {
  evaluateSafeguardFindings,
  normalizeSafeguardFinding,
  validateSafeguardSuppression,
} from '../hooks/safeguard-findings.mjs';
import { runSafeguardCli } from './devrules-lib/safeguard-command.mjs';

function finding(overrides = {}) {
  return {
    policyId: 'supply-chain.untrusted-execution',
    reasonCode: 'provenance-unverified',
    severity: 'R3',
    stage: 'review',
    adapterId: 'dependency-vulnerability',
    artifactRef: 'package-lock.json',
    evidenceState: 'observed',
    disposition: 'unresolved',
    revisionRef: 'abc123',
    ...overrides,
  };
}

function suppression(findingId, overrides = {}) {
  return {
    findingId,
    policyId: 'supply-chain.untrusted-execution',
    disposition: 'accepted-risk',
    reasonCode: 'compensating-control',
    ownerRef: 'security-owner',
    revisionRef: 'abc123',
    targetRef: 'release-candidate',
    expiresAt: '2026-09-01T00:00:00.000Z',
    compensatingControlIds: ['control-1'],
    evidenceRefs: ['evidence/control-1.json'],
    ...overrides,
  };
}

async function withInput(value, callback) {
  const original = process.stdin;
  Object.defineProperty(process, 'stdin', { value: Readable.from([value]), configurable: true });
  try {
    return await callback();
  } finally {
    Object.defineProperty(process, 'stdin', { value: original, configurable: true });
  }
}

async function main() {
  const normalized = normalizeSafeguardFinding(finding());
  assert.equal(normalized.status, 'valid');
  assert.match(normalized.findingId, /^sha256:/);
  const blocked = evaluateSafeguardFindings({
    stage: 'release', revisionRef: 'abc123', targetRef: 'release-candidate',
    now: Date.parse('2026-08-27T00:00:00Z'), findings: [finding()], suppressions: [],
  });
  assert.equal(blocked.status, 'blocked');
  const allowed = evaluateSafeguardFindings({
    stage: 'release', revisionRef: 'abc123', targetRef: 'release-candidate',
    now: Date.parse('2026-08-27T00:00:00Z'), findings: [finding()], suppressions: [suppression(normalized.findingId)],
  });
  assert.equal(allowed.status, 'ready');
  const expired = evaluateSafeguardFindings({
    stage: 'release', revisionRef: 'abc123', targetRef: 'release-candidate',
    now: Date.parse('2026-09-02T00:00:00Z'), findings: [finding()], suppressions: [suppression(normalized.findingId)],
  });
  assert.equal(expired.status, 'blocked');
  const nonDelegable = normalizeSafeguardFinding(finding({
    policyId: 'secret-output.source-to-visible-sink', reasonCode: 'secret-tainted-output', severity: 'R4',
  }));
  assert(validateSafeguardSuppression(suppression(nonDelegable.findingId, {
    policyId: 'secret-output.source-to-visible-sink',
  })).includes('suppression-nondelegable-policy'));
  const leaked = evaluateSafeguardFindings({
    stage: 'review', revisionRef: 'abc123', targetRef: 'release-candidate',
    findings: [finding({ raw: 'synthetic-secret' })], suppressions: [],
  });
  assert.equal(leaked.status, 'blocked');
  assert.equal(JSON.stringify(leaked).includes('synthetic-secret'), false);
  assert.equal(normalizeSafeguardFinding(finding({
    disposition: 'fixed', evidenceState: 'observed',
  })).status, 'invalid');
  assert.equal(normalizeSafeguardFinding(finding({
    disposition: 'false-positive', evidenceState: 'observed',
  })).status, 'invalid');
  assert(validateSafeguardSuppression(suppression(normalized.findingId, { evidenceRefs: [] }))
    .includes('suppression-evidence-required'));

  let stdout = '';
  const cli = await withInput(JSON.stringify({ findings: [finding()], suppressions: [] }), () => runSafeguardCli([
    'gate-findings', '--stage', 'release', '--revision', 'abc123', '--target', 'release-candidate',
    '--now', '2026-08-27T00:00:00Z', '--json',
  ], { stdout(value) { stdout += value; } }));
  assert.equal(cli.exitCode, 78);
  assert.equal(JSON.parse(stdout).status, 'blocked');
  console.log('Safeguard findings selftest passed');
}

main();
