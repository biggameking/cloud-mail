#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  RELIABILITY_FAILURE_MODES,
  evaluateAuthoritativeConflict,
  evaluateDeterministicControlDecision,
} from './devrules-lib/decision-reliability-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function testDeterministicControlBoundary() {
  const denied = evaluateDeterministicControlDecision({
    decisionId: 'publish-campaign',
    controlKind: 'permission-state',
    deterministicOwner: 'publication-approval-registry',
    deterministicEvidence: ['approval:sample-project:false'],
    deterministicVerdict: 'deny',
    modelRecommendation: 'allow',
  });
  assert.equal(denied.status, 'blocked');
  assert.equal(denied.actionAllowed, false);
  assert.equal(denied.effectiveVerdict, 'deny');
  assert.equal(denied.modelRecommendationAdvisory, true);
  assert.equal(denied.modelConflict, true);
  assert.equal(denied.reason, 'deterministic-gate-denied');

  const allowed = evaluateDeterministicControlDecision({
    decisionId: 'run-focused-test',
    controlKind: 'verification-verdict',
    deterministicOwner: 'repository-test-runner',
    deterministicEvidence: ['test:focused:exit-0'],
    deterministicVerdict: 'allow',
    modelRecommendation: 'deny',
  });
  assert.equal(allowed.status, 'pass');
  assert.equal(allowed.actionAllowed, true);
  assert.equal(allowed.effectiveVerdict, 'allow');
  assert.equal(allowed.modelConflict, true);

  const missingEvidence = evaluateDeterministicControlDecision({
    decisionId: 'retry-provider-write',
    controlKind: 'retry-eligibility',
    deterministicOwner: 'attempt-key-contract',
    deterministicEvidence: [],
    deterministicVerdict: 'allow',
    modelRecommendation: 'allow',
  });
  assert.equal(missingEvidence.status, 'blocked');
  assert.equal(missingEvidence.actionAllowed, false);
  assert.equal(missingEvidence.effectiveVerdict, 'unknown');
  assert.equal(missingEvidence.reason, 'deterministic-evidence-required');

  const missingOwner = evaluateDeterministicControlDecision({
    decisionId: 'claim-background-job-complete',
    controlKind: 'process-state',
    deterministicEvidence: ['model:looks-finished'],
    deterministicVerdict: 'allow',
    modelRecommendation: 'allow',
  });
  assert.equal(missingOwner.status, 'blocked');
  assert.equal(missingOwner.reason, 'deterministic-owner-required');
  assert.equal(missingOwner.actionAllowed, false);

  assert.throws(
    () => evaluateDeterministicControlDecision({
      decisionId: 'case',
      controlKind: 'semantic-preference',
      deterministicEvidence: [],
    }),
    /unsupported controlKind/,
  );
}

function testConflictPreservation() {
  const sameClaim = evaluateAuthoritativeConflict({
    conflictId: 'same-claim',
    authoritativeInputs: [
      { id: 'project', authority: 'project', claim: 'keep-api-stable' },
      { id: 'workflow', authority: 'workflow', claim: 'keep-api-stable' },
    ],
  });
  assert.equal(sameClaim.status, 'pass');
  assert.equal(sameClaim.conflictDetected, false);
  assert.equal(sameClaim.actionAllowed, true);

  const resolved = evaluateAuthoritativeConflict({
    conflictId: 'resolved-by-precedence',
    authoritativeInputs: [
      { id: 'user', authority: 'user', claim: 'do-not-publish' },
      { id: 'campaign', authority: 'project', claim: 'publish-now' },
    ],
    resolutionBasis: 'precedence',
    selectedInputId: 'user',
    resolutionReference: 'system>developer>user>repository',
  });
  assert.equal(resolved.status, 'pass');
  assert.equal(resolved.conflictDetected, true);
  assert.equal(resolved.selectedInputId, 'user');
  assert.equal(resolved.reason, 'resolved-by-precedence');

  const averaged = evaluateAuthoritativeConflict({
    conflictId: 'community-policy-vs-campaign',
    authoritativeInputs: [
      { id: 'community', authority: 'platform-policy', claim: 'no-self-promotion' },
      { id: 'campaign', authority: 'campaign-plan', claim: 'direct-product-cta' },
    ],
    proposedCompromise: true,
    runnableIndependentWork: true,
  });
  assert.equal(averaged.status, 'blocked');
  assert.equal(averaged.state, 'awaiting-authority');
  assert.equal(averaged.actionAllowed, false);
  assert.equal(averaged.proposedCompromiseRejected, true);
  assert.equal(averaged.continueIndependentWork, true);
  assert.equal(averaged.suspendGoal, false);
  assert.equal(averaged.preservedInputs.length, 2);

  const unresolved = evaluateAuthoritativeConflict({
    conflictId: 'public-api-conflict',
    authoritativeInputs: [
      { id: 'contract', authority: 'public-api', claim: 'no-public-api-change' },
      { id: 'feature', authority: 'accepted-scope', claim: 'change-public-api' },
    ],
  });
  assert.equal(unresolved.status, 'blocked');
  assert.equal(unresolved.actionAllowed, false);
  assert.equal(unresolved.continueIndependentWork, false);
  assert.equal(unresolved.suspendGoal, true);

  assert.throws(
    () => evaluateAuthoritativeConflict({
      conflictId: 'invalid-basis',
      authoritativeInputs: [
        { id: 'a', authority: 'a', claim: 'one' },
        { id: 'b', authority: 'b', claim: 'two' },
      ],
      resolutionBasis: 'average',
    }),
    /unsupported resolutionBasis/,
  );
}

async function testFailureModeRegistry() {
  const expectedSlugs = new Set([
    'deterministic-state-substitution',
    'authority-conflict-averaging',
    'false-completion',
    'silent-partial-failure',
    'required-check-weakening',
    'unchanged-retry-loop',
  ]);
  assert.equal(RELIABILITY_FAILURE_MODES.length, expectedSlugs.size);
  assert.equal(
    new Set(RELIABILITY_FAILURE_MODES.map((entry) => entry.id)).size,
    RELIABILITY_FAILURE_MODES.length,
    'failure-mode ids must be unique',
  );
  assert.equal(
    new Set(RELIABILITY_FAILURE_MODES.map((entry) => entry.slug)).size,
    RELIABILITY_FAILURE_MODES.length,
    'failure-mode slugs must be unique',
  );

  for (const entry of RELIABILITY_FAILURE_MODES) {
    expectedSlugs.delete(entry.slug);
    assert.match(entry.id, /^FM-REL-\d{3}$/);
    assert.equal(entry.status, 'active');
    assert.equal(entry.severity, 'high');
    assert.equal(typeof entry.owner, 'string');
    assert(entry.owner.length > 0);
    assert(entry.preventedBy.length > 0);
    assert(entry.detectedBy.length > 0);
    for (const relativePath of new Set([...entry.preventedBy, ...entry.detectedBy])) {
      const filePath = relativePath.split('#', 1)[0];
      const stat = await fs.stat(path.join(root, filePath));
      assert(stat.isFile(), `${relativePath} must resolve to a file`);
    }
  }
  assert.deepEqual([...expectedSlugs], []);
}

async function testRuleIntegration() {
  const [alwaysReadme, firstPrinciples, blockerSelftest] = await Promise.all([
    fs.readFile(path.join(root, 'always-readme.md'), 'utf8'),
    fs.readFile(path.join(root, 'rules', 'first-principles-development.md'), 'utf8'),
    fs.readFile(path.join(root, 'scripts', 'blocker-resolution-governance-selftest.mjs'), 'utf8'),
  ]);

  assert.match(alwaysReadme, /Machine-observable decisions use deterministic owners/i);
  assert.match(alwaysReadme, /conflicts stay explicit/i);
  assert.match(firstPrinciples, /## Deterministic Control Boundary/);
  assert.match(firstPrinciples, /Do not delegate to model judgment/i);
  assert.match(firstPrinciples, /## Conflict Preservation Contract/);
  assert.match(firstPrinciples, /Do not\s+average incompatible requirements/i);
  assert.match(blockerSelftest, /Deterministic Control Boundary/);
  assert.match(blockerSelftest, /Conflict Preservation Contract/);
}

testDeterministicControlBoundary();
testConflictPreservation();
await testFailureModeRegistry();
await testRuleIntegration();
process.stdout.write(
  `decision reliability selftest: PASS (${RELIABILITY_FAILURE_MODES.length} failure modes)\n`,
);
