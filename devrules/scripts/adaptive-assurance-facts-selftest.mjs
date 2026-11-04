#!/usr/bin/env node
// Assurance follows facts, not labels (audit G12): a `hard` route label keeps
// its obligations but does not make a request protected; a declared protected
// action or a protected fact does. A documents-only request carries no code
// result proof.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveAdaptiveAssurance } from '../hooks/adaptive-assurance-core.mjs';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-engine.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const hardLabel = resolveAdaptiveAssurance({ routes: [{ id: 'hard-doc-route', enforcement: 'hard', dependency: false }] });
assert.equal(hardLabel.profile, 'guarded');
assert.equal(hardLabel.routes[0].nonDowngradable, true);
assert.deepEqual(hardLabel.routes[0].reasonCodes, ['direct-route', 'hard-route-local-retention']);

for (const route of [
  { id: 'release', enforcement: 'gate', dependency: false, protectedAction: { requiresExplicitAuthority: true } },
  { id: 'production', enforcement: 'hard', dependency: false, invocationPolicy: 'explicit_protected' },
]) {
  const receipt = resolveAdaptiveAssurance({ routes: [route] });
  assert.equal(receipt.profile, 'protected', route.id);
  assert.ok(receipt.routes[0].reasonCodes.includes('protected-action-route'), route.id);
}
assert.equal(resolveAdaptiveAssurance({
  routes: [{ id: 'hard-doc-route', enforcement: 'hard', dependency: false }],
  facts: { production: true },
}).profile, 'protected');

// End to end through the source CLI.
function evaluate(prompt) {
  return JSON.parse(execFileSync(process.execPath, [
    path.join(root, 'scripts', 'devrules.mjs'), 'workflow', 'evaluate',
    '--repo', root, '--prompt', prompt, '--host', 'generic', '--json',
  ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
}
const typo = evaluate('修一下 devrules 模板里 README 的错别字，顺便检查一下自动生成的目录');
assert.notEqual(typo.assurance.profile, 'protected');
assert.equal(typo.routing.selectedRoutes.includes('capability-activation-governance'), false);
assert.equal(evaluate('发布 devrules 新版本到 main 并打 tag').assurance.profile, 'protected');

// A documents-only request does not owe the closest code-change proof.
const hooks = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
const beforeEdit = hooks.hooks.find((route) => route.id === 'before-edit-route');
const route = { id: beforeEdit.id, domain: 'core-engineering', target: 'workflows/code-change.md', activationContract: beforeEdit.activationContract };
const evidenceIds = (writeScope) => buildWorkflowActivationPlan([route], {
  routingReceipt: writeScope ? { promptIntent: { outcomeMode: { mode: 'executable', writeScope } } } : null,
}).obligations.filter(({ kind }) => kind === 'evidence').map(({ id }) => id);
assert.deepEqual(evidenceIds(''), ['closest-change-proof']);
assert.deepEqual(evidenceIds('documents_only'), []);

console.log('adaptive-assurance-facts-selftest: ok');
