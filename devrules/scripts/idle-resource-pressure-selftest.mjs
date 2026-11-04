#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_IDLE_RESOURCE_POLICY, resolveIdleResourcePolicy } from './devrules-lib/idle-resource-policy.mjs';
import { collectMemoryPressure, parseSwapUsage } from './devrules-lib/simulator-runtime.mjs';
import { selectPressureEscalation, selectSimulatorShutdowns } from './devrules-lib/simulator-resource-policy.mjs';
import { recordPressureEpisode, summarizePressureEpisodes } from './devrules-lib/simulator-maintenance.mjs';

function testSwapUsageParsing() {
  const parsed = parseSwapUsage('vm.swapusage: total = 26624.00M, used = 26504.88M, free = 119.12M  (encrypted)');
  assert.ok(parsed, 'sysctl swap output must parse');
  assert.ok(parsed.usedPercent > 99, 'incident-level swap saturation must be detected');
  assert.ok(Math.abs(parsed.totalBytes - 26624 * 1024 * 1024) < 1024);
  const healthy = parseSwapUsage('total = 26624.00M, used = 1024.00M, free = 25600.00M');
  assert.ok(healthy && healthy.usedPercent < 10);
  assert.equal(parseSwapUsage('unavailable'), null);
  assert.equal(parseSwapUsage(''), null);
}

async function testSwapPressureCorroboration() {
  const sysctlCalls = [];
  const saturatedCapture = async (command) => {
    if (command.includes('sysctl')) {
      sysctlCalls.push(command);
      return { ok: true, stdout: 'total = 26624.00M, used = 26504.88M, free = 119.12M  (encrypted)', stderr: '' };
    }
    return { ok: true, stdout: 'System-wide memory free percentage: 28%', stderr: '' };
  };
  const saturated = await collectMemoryPressure({
    warningPercent: 15,
    sampleCount: 5,
    sampleIntervalMs: 0,
    criticalSwapUsagePercent: 90,
    platform: 'darwin',
    runCapture: saturatedCapture,
  });
  assert.equal(saturated.pressure, false, 'saturated swap alone must not confirm current memory pressure');
  assert.notEqual(saturated.samplingMode, 'healthy-fast-path', 'critical swap must suppress the healthy fast path');
  assert.equal(saturated.swap.saturationConfirmed, true);
  assert.ok(sysctlCalls.length >= 3, 'swap must be sampled across the sustained window');
  assert.match(saturated.reason, /swap saturation/);
  assert.match(saturated.reason, /diagnostic only/);
  assert.equal(saturated.availablePercent, 28, 'memory-pressure free% is the effective headroom signal');
  assert.equal(
    saturated.availableBytes,
    Number((saturated.totalBytes * 0.28).toFixed(0)),
    'effective bytes must be derived from the deterministic memory-pressure fixture',
  );
  assert.ok(Number.isFinite(saturated.rawFreeBytes), 'raw unused pages must remain available for diagnostics');
  assert.ok(saturated.rawFreePercent >= 0 && saturated.rawFreePercent <= 100, 'raw free percent must remain bounded');

  const healthyCapture = async (command) => {
    if (command.includes('sysctl')) return { ok: true, stdout: 'total = 26624.00M, used = 1024.00M, free = 25600.00M', stderr: '' };
    return { ok: true, stdout: 'System-wide memory free percentage: 28%', stderr: '' };
  };
  const healthy = await collectMemoryPressure({
    warningPercent: 15,
    sampleCount: 5,
    sampleIntervalMs: 0,
    criticalSwapUsagePercent: 90,
    platform: 'darwin',
    runCapture: healthyCapture,
  });
  assert.equal(healthy.samplingMode, 'healthy-fast-path', 'healthy swap must preserve the fast path');
  assert.equal(healthy.pressure, false);
  assert.equal(healthy.swap.saturationConfirmed, false);
  assert.ok(Number.isFinite(healthy.diagnostics.loadAverage.oneMinute));
  assert.ok(healthy.diagnostics.loadAverage.coreCount >= 1);
  assert.ok(Number.isFinite(healthy.diagnostics.uptimeSeconds));
}

function testPressureEscalationAndShutdownFloor() {
  const devices = [
    { udid: 'AAA11111-AAAA-AAAA-AAAA-AAAAAAAAAAAA', name: 'Fixture Alpha', state: 'Booted', isAvailable: true },
    { udid: 'BBB22222-BBBB-BBBB-BBBB-BBBBBBBBBBBB', name: 'Fixture Beta', state: 'Booted', isAvailable: true },
  ];
  const options = {
    pressureConfirmed: true,
    ownerInventoryAvailable: true,
    softBootedTarget: 3,
    leases: [],
    leaseRegistryAvailable: true,
  };
  assert.deepEqual(selectSimulatorShutdowns(devices, options), [], 'count at/below soft target must never plan a shutdown');
  const escalation = selectPressureEscalation(devices, options);
  assert.ok(escalation, 'confirmed pressure with booted simulators must escalate');
  assert.equal(escalation.bootedCount, 2);
  assert.deepEqual(escalation.booted.map((device) => device.leaseState), ['UNKNOWN', 'UNKNOWN']);
  assert.equal(escalation.authority, 'report-only; any Simulator shutdown requires explicit user confirmation');
  assert.equal(selectPressureEscalation(devices, { ...options, shutdownPlanned: true }), null, 'a planned shutdown must not escalate');
  assert.equal(selectPressureEscalation(devices, { ...options, pressureConfirmed: false }), null, 'no confirmed pressure must not escalate');
  assert.equal(selectPressureEscalation([], options), null, 'no booted simulator must not escalate');
}

function testPolicyOverrideAndCriticalSwapDefault() {
  assert.equal(DEFAULT_IDLE_RESOURCE_POLICY.criticalSwapUsagePercent, 90);
  const overridden = resolveIdleResourcePolicy(
    { idleResourceMaintenance: { softBootedSimulatorTarget: 3 } },
    { softBootedSimulatorTarget: 1 },
  );
  assert.equal(overridden.softBootedSimulatorTarget, 1, 'device-local override must win over template policy');
  assert.equal(overridden.criticalSwapUsagePercent, 90);
  const filtered = resolveIdleResourcePolicy({ idleResourceMaintenance: {} }, { softBootedSimulatorTarget: 1, unknownKey: true });
  assert.equal(filtered.softBootedSimulatorTarget, 1);
  assert.ok(!('unknownKey' in filtered), 'unknown override keys must not enter the policy');
  assert.throws(() => resolveIdleResourcePolicy({ idleResourceMaintenance: {} }, { criticalSwapUsagePercent: 10 }), /criticalSwapUsagePercent/);
  assert.throws(() => resolveIdleResourcePolicy({ idleResourceMaintenance: {} }, 'nope'), /override must be a JSON object/);
}

async function testPressureEpisodeJournal(root) {
  const filePath = path.join(root, 'pressure-episodes.json');
  const memory = {
    samples: [12, 9, 11],
    hostFreePercent: 10.1,
    swap: { usedPercent: 99.6 },
    reason: 'macOS swap saturation confirmed (100% swap used across 5 samples, 9% free)',
  };
  const escalation = {
    booted: [
      { udid: 'AAA', name: 'Fixture Alpha', leaseState: 'UNKNOWN' },
      { udid: 'BBB', name: 'Fixture Beta', leaseState: 'UNKNOWN' },
    ],
  };
  const first = await recordPressureEpisode({ filePath, memory, escalation, nowMs: Date.parse('2026-08-28T12:00:00Z') });
  assert.equal(first.recorded, true);
  assert.equal(first.entry.freePercent, 9);
  assert.equal(first.entry.swapUsedPercent, 99.6);
  assert.equal(first.entry.booted.length, 2);
  const deduped = await recordPressureEpisode({ filePath, memory, escalation, nowMs: Date.parse('2026-08-28T12:30:00Z') });
  assert.equal(deduped.recorded, false, 'episodes within one hour must be deduplicated');
  let latest = Date.parse('2026-08-28T12:00:00Z');
  for (let index = 0; index < 15; index += 1) {
    latest += 2 * 60 * 60_000;
    await recordPressureEpisode({ filePath, memory, escalation, nowMs: latest });
  }
  const stored = JSON.parse(await fs.readFile(filePath, 'utf8'));
  assert.equal(stored.length, 10, 'episode journal must stay bounded at 10');
  const summary = summarizePressureEpisodes(stored, latest);
  assert.equal(summary.count7d, 10);
  assert.equal(summary.latest.observedAt, new Date(latest).toISOString());
  assert.equal(summarizePressureEpisodes([], latest).count7d, 0);
  assert.equal(summarizePressureEpisodes('garbage', latest).count7d, 0);
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'idle-resource-pressure-selftest-'));
  try {
    testSwapUsageParsing();
    await testSwapPressureCorroboration();
    testPressureEscalationAndShutdownFloor();
    testPolicyOverrideAndCriticalSwapDefault();
    await testPressureEpisodeJournal(root);
    console.log('idle resource pressure selftest: PASS');
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
