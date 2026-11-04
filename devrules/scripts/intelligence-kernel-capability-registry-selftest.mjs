#!/usr/bin/env node
import assert from 'node:assert/strict';
import { DOMAIN_CONTRACTS, DOMAIN_FALLBACKS } from '../hooks/host-capability-definitions.mjs';

const expected = {
  'intelligence.contract': [
    'validate-feature-proposal',
    'validate-system-snapshot',
    'validate-decision-packet',
    'validate-experience-episode',
    'validate-growth-coordination-records',
    'validate-outcome-learning-records',
  ],
  'intelligence.feature-assessment': [
    'normalize-feature-request',
    'classify-activation-level',
    'detect-owner-overlap',
    'evaluate-deterministic-gates',
    'select-minimum-sufficient-option',
    'emit-replayable-decision',
  ],
  'intelligence.system-snapshot': [
    'discover-module-authority',
    'bind-repository-identity',
    'rank-relevant-capabilities',
    'expose-conflicts-and-unknowns',
    'emit-content-addressed-snapshot',
  ],
  'intelligence.activation-gate': [
    'enforce-feature-entry-review',
    'verify-decision-packet-integrity',
    'prevent-activation-downgrade',
    'require-specialist-evidence',
    'emit-activation-receipt',
    'degrade-safe-local-work-only',
  ],
  'intelligence.self-growth': [
    'record-candidate-only-signal',
    'bind-cycle-to-decision-and-activation',
    'preserve-single-growth-writer',
    'import-legacy-evolution-read-only',
    'emit-migration-receipt',
    'audit-growth-state',
  ],
  'intelligence.outcome-learning': [
    'adapt-real-outcome-event',
    'separate-expected-and-actual-outcomes',
    'reject-merge-as-success-proof',
    'create-outcome-verified-experience',
    'compile-conflict-aware-learning-candidate',
    'load-bounded-validated-history',
    'preserve-candidate-only-promotion',
  ],
};
for (const [id, operations] of Object.entries(expected)) {
  assert.deepEqual(DOMAIN_CONTRACTS[id], operations, id);
}
assert.equal(DOMAIN_CONTRACTS['intelligence.bounded-autonomy'], undefined);
assert.equal(DOMAIN_FALLBACKS.intelligence.owner, 'devrules-intelligence-kernel');
assert.match(DOMAIN_FALLBACKS.intelligence.instruction, /candidate-only/);
process.stdout.write('intelligence-kernel capability registry selftest: PASS\n');
