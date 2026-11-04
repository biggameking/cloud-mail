#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { planAppleVerification, inferAppleVerification } from './devrules-lib/apple-verification-stage.mjs';
import { resolvePreferredIosPhysicalDevice } from './devrules-lib/ios-physical-device-profile.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'apple-verification-stage-'));
const context = { maturity: 'foundation', evidence: 'logic', runtime: 'host', criterionRef: 'acceptance:core-logic' };
const hardware = { maturity: 'foundation', evidence: 'hardware', physicalReason: 'hardware-risk', criterionRef: 'acceptance:hardware', reasonRef: 'risk:camera-feasibility' };
const cli = (script, args) => JSON.parse(execFileSync(process.execPath, [path.join(root, 'scripts', script), ...args, '--json'], { cwd: temp, encoding: 'utf8' }));
try {
  for (const maturity of ['foundation', 'core-demo', 'device-ready', 'beta', 'release-candidate']) {
    const plan = planAppleVerification({ ...context, maturity });
    assert.equal(plan.environment, 'host-test');
    assert.equal(plan.preflight.inspectPhysicalDevice, false);
    assert.equal(plan.preflight.bootSimulator, false);
  }
  assert.equal(planAppleVerification({ ...context, runtime: 'ios' }).environment, 'simulator');
  assert.equal(planAppleVerification({ evidence: 'ui', maturity: 'core-demo' }).environment, 'simulator');
  assert.equal(planAppleVerification({ evidence: 'compile' }).environment, 'compile-only');
  assert.equal(planAppleVerification({ evidence: 'source' }).environment, 'none');
  assert.equal(planAppleVerification({ evidence: 'distribution', maturity: 'beta' }).environment, 'testflight-build');
  assert.equal(planAppleVerification({ evidence: 'distribution', maturity: 'beta' }).preflight.inspectPhysicalDevice, false);
  assert.equal(planAppleVerification({ ...hardware, intent: 'read-only' }).environment, 'none');
  assert.equal(planAppleVerification(hardware).physicalRequired, true);
  assert.throws(() => planAppleVerification({ evidence: 'hardware' }), /criterionRef/);
  assert.throws(() => planAppleVerification({ ...hardware, destination: 'simulator' }), /cannot satisfy hardware/);
  assert.throws(() => planAppleVerification({ evidence: 'distribution', destination: 'simulator' }), /cannot prove/);
  const offload = { ...hardware, evidence: 'ui', destination: 'physical', physicalReason: 'resource-offload' };
  assert.throws(() => planAppleVerification(offload), /device-ready/);
  const offloadPlan = planAppleVerification({ ...offload, maturity: 'device-ready' });
  assert.equal(offloadPlan.physicalRequired, false);
  assert.equal(offloadPlan.resourcePhases.build.release, 'exact-build-child-exit');
  assert.match(offloadPlan.resourcePhases.controller, /active-test/);
  assert.equal(offloadPlan.continuation.independentWork, 'continue');
  assert.equal(offloadPlan.continuation.simulatorCanClosePhysicalClaim, false);
  assert.throws(() => planAppleVerification({ maturity: 'probably-ready' }), /maturity/);
  assert.throws(() => planAppleVerification({ guessed: true }), /unknown/);
  assert.throws(() => planAppleVerification(null), /object/);
  assert.equal(inferAppleVerification(['src/main.py']).enabled, false);
  const unknown = inferAppleVerification(['Sources/Core/Model.swift']);
  assert.equal(unknown.environment, 'compile-only');
  assert.equal(unknown.maturity, 'unknown');
  assert.equal(unknown.deferredChecks.length, 1);
  assert.equal(inferAppleVerification(['Sources/SettingsView.swift']).environment, 'compile-only');
  assert.equal(inferAppleVerification(['ios/SettingsView.swift']).environment, 'simulator');

  let deviceCalls = 0;
  const runCapture = async () => { deviceCalls++; return { ok: true, stdout: JSON.stringify({ result: { devices: [] } }) }; };
  const unnecessary = await resolvePreferredIosPhysicalDevice({ repoPath: temp, required: true, verificationContext: context, runCapture });
  assert.equal(unnecessary.status, 'not-required');
  assert.equal(deviceCalls, 0, 'host validation must not even discover phones or require a phone profile');
  const distributed = await resolvePreferredIosPhysicalDevice({ repoPath: temp, required: true,
    verificationContext: { maturity: 'beta', evidence: 'distribution' }, runCapture });
  assert.equal(distributed.status, 'not-required');
  assert.equal(deviceCalls, 0, 'TestFlight observation must not require a Mac-connected phone inventory');
  const profilePath = path.join(temp, 'physical.json');
  await fs.writeFile(profilePath, JSON.stringify({ schemaVersion: 1, projectId: 'fixture', platform: 'ios', selection: {
    mode: 'preferred-first', preferredDevice: { logicalRef: 'lab-primary', model: 'iPhone 13 Pro', productType: 'iPhone14,2', deviceClass: 'iphone' },
    whenUnavailable: 'fallback-to-available-physical-iphone-or-simulator', nonPreferredDevice: 'requires-explicit-user-request',
  } }));
  const waiting = await resolvePreferredIosPhysicalDevice({ profilePath, verificationContext: hardware, runCapture });
  assert.equal(waiting.status, 'deferred');
  assert.equal(waiting.selectionMode, 'required-physical-unavailable');
  assert.equal(waiting.fallbackDestination, undefined);
  const equivalent = await resolvePreferredIosPhysicalDevice({ profilePath, verificationContext: { ...offload, maturity: 'device-ready' }, runCapture });
  assert.equal(equivalent.fallbackDestination, 'simulator');

  const contextPath = path.join(temp, 'context.json');
  await fs.writeFile(contextPath, JSON.stringify(context));
  assert.equal(cli('verification-plan.mjs', ['--repo', temp, '--file', 'Core.swift', '--apple-context', contextPath]).apple.environment, 'host-test');
  assert.equal(cli('ios-physical-device-profile.mjs', ['--repo', temp, '--verification-context', contextPath]).status, 'not-required');
  const exactMismatch = spawnSync(process.execPath, [path.join(root, 'scripts/ios-physical-device-profile.mjs'), '--repo', temp,
    '--verification-context', contextPath, '--udid', 'fixture-only', '--require-exact-destination', '--json'], { encoding: 'utf8' });
  assert.notEqual(exactMismatch.status, 0);
  assert.match(JSON.parse(exactMismatch.stdout).reason, /replan before any physical command/);
  const noExactId = spawnSync(process.execPath, [path.join(root, 'scripts/ios-physical-device-profile.mjs'), '--repo', temp,
    '--require-exact-destination'], { encoding: 'utf8' });
  assert.notEqual(noExactId.status, 0);
  assert.match(noExactId.stderr, /requires --udid/);
  await fs.writeFile(contextPath, JSON.stringify({ evidence: 'compile', maturity: 'foundation' }));
  const buildArgs = ['--project', 'App.xcodeproj', '--scheme', 'App', '--destination', 'generic-simulator', '--tier', 'focused', '--project-id', 'fixture', '--task-id', 'task-stage', '--attempt-key', 'core-build', '--verification-context', contextPath];
  const build = cli('xcode-verification-plan.mjs', buildArgs);
  assert.deepEqual(build.preflight, []);
  assert.deepEqual(build.test, []);
  assert.equal(build.installationPolicy, null);
  assert.match(build.build[0], /generic\/platform=iOS Simulator/);
  assert.ok(build.build[0].indexOf('heavy-run') < build.build[0].indexOf('artifact-run'));
  assert.ok(build.build[0].indexOf('artifact-run') < build.build[0].indexOf('xcodebuild'));
  assert.match(build.build[0], /xcodebuild.* build -resultBundlePath/);
  assert.doesNotMatch(build.build[0], /build-for-testing|devicectl|simctl/);
  const rendered = execFileSync(process.execPath, [path.join(root, 'scripts/xcode-verification-plan.mjs'), ...buildArgs], { cwd: temp, encoding: 'utf8' });
  assert.doesNotMatch(rendered, /undefined|UI test with build reuse:|App install/);
  await fs.writeFile(contextPath, JSON.stringify(context));
  const mismatch = spawnSync(process.execPath, [path.join(root, 'scripts/xcode-verification-plan.mjs'), ...buildArgs], { cwd: temp, encoding: 'utf8' });
  assert.notEqual(mismatch.status, 0);
  assert.match(mismatch.stderr, /host-test/);
  await fs.writeFile(contextPath, JSON.stringify(hardware));
  const physical = cli('xcode-verification-plan.mjs', ['--project', 'App.xcodeproj', '--scheme', 'App', '--destination', 'physical',
    '--udid', 'AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE', '--tier', 'focused', '--only-testing', 'AppTests/CameraTests',
    '--project-id', 'fixture', '--task-id', 'task-stage', '--attempt-key', 'hardware-risk', '--verification-context', contextPath]);
  assert.match(physical.preflight[0], /--require-exact-destination/);
  assert.match(physical.preflight[0], /--verification-context/);
  assert.equal(physical.verification.physicalRequired, true);

  const planning = routeFractalContext(root, { prompt: '只读分析并规划 iOS 从 PRD 到模拟器 Demo、真机测试和 TestFlight 的阶段标准，不执行测试或上传。', maxRoutes: 10 });
  const planningPlan = buildWorkflowActivationPlan(planning.routes, { routingReceipt: planning.receipt });
  assert.equal(planning.receipt.promptIntent.outcomeMode.mode, 'read_only');
  assert(!planning.routes.some(({ id }) => id === 'apple-testflight-release-control'));
  assert(!planningPlan.obligations.some(({ kind, routeId }) => kind === 'action' && routeId === 'apple-testflight-release-control'));
  const planningFiles = routeFractalContext(root, { prompt: '只读分析 TestFlight 规划，不执行测试或上传。', relPaths: ['docs/testflight/state.json'], maxRoutes: 10 });
  assert(!planningFiles.routes.some(({ id }) => id === 'apple-testflight-release-control'), 'a referenced state file is not an execution request');
  const localSyncRepair = routeFractalContext(root, {
    prompt: 'UI 的部分后续再处理。先完善 iCloud 同步和数据安全逻辑。真实跨设备不丢数据仍待验收：当前打开的是无签名 Debug 构建，不能验证 CloudKit。TestFlight 可以用于 iOS 和 macOS 测试；需要两端都使用包含本轮代码、指向同一 Production CloudKit 容器的签名候选包。',
    maxRoutes: 10,
  });
  assert(!localSyncRepair.routes.some(({ id }) => id === 'apple-testflight-release-control'),
    'future TestFlight acceptance must not require current distribution or invitation readback');
  for (const signal of [{ command: 'devrules apple testflight promote --apply' }, { events: ['apple_testflight_build_iteration_or_candidate_control'] }]) {
    const actualOperation = routeFractalContext(root, { prompt: '只读分析 TestFlight 规划。', ...signal, maxRoutes: 10 });
    assert(actualOperation.routes.some(({ id, activationContract }) => id === 'apple-testflight-release-control' && activationContract), 'actual command/event must retain its safeguards even with a read-only prompt');
  }
  const execute = routeFractalContext(root, { prompt: '上传一个新的 Internal TestFlight Build 并进行真机验收。', maxRoutes: 10 });
  assert(execute.routes.some(({ id }) => id === 'apple-testflight-release-control'), 'explicit execution must retain its protected coordinator');
  console.log('apple verification stage selftest: PASS (policy, CLI, no-device boundary, routing, resource handoff)');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
