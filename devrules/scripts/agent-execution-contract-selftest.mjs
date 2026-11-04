#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  createAgentAction,
  createAgentCapability,
  createAgentCommand,
  createAgentResult,
} from './devrules-lib/agent-execution-contract.mjs';
import {
  generatePathVariants,
  seededShuffle,
} from './devrules-lib/generative-test-contract.mjs';

const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();

const capability = createAgentCapability({
  id: 'fixture.local-workflow',
  availability: 'available',
  effects: ['local-read', 'local-write'],
  description: 'Fixture local workflow capability',
});
const action = createAgentAction({
  id: 'fixture:close-gate',
  capabilityId: capability.id,
  kind: 'workflow',
  target: 'fixture-workflow.md',
  canAutoRun: true,
  authorityBoundary: 'task-scoped-local-write',
  reason: 'close the local fixture gate',
  command: {
    program: 'devrules',
    args: ['fixture', 'audit', '--repo', '.', '--apply', '--json'],
  },
  expectedReceipt: {
    path: 'docs/fixture-receipt.json',
    recordType: 'fixture-receipt',
  },
  rerunGate: {
    command: {
      program: 'devrules',
      args: ['fixture', 'audit', '--repo', '.', '--json'],
    },
    expectedStatus: 'pass',
  },
});
const result = createAgentResult({
  status: 'blocked',
  scope: { system: 'fixture', command: 'fixture audit' },
  authority: {
    maximumEffect: 'local-write',
    externalWritesAllowed: false,
    retainedApprovalGates: ['provider write'],
  },
  freshness: { status: 'current', fingerprint: 'fixture' },
  writeAttempted: false,
  externalWriteAttempted: false,
  capabilities: [capability],
  nextActions: [action],
  evidenceRefs: ['docs/fixture-receipt.json'],
});

assert.equal(result.recordType, 'devrules-agent-execution-result');
assert.equal(result.nextActions[0].canAutoRun, true);
assert.equal(result.nextActions[0].canAutoContinue, true);
assert.equal(result.nextActions[0].executionMode, 'machine-command');
assert.equal(result.nextActions[0].authorityBoundary.externalMutationAllowed, false);
assert.deepEqual(
  createAgentCommand({ program: 'devrules', args: ['fixture', '--json'] }),
  { program: 'devrules', args: ['fixture', '--json'] },
);
assert.throws(
  () => createAgentAction({
    ...action,
    id: 'fixture:external-write',
    authorityBoundary: 'provider-write',
    canAutoRun: true,
  }),
  /cannot auto-run across provider-write/,
);
const specialistHandoff = createAgentAction({
  ...action,
  id: 'fixture:specialist-handoff',
  executionMode: 'specialist-handoff',
  canAutoRun: false,
  command: undefined,
});
assert.equal(specialistHandoff.canAutoContinue, true);
assert.equal(specialistHandoff.canAutoRun, false);
assert.equal(Object.hasOwn(specialistHandoff, 'command'), false);
assert.throws(
  () => createAgentAction({
    ...specialistHandoff,
    id: 'fixture:fake-specialist-command',
    command: action.command,
  }),
  /specialist-handoff action must not expose a command/,
);
assert.throws(
  () => createAgentResult({
    ...result,
    externalWriteAttempted: true,
  }),
  /without execution authority/,
);
assert.throws(
  () => createAgentResult({
    ...result,
    capabilities: [],
  }),
  /undeclared capability/,
);
assert.throws(
  () => createAgentAction({
    ...action,
    id: 'fixture:path-escape',
    expectedReceipt: { path: '../outside.json' },
  }),
  /repository-relative path/,
);
for (const receiptPath of generatePathVariants('docs/fixture-receipt.json')) {
  const generated = createAgentAction({
    ...action,
    id: `fixture:path-${Buffer.from(receiptPath).toString('hex').slice(0, 24)}`,
    expectedReceipt: { path: receiptPath, recordType: 'fixture-receipt' },
  });
  assert(!generated.expectedReceipt.path.startsWith('/'), `safe generated path must remain relative (seed=${seed})`);
}
for (const receiptPath of seededShuffle([
  '../outside.json',
  'docs/../../outside.json',
  '/absolute/outside.json',
  'C:/outside.json',
  'docs/../outside.json',
], seed)) {
  assert.throws(
    () => createAgentAction({
      ...action,
      id: 'fixture:path-escape-generated',
      expectedReceipt: { path: receiptPath },
    }),
    /repository-relative path/,
    `unsafe generated path must fail closed (seed=${seed}): ${receiptPath}`,
  );
}

console.log(`agent execution contract selftest: PASS (seed=${seed})`);
