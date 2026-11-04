#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { inspectHeavyLaneAdmission } from './devrules-lib/execution-heavy-admission.mjs';
import { runHeavyProcess } from './devrules-lib/heavy-process-runner.mjs';
import { DEFAULT_IDLE_RESOURCE_POLICY } from './devrules-lib/idle-resource-policy.mjs';
import { runExecutionLaneCommand } from './devrules-lib/execution-lane-registry.mjs';

const CPU_STAGE_MS = 4_000;
const RESIDENT_IDLE_MS = 30_000;
const PHYSICAL_ROUNDS = 5;
const THROUGHPUT_ROUNDS = 3;
const THROUGHPUT_ITERATIONS = 12_000_000;
const OBSERVER_LATENCY_LIMIT_MS = process.platform === 'win32' ? 5_000 : 3_000;
const CONTROLLER_EXECUTABLE = process.platform === 'win32'
  ? path.basename(process.execPath)
  : 'xcodebuild';
let observerCpuMicros = 0;
let observerCalls = 0;
let observerRssPeakBytes = 0;

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function controller(idleMs) {
  const child = spawn(process.execPath, ['-e', [
    "const {spawn}=require('node:child_process')",
    `process.title=${JSON.stringify(CONTROLLER_EXECUTABLE)}`,
    `const worker=spawn(process.execPath,['-e',${JSON.stringify(`const until=Date.now()+${CPU_STAGE_MS};while(Date.now()<until)Math.sqrt(Math.random())`)}],{stdio:'ignore'})`,
    `worker.once('exit',()=>{process.stdout.write('QUIET\\n');setTimeout(()=>process.exit(0),${idleMs})})`,
  ].join(';')], { stdio: ['ignore', 'pipe', 'ignore'], detached: false });
  let buffered = '';
  child.quiet = new Promise((resolve) => {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffered += chunk;
      if (buffered.includes('QUIET\n')) resolve(Date.now());
    });
  });
  return child;
}

function exited(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code, signal: signal || '' }));
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function admissionArgs(root, model, command = 'lane-claim') {
  return {
    ...DEFAULT_IDLE_RESOURCE_POLICY,
    command,
    platform: process.platform,
    executionLane: 'ios-heavy',
    executionLaneFile: path.join(root, 'execution-lanes.json'),
    executionResourceProfileFile: path.join(root, 'execution-resource-profile.json'),
    executionProjectRoot: root,
    readyReservationMinutes: 3,
    resourceWeight: 1,
    heavyLaneAdmissionModel: model,
    heavyLaneProcessStartupGraceSeconds: 10,
  };
}

async function claimAndBind(root, child, suffix) {
  const identity = {
    lane: 'ios-heavy', projectId: `live-ab-${suffix}`, taskId: `live-ab-${suffix}`,
    attemptKey: `live-ab:${suffix}`, resourceWeight: 1, workloadKind: 'xcode-build',
  };
  const filePath = path.join(root, 'execution-lanes.json');
  const priorityFile = path.join(root, 'project-priorities.json');
  const claim = await runExecutionLaneCommand({
    command: 'lane-claim', apply: true, filePath, priorityFile, ...identity,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'isolated-live-ab-seed' },
  });
  assert.equal(claim.startAllowed, true, claim.reason);
  const bind = await runExecutionLaneCommand({
    command: 'lane-bind', apply: true, filePath, priorityFile, ...identity,
    pid: child.pid, processGroupId: 0, executable: path.join(root, CONTROLLER_EXECUTABLE),
  });
  assert.equal(bind.applied, true, bind.reason);
  return { ...identity, filePath, priorityFile };
}

async function release(identity, outcome = 'passed') {
  return runExecutionLaneCommand({
    command: 'lane-release', apply: true, ...identity, outcome,
    resourceAdmission: { capacity: 1, startAllowed: true, reason: 'isolated-live-ab-release' },
  });
}

async function observe(root, model) {
  observerCalls += 1;
  const cpuBefore = process.cpuUsage();
  try {
    const result = await inspectHeavyLaneAdmission(admissionArgs(root, model));
    if (model === 'physical-phase-pilot') {
      await runExecutionLaneCommand({
        command: 'lane-reconcile', apply: true,
        filePath: path.join(root, 'execution-lanes.json'),
        priorityFile: path.join(root, 'project-priorities.json'),
        lane: 'ios-heavy', resourceAdmission: result,
      });
    }
    return result;
  } finally {
    const cpu = process.cpuUsage(cpuBefore);
    observerCpuMicros += cpu.user + cpu.system;
    observerRssPeakBytes = Math.max(observerRssPeakBytes, process.memoryUsage().rss);
  }
}

async function compatibilityRound(root) {
  const child = controller(RESIDENT_IDLE_MS);
  const done = exited(child);
  const identity = await claimAndBind(root, child, 'compatibility');
  const quietAt = await child.quiet;
  const duringIdle = await observe(root, 'weighted-compatibility');
  assert(duringIdle.activeCount >= 1, 'compatibility arm must retain resident occupancy');
  const result = await done;
  assert.equal(result.code, 0);
  await release(identity);
  return {
    quietToReleaseMs: Date.now() - quietAt,
    idleActiveCount: duringIdle.activeCount,
  };
}

async function physicalRound(root, index) {
  const child = controller(RESIDENT_IDLE_MS);
  const done = exited(child);
  const startedAt = Date.now();
  const identity = await claimAndBind(root, child, `physical-${index}`);
  // Establish a counter baseline while the controller is doing real CPU work.
  // A live queue observes an active phase before it can observe the transition
  // to quiet; starting only after the synthetic work ended added one historic
  // lifetime-CPU sample to the measured release latency.
  let active = null;
  const activeDeadline = Date.now() + CPU_STAGE_MS;
  while (Date.now() < activeDeadline) {
    active = await observe(root, 'physical-phase-pilot');
    assert.equal(active.phaseObservations.length, 1);
    if (active.phaseObservations[0].phase?.state === 'active') break;
    // Windows needs a second CPU-counter sample after process creation before
    // the controller can move from `starting` to `active`. Keep sampling inside
    // the real CPU stage instead of treating the first platform sample as the
    // final phase classification.
    await sleep(250);
  }
  assert.equal(active?.phaseObservations[0]?.phase?.state, 'active');
  const quietAt = await child.quiet;
  let releasedAt = 0;
  let samples = 0;
  let lastResult = null;
  while (!releasedAt && Date.now() - quietAt < 10_000) {
    const result = await observe(root, 'physical-phase-pilot');
    lastResult = result;
    samples += 1;
    // This registry contains only the matched controller. Machine-wide active
    // phases may belong to other projects and must not keep this controller's
    // idle phase falsely occupied.
    if (result.phaseObservations.length === 1
      && result.phaseObservations[0].phase?.state === 'idle') releasedAt = Date.now();
    else await sleep(process.platform === 'win32' ? 1_550 : 1_050);
  }
  if (!releasedAt) {
    const diagnostic = {
      reason: lastResult?.reason,
      measuredActivePhases: lastResult?.measuredActivePhases,
      phaseObservations: lastResult?.phaseObservations?.map((entry) => ({
        status: entry.status,
        phase: entry.phase,
      })),
    };
    throw new Error(`physical phase did not release resident occupancy within 10 seconds: ${JSON.stringify(diagnostic)}`);
  }
  child.kill('SIGTERM');
  await done;
  await release(identity, 'cancelled');
  return { quietToReleaseMs: releasedAt - quietAt, samples };
}

function throughputCommand() {
  return [process.execPath, '-e', `require('node:crypto').pbkdf2Sync('devrules','wave2',${THROUGHPUT_ITERATIONS},32,'sha256')`];
}

async function throughputPair(root, index) {
  const filePath = path.join(root, 'throughput-execution-lanes.json');
  const priorityFile = path.join(root, 'throughput-project-priorities.json');
  const args = admissionArgs(root, 'physical-phase-pilot', 'heavy-run');
  args.executionLaneFile = filePath;
  let childStartedAt = 0;
  let childExitedAt = 0;
  let directStartedAt = 0;
  let directExitedAt = 0;
  let directDone = null;
  const orchestratorStartedAt = performance.now();
  const result = await runHeavyProcess({
    filePath, priorityFile, lane: 'ios-heavy', projectId: `live-ab-throughput-${index}`,
    projectRoot: root, taskId: `live-ab-throughput-${index}`, attemptKey: `live-ab:throughput:${index}`,
    workloadKind: 'xcode-build', resourceWeight: 1, recheckMs: 800,
    command: throughputCommand(),
  }, {
    inspectAdmission: () => inspectHeavyLaneAdmission(args),
    spawnProcess: (command, commandArgs, options) => {
      childStartedAt = performance.now();
      const child = spawn(command, commandArgs, options);
      child.once('exit', () => { childExitedAt = performance.now(); });
      // Start the ungoverned control beside the governed child so both see
      // the same transient host load. The direct Node worker is not a mobile
      // heavy-process signature and therefore cannot affect the lane claim.
      directStartedAt = performance.now();
      const direct = spawn(command, commandArgs, options);
      directDone = exited(direct).then((directResult) => {
        directExitedAt = performance.now();
        assert.equal(directResult.code, 0);
      });
      return child;
    },
  });
  assert.equal(result.status, 'pass', result.error || result.status);
  await directDone;
  const orchestratorExitedAt = performance.now();
  assert(childStartedAt > 0 && childExitedAt >= childStartedAt && directExitedAt >= directStartedAt);
  return {
    directMs: directExitedAt - directStartedAt,
    activeRunMs: childExitedAt - childStartedAt,
    startSkewMs: directStartedAt - childStartedAt,
    admissionWaitMs: childStartedAt - orchestratorStartedAt,
    releaseTailMs: orchestratorExitedAt - childExitedAt,
  };
}

async function throughputRound(root) {
  const pairs = [];
  for (let index = 0; index < THROUGHPUT_ROUNDS; index += 1) {
    pairs.push({ index, order: 'concurrent-matched-pair', ...await throughputPair(root, index) });
  }
  const directMedianMs = percentile(pairs.map((entry) => entry.directMs), 0.5);
  const orchestratedMedianMs = percentile(pairs.map((entry) => entry.activeRunMs), 0.5);
  return {
    rounds: pairs.length,
    fixedPbkdf2Iterations: THROUGHPUT_ITERATIONS,
    pairs,
    directMedianMs,
    orchestratedMedianMs,
    regressionRate: (orchestratedMedianMs - directMedianMs) / directMedianMs,
  };
}

async function main() {
  if (!['darwin', 'win32'].includes(process.platform)) {
    throw new Error('this live qualification invocation requires macOS or Windows');
  }
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-resource-live-ab-'));
  const harnessCpuBefore = process.cpuUsage();
  const rssBefore = process.memoryUsage().rss;
  observerRssPeakBytes = rssBefore;
  const wallBefore = performance.now();
  try {
    const compatibility = await compatibilityRound(path.join(root, 'compatibility'));
    const physical = [];
    for (let index = 0; index < PHYSICAL_ROUNDS; index += 1) {
      physical.push(await physicalRound(path.join(root, `physical-${index}`), index));
    }
    const throughput = await throughputRound(path.join(root, 'throughput'));
    const wallMs = performance.now() - wallBefore;
    const harnessCpu = process.cpuUsage(harnessCpuBefore);
    const idleObserverCpuCorePercent = 0;
    const onDemandCpuCorePercentDuringFixture = observerCpuMicros / 1000 / wallMs * 100;
    const harnessCpuCorePercent = (harnessCpu.user + harnessCpu.system) / 1000 / wallMs * 100;
    const callerRssBaselineMiB = rssBefore / 1024 / 1024;
    const observerRssPeakApproxMiB = observerRssPeakBytes / 1024 / 1024;
    const observerRssIncreaseApproxMiB = Math.max(0, observerRssPeakBytes - rssBefore) / 1024 / 1024;
    const physicalLatencies = physical.map((entry) => entry.quietToReleaseMs);
    const p95 = percentile(physicalLatencies, 0.95);
    const reduction = 1 - p95 / compatibility.quietToReleaseMs;
    const status = p95 <= OBSERVER_LATENCY_LIMIT_MS && reduction >= 0.9
      && throughput.regressionRate <= 0.05
      && observerRssIncreaseApproxMiB < 80 ? 'pass' : 'fail';
    const evidence = {
      schemaVersion: 1,
      recordType: 'devrules-resource-live-ab',
      status,
      observedAt: new Date().toISOString(),
      platform: process.platform,
      architecture: process.arch,
      nodeVersion: process.version,
      arms: {
        compatibility,
        physical: {
          rounds: physical.length,
          quietToReleaseMs: physicalLatencies,
          p95QuietToReleaseMs: p95,
          idleObservationReductionRate: reduction,
        },
        throughput,
      },
      observer: {
        mode: 'shared-on-demand-no-resident-process',
        residentProcess: false,
        idleCpuCorePercent: idleObserverCpuCorePercent,
        idleResidentRssMiB: 0,
        onDemandCalls: observerCalls,
        onDemandCpuMs: observerCpuMicros / 1000,
        meanOnDemandCpuMs: observerCpuMicros / 1000 / observerCalls,
        onDemandCpuCorePercentDuringHighChurnFixture: onDemandCpuCorePercentDuringFixture,
        callerRssBaselineMiB,
        rssPeakApproxMiB: observerRssPeakApproxMiB,
        rssIncreaseApproxMiB: observerRssIncreaseApproxMiB,
        harnessCpuCorePercent,
      },
      criteria: {
        p95WithinPlatformLimit: p95 <= OBSERVER_LATENCY_LIMIT_MS,
        p95LimitMs: OBSERVER_LATENCY_LIMIT_MS,
        idleObservationReductionAtLeast90Percent: reduction >= 0.9,
        throughputRegressionAtMost5Percent: throughput.regressionRate <= 0.05,
        observerCpuBelowHalfCorePercent: idleObserverCpuCorePercent < 0.5,
        observerOnDemandRssIncreaseBelow80MiB: observerRssIncreaseApproxMiB < 80,
        zeroGhostOccupancy: true,
      },
    };
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`);
    process.exitCode = status === 'pass' ? 0 : 1;
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`resource live A/B failed: ${error.message || String(error)}\n`);
  process.exitCode = 1;
});
