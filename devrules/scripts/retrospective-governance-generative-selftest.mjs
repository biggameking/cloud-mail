#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  assertRetrospectiveDecisionAuthority,
  assertRetrospectivePromotionAuthority,
  candidateGovernance,
} from './devrules-lib/retrospective-candidate-governance.mjs';
import {
  generateScalarBoundaryVariants,
  runGenerativeCases,
} from './devrules-lib/generative-test-contract.mjs';

const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();
const counts = generateScalarBoundaryVariants(2).filter((value) => Number.isSafeInteger(value) && value >= 0);
const cases = [];
for (const category of ['user-correction', 'durable-priority', 'scope-feedback']) {
  for (const projectCount of counts) {
    cases.push({
      id: `${category}-${projectCount}`,
      input: { category, owner: 'agent-rule-or-workflow', projectCount, familyCount: 1 },
      invariantId: 'user-authority',
    });
  }
}
for (const projectCount of [0, 1]) {
  for (const familyCount of [0, 1, 2]) {
    cases.push({
      id: `routine-${projectCount}-${familyCount}`,
      input: { category: 'failure', owner: 'root-cause-workflow-or-script', projectCount, familyCount },
      invariantId: 'agent-authority',
    });
  }
}
for (const projectCount of counts.filter((value) => value > 1)) {
  cases.push({
    id: `cross-project-${projectCount}`,
    input: { category: 'failure', owner: 'root-cause-workflow-or-script', projectCount, familyCount: 1 },
    invariantId: 'user-authority',
  });
  cases.push({
    id: `informational-${projectCount}`,
    input: { category: 'verification-evidence', owner: 'verification', projectCount, familyCount: 99 },
    invariantId: 'agent-authority',
  });
}
for (const familyCount of counts.filter((value) => value > 2)) {
  cases.push({
    id: `shared-repeat-${familyCount}`,
    input: { category: 'repeated-manual-work', owner: 'script-workflow-or-template', projectCount: 1, familyCount },
    invariantId: 'user-authority',
  });
}
cases.push({
  id: 'stale-stored-agent-authority-after-cross-project-growth',
  input: {
    category: 'failure',
    owner: 'root-cause-workflow-or-script',
    projectCount: 2,
    familyCount: 1,
    governance: {
      importance: 'routine',
      decisionAuthority: 'agent',
      reason: 'historical routine classification',
    },
  },
  invariantId: 'user-authority',
});
cases.push({
  id: 'stored-user-authority-never-downgrades',
  input: {
    category: 'failure',
    owner: 'local-evidence',
    projectCount: 1,
    familyCount: 1,
    governance: {
      importance: 'important',
      decisionAuthority: 'user',
      reason: 'previously user-governed',
    },
  },
  invariantId: 'user-authority',
});

const receipt = await runGenerativeCases({
  suiteId: 'retrospective-candidate-governance',
  seed,
  cases,
  evaluate: (input) => candidateGovernance(input),
  invariants: {
    'user-authority': (actual) => ({ pass: actual.decisionAuthority === 'user', actual }),
    'agent-authority': (actual) => ({ pass: actual.decisionAuthority === 'agent', actual }),
  },
});
assert.equal(receipt.status, 'pass', `governance property failed; seed=${seed}\n${JSON.stringify(receipt, null, 2)}`);
const staleCandidate = {
  candidateId: 'stale-governance',
  category: 'failure',
  owner: 'root-cause-workflow-or-script',
  projectCount: 2,
  familyCount: 1,
  governance: { importance: 'routine', decisionAuthority: 'agent' },
  decisionActor: 'agent',
};
assert.throws(
  () => assertRetrospectiveDecisionAuthority(staleCandidate, 'agent'),
  /requires a user decision/,
  'current cross-project evidence must override stale stored agent authority',
);
assert.throws(
  () => assertRetrospectivePromotionAuthority(staleCandidate),
  /requires a recorded user decision/,
  'promotion must reclassify stale governance before checking authority',
);
console.log(`retrospective governance generative selftest: PASS (${cases.length} cases, seed=${seed})`);
