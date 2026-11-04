#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hostCapabilityRegistry } from '../hooks/host-capability-registry.mjs';
import {
  STUDIED_PI_CAPABILITY_IDS,
  STUDIED_PI_PACKAGE_SOURCES,
} from './devrules-lib/pi-studied-capabilities.mjs';
import {
  auditCapabilityModules,
  buildHostProjection,
  compileModuleCatalog,
  managedSkillManifestFromCatalog,
} from './devrules-lib/modules/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseline = JSON.parse(await fs.readFile(path.join(root, 'scripts', 'pi-extension-legacy-projection-v1.json'), 'utf8'));
assert.equal(baseline.files.length, 71);

const catalog = await compileModuleCatalog(root);
const plan = buildHostProjection(catalog, { host: 'pi', channel: 'pi-extension' });
assert.equal(plan.status, 'pass', plan.issues.join('; '));
const projected = new Map(plan.files.map((file) => [file.target, file]));
for (const [target, source] of baseline.files) {
  const file = projected.get(target);
  assert.ok(file, `legacy projection target must remain present: ${target}`);
  if (target === 'index.ts') {
    assert.equal(file.generated, true, 'the former static index must become a generated composition');
    assert.equal(file.content, await fs.readFile(path.join(root, ...source.split('/')), 'utf8'));
  } else {
    assert.equal(file.source, source, `legacy resource ownership must remain exact for ${target}`);
    assert.equal(file.content, await fs.readFile(path.join(root, ...source.split('/')), 'utf8'));
  }
}
const addedTargets = plan.files.map(({ target }) => target).filter((target) => !baseline.files.some(([legacy]) => legacy === target));
assert.equal(plan.files.length, baseline.files.length + addedTargets.length, 'the Pi projection must contain only the legacy closure plus explicitly reviewed module additions');
assert.deepEqual(addedTargets.sort(), [
  'adaptive-assurance-core.mjs',
  'adaptive-assurance-obligations.mjs',
  'adaptive-assurance-plan.mjs',
  'claude-code-safeguard-adapter.mjs',
  'computer-use/browser-page-scripts.mjs',
  'computer-use/browser.mjs',
  'computer-use/cdp-client.mjs',
  'computer-use/command.mjs',
  'computer-use/contract.mjs',
  'computer-use/desktop-helper-source.mjs',
  'computer-use/desktop.mjs',
  'computer-use/fast-goal.mjs',
  'computer-use/index.mjs',
  'computer-use/jev-client.mjs',
  'context-management/automation.mjs',
  'context-management/buffering.mjs',
  'context-management/cache-policy.mjs',
  'context-management/capacity.mjs',
  'context-management/continuity.mjs',
  'context-management/contract.mjs',
  'context-management/evidence-classification.mjs',
  'context-management/evidence-summary.mjs',
  'context-management/evidence.mjs',
  'context-management/handoff.mjs',
  'context-management/index.mjs',
  'context-management/memory-bridge.mjs',
  'context-management/projection.mjs',
  'cursor-safeguard-adapter.mjs',
  'device-maintenance-bootstrap-core.mjs',
  'gate-registry.json',
  'goal/autonomy-events.mjs',
  'goal/blocker-decision.mjs',
  'goal/constraint-admission.mjs',
  'goal/event-creators.mjs',
  'goal/execution-transfer.mjs',
  'goal/orchestrator-autonomy.mjs',
  'goal/orchestrator.mjs',
  'goal/product-delta.mjs',
  'goal/state-machine-support.mjs',
  'goal/strict-claims.mjs',
  'goal/ui-acceptance.mjs',
  'host-capability-contract.mjs',
  'host-capability-profiles.mjs',
  'pi-clean-room-diagnostic-contract.mjs',
  'pi-clean-room-diagnostic-runner.mjs',
  'pi-clean-room-diagnostic-schema.mjs',
  'pi-clean-room-diagnostic-workspace.mjs',
  'pi-computer-use-extension.ts',
  'pi-context-evidence-extension.ts',
  'pi-context-game-memory.ts',
  'pi-context-management-automation.ts',
  'pi-context-management-extension.ts',
  'pi-context-management-lifecycle.ts',
  'pi-context-management-tools.ts',
  'pi-goal-context.mjs',
  'pi-goal-orchestration-controller.mjs',
  'pi-goal-round-control.mjs',
  'pi-goal-watcher-service.mjs',
  'pi-local-model-profiles.mjs',
  'pi-module-computer-use-registration.ts',
  'pi-module-context-management-registration.ts',
  'pi-module-goal-registration.ts',
  'pi-module-governed-orchestration-registration.ts',
  'pi-module-plugin-management-registration.ts',
  'pi-module-project-memory-registration.ts',
  'pi-module-resident-operator-registration.ts',
  'pi-module-review-exchange-registration.ts',
  'pi-module-routing-registration.ts',
  'pi-module-side-inquiry-registration.ts',
  'pi-module-super-watcher-registration.ts',
  'pi-module-web-acquisition-registration.ts',
  'pi-module-workflow-liveness-registration.ts',
  'pi-project-memory-extension.ts',
  'pi-resident-heartbeat-extension.ts',
  'pi-super-watcher-extension.ts',
  'pi-workflow-liveness-extension.ts',
  'project-memory/contract.mjs',
  'project-memory/domain-game-production.mjs',
  'project-memory/game-context-host.mjs',
  'project-memory/game-context-packet.mjs',
  'project-memory/game-context-source.mjs',
  'project-memory/game-production-contract.mjs',
  'project-memory/index.mjs',
  'project-memory/projection.mjs',
  'project-memory/receipts.mjs',
  'project-memory/reflection.mjs',
  'project-memory/storage.mjs',
  'project-truth-ledger.mjs',
  'prompt-outcome-mode.mjs',
  'prompt-routing-scope.mjs',
  'retrospective-privacy.mjs',
  'safeguard-adapters.mjs',
  'safeguard-core.mjs',
  'safeguard-findings.mjs',
  'safeguard-host-capabilities.mjs',
  'safeguard-javascript-literals.mjs',
  'safeguard-policy.mjs',
  'safeguard-python-file-edit.mjs',
  'safeguard-safe-io.mjs',
  'safeguard-sensitive-paths.mjs',
  'safeguard-shell-segments.mjs',
  'safeguard-stage.mjs',
  'user-directive-ledger.mjs',
  'watcher-arguments.mjs',
  'watcher-command.mjs',
  'watcher-contract.mjs',
  'watcher-journal.mjs',
  'watcher-migration.mjs',
  'watcher-pi-goal-adapter.mjs',
  'watcher-private-storage.mjs',
  'watcher-recovery.mjs',
  'watcher-run-control.mjs',
  'watcher-storage.mjs',
  'watcher-store.mjs',
  'watcher-supervisor.mjs',
  'workflow-activation-engine.mjs',
  'workflow-activation-verification.mjs',
  'workflow-completion-policy.mjs',
  'workflow-liveness-contract.mjs',
  'workflow-liveness-core.mjs',
  'workflow-wait-admission.mjs',
]);

const registry = hostCapabilityRegistry();
let capabilityCount = 0;
for (const [packageName, capabilityIds] of Object.entries(STUDIED_PI_CAPABILITY_IDS)) {
  const source = STUDIED_PI_PACKAGE_SOURCES[packageName];
  const module = catalog.modules.find(({ manifest }) => manifest.origin.source === source.source);
  assert.ok(module, `studied source must resolve to a module: ${packageName}`);
  assert.deepEqual(
    [...module.manifest.provides.capabilities].sort(),
    capabilityIds.map((id) => `${id}@1`).sort(),
  );
  assert.equal(module.manifest.origin.sourceRevision, source.sourceRevision);
  for (const capabilityId of capabilityIds) {
    const support = registry.hosts.pi.support[capabilityId];
    assert.equal(support.mode, 'devrules-adapter');
    assert.equal(support.adapter.id, module.manifest.projections.pi.adapterId);
    assert.equal(support.conformance.level, 'E3');
    assert.equal(support.conformance.status, 'pass');
    capabilityCount += 1;
  }
}
assert.equal(capabilityCount, 24);

assert.deepEqual(
  managedSkillManifestFromCatalog(catalog),
  JSON.parse(await fs.readFile(path.join(root, 'templates', 'global-skills', 'manifest.json'), 'utf8')),
);
const audit = await auditCapabilityModules(root);
assert.equal(audit.status, 'pass');
assert.equal(audit.summary.failed, 0);

console.log('capability module Pi parity selftest: PASS');
