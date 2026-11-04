#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildHostProjection,
  compileModuleCatalog,
  managedSkillManifestFromCatalog,
  moduleCatalogInventory,
  resolveCapabilityModules,
} from './devrules-lib/modules/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = await compileModuleCatalog(root);
const inventory = moduleCatalogInventory(catalog);

const skill = catalog.graph.modules.get('inspect-files-efficiently').manifest;
assert.deepEqual(skill.archetypes, ['skill']);
assert.equal(skill.interfaces.skill.defaultEnabled, false, 'delegated to the maintained Skills bundle, so the template installer must not compete');
const managedSkills = managedSkillManifestFromCatalog(catalog).skills;
assert.deepEqual(
  managedSkills.map(({ id }) => id),
  [
    'computer-use',
    'develop-game',
    'inspect-files-efficiently',
    'integrate-game-production-tools',
    'plan-game-production',
    'run-game-production',
    'ui-visual-quality',
  ],
);
const gameSkillFiles = new Map(managedSkills.map(({ id, files }) => [id, files]));
assert.equal(gameSkillFiles.get('develop-game')?.length, 10);
assert.equal(gameSkillFiles.get('integrate-game-production-tools')?.length, 57);
assert.equal(gameSkillFiles.get('plan-game-production')?.length, 137);
assert.equal(gameSkillFiles.get('run-game-production')?.length, 61);
for (const id of ['develop-game', 'integrate-game-production-tools', 'plan-game-production', 'run-game-production']) {
  const manifest = catalog.graph.modules.get(id).manifest;
  assert.equal(manifest.interfaces.skill.enabledSince, '5.31.0');
  assert.deepEqual(manifest.activation.routes, ['game-development']);
}
assert.equal(
  catalog.graph.modules.get('integrate-game-production-tools').manifest.policy.dataEgress,
  'public-network',
);
const skillPlan = buildHostProjection(catalog, { host: 'codex', channel: 'managed-skill' });
assert.equal(skillPlan.status, 'pass', skillPlan.issues.join('; '));
const expectedManagedSkillFileCount = managedSkills.reduce((sum, entry) => sum + entry.files.length, 0);
assert.equal(skillPlan.files.length, expectedManagedSkillFileCount);
assert.equal(new Set(skillPlan.files.map(({ target }) => target)).size, expectedManagedSkillFileCount);
for (const id of managedSkills.map(({ id }) => id)) {
  assert.ok(skillPlan.files.some(({ target }) => target === `${id}/SKILL.md`));
  assert.ok(skillPlan.files.some(({ target }) => target === `${id}/agents/openai.yaml`));
}

const mcp = catalog.graph.modules.get('agent-bridge').manifest;
assert.deepEqual(mcp.archetypes, ['mcp']);
assert.equal(mcp.interfaces.mcp.transport, 'stdio');
assert.equal(mcp.interfaces.mcp.activation, 'explicit');
assert.equal(mcp.policy.credentials, 'reference-only');
const mcpBlocked = resolveCapabilityModules(catalog, { host: 'codex', requestedModules: ['agent-bridge'] });
assert.equal(mcpBlocked.status, 'blocked');
assert.ok(mcpBlocked.selectedModules.find(({ id }) => id === 'agent-bridge').issues.includes('credential-references-not-allowed'));
const mcpAllowed = resolveCapabilityModules(catalog, {
  host: 'codex', requestedModules: ['agent-bridge'], requestBackground: true,
  policy: {
    allowedEffects: ['none', 'local-read', 'local-write'],
    allowedDataEgress: ['none'],
    allowCredentialReferences: true,
    allowBackground: true,
  },
});
assert.equal(mcpAllowed.status, 'pass');
const mcpPlan = buildHostProjection(catalog, {
  host: 'codex', channel: 'module-bundle', requestedModules: ['agent-bridge'],
});
assert.equal(mcpPlan.status, 'pass', mcpPlan.issues.join('; '));
assert.equal(mcpPlan.files.length, 7);
assert.equal(mcpPlan.summary.importIssues, 0);
assert.ok(mcpPlan.files.some(({ target }) => target === 'agent-bridge-mcp.mjs'));
assert.ok(mcpPlan.files.some(({ target }) => target === 'devrules-lib/agent-bridge-mcp-server.mjs'));

const workflow = catalog.graph.modules.get('external-capability-adoption').manifest;
assert.deepEqual(workflow.archetypes, ['workflow']);
assert.equal(workflow.interfaces.workflow.id, 'external-capability-adoption');
const workflowPlan = buildHostProjection(catalog, {
  host: 'generic', channel: 'workflow-bundle', mode: 'activation', routes: ['external-capability-adoption'],
  policy: { allowedEffects: ['none', 'local-read', 'local-write'], allowedDataEgress: ['none'] },
});
assert.equal(workflowPlan.status, 'pass', workflowPlan.issues.join('; '));
assert.deepEqual(workflowPlan.files.map(({ target }) => target), ['external-capability-adoption.md']);

const connector = catalog.graph.modules.get('web-acquisition').manifest;
assert.ok(connector.archetypes.includes('connector'));
assert.equal(connector.interfaces.connector.mode, 'read-only');
assert.equal(connector.interfaces.connector.dataEgress, 'declared-provider');
assert.deepEqual(connector.interfaces.connector.credentialRefs, ['BRAVE_SEARCH_API_KEY']);
assert.doesNotMatch(JSON.stringify(inventory), /BRAVE_SEARCH_API_KEY\s*[:=]\s*[^",}]+/);

const fanout = resolveCapabilityModules(catalog, {
  host: 'codex', requestedCapabilities: ['orchestration.fanout@1'], minimumEvidenceLevel: 'E2',
});
assert.equal(fanout.status, 'pass');
assert.equal(fanout.selectedModules.find(({ id }) => id === 'governed-orchestration').resolution, 'native-map');
assert.equal(fanout.capabilitySlice.filter(({ identity }) => identity === 'orchestration.fanout@1').length, 1);
assert.equal(fanout.capabilitySlice.some(({ identity }) => identity === 'orchestration.pipeline@1'), false);
assert.equal(fanout.selectedModules.some(({ id }) => id === 'web-acquisition'), false, 'native mapping must not pull Pi adapter dependencies');
const nativeBundle = buildHostProjection(catalog, {
  host: 'codex', channel: 'module-bundle', mode: 'activation',
  requestedCapabilities: ['orchestration.fanout@1'], minimumEvidenceLevel: 'E2',
});
assert.equal(nativeBundle.files.length, 0, 'native mapping must suppress duplicate DevRules runtime resources');

const backgroundDenied = resolveCapabilityModules(catalog, {
  host: 'pi', requestedCapabilities: ['orchestration.background@1'], requestBackground: true,
  policy: { allowedEffects: ['none', 'local-read', 'local-write'], allowedDataEgress: ['none'] },
});
assert.equal(backgroundDenied.status, 'blocked');
assert.ok(backgroundDenied.selectedModules.find(({ id }) => id === 'governed-orchestration').issues.includes('background-not-allowed'));

const backgroundForbidden = resolveCapabilityModules(catalog, {
  host: 'codex', requestedModules: ['inspect-files-efficiently'], requestBackground: true,
  policy: {
    allowedEffects: ['none', 'local-read'], allowedDataEgress: ['none'], allowBackground: true,
  },
});
assert.equal(backgroundForbidden.status, 'blocked');
assert.ok(backgroundForbidden.selectedModules.find(({ id }) => id === 'inspect-files-efficiently')
  .issues.includes('background-forbidden'));

for (const [moduleId, capability] of [
  ['design-intelligence-hub', 'design.hub-contract@1'],
  ['design-intent-compiler', 'design.intent@1'],
  ['design-knowledge-retrieval', 'design.knowledge-retrieval@1'],
  ['design-direction-synthesis', 'design.direction-synthesis@1'],
  ['design-project-compilation', 'design.project-compilation@1'],
  ['delivery-validation-lanes', 'delivery.validation-lanes@1'],
  ['design-preference-learning', 'design.preference-learning@1'],
]) {
  const manifest = catalog.graph.modules.get(moduleId)?.manifest;
  assert.deepEqual(manifest?.archetypes, ['capability']);
  assert.deepEqual(manifest?.provides.capabilities, [capability]);
}
assert.deepEqual(inventory.modules.map(({ id }) => id).sort(), [...catalog.graph.modules.keys()].sort(), 'inventory must include every catalog owner exactly once');
assert.deepEqual(catalog.graph.modules.get('devrules-intelligence-kernel')?.manifest.archetypes, ['capability']);
assert.equal(fanout.selectedModules.length < inventory.modules.length, true, 'hot resolution must not inject the full catalog');

console.log('capability module archetypes selftest: PASS');
