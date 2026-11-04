#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  IntelligenceKernelContractError,
  IntelligenceRepositoryError,
  assertDecisionPacket,
  classifyActivationLevel,
  inspectDevRulesRepository,
  intelligenceDigest,
  normalizeFeatureProposal,
  parseIntelligenceKernelArgs,
  tokenizeIntelligenceText,
} from './devrules-lib/intelligence-kernel/index.mjs';
import {
  FIXED_COMMIT,
  FIXED_TIME,
  createIntelligenceFixture,
  removeIntelligenceFixture,
} from './intelligence-kernel-test-support.mjs';

const roots = [];
const externalRoots = [];
try {
  // Real maintained manifests contain camelCase adapter events. The Kernel must
  // use the catalog's event authority rather than interpreting them as module IDs.
  const actualRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const actualRepository = await inspectDevRulesRepository(actualRoot);
  assert.ok(actualRepository.modules.some((entry) => entry.id === 'context-management'));
  const eventRoot = await createIntelligenceFixture();
  roots.push(eventRoot);
  const eventManifestPath = path.join(eventRoot, 'modules/project-memory/module.json');
  const eventManifest = JSON.parse(await fs.readFile(eventManifestPath, 'utf8'));
  eventManifest.projections.codex = { strategy: 'resource', channel: 'module-bundle', distribution: 'explicit', resources: [], capabilities: [], requiredEvents: ['onSessionStart'] };
  await fs.writeFile(eventManifestPath, JSON.stringify(eventManifest));
  await inspectDevRulesRepository(eventRoot);
  eventManifest.projections.codex.requiredEvents = ['unregistered-event'];
  await fs.writeFile(eventManifestPath, JSON.stringify(eventManifest));
  await assert.rejects(() => inspectDevRulesRepository(eventRoot), /requiredEvents contains an invalid item/);
  eventManifest.projections.codex.requiredEvents = [];
  eventManifest.projections['unregistered-host'] = eventManifest.projections.codex;
  await fs.writeFile(eventManifestPath, JSON.stringify(eventManifest));
  await assert.rejects(() => inspectDevRulesRepository(eventRoot), /names an unknown host/);

  const l2Proposal = normalizeFeatureProposal('Add a new workflow owner for shared routing.', { now: FIXED_TIME });
  const l3Proposal = normalizeFeatureProposal('Expand bounded autonomy and self-iteration control plane.', { now: FIXED_TIME });
  assert.equal(classifyActivationLevel(l2Proposal, { activationLevel: 'L0' }).level, 'L2');
  const rejectedL3 = classifyActivationLevel(l3Proposal, { activationLevel: 'L1' });
  assert.equal(rejectedL3.level, 'L3');
  assert.match(rejectedL3.reasons.at(-1), /downgrade.*rejected/i);
  assert.equal(classifyActivationLevel(normalizeFeatureProposal('Review a small feature.', { now: FIXED_TIME }), { activationLevel: 'L3' }).level, 'L3');

  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--repo']), /--repo requires a value/);
  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--request', '--json']), /--request requires a value/);
  assert.throws(() => parseIntelligenceKernelArgs(['assess', '--repo', '.', '--repo', '.']), /only once/);

  assert.ok(tokenizeIntelligenceText('智能中枢能力治理'.repeat(3000)).size <= 2048);

  const ownerSymlinkRoot = await createIntelligenceFixture();
  roots.push(ownerSymlinkRoot);
  const externalOwnerRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-intelligence-owner-'));
  externalRoots.push(externalOwnerRoot);
  await fs.writeFile(path.join(externalOwnerRoot, 'memory-owner.mjs'), "export const owner = 'outside';\n");
  const manifestPath = path.join(ownerSymlinkRoot, 'modules/project-memory/module.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  manifest.owner = 'scripts/external-owner/memory-owner.mjs';
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.symlink(externalOwnerRoot, path.join(ownerSymlinkRoot, 'scripts/external-owner'));
  await assert.rejects(
    () => inspectDevRulesRepository(ownerSymlinkRoot, { commitSha: FIXED_COMMIT }),
    (error) => error instanceof IntelligenceRepositoryError && error.code === 'owner-symlink-traversal',
  );

  const packet = {
    schemaVersion: 1,
    decisionId: 'decision-hardening',
    createdAt: FIXED_TIME,
    engineVersion: '0.2.1-read-only',
    policyVersion: '2',
    activationLevel: 'L1',
    autonomyMode: 'advisory',
    proposal: normalizeFeatureProposal({
      request: 'Review a bounded feature.',
      expectedOutcomes: ['A bounded review result is produced.'],
      rollback: 'Discard the review without mutation.',
      evidence: [{ id: 'ev-hardening', kind: 'runtime-observation', ref: 'fixture:hardening', claim: 'The review case exists.', freshness: 'fresh', observedAt: FIXED_TIME }],
    }, { now: FIXED_TIME }),
    systemSnapshot: {
      schemaVersion: 1,
      snapshotId: 'snapshot-hardening',
      createdAt: FIXED_TIME,
      repository: 'fixture',
      commitSha: FIXED_COMMIT,
      authorityDigest: intelligenceDigest({ authority: true }),
      moduleDigest: intelligenceDigest({ modules: [] }),
      ruleDigest: intelligenceDigest({ rules: [] }),
      workflowDigest: intelligenceDigest({ workflows: [] }),
      relevantCapabilities: [],
      activeOwners: [],
      dependencies: [],
      healthSignals: [],
      relatedDecisions: [],
      validatedExperience: [],
      evidence: [],
      staleSources: [],
      conflicts: [],
      unknowns: [],
    },
    problemAssessment: { realProblem: true, rootCause: 'Bounded case.', frequency: 'one-off', impact: 'low', evidenceSufficient: true, rationale: 'Observed.' },
    overlapAnalysis: { exactMatches: [], partialMatches: [], adjacentMatches: [], ownerConflicts: [], capabilityGap: true },
    options: [{ id: 'no-action', type: 'NO_ACTION', summary: 'No mutation.', advantages: [], disadvantages: [], complexity: 'none', reversibility: 'immediate', expectedOutcomes: ['No mutation occurs.'] }],
    hardGates: [{ id: 'owner-uniqueness', status: 'pass', reason: 'No owner conflict.', evidenceRefs: [] }],
    decision: { type: 'NO_ACTION', selectedOptionId: 'no-action', rationale: 'No change required.', confidence: 0.9, dissentingView: '', reopenConditions: [], humanOverrideRequired: false },
    routing: { owner: '', workflow: '', domainExperts: [], prerequisites: [] },
    validationContract: { expectedOutcomes: ['No mutation occurs.'], successIndicators: ['Repository unchanged.'], failureThresholds: ['Mutation occurs.'], observationWindow: 'Immediate.', observationOwner: 'project', rollbackPlan: 'No mutation.' },
    opportunityLift: { status: 'none', recommendation: '', additionalValue: '', addedScope: '', addedCost: '', risk: '' },
    learningHooks: { experienceEpisodeExpected: false, retrospectiveTriggers: [], promotionCandidate: false },
    unknowns: [],
  };
  packet.packetDigest = intelligenceDigest(packet);
  assert.equal(assertDecisionPacket(packet), packet);
  const tampered = structuredClone(packet);
  tampered.decision.rationale = 'Tampered.';
  assert.throws(
    () => assertDecisionPacket(tampered),
    (error) => error instanceof IntelligenceKernelContractError && error.code === 'decision-packet-digest-mismatch',
  );
  const { packetDigest, ...unsigned } = packet;
  assert.throws(
    () => assertDecisionPacket(unsigned),
    (error) => error instanceof IntelligenceKernelContractError && error.code === 'decision-packet-digest-missing',
  );

  process.stdout.write('intelligence-kernel foundation hardening selftest: PASS\n');
} finally {
  await Promise.all(roots.map((root) => removeIntelligenceFixture(root)));
  await Promise.all(externalRoots.map((root) => fs.rm(root, { recursive: true, force: true })));
}
