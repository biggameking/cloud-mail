#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  IntelligenceRepositoryError,
  assessDevRulesFeature,
  classifyActivationLevel,
  inspectDevRulesRepository,
  normalizeFeatureProposal,
  replayDecisionPacket,
  replayDevRulesDecision,
  snapshotDevRulesFeature,
} from './devrules-lib/intelligence-kernel/index.mjs';
import {
  FIXED_TIME,
  createIntelligenceFixture,
  removeIntelligenceFixture,
} from './intelligence-kernel-test-support.mjs';

function observedProposal(id, request, options = {}) {
  return {
    request,
    intent: options.intent || request,
    problem: options.problem || request,
    expectedOutcomes: options.expectedOutcomes || ['The requested behavior is implemented without creating a duplicate owner.'],
    rollback: options.rollback || 'Revert the bounded implementation and restore the previous owner behavior.',
    evidence: options.evidence || [{
      id: `ev-${id}`,
      kind: 'runtime-observation',
      ref: `fixture:${id}`,
      claim: options.claim || request,
      freshness: 'fresh',
      observedAt: FIXED_TIME,
    }],
    metadata: options.metadata || {},
  };
}

function git(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: '0',
      GIT_AUTHOR_NAME: 'DevRules Test',
      GIT_AUTHOR_EMAIL: 'devrules-test@example.invalid',
      GIT_COMMITTER_NAME: 'DevRules Test',
      GIT_COMMITTER_EMAIL: 'devrules-test@example.invalid',
      LC_ALL: 'C',
    },
  }).trim();
}

const roots = [];
try {
  const root = await createIntelligenceFixture({ git: true });
  roots.push(root);

  const normalizedUnverified = normalizeFeatureProposal('Add an unverified DevRules feature.', { now: FIXED_TIME });
  assert.equal(normalizedUnverified.evidence[0].freshness, 'unknown');
  assert.equal(normalizedUnverified.evidence[0].ref, 'request:current');
  assert.equal(Object.prototype.hasOwnProperty.call(normalizedUnverified, 'rollback'), false);

  const l0 = classifyActivationLevel(normalizeFeatureProposal({
    request: 'Tighten one local parser branch.', metadata: { localOnly: true },
  }, { now: FIXED_TIME }));
  const l1 = classifyActivationLevel(normalizeFeatureProposal('Add a small DevRules convenience feature.', { now: FIXED_TIME }));
  const l2 = classifyActivationLevel(normalizeFeatureProposal('Add a new workflow owner for shared routing.', { now: FIXED_TIME }));
  const l3 = classifyActivationLevel(normalizeFeatureProposal('Expand the intelligent hub bounded autonomy and self-iteration control plane.', { now: FIXED_TIME }));
  assert.equal(l0.level, 'L0');
  assert.equal(l1.level, 'L1');
  assert.equal(l2.level, 'L2');
  assert.equal(l3.level, 'L3');

  const unsubstantiated = await assessDevRulesFeature({
    root,
    request: 'Add a new workflow owner for unverified telemetry.',
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(unsubstantiated.decisionPacket.decision.type, 'DEFER_MISSING_EVIDENCE');
  assert.ok(unsubstantiated.decisionPacket.hardGates.some((gate) => gate.id === 'problem-evidence' && gate.status === 'unknown'));
  assert.ok(unsubstantiated.decisionPacket.hardGates.some((gate) => gate.id === 'rollback-boundedness' && gate.status === 'fail'));

  const exact = await assessDevRulesFeature({
    root,
    proposal: observedProposal('exact', 'Reuse routing.context-injection@1 for bounded prompt context.'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(exact.decisionPacket.decision.type, 'REUSE_EXISTING');
  assert.equal(exact.decisionPacket.routing.owner, 'scripts/routing-owner.mjs');
  assert.deepEqual(exact.decisionPacket.overlapAnalysis.exactMatches, ['routing.context-injection@1']);
  assert.equal(exact.decisionPacket.overlapAnalysis.exactMatches.includes('routing.prompt@1'), false);

  const partial = await assessDevRulesFeature({
    root,
    proposal: observedProposal('partial', 'Improve bounded prompt context discovery while preserving route ownership.'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(partial.decisionPacket.decision.type, 'EXTEND_EXISTING');
  assert.equal(partial.decisionPacket.routing.owner, 'scripts/routing-owner.mjs');

  const alias = await assessDevRulesFeature({
    root,
    proposal: observedProposal('alias', '完善上下文路由的主动发现能力，但保留现有所有权。'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(alias.decisionPacket.decision.type, 'EXTEND_EXISTING');
  assert.equal(alias.decisionPacket.routing.owner, 'scripts/routing-owner.mjs');
  assert.equal(alias.decisionPacket.systemSnapshot.relevantCapabilities[0].moduleId, 'routing-runtime');

  const experiment = await assessDevRulesFeature({
    root,
    proposal: observedProposal('experiment', 'Add quasar telemetry semantics for a previously unseen execution boundary.'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(experiment.decisionPacket.decision.type, 'RUN_EXPERIMENT');
  assert.equal(experiment.decisionPacket.overlapAnalysis.capabilityGap, true);

  const create = await assessDevRulesFeature({
    root,
    proposal: observedProposal('create', 'Add quasar telemetry semantics for a stable independent execution boundary.', {
      metadata: { stableCapabilityGap: true, newOwner: true },
      expectedOutcomes: ['Quasar telemetry has one explicit owner and observable contract.'],
    }),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(create.decisionPacket.decision.type, 'CREATE_NEW_CAPABILITY');
  assert.equal(create.decisionPacket.decision.humanOverrideRequired, true);

  const noGitRoot = await createIntelligenceFixture(); roots.push(noGitRoot);
  const missingCommit = await assessDevRulesFeature({
    root: noGitRoot,
    proposal: observedProposal('missing-commit', 'Add a new workflow owner for quasar telemetry.'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(missingCommit.decisionPacket.decision.type, 'DEFER_MISSING_EVIDENCE');
  assert.equal(missingCommit.decisionPacket.routing.owner, 'scripts/devrules-lib/intelligence-kernel');
  assert.ok(missingCommit.decisionPacket.decision.reopenConditions.some((item) => item.includes('authority-provenance')));

  const duplicateRoot = await createIntelligenceFixture({ duplicateCapability: true, git: true });
  roots.push(duplicateRoot);
  const duplicate = await assessDevRulesFeature({
    root: duplicateRoot,
    proposal: observedProposal('duplicate', 'Reuse routing.context-injection@1.'),
    activationLevel: 'L2',
    now: FIXED_TIME,
  });
  assert.equal(duplicate.decisionPacket.decision.type, 'DEFER_MISSING_EVIDENCE');
  assert.ok(duplicate.decisionPacket.hardGates.some((gate) => gate.id === 'owner-uniqueness' && gate.status === 'fail'));

  const replay = replayDecisionPacket(exact.decisionPacket);
  assert.equal(replay.identical, true);
  assert.equal(replay.sourceIntegrity, 'verified');
  assert.equal(replay.decisionPacket.packetDigest, exact.decisionPacket.packetDigest);
  const directReplay = replayDevRulesDecision({
    proposal: exact.decisionPacket.proposal,
    snapshot: exact.decisionPacket.systemSnapshot,
    activationLevel: exact.decisionPacket.activationLevel,
    now: exact.decisionPacket.createdAt,
    engineVersion: exact.decisionPacket.engineVersion,
    policyVersion: exact.decisionPacket.policyVersion,
  });
  assert.deepEqual(directReplay.decisionPacket, exact.decisionPacket);

  const tamperedPacket = structuredClone(exact.decisionPacket);
  tamperedPacket.routing.owner = 'scripts/tampered-owner.mjs';
  assert.throws(
    () => replayDecisionPacket(tamperedPacket),
    (error) => error?.code === 'decision-packet-digest-mismatch',
  );
  const unsignedPacket = structuredClone(exact.decisionPacket);
  delete unsignedPacket.packetDigest;
  assert.throws(
    () => replayDecisionPacket(unsignedPacket),
    (error) => error?.code === 'decision-packet-digest-missing',
  );

  const before = await snapshotDevRulesFeature({
    root,
    request: 'Inspect bounded prompt context.',
    activationLevel: 'L1',
    now: FIXED_TIME,
  });
  const manifestPath = path.join(root, 'modules/routing-runtime/module.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  manifest.summary += ' Updated authority wording.';
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const after = await snapshotDevRulesFeature({
    root,
    request: 'Inspect bounded prompt context.',
    activationLevel: 'L1',
    now: FIXED_TIME,
  });
  assert.notEqual(after.snapshot.authorityDigest, before.snapshot.authorityDigest);
  assert.notEqual(after.snapshot.snapshotId, before.snapshot.snapshotId);

  const gitRoot = await createIntelligenceFixture();
  roots.push(gitRoot);
  git(gitRoot, ['init', '--quiet']);
  git(gitRoot, ['add', '.']);
  git(gitRoot, ['commit', '--quiet', '-m', 'fixture authority']);
  const gitCommit = git(gitRoot, ['rev-parse', '--verify', 'HEAD^{commit}']).toLowerCase();
  const looseRepository = await inspectDevRulesRepository(gitRoot);
  assert.equal(looseRepository.commitSha, gitCommit);
  git(gitRoot, ['pack-refs', '--all']);
  const packedRepository = await inspectDevRulesRepository(gitRoot);
  assert.equal(packedRepository.commitSha, gitCommit);
  const linkedRoot = `${gitRoot}-linked`;
  git(gitRoot, ['worktree', 'add', '--quiet', '--detach', linkedRoot, 'HEAD']);
  roots.push(linkedRoot);
  const linkedRepository = await inspectDevRulesRepository(linkedRoot);
  assert.equal(linkedRepository.commitSha, gitCommit);

  const invalidRoot = await createIntelligenceFixture();
  roots.push(invalidRoot);
  const invalidManifestPath = path.join(invalidRoot, 'modules/project-memory/module.json');
  const invalidManifest = JSON.parse(await fs.readFile(invalidManifestPath, 'utf8'));
  invalidManifest.provides.capabilities = ['unknown.fabricated@1'];
  invalidManifest.activation.capabilities = ['unknown.fabricated@1'];
  await fs.writeFile(invalidManifestPath, `${JSON.stringify(invalidManifest, null, 2)}\n`);
  await assert.rejects(
    () => inspectDevRulesRepository(invalidRoot),
    (error) => error instanceof IntelligenceRepositoryError && error.code === 'module-contract',
  );

  const symlinkRoot = await createIntelligenceFixture();
  roots.push(symlinkRoot);
  await fs.rm(path.join(symlinkRoot, 'modules/project-memory/module.json'));
  await fs.symlink(
    path.join(symlinkRoot, 'modules/routing-runtime/module.json'),
    path.join(symlinkRoot, 'modules/project-memory/module.json'),
  );
  await assert.rejects(
    () => inspectDevRulesRepository(symlinkRoot),
    (error) => error instanceof IntelligenceRepositoryError && error.code === 'symlink-traversal',
  );

  process.stdout.write('intelligence-kernel assessment selftest: PASS\n');
} finally {
  for (const root of roots.reverse()) await removeIntelligenceFixture(root);
}
