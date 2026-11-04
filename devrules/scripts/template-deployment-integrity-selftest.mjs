#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  formatTemplateDeploymentContext,
  inspectTemplateDeployment,
} from '../hooks/template-deployment-integrity.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-deployment-integrity-'));
const runtime = path.join(root, 'runtime');
const repo = path.join(root, 'repo');
const rules = path.join(repo, 'devrules');
const manifest = { schemaVersion: 1, templateId: 'fixture/devrules', version: '5.23.0', revision: 217 };
const assets = [
  'hooks/action-envelope.mjs',
  'hooks/authorization-receipt-core.mjs',
  'hooks/browser-capability-preflight.mjs',
  'hooks/host-capability-contract.mjs',
  'hooks/host-capability-profiles.mjs',
  'hooks/host-capability-registry.mjs',
  'hooks/workflow-activation-contract.mjs',
  'hooks/workflow-capability-slice.mjs',
  'hooks/workflow-activation-core.mjs',
  'hooks/workflow-activation-engine.mjs',
  'hooks/workflow-activation-verification.mjs',
  'hooks/workflow-completion-policy.mjs',
  'hooks/workflow-host-adapters.mjs',
  'hooks/workflow-session-core.mjs',
  'hooks/workflow-session-store.mjs',
  'scripts/devrules-lib/session-snapshot-command.mjs',
  'scripts/devrules-lib/workflow-command.mjs',
];

try {
  await fs.mkdir(runtime, { recursive: true });
  await fs.mkdir(rules, { recursive: true });
  await fs.writeFile(path.join(runtime, 'template.json'), `${JSON.stringify(manifest)}\n`);
  await fs.writeFile(path.join(rules, 'template.json'), `${JSON.stringify({ ...manifest, version: '5.18.0', revision: 204 })}\n`);
  await fs.writeFile(path.join(rules, '.template-sync.json'), `${JSON.stringify({
    schemaVersion: 4,
    source: manifest,
    modules: {
      'core-orchestration': { source: { ...manifest, version: '5.18.0', revision: 204 } },
      'core-rules': { source: manifest },
      hooks: { source: { ...manifest, version: '5.18.0', revision: 204 } },
    },
  })}\n`);
  const degraded = await inspectTemplateDeployment(repo, { templateRoot: runtime });
  assert.equal(degraded.status, 'degraded');
  assert.equal(degraded.reason, 'project-template-version-behind-runtime');
  assert.deepEqual(degraded.staleModules.map(({ id }) => id), ['core-orchestration', 'hooks']);
  assert.equal(degraded.missingCoreAssets.length, assets.length);
  assert.match(formatTemplateDeploymentContext(degraded), /Continue safe task work/);

  await fs.writeFile(path.join(rules, 'template.json'), `${JSON.stringify(manifest)}\n`);
  await fs.writeFile(path.join(rules, '.template-sync.json'), `${JSON.stringify({
    schemaVersion: 4,
    source: manifest,
    modules: Object.fromEntries(['core-orchestration', 'core-rules', 'hooks'].map((id) => [id, { source: manifest }])),
  })}\n`);
  for (const relative of assets) {
    await fs.mkdir(path.dirname(path.join(rules, relative)), { recursive: true });
    await fs.writeFile(path.join(rules, relative), '// fixture\n');
    await fs.mkdir(path.dirname(path.join(runtime, relative)), { recursive: true });
    await fs.writeFile(path.join(runtime, relative), '// fixture\n');
  }
  const current = await inspectTemplateDeployment(repo, { templateRoot: runtime });
  assert.equal(current.status, 'current');
  assert.equal(current.reason, 'project-runtime-and-module-integrity-current');
  assert.equal(formatTemplateDeploymentContext(current), '');
  await fs.writeFile(path.join(rules, assets[0]), '// changed fixture\n');
  const drift = await inspectTemplateDeployment(repo, { templateRoot: runtime });
  assert.equal(drift.status, 'degraded', 'equal version labels cannot hide different installed bytes');
  assert.equal(drift.reason, 'project-harness-content-differs');
  assert.deepEqual(drift.driftCoreAssets, [assets[0]]);
  assert.notEqual(drift.contentIdentity.runtime, drift.contentIdentity.project);
  assert.equal(drift.continuationAllowed, true);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('template deployment integrity selftest: PASS');
