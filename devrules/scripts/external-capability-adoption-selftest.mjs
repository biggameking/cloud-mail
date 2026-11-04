#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  sealExternalCapabilityRegistry,
  validateExternalCapabilityRegistry,
} from './devrules-lib/external-capability-adoption-contract.mjs';
import { runExternalCapabilityAdoptionCli } from './devrules-lib/external-capability-adoption-command.mjs';
import {
  applyExternalCapabilityMutation,
  planExternalCapabilityMutation,
  readExternalCapabilityAuthority,
} from './devrules-lib/external-capability-adoption-store.mjs';
import {
  normalizeExternalCapabilityBehaviorEvent,
  normalizeExternalCapabilityReviewedCase,
  readExternalCapabilityBehaviorAggregate,
  recordExternalCapabilityBehaviorEvent,
} from './devrules-lib/external-capability-observations.mjs';

const NOW = '2026-08-20T08:00:00.000Z';
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-external-adoption-'));

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function cli(argv, dependencies = {}) {
  let stdout = '';
  let stderr = '';
  const result = await runExternalCapabilityAdoptionCli(argv, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  }, { now: () => NOW, ...dependencies });
  return { ...result, stdout, stderr };
}

function legacyManifest(source = 'npm:pi-web-access@0.24.0') {
  return {
    schemaVersion: 1,
    entries: [{
      source,
      scope: 'local',
      reason: 'Reviewed project web acquisition gap.',
      resources: ['extensions'],
      enabled: true,
      installedAt: '2026-08-19T00:00:00.000Z',
      lastReviewedAt: '2026-08-19T00:00:00.000Z',
      reviewedBy: 'project-owner',
    }],
  };
}

try {
  const repo = path.join(root, 'repo');
  const memory = path.join(repo, 'devrules', 'memory');
  const legacy = path.join(memory, 'pi-plugin-manifest.json');
  const generic = path.join(memory, 'external-capability-adoptions.json');
  const archive = path.join(memory, 'archive', 'pi-plugin-manifest.compat.v1.json');
  await writeJson(legacy, legacyManifest());

  const migration = await planExternalCapabilityMutation(repo, { operation: 'migrate', now: NOW });
  assert.equal(migration.status, 'planned');
  assert.equal(migration.authorityBefore, 'pi-plugin-manifest-compat');
  assert.equal(migration.expectedRegistry.adoptions[0].capabilities[0].id, 'web.search');
  assert.equal(await exists(generic), false, 'migration dry-run must not write');
  assert.equal(await exists(legacy), true);

  const migrated = await applyExternalCapabilityMutation(migration);
  assert.equal(migrated.status, 'applied');
  assert.equal(migrated.migration.dualAuthority, false);
  assert.equal(await exists(generic), true);
  assert.equal(await exists(legacy), false);
  assert.equal(await exists(archive), true);
  const authority = await readExternalCapabilityAuthority(repo);
  assert.equal(authority.authority, 'external-capability-adoptions');
  assert.deepEqual(validateExternalCapabilityRegistry(authority.generic.value), []);
  const adoption = authority.generic.value.adoptions[0];

  const planned = await cli([
    'plan', '--repo', repo, '--host', 'generic', '--kind', 'connector',
    '--source', 'connector:search-fixture@1', '--capability', 'web.search@1',
    '--reason', 'Cross-host search fixture.', '--json',
  ]);
  assert.equal(planned.exitCode, 0);
  assert.equal(planned.result.status, 'planned');
  assert.equal(await fs.readFile(generic, 'utf8'), authority.generic.text, 'plan must be read-only');
  assert.doesNotMatch(JSON.stringify(planned.result.record), new RegExp(repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  const unknownCapability = await cli([
    'plan', '--repo', repo, '--host', 'generic', '--kind', 'connector',
    '--source', 'connector:bad@1', '--capability', 'unknown.feature@1', '--reason', 'fixture', '--json',
  ]);
  assert.equal(unknownCapability.exitCode, 1);
  assert.equal(unknownCapability.result.status, 'blocked');
  assert.ok(unknownCapability.result.review.blockers.some(({ code }) => code === 'unknown-capability'));

  assert.throws(() => normalizeExternalCapabilityBehaviorEvent({
    schemaVersion: 1,
    kind: 'behavioral-event',
    observedAt: NOW,
    outcome: 'pass',
    durationMs: 20,
    retryCount: 0,
    resourceId: 'unknown',
    prompt: 'must never persist',
  }), /unsupported fields/);
  assert.throws(() => normalizeExternalCapabilityReviewedCase({
    schemaVersion: 1,
    kind: 'reviewed-case',
    caseId: 'secret-case',
    observedAt: NOW,
    outcome: 'pass',
    summary: 'Bearer abcdefghijklmnopqrstuvwxyz',
    evidenceRef: 'test:fixture',
    acceptedAt: NOW,
    acceptedBy: 'project-owner',
    failures: [],
    limitations: [],
  }), /prohibited private data/);

  const dataRoot = path.join(root, 'private-observations');
  const event = {
    schemaVersion: 1,
    kind: 'behavioral-event',
    observedAt: '2026-08-20T08:15:30.000Z',
    outcome: 'pass',
    durationMs: 1_250,
    retryCount: 1,
    resourceId: 'unknown',
  };
  const behaviorDry = await recordExternalCapabilityBehaviorEvent(adoption.projectRef, adoption.id, event, { dataRoot });
  assert.equal(behaviorDry.status, 'dry-run');
  assert.equal(await exists(dataRoot), false, 'behavior dry-run must not create private state');
  const behaviorApplied = await recordExternalCapabilityBehaviorEvent(adoption.projectRef, adoption.id, event, { dataRoot, apply: true });
  assert.equal(behaviorApplied.status, 'recorded');
  assert.equal(behaviorApplied.aggregate.count, 1);
  const statePath = path.join(dataRoot, adoption.projectRef, `${adoption.id}.json`);
  const stateText = await fs.readFile(statePath, 'utf8');
  assert.doesNotMatch(stateText, /prompt|arguments|toolOutput|transcript|08:15:30/);
  assert.match(stateText, /"day": "2026-08-20"/);
  if (process.platform !== 'win32') {
    assert.equal((await fs.stat(statePath)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.dirname(statePath))).mode & 0o777, 0o700);
  }

  const caseInput = path.join(root, 'reviewed-case.json');
  await writeJson(caseInput, {
    schemaVersion: 1,
    kind: 'reviewed-case',
    caseId: 'search-success',
    observedAt: '2026-08-20T08:20:00.000Z',
    outcome: 'pass',
    summary: 'Bounded search returned ordered source references in the reviewed fixture.',
    evidenceRef: 'test:scripts/external-capability-adoption-selftest.mjs#reviewed-case',
    acceptedAt: '2026-08-20T08:25:00.000Z',
    acceptedBy: 'project-owner',
    failures: [],
    limitations: ['single-fixture'],
  });
  const caseDry = await cli(['observe', '--repo', repo, '--id', adoption.id, '--input', caseInput, '--data-root', dataRoot, '--json']);
  assert.equal(caseDry.exitCode, 0);
  assert.equal(caseDry.result.applied, false);
  assert.equal((await readExternalCapabilityAuthority(repo)).generic.value.adoptions[0].observation.reviewedCases.length, 0);
  const caseApplied = await cli(['observe', '--repo', repo, '--id', adoption.id, '--input', caseInput, '--data-root', dataRoot, '--apply', '--json']);
  assert.equal(caseApplied.exitCode, 0);
  assert.equal(caseApplied.result.applied, true);
  let current = await readExternalCapabilityAuthority(repo);
  assert.equal(current.generic.value.adoptions[0].observation.reviewedCases.length, 1);
  assert.deepEqual(validateExternalCapabilityRegistry(current.generic.value), []);

  const aggregateInput = path.join(root, 'reviewed-aggregate.json');
  await writeJson(aggregateInput, {
    schemaVersion: 1,
    kind: 'reviewed-aggregate',
    acceptedAt: '2026-08-20T08:30:00.000Z',
    acceptedBy: 'project-owner',
  });
  const aggregateApplied = await cli([
    'observe', '--repo', repo, '--id', adoption.id, '--input', aggregateInput,
    '--data-root', dataRoot, '--apply', '--json',
  ]);
  assert.equal(aggregateApplied.exitCode, 0);
  current = await readExternalCapabilityAuthority(repo);
  assert.equal(current.generic.value.adoptions[0].observation.aggregate.count, 1);
  assert.equal(current.generic.value.adoptions[0].observation.aggregate.acceptedBy, 'project-owner');
  const localAggregate = await readExternalCapabilityBehaviorAggregate(adoption.projectRef, adoption.id, { dataRoot });
  assert.equal(localAggregate.aggregate.resources.unknown, 1);

  const reviewed = await cli(['review', '--repo', repo, '--id', adoption.id, '--data-root', dataRoot, '--json']);
  assert.equal(reviewed.exitCode, 0);
  assert.equal(reviewed.result.status, 'candidate');
  assert.equal(reviewed.result.evolutionCandidate.status, 'candidate-only');
  assert.equal(reviewed.result.evolutionCandidate.promotionAuthorized, false);
  assert.equal(reviewed.result.moduleBridge.status, 'matched-shared-module');
  assert.equal(reviewed.result.moduleBridge.matchedModule.moduleId, 'web-acquisition');
  assert.equal(reviewed.result.moduleBridge.promotionAuthorized, false);
  assert.equal(reviewed.result.moduleBridge.replacementRuntimeAttributionAllowed, false);
  assert.equal(await exists(path.join(repo, 'devrules', 'memory', 'evolution-suggestions.md')), false);

  await writeJson(path.join(repo, '.pi', 'settings.json'), { packages: ['npm:direct-install@1.0.0'] });
  const audit = await cli(['audit', '--repo', repo, '--json'], { agentDir: path.join(root, 'agent-home') });
  assert.equal(audit.exitCode, 1, 'missing package is a structural error');
  assert.ok(audit.result.findings.some(({ code }) => code === 'unmanaged-observed'));
  assert.equal(current.generic.value.adoptions.some(({ source }) => source.identity === 'npm:direct-install'), false);

  const dualRepo = path.join(root, 'dual');
  await writeJson(path.join(dualRepo, 'devrules', 'memory', 'pi-plugin-manifest.json'), legacyManifest());
  await writeJson(path.join(dualRepo, 'devrules', 'memory', 'external-capability-adoptions.json'), current.generic.value);
  const dual = await planExternalCapabilityMutation(dualRepo, { operation: 'migrate', now: NOW });
  assert.equal(dual.status, 'blocked');
  assert.ok(dual.blockers.some(({ code }) => code === 'dual-adoption-authority'));

  const unknownLegacyRepo = path.join(root, 'unknown-legacy');
  const unknownLegacyPath = path.join(unknownLegacyRepo, 'devrules', 'memory', 'pi-plugin-manifest.json');
  await writeJson(unknownLegacyPath, legacyManifest('npm:unreviewed-plugin@1.0.0'));
  const unknownMigration = await planExternalCapabilityMutation(unknownLegacyRepo, { operation: 'migrate', now: NOW });
  assert.equal(unknownMigration.status, 'blocked');
  assert.ok(unknownMigration.blockers.some(({ code }) => code === 'legacy-capability-unmappable'));
  assert.equal(await exists(unknownLegacyPath), true);
  const explicitMigration = await planExternalCapabilityMutation(unknownLegacyRepo, {
    operation: 'migrate',
    now: NOW,
    migrationMappings: [{
      source: 'npm:unreviewed-plugin@1.0.0',
      capabilities: ['web.fetch@1'],
      reason: 'Explicitly reviewed legacy fetch dependency.',
      expectedUseCases: ['bounded project fetch'],
    }],
  });
  assert.equal(explicitMigration.status, 'planned');
  const explicitReadback = await applyExternalCapabilityMutation(explicitMigration);
  assert.equal(explicitReadback.status, 'applied');
  const explicitAuthority = await readExternalCapabilityAuthority(unknownLegacyRepo);
  assert.equal(explicitAuthority.authority, 'external-capability-adoptions');
  assert.equal(explicitAuthority.generic.value.adoptions[0].capabilities[0].id, 'web.fetch');
  assert.equal(explicitAuthority.generic.value.adoptions[0].capabilities[0].expectedUseCases[0], 'bounded project fetch');

  const tampered = structuredClone(current.generic.value);
  tampered.adoptions[0].observation.reviewedCases[0].summary = '/Users/example/private/project prompt body';
  const resealedTampered = sealExternalCapabilityRegistry(tampered);
  assert.ok(validateExternalCapabilityRegistry(resealedTampered).some((issue) => /prohibited private data/.test(issue)));
  const stale = structuredClone(current.generic.value);
  stale.updatedAt = '2026-08-21T00:00:00.000Z';
  assert.ok(validateExternalCapabilityRegistry(stale).some((issue) => /digest/.test(issue)));

  const mismatchRepo = path.join(root, 'identity-mismatch');
  const mismatch = structuredClone(current.generic.value);
  mismatch.projectRef = 'project-0000000000000000';
  for (const record of mismatch.adoptions) record.projectRef = mismatch.projectRef;
  await writeJson(
    path.join(mismatchRepo, 'devrules', 'memory', 'external-capability-adoptions.json'),
    sealExternalCapabilityRegistry(mismatch),
  );
  const mismatchAudit = await cli(['audit', '--repo', mismatchRepo, '--json'], { agentDir: path.join(root, 'agent-home') });
  assert.equal(mismatchAudit.exitCode, 1);
  assert.ok(mismatchAudit.result.findings.some(({ code }) => code === 'project-identity-mismatch'));

  if (process.platform !== 'win32') {
    const linkTarget = path.join(root, 'symlink-target');
    const linkRoot = path.join(root, 'symlink-root');
    await fs.mkdir(linkTarget);
    await fs.symlink(linkTarget, linkRoot);
    await assert.rejects(
      () => recordExternalCapabilityBehaviorEvent(adoption.projectRef, adoption.id, event, { dataRoot: linkRoot, apply: true }),
      /symlink/,
    );
  }

  const stalePlan = await planExternalCapabilityMutation(repo, {
    operation: 'upsert',
    record: current.generic.value.adoptions[0],
    now: '2026-08-20T09:00:00.000Z',
  });
  const externallyChanged = structuredClone(current.generic.value);
  externallyChanged.updatedAt = '2026-08-20T08:59:00.000Z';
  await writeJson(generic, sealExternalCapabilityRegistry(externallyChanged));
  await assert.rejects(() => applyExternalCapabilityMutation(stalePlan), /changed after planning/);

  console.log('external capability adoption selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
