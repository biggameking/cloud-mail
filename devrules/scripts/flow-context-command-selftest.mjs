#!/usr/bin/env node
import assert from 'node:assert/strict';

import { runContextBoundaryCli } from './devrules-lib/context-boundary-command.mjs';
import { runFlowCli } from './devrules-lib/flow-command.mjs';
import { runSessionCli } from './devrules-lib/session-command.mjs';

function routingResult() {
  return {
    result: {
      routes: [{
        id: 'code-health-change',
        domain: 'core-engineering',
        target: 'workflows/code-change.md',
        dependency: false,
      }],
      receipt: { assessment: { status: 'direct', reason: 'fixture route' } },
      interpretation: { status: 'unchanged', changed: false, ambiguities: [] },
      inputProvenance: { interpretedPromptDigest: 'sha256:prompt-fixture' },
    },
  };
}

function workflowResult() {
  return {
    exitCode: 0,
    result: {
      schemaVersion: 1,
      planId: 'sha256:plan-fixture',
      status: 'active',
      enforcement: 'instrumented',
      stage: 'activation',
      routing: {
        assessment: { status: 'direct' },
        receiptDigest: 'sha256:receipt',
        selectedRoutes: ['code-health-change'],
      },
      host: {
        id: 'codex',
        missingCapabilities: [],
        missingCanonicalCapabilities: [],
        capabilitySlice: { capabilities: [] },
      },
      activations: [{
        routeId: 'code-health-change',
        domain: 'core-engineering',
        target: 'workflows/code-change.md',
        dependency: false,
        activation: {},
      }],
      obligations: [{
        obligationId: 'code-health-change:read-1',
        routeId: 'code-health-change',
        kind: 'read',
        target: 'workflows/code-change.md',
        requiredAt: 'activation',
        state: 'pending',
        proofKinds: ['read-receipt'],
      }],
    },
  };
}

function lifecycleResult() {
  return {
    schemaVersion: 1,
    command: 'lifecycle overview',
    status: 'report',
    initiativeId: 'initiative-fixture',
    currentBrief: {
      state: 'active',
      phase: {
        status: 'known',
        value: 'P1',
        source: 'project-truth:active-snapshot',
        candidates: [],
      },
      outcome: { status: 'known', value: 'Fixture outcome', source: 'project-truth:active-snapshot' },
      responsible: { status: 'known', taskId: 'main-task' },
      work: { active: 1 },
      waiting: [],
      evidence: [{ kind: 'git', branch: 'main', head: 'a'.repeat(40), dirty: false }],
      nextActions: [{ kind: 'continue-active-work', owner: 'current-agent', target: 'fixture-work' }],
      completionBoundary: { status: 'unavailable' },
    },
    flowSignals: [],
    dataQuality: { sources: [], conflicts: [] },
  };
}

function sessionResult(state = 'running') {
  return {
    status: 'active',
    sessionCount: 1,
    sessionId: 'workflow-session-fixture',
    context: `<devrules-workflow-session> routes=code-health-change missing=code-health-change:proof authorizations=- attempt=implementation:${state} gate=not-run:- </devrules-workflow-session>`,
  };
}

function capabilityResult(host, requested) {
  return {
    status: 'pass',
    host: { id: host },
    sliceDigest: 'sha256:capability-fixture',
    capabilities: requested.map((id) => ({
      capability: { identity: id },
      mode: 'native',
      adapter: { id: `host-native/${host}` },
      limitations: [],
      fallback: { instruction: 'fixture fallback' },
    })),
    unknown: [],
  };
}

const dependencies = {
  routeQuery: routingResult,
  workflowCli: async () => workflowResult(),
  lifecycleOverview: async () => lifecycleResult(),
  activeSession: async () => sessionResult(),
  resolveCapabilities: capabilityResult,
};

let output = '';
let response = await runFlowCli([
  'explain',
  '--repo', '.',
  '--host', 'codex',
  '--prompt', 'change code',
  '--json',
], { stdout: (value) => { output += value; } }, dependencies);
assert.equal(response.exitCode, 0);
assert.equal(response.result.command, 'flow');
assert.equal(response.result.mode, 'explain');
assert.equal(response.result.current.primaryOwner.id, 'code-health-change');
assert.equal(JSON.parse(output).request.digest, 'sha256:prompt-fixture');
assert(!output.includes('change code'));

output = '';
response = await runFlowCli([
  'map',
  '--repo', '.',
  '--scope', 'current',
  '--host', 'codex',
  '--json',
], { stdout: (value) => { output += value; } }, dependencies);
assert.equal(response.exitCode, 0);
assert.equal(response.result.mode, 'map');
assert(response.result.limitations.includes('routing-not-evaluated-with-task-evidence'));

output = '';
response = await runContextBoundaryCli([
  '--repo', '.',
  '--host', 'codex',
  '--fact', 'contextPressure=true',
  '--fact', 'compact=available',
  '--json',
], { stdout: (value) => { output += value; } }, {
  activeSession: async () => sessionResult(),
  resolveCapabilities: capabilityResult,
});
assert.equal(response.exitCode, 0);
assert.equal(response.result.outcome, 'compact-current');
assert.equal(JSON.parse(output).command, 'session boundary');

output = '';
response = await runSessionCli([
  'boundary',
  '--repo', '.',
  '--host', 'codex',
  '--fact', 'phaseAccepted=true',
  '--fact', 'nextPhaseAuthorized=false',
  '--json',
], { stdout: (value) => { output += value; } }, {
  activeSession: async () => sessionResult(),
  resolveCapabilities: capabilityResult,
});
assert.equal(response.result.outcome, 'stop-after-current-phase');

console.log('flow command selftest: PASS');
