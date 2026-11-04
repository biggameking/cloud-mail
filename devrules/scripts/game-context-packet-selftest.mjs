#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { runMemoryCli } from './devrules-lib/memory-command.mjs';
import {
  buildGameProductionContextPacket,
  buildGameProductionHostContext,
  createProjectMemoryBundle,
  discoverProjectMemory,
  loadProjectMemory,
  recordProjectMemoryBundle,
} from './devrules-lib/project-memory/index.mjs';
import { runProjectMemoryPacketCommand } from './devrules-lib/project-memory-command.mjs';
import { sha256 } from './devrules-lib/retrospective-privacy.mjs';
import { buildHostProjection, compileModuleCatalog } from './devrules-lib/modules/index.mjs';
import {
  NOW,
  domainBundle,
  evidence,
  fileDigests,
  initializeProject,
  writeJson,
} from './test-support/game-context-fixture.mjs';

const tempRoot = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-game-context-')));
const project = path.join(tempRoot, 'game');
const dataRoot = path.join(tempRoot, 'private-memory');

try {
  await initializeProject(project);
  const discovery = await discoverProjectMemory(project);
  const bundles = [
    domainBundle(discovery.projectId, 'OBS-GAME-OLD', { createdAt: '2026-08-24T08:00:00Z' }),
    domainBundle(discovery.projectId, 'OBS-GAME-CURRENT', {
      supersedes: ['OBS-GAME-OLD'],
      createdAt: '2026-08-24T09:00:00Z',
    }),
    domainBundle(discovery.projectId, 'OBS-GAME-SECOND', { createdAt: '2026-08-24T10:00:00Z' }),
    domainBundle(discovery.projectId, 'OBS-ASSET-CROSS', { lane: 'asset-art' }),
    domainBundle(discovery.projectId, 'OBS-PERF-CURRENT', { lane: 'runtime-performance' }),
    domainBundle(discovery.projectId, 'OBS-GAME-OTHER', { subjects: ['EP-OTHER'] }),
    domainBundle(discovery.projectId, 'OBS-GAME-EXPIRED', { expiresAt: '2026-08-24T11:00:00Z' }),
  ];
  for (const bundle of bundles) await recordProjectMemoryBundle(project, bundle, { dataRoot });

  const generic = createProjectMemoryBundle({
    projectId: discovery.projectId,
    source: {
      kind: 'context-block',
      sourceDigest: `sha256:${'6'.repeat(64)}`,
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
      host: 'pi',
    },
    checkpoint: { goal: 'Keep generic loadout stable.', currentState: 'Generic context remains independent.' },
    candidates: [{
      kind: 'constraint',
      text: 'Generic context remains a conversation candidate.',
      evidenceRefs: ['ctx-msg-aaaaaaaaaaaaaaaaaaaaaaaa-1'],
    }],
    createdAt: '2026-08-24T10:30:00Z',
  });
  await recordProjectMemoryBundle(project, generic, { dataRoot });

  const beforeFiles = await fileDigests(project);
  const beforePrivate = sha256(await fs.readFile(path.join(dataRoot, `${discovery.projectId}.json`)));
  const genericBefore = await loadProjectMemory(project, { dataRoot, now: NOW });
  const request = { taskId: 'RUN-EP-001' };
  const first = await buildGameProductionContextPacket(project, request, { dataRoot, now: NOW });
  const repeated = await buildGameProductionContextPacket(project, request, { dataRoot, now: NOW });

  assert.deepEqual(repeated, first, 'identical sources and request must produce a deterministic packet');
  assert.equal(first.request.lane, 'gameplay');
  assert.equal(first.request.laneBasis, 'content-domain:gameplay');
  assert.equal(first.plan.authority, 'plan-game-production');
  assert.equal(first.runtime.authority, 'operational-projection-only');
  assert.equal(first.verifiedEvidence.length, 1);
  assert.equal(first.verifiedEvidence[0].evidenceId, 'EVD-FIXTURE-001');
  assert.match(first.limitations.join('\n'), /task-evidence-invalid:EVD-FIXTURE-INVALID/);
  assert.deepEqual(first.memoryCandidates.map((item) => item.source.observationId), [
    'OBS-GAME-SECOND',
    'OBS-GAME-CURRENT',
  ]);
  assert.equal(first.retrieval.storedDomainBundles, 7);
  assert.equal(first.retrieval.expiredBundles, 1);
  assert.equal(first.retrieval.supersededBundles, 1);
  assert.equal(first.retrieval.crossLaneBundles, 2);
  assert.equal(first.retrieval.unrelatedSubjectBundles, 1);
  assert.doesNotMatch(first.text, /OBS-GAME-OLD|OBS-ASSET-CROSS|OBS-GAME-OTHER|OBS-GAME-EXPIRED/);
  assert.doesNotMatch(first.text, /raw-play-path\.log/);
  assert.doesNotMatch(first.text, new RegExp(tempRoot.replaceAll('/', '\\/')));
  assert.ok(first.cacheEnvelope.totalChars <= first.cacheEnvelope.maxChars);

  const genericHost = await buildGameProductionHostContext(project, {
    host: 'pi', event: 'before_agent_start', prompt: 'Update the README wording.',
  }, { dataRoot, now: NOW });
  assert.equal(genericHost.status, 'skipped');
  assert.equal(genericHost.reason, 'no-explicit-game-task');
  const explicitHost = await buildGameProductionHostContext(project, {
    host: 'pi', event: 'before_agent_start', prompt: 'Continue RUN-EP-001 with its accepted package.',
  }, { dataRoot, now: NOW });
  assert.equal(explicitHost.status, 'injected');
  assert.equal(explicitHost.receipt.packetId, first.packetId);
  assert.equal(explicitHost.receipt.lane, 'gameplay');
  assert.match(explicitHost.additionalContext, /Host injection receipt \(content-free\)/);
  assert.doesNotMatch(explicitHost.additionalContext, new RegExp(tempRoot.replaceAll('/', '\\/')));
  const intentHost = await buildGameProductionHostContext(project, {
    host: 'pi', event: 'before_agent_start', prompt: '继续处理这个游戏生产任务。',
  }, { dataRoot, now: NOW });
  assert.equal(intentHost.status, 'injected');
  assert.equal(intentHost.receipt.selectionBasis, 'game-intent-active-task');
  const startupHost = await buildGameProductionHostContext(project, {
    host: 'codex', event: 'SessionStart', source: 'startup', prompt: '',
  }, { dataRoot, now: NOW });
  assert.equal(startupHost.status, 'skipped', 'a generic Codex startup must not inject an active game task');
  const resumedHost = await buildGameProductionHostContext(project, {
    host: 'codex', event: 'SessionStart', source: 'compact', prompt: '',
  }, { dataRoot, now: NOW });
  assert.equal(resumedHost.status, 'injected');
  assert.equal(resumedHost.receipt.selectionBasis, 'session-compact-active-task');
  const explicitPerformanceHost = await buildGameProductionHostContext(project, {
    host: 'codex', event: 'UserPromptSubmit', prompt: 'Audit RUN-EP-001 in runtime-performance.',
  }, { dataRoot, now: NOW });
  assert.equal(explicitPerformanceHost.status, 'injected');
  assert.equal(explicitPerformanceHost.receipt.lane, 'runtime-performance');
  const ambiguousLaneHost = await buildGameProductionHostContext(project, {
    host: 'codex', event: 'UserPromptSubmit', prompt: 'Use gameplay and runtime-performance for RUN-EP-001.',
  }, { dataRoot, now: NOW });
  assert.equal(ambiguousLaneHost.status, 'skipped');
  assert.equal(ambiguousLaneHost.reason, 'multiple-explicit-game-lanes');
  const incompatibleHost = await buildGameProductionHostContext(project, {
    host: 'codex', event: 'UserPromptSubmit', prompt: 'Use asset-art for RUN-EP-001.',
  }, { dataRoot, now: NOW });
  assert.equal(incompatibleHost.status, 'degraded');
  assert.equal(incompatibleHost.reason, 'lane-incompatible');
  assert.doesNotMatch(JSON.stringify(incompatibleHost.receipt), /asset-art for|Users\//);

  const runtimeConfigPath = path.join(tempRoot, 'runtime-location.json');
  const sourceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  await writeJson(runtimeConfigPath, { templateRoot: sourceRoot });
  const codexHookPath = path.join(sourceRoot, 'hooks', 'codex-global-code-health-hook.mjs');
  const hookEnv = {
    ...process.env,
    HOME: tempRoot,
    DEVRULES_RUNTIME_CONFIG: runtimeConfigPath,
  };
  const invokeCodex = (payload) => JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({ cwd: project, session_id: 'game-context-selftest', ...payload })}\n`,
    encoding: 'utf8',
    env: hookEnv,
  }));
  const codexPrompt = invokeCodex({
    hook_event_name: 'UserPromptSubmit',
    prompt: 'Continue RUN-EP-001 with its accepted package.',
  });
  assert.match(codexPrompt.hookSpecificOutput.additionalContext, /DevRules game production context packet/);
  assert.match(codexPrompt.hookSpecificOutput.additionalContext, /"host":"codex"/);
  const codexStartup = invokeCodex({ hook_event_name: 'SessionStart', source: 'startup' });
  assert.doesNotMatch(codexStartup.hookSpecificOutput.additionalContext, /DevRules game production context packet/);
  const codexCompact = invokeCodex({ hook_event_name: 'SessionStart', source: 'compact' });
  assert.match(codexCompact.hookSpecificOutput.additionalContext, /DevRules game production context packet/);

  const brokenRuntimeRoot = path.join(tempRoot, 'broken-runtime');
  const brokenKernel = path.join(
    brokenRuntimeRoot,
    'scripts',
    'devrules-lib',
    'project-memory',
    'game-context-host.mjs',
  );
  await fs.mkdir(path.dirname(brokenKernel), { recursive: true });
  await fs.writeFile(brokenKernel, "throw new Error('private raw kernel diagnostic');\n", 'utf8');
  const brokenRuntimeConfigPath = path.join(tempRoot, 'broken-runtime-location.json');
  await writeJson(brokenRuntimeConfigPath, { templateRoot: brokenRuntimeRoot });
  const brokenCodex = JSON.parse(execFileSync(process.execPath, [codexHookPath], {
    input: `${JSON.stringify({
      cwd: project,
      session_id: 'game-context-kernel-failure-selftest',
      hook_event_name: 'UserPromptSubmit',
      prompt: '继续处理这个游戏生产任务。',
    })}\n`,
    encoding: 'utf8',
    env: { ...hookEnv, DEVRULES_RUNTIME_CONFIG: brokenRuntimeConfigPath },
  }));
  const brokenContext = brokenCodex.hookSpecificOutput.additionalContext;
  assert.match(brokenContext, /trusted-game-context-kernel-failed/);
  assert.match(brokenContext, /Do not infer task, lane, plan, or memory state/);
  assert.doesNotMatch(brokenContext, /private raw kernel diagnostic|broken-runtime/);

  const piProjectionRoot = path.join(tempRoot, 'pi-projection');
  const catalog = await compileModuleCatalog(sourceRoot);
  const projection = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
  assert.equal(projection.status, 'pass', projection.issues.join('; '));
  for (const file of projection.files.filter((item) => (
    item.moduleId === 'project-memory'
    || item.target === 'retrospective-privacy.mjs'
    || item.target === 'safe-files.mjs'
  ))) {
    const target = path.join(piProjectionRoot, ...file.target.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, file.content, 'utf8');
  }
  const piModule = await import(`${pathToFileURL(path.join(piProjectionRoot, 'pi-project-memory-extension.ts')).href}?v=${Date.now()}`);
  const piHandlers = new Map();
  const piEntries = [];
  const pi = {
    registerTool() {},
    appendEntry(customType, data) { piEntries.push({ type: 'custom', customType, data }); },
    on(event, handler) {
      if (!piHandlers.has(event)) piHandlers.set(event, []);
      piHandlers.get(event).push(handler);
    },
  };
  const piContext = {
    cwd: project,
    sessionManager: {
      getSessionId() { return 'game-context-pi-selftest'; },
      getBranch() { return piEntries; },
    },
  };
  piModule.default(pi, { dataRoot, now: NOW });
  const piInjected = await piHandlers.get('before_agent_start')[0]({
    systemPrompt: 'base',
    prompt: 'Continue RUN-EP-001 with its accepted package.',
  }, piContext);
  assert.match(piInjected.systemPrompt, /DevRules project memory loadout/);
  assert.match(piInjected.systemPrompt, /DevRules game production context packet/);
  assert.equal(piEntries.at(-1).customType, 'devrules-game-context-injection');
  assert.equal(piEntries.at(-1).data.packetId, first.packetId);

  const manifestPath = path.join(project, 'docs', 'production-runtime', 'evidence-manifest.json');
  const originalManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  await writeJson(manifestPath, {
    ...originalManifest,
    evidence: [...originalManifest.evidence, evidence('EVD-FIXTURE-SECOND')],
  });
  const evidenceChanged = await buildGameProductionContextPacket(project, request, { dataRoot, now: NOW });
  assert.equal(evidenceChanged.cacheEnvelope.stablePrefixDigest, first.cacheEnvelope.stablePrefixDigest);
  assert.notEqual(evidenceChanged.cacheEnvelope.liveSuffixDigest, first.cacheEnvelope.liveSuffixDigest);
  await writeJson(manifestPath, originalManifest);

  const boundedMax = Math.min(24_000, Math.max(2_000, first.cacheEnvelope.stablePrefixChars + 900));
  const bounded = await buildGameProductionContextPacket(project, request, {
    dataRoot,
    now: NOW,
    maxChars: boundedMax,
  });
  assert.ok(bounded.text.length <= boundedMax);
  assert.ok(
    bounded.retrieval.excludedByBudget.evidence + bounded.retrieval.excludedByBudget.memoryCandidates > 0,
    'bounded packet must report deterministic tail truncation',
  );

  const performancePacket = await buildGameProductionContextPacket(project, {
    taskId: 'RUN-EP-001',
    lane: 'runtime-performance',
  }, { dataRoot, now: NOW });
  assert.equal(performancePacket.request.laneBasis, 'explicit-compatible-specialization');
  assert.deepEqual(performancePacket.memoryCandidates.map((item) => item.source.observationId), ['OBS-PERF-CURRENT']);
  assert.equal(performancePacket.verifiedEvidence[0].environment.hardware, 'representative-test-profile');

  const subjectPacket = await runProjectMemoryPacketCommand({
    repo: project,
    lane: 'asset-art',
    subject: ['EP-001', 'DELTA-001'],
    dataRoot,
    now: NOW,
  });
  assert.equal(subjectPacket.command, 'memory packet');
  assert.deepEqual(subjectPacket.memoryCandidates.map((item) => item.source.observationId), ['OBS-ASSET-CROSS']);
  for (const lane of [
    'production',
    'gameplay',
    'asset-art',
    'runtime-performance',
    'playtest-qa',
    'engine-graph',
  ]) {
    const lanePacket = await buildGameProductionContextPacket(project, {
      lane,
      subjectIds: ['EP-001'],
    }, { dataRoot, now: NOW });
    assert.equal(lanePacket.request.lane, lane);
  }
  await assert.rejects(
    buildGameProductionContextPacket(project, { taskId: 'RUN-EP-001', lane: 'asset-art' }, { dataRoot, now: NOW }),
    /incompatible with content domain gameplay/,
  );
  await assert.rejects(
    buildGameProductionContextPacket(project, { lane: 'production', subjectIds: ['fixture-game'] }, { dataRoot, now: NOW }),
    /subjects must identify a task, package, artifact, evidence item/,
  );

  const queuePath = path.join(project, 'docs', 'production-runtime', 'work-orders.json');
  const originalQueue = JSON.parse(await fs.readFile(queuePath, 'utf8'));
  const driftedQueue = structuredClone(originalQueue);
  driftedQueue.work_orders[0].player_outcome = 'The operational projection invented a different outcome.';
  await writeJson(queuePath, driftedQueue);
  await assert.rejects(
    buildGameProductionContextPacket(project, request, { dataRoot, now: NOW }),
    /task drifted from plan-owned fields: player_outcome/,
  );
  await writeJson(queuePath, originalQueue);

  const handoffPath = path.join(project, 'docs', 'production-runtime', 'plan-handoff.json');
  const originalHandoff = JSON.parse(await fs.readFile(handoffPath, 'utf8'));
  const oversizedPlan = structuredClone(originalHandoff);
  oversizedPlan.packages[0].AcceptanceCriteria = Array.from(
    { length: 65 },
    (_, index) => `Required plan criterion ${index + 1}.`,
  );
  await writeJson(handoffPath, oversizedPlan);
  await assert.rejects(
    buildGameProductionContextPacket(project, request, { dataRoot, now: NOW }),
    /acceptance criterion exceeds its stable plan item boundary/,
  );
  await writeJson(handoffPath, originalHandoff);

  const manifestBackupPath = path.join(project, 'docs', 'production-runtime', 'evidence-manifest.backup.json');
  await fs.rename(manifestPath, manifestBackupPath);
  let manifestBackupDirectory = '';
  if (process.platform === 'win32') {
    manifestBackupDirectory = path.join(project, 'docs', 'production-runtime', 'evidence-manifest-backup');
    await fs.mkdir(manifestBackupDirectory);
    await fs.symlink(manifestBackupDirectory, manifestPath, 'junction');
  } else {
    await fs.symlink(manifestBackupPath, manifestPath);
  }
  await assert.rejects(
    buildGameProductionContextPacket(project, request, { dataRoot, now: NOW }),
    /source must be a regular file: docs\/production-runtime\/evidence-manifest\.json/,
  );
  await fs.unlink(manifestPath);
  if (manifestBackupDirectory) await fs.rm(manifestBackupDirectory, { recursive: true, force: true });
  await fs.rename(manifestBackupPath, manifestPath);

  let cliOutput = '';
  await runMemoryCli([
    'packet', '--repo', project, '--lane', 'asset-art',
    '--subject', 'EP-001', '--subject', 'DELTA-001', '--dataRoot', dataRoot,
  ], { stdout: (text) => { cliOutput += text; } });
  assert.match(cliOutput, /OBS-ASSET-CROSS/);

  const statePath = path.join(project, 'docs', 'production-runtime', 'run-state.json');
  const changedState = JSON.parse(await fs.readFile(statePath, 'utf8'));
  changedState.state = 'DISPATCHING';
  changedState.next_safe_action = 'Reconcile the active fenced dispatch.';
  await writeJson(statePath, changedState);
  const liveChanged = await buildGameProductionContextPacket(project, request, { dataRoot, now: NOW });
  assert.equal(liveChanged.cacheEnvelope.stablePrefixDigest, first.cacheEnvelope.stablePrefixDigest);
  assert.notEqual(liveChanged.cacheEnvelope.liveSuffixDigest, first.cacheEnvelope.liveSuffixDigest);
  assert.notEqual(liveChanged.packetId, first.packetId);

  const genericAfter = await loadProjectMemory(project, { dataRoot, now: NOW });
  assert.equal(genericAfter.cacheEnvelope.stablePrefixDigest, genericBefore.cacheEnvelope.stablePrefixDigest);
  assert.equal(genericAfter.loadout, genericBefore.loadout);
  assert.equal(sha256(await fs.readFile(path.join(dataRoot, `${discovery.projectId}.json`))), beforePrivate);
  const afterFiles = await fileDigests(project);
  assert.deepEqual(
    { ...afterFiles, 'docs/production-runtime/run-state.json': beforeFiles['docs/production-runtime/run-state.json'] },
    beforeFiles,
    'packet assembly must not mutate tracked plan, queue, evidence, or Project Truth',
  );

  const benchmarkStarted = performance.now();
  let benchmarkPacketId = '';
  for (let index = 0; index < 250; index += 1) {
    const packet = await buildGameProductionContextPacket(project, request, { dataRoot, now: NOW });
    benchmarkPacketId ||= packet.packetId;
    assert.equal(packet.packetId, benchmarkPacketId);
  }
  const benchmarkMs = performance.now() - benchmarkStarted;
  console.log(`game context packet selftest: PASS (250 packet assemblies in ${benchmarkMs.toFixed(2)} ms)`);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
