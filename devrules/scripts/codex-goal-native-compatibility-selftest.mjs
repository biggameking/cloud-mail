#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostCapabilityProfile, resolveHostCapabilities } from '../hooks/host-capability-registry.mjs';
import { DOMAIN_CONTRACTS } from '../hooks/host-capability-definitions.mjs';
import { runModuleCli } from './devrules-lib/module-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OFFICIAL_SOURCE = 'https://learn.chatgpt.com/use-cases/follow-goals';
assert.ok(OFFICIAL_SOURCE.startsWith('https://learn.chatgpt.com/'));
const benchmarkDoc = await fs.readFile(path.join(root, 'docs', 'goal-long-horizon-benchmark.md'), 'utf8');
const progressDoc = await fs.readFile(path.join(root, 'docs', 'pi-goal-development-progress.md'), 'utf8');
const moduleManifest = JSON.parse(await fs.readFile(path.join(root, 'modules', 'goal-kernel', 'module.json'), 'utf8'));
assert.match(benchmarkDoc, /only Codex native\s+`goal\.persistence@1` at E2/i);
assert.doesNotMatch(benchmarkDoc, /`goal\.persistence@1` and `goal\.continuation@1` at E2/i);
assert.match(progressDoc, /Codex maps only native E2 persistence/i);
const profile = hostCapabilityProfile('codex');
for (const capabilityId of ['goal.persistence']) {
  const support = profile.support[capabilityId];
  assert.equal(support.mode, 'native');
  assert.equal(support.adapter.id, 'host-native/codex');
  assert.equal(support.conformance.status, 'pass');
  assert.equal(support.conformance.level, 'E2');
  assert.ok(support.conformance.evidence.includes('test:scripts/codex-goal-native-compatibility-selftest.mjs'));
}
for (const capabilityId of ['goal.continuation', 'goal.proof-gate', 'goal.external-wait', 'goal.managed-run']) {
  assert.equal(profile.support[capabilityId].mode, 'degraded', `${capabilityId} must not be claimed from the native Codex Goal surface`);
}
assert.ok(profile.support['goal.continuation'].limitations.includes('no-observable-acceptance-progress-circuit-breaker'));
assert.ok(profile.support['goal.continuation'].limitations.includes('no-observable-human-presence-suspension'));
assert.ok(profile.support['goal.continuation'].limitations.includes('incident-2026-09-01-long-running-no-progress-continuation'));
assert.ok(DOMAIN_CONTRACTS['goal.continuation'].includes('halt-third-causally-unchanged-turn'));
assert.ok(DOMAIN_CONTRACTS['goal.continuation'].includes('suspend-human-presence-blocker'));
assert.ok(DOMAIN_CONTRACTS['goal.continuation'].includes('reset-only-on-causal-or-evidence-change'));
const native = resolveHostCapabilities('codex', ['goal.persistence@1'], { minimumEvidenceLevel: 'E2' });
assert.equal(native.status, 'pass');
assert.deepEqual(native.capabilities.map(({ mode }) => mode), ['native']);
assert.equal(resolveHostCapabilities('codex', ['goal.continuation@1'], { minimumEvidenceLevel: 'E2' }).status, 'degraded');
assert.equal(resolveHostCapabilities('codex', ['goal.proof-gate@1'], { minimumEvidenceLevel: 'E2' }).status, 'degraded');

let stdout = '';
let stderr = '';
const resolved = await runModuleCli([
  'resolve', '--root', root, '--host', 'codex', '--module', 'goal-kernel', '--minimum-level', 'E2', '--json',
], {
  stdout: (value) => { stdout += value; },
  stderr: (value) => { stderr += value; },
});
assert.equal(resolved.exitCode, 0, stderr);
const payload = JSON.parse(stdout);
const goal = payload.selectedModules.find(({ id }) => id === 'goal-kernel');
assert.equal(goal.status, 'pass');
assert.equal(goal.resolution, 'native-map');
assert.deepEqual(goal.capabilities, ['goal.persistence@1']);
assert.ok(moduleManifest.projections.codex.limitations.includes('native-three-turn-circuit-breaker-unavailable'));
assert.ok(moduleManifest.conformance.fixtures.includes('test:scripts/goal-progress-circuit-breaker-selftest.mjs'));
assert.equal(payload.capabilitySlice.some(({ identity }) => identity === 'goal.proof-gate@1'), false);
assert.equal(payload.capabilitySlice.some(({ identity }) => identity === 'goal.continuation@1'), false);

console.log('Codex native Goal compatibility selftest: PASS (persistence only; continuation and strict gate unclaimed)');
