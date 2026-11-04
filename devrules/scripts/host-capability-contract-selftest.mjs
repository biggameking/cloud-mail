#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  LEGACY_WORKFLOW_CAPABILITY_MAP,
  hostCapabilityProfile,
  hostCapabilityRegistry,
  legacyWorkflowHostProfile,
  resolveHostCapabilities,
  validateHostCapabilityRegistry,
} from '../hooks/host-capability-registry.mjs';
import {
  validateWorkflowHostProfiles,
  workflowHostProfile,
  workflowHostProfiles,
} from '../hooks/workflow-host-adapters.mjs';
import { buildWorkflowActivationPlan, validateActivationContract } from '../hooks/workflow-activation-core.mjs';
import { runCapabilityCli } from './devrules-lib/capability-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = hostCapabilityRegistry();

assert.deepEqual(validateHostCapabilityRegistry(registry), []);
assert.equal(registry.schemaVersion, 1);
assert.match(registry.digest, /^sha256:[0-9a-f]{64}$/);
for (const id of [
  'web.search', 'web.fetch', 'web.check', 'web.retrieve',
  'conversation.snapshot', 'conversation.isolated-thread', 'conversation.selective-transfer',
  'review.plan-mode', 'review.action-gate', 'review.annotations', 'review.async-recovery', 'review.handoff',
  'goal.persistence', 'goal.proof-gate', 'goal.continuation', 'goal.external-wait', 'goal.managed-run',
  'orchestration.fanout', 'orchestration.pipeline', 'orchestration.structured-result',
  'orchestration.budget', 'orchestration.journal', 'orchestration.isolation', 'orchestration.background',
]) {
  assert.equal(registry.capabilities[id].identity, `${id}@1`, id);
  assert.ok(registry.capabilities[id].operations.length, id);
  assert.ok(registry.capabilities[id].fallback.instruction, id);
}

// Unknown identities and known-but-unavailable support fail closed with a
// concrete fallback; the result contains only the requested slice.
let resolution = resolveHostCapabilities('pi', ['goal.persistence', 'web.search', 'unknown.capability']);
assert.equal(resolution.status, 'blocked');
assert.equal(resolution.requestedCount, 3);
assert.equal(resolution.capabilities.length, 2);
assert.deepEqual(resolution.unknown, [{ id: 'unknown.capability', version: 1, reason: 'unknown-capability-or-version' }]);
assert.equal(resolution.capabilities[0].mode, 'devrules-adapter');
assert.equal(resolution.capabilities[0].conformance.level, 'E3');
assert.equal(resolution.capabilities[1].mode, 'devrules-adapter');
assert.equal(resolution.capabilities[1].conformance.level, 'E3');
assert.doesNotMatch(JSON.stringify(resolution), /conversation\.isolated-thread/);

assert.equal(resolveHostCapabilities('pi', ['goal.persistence@2']).status, 'blocked');
const sideInquiry = resolveHostCapabilities('pi', [
  'conversation.snapshot', 'conversation.isolated-thread', 'conversation.selective-transfer',
], { minimumEvidenceLevel: 'E3' });
assert.equal(sideInquiry.status, 'pass');
assert.deepEqual(sideInquiry.capabilities.map(({ mode }) => mode), [
  'devrules-adapter', 'devrules-adapter', 'devrules-adapter',
]);
assert.ok(sideInquiry.capabilities.every(({ adapter }) => adapter.id === 'devrules/side-inquiry'));
const reviewExchange = resolveHostCapabilities('pi', [
  'review.plan-mode', 'review.action-gate', 'review.annotations', 'review.async-recovery', 'review.handoff',
], { minimumEvidenceLevel: 'E3' });
assert.equal(reviewExchange.status, 'pass');
assert.ok(reviewExchange.capabilities.every(({ mode, adapter }) => (
  mode === 'devrules-adapter' && adapter.id === 'devrules/review-exchange'
)));
const webAcquisition = resolveHostCapabilities('pi', [
  'web.search', 'web.fetch', 'web.check', 'web.retrieve',
], { minimumEvidenceLevel: 'E3' });
assert.equal(webAcquisition.status, 'pass');
assert.ok(webAcquisition.capabilities.every(({ mode, adapter }) => (
  mode === 'devrules-adapter' && adapter.id === 'devrules/web-acquisition'
)));
assert.equal(resolveHostCapabilities('codex', ['web.search']).status, 'degraded');
assert.equal(resolveHostCapabilities('codex', ['web.search']).capabilities[0].mode, 'degraded');
const claudeWorkflow = resolveHostCapabilities('claude-code', ['orchestration.pipeline']);
assert.equal(claudeWorkflow.status, 'degraded');
assert(claudeWorkflow.capabilities[0].limitations.includes('native-subset-does-not-meet-complete-capability-contract'));
const claudeFanout = resolveHostCapabilities('claude-code', ['orchestration.fanout'], { minimumEvidenceLevel: 'E2' });
assert.equal(claudeFanout.status, 'pass');
assert.equal(claudeFanout.capabilities[0].mode, 'native');
const codexIsolation = resolveHostCapabilities('codex', ['orchestration.isolation'], { minimumEvidenceLevel: 'E2' });
assert.equal(codexIsolation.status, 'pass');
assert.equal(codexIsolation.capabilities[0].mode, 'native');
const piOrchestration = resolveHostCapabilities('pi', [
  'orchestration.fanout', 'orchestration.pipeline', 'orchestration.structured-result',
  'orchestration.budget', 'orchestration.journal', 'orchestration.isolation', 'orchestration.background',
], { minimumEvidenceLevel: 'E3' });
assert.equal(piOrchestration.status, 'pass');
assert.ok(piOrchestration.capabilities.every(({ mode, adapter }) => (
  mode === 'devrules-adapter' && adapter.id === 'devrules/governed-orchestration'
)));
const highEvidence = resolveHostCapabilities('codex', ['routing.prompt'], { minimumEvidenceLevel: 'E3' });
assert.equal(highEvidence.status, 'degraded');
assert(highEvidence.capabilities[0].limitations.includes('conformance-below-E3'));
assert.notEqual(
  resolveHostCapabilities('pi', ['goal.persistence']).sliceDigest,
  resolveHostCapabilities('pi', ['goal.proof-gate']).sliceDigest,
);

// Current host observations may narrow a registry claim, never upgrade it.
const sessionObservation = { sessionRef: 'session-current', host: 'codex', source: 'host:current-tools-and-events',
  events: [], availableCapabilities: ['routing.prompt'] };
const constrained = resolveHostCapabilities('codex', ['routing.prompt'], { sessionRef: 'session-current', sessionObservation });
assert.equal(constrained.status, 'degraded');
assert.equal(constrained.evidenceScope, 'session-constrained-registry');
assert(constrained.capabilities[0].limitations.some((value) => value.startsWith('session-event-unavailable')));
assert.equal(resolveHostCapabilities('codex', ['routing.prompt']).evidenceScope, 'registry-only');
const presentObservation = { ...sessionObservation, events: ['onPrompt'] };
assert.equal(resolveHostCapabilities('codex', ['routing.prompt'], { sessionRef: 'session-current',
  sessionObservation: presentObservation }).status, 'pass');
const observedCli = await runCapabilityCli(['resolve', '--host', 'codex', '--capability', 'routing.prompt', '--json'], {},
  { sessionRef: 'session-current', sessionObservation });
assert.equal(observedCli.result.status, 'degraded');
assert.equal(observedCli.result.evidenceScope, 'session-constrained-registry');
assert.throws(() => resolveHostCapabilities('codex', ['routing.prompt'], { sessionRef: 'other', sessionObservation }), /exact session/);
assert.throws(() => resolveHostCapabilities('pi', ['routing.prompt'], { sessionRef: 'session-current', sessionObservation }), /exact session/);
assert.equal(resolveHostCapabilities('codex', ['web.search'], { sessionRef: 'session-current',
  sessionObservation: { ...sessionObservation, availableCapabilities: ['web.search'] } }).status, 'degraded');

// Workflow activation consumes only capability identities selected by the
// current routes. Unsupported required support blocks before task execution.
function capabilityRoute(id, minimumEvidenceLevel = 'E1') {
  return {
    id: `capability-${id.replaceAll('.', '-')}`,
    domain: 'core-engineering',
    target: 'workflows/code-change.md',
    requiredReads: [],
    conditionalRoutes: [],
    skipPolicy: { allowedReasons: [] },
    activationContract: {
      schemaVersion: 1,
      requiredCapabilities: [{ id, version: 1, minimumEvidenceLevel, requiredAt: 'activation' }],
    },
  };
}
assert.deepEqual(validateActivationContract(capabilityRoute('goal.persistence').activationContract), []);
assert.match(validateActivationContract({
  schemaVersion: 1,
  requiredCapabilities: [{ id: 'goal.persistence', version: 0 }],
})[0], /version must be a positive integer/);
let activation = buildWorkflowActivationPlan([capabilityRoute('goal.persistence', 'E3')], {
  hostProfile: workflowHostProfile('pi'),
});
assert.equal(activation.status, 'active');
assert.equal(activation.host.capabilitySlice.status, 'pass');
assert.equal(activation.host.capabilitySlice.capabilities.length, 1);
assert.equal(activation.host.capabilitySlice.capabilities[0].capability.identity, 'goal.persistence@1');
assert.doesNotMatch(JSON.stringify(activation.host.capabilitySlice), /web\.search/);
activation = buildWorkflowActivationPlan([capabilityRoute('web.search')], {
  hostProfile: workflowHostProfile('pi'),
});
assert.equal(activation.status, 'active');
assert.deepEqual(activation.host.missingCanonicalCapabilities, []);
activation = buildWorkflowActivationPlan([capabilityRoute('web.search')], {
  hostProfile: workflowHostProfile('codex'),
});
assert.equal(activation.status, 'degraded');
assert.deepEqual(activation.host.degradedCanonicalCapabilities, ['web.search@1']);

// Every supported claim has a replayable repository evidence target. Degraded
// native candidates deliberately have no pass receipt and cannot be projected
// as support.
for (const profile of Object.values(registry.hosts)) {
  for (const [capabilityId, support] of Object.entries(profile.support)) {
    if (!['native', 'devrules-adapter'].includes(support.mode)) continue;
    assert.equal(support.conformance.status, 'pass', `${profile.id}/${capabilityId}`);
    assert.ok(support.conformance.evidence.length, `${profile.id}/${capabilityId}`);
    for (const reference of support.conformance.evidence) {
      assert.match(reference, /^test:/);
      const relative = reference.slice('test:'.length).split('#')[0];
      await fs.access(path.join(root, relative));
    }
  }
}

// Legacy routing/event consumers are a projection of canonical support and
// retain their exact vocabulary and host matrix.
const config = JSON.parse(await fs.readFile(path.join(root, 'config.json'), 'utf8'));
assert.deepEqual(validateWorkflowHostProfiles(config.agentSurfaces.supported), []);
assert.deepEqual(
  workflowHostProfiles().filter(({ id }) => id !== 'generic').map(({ id }) => id).sort(),
  [...config.agentSurfaces.supported].sort(),
);
for (const profile of workflowHostProfiles()) {
  assert.deepEqual(profile, { ...legacyWorkflowHostProfile(profile.id), evidenceScope: 'registry-only' });
  const canonical = hostCapabilityProfile(profile.id);
  const projected = canonical.legacyCapabilityOrder.flatMap((legacyId) => (
    ['native', 'devrules-adapter'].includes(canonical.support[LEGACY_WORKFLOW_CAPABILITY_MAP[legacyId]]?.mode) ? [legacyId] : []
  ));
  assert.deepEqual(profile.capabilities, projected);
}
assert.deepEqual(workflowHostProfile('pi').capabilities, [
  'prompt-routing', 'context-injection', 'path-routing', 'command-routing',
  'turn-routing', 'sticky-context', 'skill-dispatch', 'receipt-verification',
]);
assert.equal(workflowHostProfile('grok').adapterStatus, 'entry-only');
assert.deepEqual(workflowHostProfile('grok').events, ['injectContext']);
assert.deepEqual(workflowHostProfile('grok').capabilities, ['context-injection']);
assert.ok(workflowHostProfile('grok').limitations.includes('no-runtime-event-bridge'));

// Tampering, unsupported declarations, and contradictory support are rejected.
const tampered = structuredClone(registry);
tampered.capabilities['web.search'].operations.push('fabricated-operation');
assert(validateHostCapabilityRegistry(tampered).includes('registry digest is stale or invalid'));
const noEvidence = structuredClone(registry);
noEvidence.hosts.generic.support['web.search'] = {
  mode: 'native',
  adapter: { id: 'host-native/generic', version: 1 },
  requiredEvents: [],
  limitations: [],
  conformance: { status: 'pass', level: 'E2', evidence: [], registryRevision: 1 },
};
assert(validateHostCapabilityRegistry(noEvidence)
  .some((issue) => issue.includes('generic/web.search supported mode lacks conformance evidence')));
const contradiction = structuredClone(registry);
contradiction.hosts.pi.support['completion.gate'] = contradiction.hosts.codex.support['completion.gate'];
assert(validateHostCapabilityRegistry(contradiction).includes('pi contradicts its completion.gate support'));

// The direct CLI exposes bounded resolution, explicit cold-path profile, and audit.
let stdout = '';
let cli = await runCapabilityCli([
  'resolve', '--host', 'pi', '--capability', 'goal.persistence', '--json',
], { stdout: (value) => { stdout += value; }, stderr: (value) => { throw new Error(value); } });
assert.equal(cli.exitCode, 0);
assert.equal(JSON.parse(stdout).capabilities.length, 1);
stdout = '';
cli = await runCapabilityCli([
  'resolve', '--host', 'pi', '--capability', 'unknown.capability', '--json',
], { stdout: (value) => { stdout += value; }, stderr: (value) => { throw new Error(value); } });
assert.equal(cli.exitCode, 1);
assert.equal(JSON.parse(stdout).status, 'blocked');
stdout = '';
cli = await runCapabilityCli(['audit', '--json'], {
  stdout: (value) => { stdout += value; },
  stderr: (value) => { throw new Error(value); },
});
assert.equal(cli.exitCode, 0);
assert.equal(JSON.parse(stdout).status, 'pass');

const { cliCommandMetadata, validateCliCommandRegistry } = await import('./devrules-lib/cli-command-registry.mjs');
assert.deepEqual(validateCliCommandRegistry(), []);
assert.equal(cliCommandMetadata('capability').exportName, 'runCapabilityCli');
assert.doesNotMatch(JSON.stringify(registry), /model(?:Id|Name)|gpt-|claude-[0-9]|sonnet-[0-9]/i);

// Keep the native Hermes adapter in the existing full-suite discovery path.
await import('../integrations/hermes-host/selftest.mjs');
assert.equal(process.exitCode || 0, 0, 'Hermes adapter regression failed');

// Keep the native WorkBuddy adapter in the existing full-suite discovery path.
await import('../integrations/workbuddy-host/selftest.mjs');
assert.equal(process.exitCode || 0, 0, 'WorkBuddy adapter regression failed');

console.log('host capability contract selftest: PASS');
