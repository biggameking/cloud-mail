#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  capabilityLifecycleCatalog,
  capabilityLifecycleImplementation,
  sealCapabilityLifecycleCatalog,
  validateCapabilityLifecycleCatalog,
} from './devrules-lib/capability-lifecycle-catalog.mjs';
import {
  normalizeCapabilityRuntimeEvent,
  readCapabilityRuntimeAggregate,
  recordCapabilityRuntimeEvent,
} from './devrules-lib/capability-lifecycle-observations.mjs';
import {
  parseCapabilityLifecycleArgs,
  runCapabilityLifecycleCli,
} from './devrules-lib/capability-lifecycle-command.mjs';
import { adoptionProjectRef } from './devrules-lib/external-capability-adoption-store.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-capability-lifecycle-')));
const repo = path.join(root, 'repo');
const dataRoot = path.join(root, 'private-state');
const NOW = '2026-08-20T08:00:00.000Z';

function event(overrides = {}) {
  const implementation = capabilityLifecycleImplementation('pi-goal-kernel');
  return {
    schemaVersion: 1,
    kind: 'capability-runtime-event',
    observedAt: NOW,
    implementationId: implementation.id,
    implementationRevision: implementation.revision,
    runtimeIdentity: implementation.runtimeIdentity,
    capability: 'goal.persistence@1',
    outcome: 'pass',
    degradation: 'none',
    durationMs: 1_500,
    retryCount: 0,
    coordinationCount: 0,
    recovery: 'not-needed',
    resourceBand: 'low',
    costBand: 'none',
    privacyEvent: 'none',
    issueClass: 'none',
    issueSeverity: 'none',
    lifecycleObservationRef: 'lifecycle-observation-0123456789abcdefabcd',
    ...overrides,
  };
}

async function cli(argv, dependencies = {}) {
  let stdout = '';
  let stderr = '';
  const result = await runCapabilityLifecycleCli(argv, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  }, { dataRoot, ...dependencies });
  return { ...result, stdout, stderr };
}

try {
  await fs.mkdir(repo, { recursive: true });
  const catalog = capabilityLifecycleCatalog();
  assert.deepEqual(validateCapabilityLifecycleCatalog(catalog), []);
  assert.equal(catalog.implementations.length, 6);
  assert.equal(catalog.implementations.flatMap(({ capabilities }) => capabilities).length, 25);
  assert.ok(catalog.implementations.every(({ release }) => release.state === 'pre-release'));
  assert.ok(catalog.implementations.flatMap(({ capabilities }) => capabilities)
    .every(({ state, outcomeEvidence }) => state === 'monitored' && outcomeEvidence.length === 0));
  assert.equal(new Set(catalog.implementations.map(({ runtimeIdentity }) => runtimeIdentity)).size, 6);
  assert.deepEqual(
    catalog.implementations.map(({ moduleId }) => moduleId).sort(),
    ['context-management', 'goal-kernel', 'governed-orchestration', 'review-exchange', 'side-inquiry', 'web-acquisition'],
  );
  assert.doesNotMatch(JSON.stringify(catalog), /model(?:Id|Name)|gpt-|claude-[0-9]|prompt|transcript/i);

  const stale = structuredClone(catalog);
  stale.implementations[0].revision += 1;
  assert.ok(validateCapabilityLifecycleCatalog(stale).includes('capability lifecycle digest is stale or invalid'));
  const premature = structuredClone(catalog);
  premature.implementations[0].capabilities[0].state = 'proven';
  const prematureIssues = validateCapabilityLifecycleCatalog(sealCapabilityLifecycleCatalog(premature));
  assert.ok(prematureIssues.some((issue) => /cannot be proven before release/.test(issue)));
  assert.ok(prematureIssues.some((issue) => /requires reviewed real-task evidence/.test(issue)));
  const duplicate = structuredClone(catalog);
  duplicate.implementations.push(structuredClone(duplicate.implementations[0]));
  duplicate.implementations.at(-1).id = 'duplicate-goal-owner';
  duplicate.implementations.at(-1).runtimeIdentity = 'devrules-runtime:duplicate-goal-owner@1';
  const duplicateIssues = validateCapabilityLifecycleCatalog(sealCapabilityLifecycleCatalog(duplicate));
  assert.ok(duplicateIssues.some((issue) => /duplicate active implementation owners/.test(issue)));
  const nativeWithoutEvidence = structuredClone(catalog);
  nativeWithoutEvidence.implementations[0].capabilities[0].state = 'native-map';
  assert.ok(validateCapabilityLifecycleCatalog(sealCapabilityLifecycleCatalog(nativeWithoutEvidence))
    .some((issue) => /native-map lacks active native host support/.test(issue)));
  const retiredWhileActive = structuredClone(catalog);
  retiredWhileActive.implementations[0].capabilities[0].state = 'retired';
  assert.ok(validateCapabilityLifecycleCatalog(sealCapabilityLifecycleCatalog(retiredWhileActive))
    .some((issue) => /retired adapter remains an active host owner/.test(issue)));

  assert.equal(normalizeCapabilityRuntimeEvent(event()).capability, 'goal.persistence@1');
  assert.throws(() => normalizeCapabilityRuntimeEvent({ ...event(), prompt: 'private task text' }), /unsupported fields: prompt/);
  assert.throws(() => normalizeCapabilityRuntimeEvent(event({
    runtimeIdentity: '/Users/example/private/runtime',
  })), /runtimeIdentity|prohibited private data/);
  assert.throws(() => normalizeCapabilityRuntimeEvent(event({
    privacyEvent: 'confirmed', issueClass: 'none', issueSeverity: 'none',
  })), /classified as a privacy issue/);
  assert.throws(() => normalizeCapabilityRuntimeEvent(event({ issueClass: 'security', issueSeverity: 'none' })), /must both be none/);

  const projectRef = await adoptionProjectRef(repo);
  const dryRun = await recordCapabilityRuntimeEvent(projectRef, event(), { dataRoot });
  assert.equal(dryRun.status, 'dry-run');
  assert.equal(dryRun.aggregate.count, 1);
  assert.equal(await fs.stat(dataRoot).then(() => true).catch(() => false), false, 'dry-run must not create private state');

  const recorded = await recordCapabilityRuntimeEvent(projectRef, event(), { dataRoot, apply: true });
  assert.equal(recorded.status, 'recorded');
  assert.equal(recorded.counted, true);
  assert.equal(recorded.privateStateMode, process.platform === 'win32' ? recorded.privateStateMode : 0o600);
  assert.equal(recorded.aggregate.count, 1);
  assert.equal(recorded.aggregate.durationMsP50, 5_000);
  assert.deepEqual(recorded.aggregate.lifecycleObservationRefs, ['lifecycle-observation-0123456789abcdefabcd']);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(dataRoot)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(path.join(dataRoot, projectRef))).mode & 0o777, 0o700);
  }
  const privatePath = path.join(dataRoot, projectRef, 'pi-goal-kernel.json');
  const privateText = await fs.readFile(privatePath, 'utf8');
  assert.doesNotMatch(privateText, /prompt|arguments|toolOutput|transcript|\/Users\//i);
  assert.doesNotMatch(privateText, /08:00:00/);

  const foreign = await recordCapabilityRuntimeEvent(projectRef, event({
    runtimeIdentity: 'npm:@narumitw/pi-goal@0.52.1',
    outcome: 'fail',
    issueClass: 'correctness',
    issueSeverity: 'p1',
  }), { dataRoot, apply: true });
  assert.equal(foreign.status, 'ignored-foreign-runtime');
  assert.equal(foreign.counted, false);
  const staleRuntime = await recordCapabilityRuntimeEvent(projectRef, event({
    implementationRevision: 2,
    outcome: 'fail',
    issueClass: 'correctness',
    issueSeverity: 'p1',
  }), { dataRoot, apply: true });
  assert.equal(staleRuntime.status, 'ignored-stale-runtime');
  assert.equal((await readCapabilityRuntimeAggregate(projectRef, 'pi-goal-kernel', { dataRoot }))
    .capabilities['goal.persistence@1'].count, 1, 'foreign/stale runtime events must not change the aggregate');

  await recordCapabilityRuntimeEvent(projectRef, event({
    observedAt: '2026-08-21T12:34:56.000Z',
    outcome: 'fail',
    degradation: 'fallback',
    retryCount: 2,
    coordinationCount: 3,
    recovery: 'failed',
    resourceBand: 'high',
    costBand: 'high',
    issueClass: 'security',
    issueSeverity: 'p1',
    lifecycleObservationRef: null,
  }), { dataRoot, apply: true });
  const aggregate = await readCapabilityRuntimeAggregate(projectRef, 'pi-goal-kernel', { dataRoot });
  const persistence = aggregate.capabilities['goal.persistence@1'];
  assert.equal(persistence.count, 2);
  assert.equal(persistence.outcomes.fail, 1);
  assert.equal(persistence.degradations.fallback, 1);
  assert.equal(persistence.recoveries.failed, 1);
  assert.equal(persistence.issueSeverities.p1, 1);
  assert.equal(persistence.coordinationCount, 3);

  const audit = await cli(['audit', '--json']);
  assert.equal(audit.exitCode, 0, audit.stderr);
  assert.equal(JSON.parse(audit.stdout).stateCounts.monitored, 25);
  const inventory = await cli(['inventory', '--repo', repo, '--json']);
  assert.equal(inventory.exitCode, 0, inventory.stderr);
  assert.equal(JSON.parse(inventory.stdout).implementations.find(({ id }) => id === 'pi-goal-kernel').localObservation.totalCount, 2);
  const review = await cli([
    'review', '--repo', repo, '--implementation', 'pi-goal-kernel',
    '--capability', 'goal.persistence@1', '--json',
  ]);
  assert.equal(review.exitCode, 0, review.stderr);
  const reviewed = JSON.parse(review.stdout);
  assert.equal(reviewed.status, 'revise-candidate');
  assert.equal(reviewed.capabilities[0].reviewDisposition, 'revise');
  assert.equal(reviewed.lifecycleCandidate.transitionAuthorized, false);
  assert.equal(reviewed.lifecycleCandidate.automaticThreshold, null);

  const cleanDataRoot = path.join(root, 'clean-private-state');
  const cleanReview = await cli([
    'review', '--repo', repo, '--implementation', 'pi-web-acquisition', '--json',
  ], { dataRoot: cleanDataRoot });
  const cleanReviewed = JSON.parse(cleanReview.stdout);
  assert.equal(cleanReviewed.status, 'monitored');
  assert.ok(cleanReviewed.capabilities.every(({ reviewDisposition }) => reviewDisposition === 'remain-monitored'));
  assert.equal(cleanReviewed.implementation.release.state, 'pre-release');

  const eventPath = path.join(root, 'event.json');
  await fs.writeFile(eventPath, `${JSON.stringify(event())}\n`);
  const observedCli = await cli([
    'observe', '--repo', repo, '--implementation', 'pi-goal-kernel',
    '--input', eventPath, '--json',
  ]);
  assert.equal(observedCli.exitCode, 0, observedCli.stderr);
  assert.equal(JSON.parse(observedCli.stdout).status, 'dry-run');
  assert.equal(parseCapabilityLifecycleArgs(['observe', '--repo', repo, '--implementation', 'pi-goal-kernel', '--input', eventPath]).apply, false);
  assert.throws(() => parseCapabilityLifecycleArgs(['transition']), /unknown capability lifecycle action/);

  const realStateRoot = path.join(root, 'real-state');
  const linkedStateRoot = path.join(root, 'linked-state');
  await fs.mkdir(realStateRoot);
  await fs.symlink(realStateRoot, linkedStateRoot);
  await assert.rejects(
    recordCapabilityRuntimeEvent(projectRef, event(), { dataRoot: path.join(linkedStateRoot, 'nested'), apply: true }),
    /traverses a symlink/,
  );

  console.log('capability lifecycle selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
