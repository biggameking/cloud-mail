#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditRoutingCatalog,
  compileRoutingCatalog,
} from './devrules-lib/routing-catalog.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-routing-catalog-'));

async function readJson(relPath) {
  return JSON.parse(await fs.readFile(path.join(tempRoot, relPath), 'utf8'));
}

async function writeJson(relPath, value) {
  const target = path.join(tempRoot, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function cloneCatalog() {
  await fs.rm(tempRoot, { recursive: true, force: true });
  await fs.mkdir(tempRoot, { recursive: true });
  await fs.cp(path.join(templateRoot, 'routing'), path.join(tempRoot, 'routing'), { recursive: true });
  await fs.mkdir(path.join(tempRoot, 'hooks'), { recursive: true });
  await fs.copyFile(path.join(templateRoot, 'hooks', 'hooks.json'), path.join(tempRoot, 'hooks', 'hooks.json'));
}

function fixtureLocalLeaf() {
  return {
    order: 1000,
    kind: 'workflow',
    impactScope: 'local',
    requires: [],
    id: 'fixture-local-leaf',
    event: 'fixture_event',
    when: 'A fixture task is selected.',
    promptPatterns: ['fixture local leaf'],
    read: [],
    run: [],
    workflows: [{
      target: 'fixture-local-leaf.md',
      activation: 'always',
      primary: true,
    }],
    ownership: 'shared',
    governs: 'agent',
    activation: 'conditional',
    enforcement: 'advisory',
    decision_owner: 'project',
    side_effects: 'none',
  };
}

try {
  const templateAudit = await auditRoutingCatalog(templateRoot);
  assert.equal(templateAudit.status, 'pass', 'template catalog must be current');
  assert.equal(templateAudit.registryCurrent, true);
  assert.equal(templateAudit.recoveryIndexCurrent, true);
  const compiledRegistry = JSON.parse(await fs.readFile(path.join(templateRoot, 'hooks', 'hooks.json'), 'utf8'));
  const authoredRoot = JSON.parse(await fs.readFile(path.join(templateRoot, 'routing', 'root.json'), 'utf8'));
  assert.equal(authoredRoot.defaultInvocationPolicy, 'evidence_triggered');
  assert.deepEqual(
    Object.keys(authoredRoot.invocationPolicySchema),
    ['core_invariant', 'default_standard', 'evidence_triggered', 'suggested_asset', 'explicit_protected'],
  );
  assert.deepEqual(
    compiledRegistry.ownershipSchema,
    authoredRoot.ownershipSchema,
    'generated compatibility registry must preserve the catalog ownership contract',
  );
  const devrulesSystemChange = compiledRegistry.hooks.find(
    (entry) => entry.id === 'devrules-system-change',
  );
  assert.equal(
    compiledRegistry.hooks.find((entry) => entry.id === 'before-edit-route')?.invocation_policy,
    'default_standard',
  );
  assert.equal(
    compiledRegistry.hooks.find((entry) => entry.id === 'release-readiness')?.invocation_policy,
    'explicit_protected',
  );
  assert.equal(
    devrulesSystemChange.read.find(
      (entry) => entry.target === 'devrules/rules/workflow-management.md',
    )?.activation,
    'always',
    'every devrules system change must load the existing-content reconciliation owner',
  );
  await cloneCatalog();
  assert.equal((await auditRoutingCatalog(tempRoot)).status, 'pass');

  for (const outcomeSignals of [
    { modes: ['quick-answer'], promptPatterns: ['cache'] },
    { modes: ['executable'], promptPatterns: [] },
    { modes: ['executable'], promptPatterns: ['['] },
    { modes: ['executable'], promptPatterns: ['cache'], bypass: true },
  ]) {
    await cloneCatalog();
    const invalid = await readJson('routing/root.json');
    invalid.domains[0].signals.outcomeSignals = outcomeSignals;
    await writeJson('routing/root.json', invalid);
    await assert.rejects(compileRoutingCatalog(tempRoot), /outcomeSignals/);
  }

  for (const disabledByFacts of [[], ['module.enabled', 'module.enabled'], 'module.enabled', ['module enabled']]) {
    await cloneCatalog();
    const invalid = await readJson('routing/domains/content-localization.json');
    invalid.nodes.find((node) => node.id === 'workrules-office-task').disabledByFacts = disabledByFacts;
    await writeJson('routing/domains/content-localization.json', invalid);
    await assert.rejects(compileRoutingCatalog(tempRoot), /disabledByFacts/);
  }
  for (const invocationPolicy of ['core_invariant', 'explicit_protected']) {
    await cloneCatalog();
    const invalid = await readJson('routing/domains/content-localization.json');
    invalid.nodes.find((node) => node.id === 'workrules-office-task').invocation_policy = invocationPolicy;
    await writeJson('routing/domains/content-localization.json', invalid);
    await assert.rejects(compileRoutingCatalog(tempRoot), /disabledByFacts cannot disable protected obligations/);
  }
  const recovery = JSON.parse(await fs.readFile(path.join(templateRoot, 'routing/recovery-index.json'), 'utf8'));
  assert.equal(recovery.eventIndexVersion, 1);
  const officeRecovery = recovery.nodes.find((node) => node.id === 'workrules-office-task');
  assert.equal(officeRecovery.event, 'workrules_office_task');
  assert.deepEqual(officeRecovery.disabledByFacts,
    compiledRegistry.hooks.find((node) => node.id === 'workrules-office-task').disabledByFacts);

  await cloneCatalog();
  const legacyRoot = await readJson('routing/root.json');
  delete legacyRoot.defaultInvocationPolicy;
  delete legacyRoot.invocationPolicySchema;
  await writeJson('routing/root.json', legacyRoot);
  await compileRoutingCatalog(tempRoot, { apply: true });
  assert.equal(
    (await readJson('hooks/hooks.json')).hooks.every(
      (hook) => hook.invocation_policy || hook.id === 'session-start',
    ),
    true,
    'legacy schema-v1 roots must inherit the evidence-triggered compatibility default',
  );

  const rootBefore = await fs.readFile(path.join(tempRoot, 'routing', 'root.json'), 'utf8');
  const productPath = 'routing/domains/product-design.json';
  const product = await readJson(productPath);
  product.nodes.push(fixtureLocalLeaf());
  await writeJson(productPath, product);
  const stale = await auditRoutingCatalog(tempRoot);
  assert.equal(stale.registryCurrent, false, 'authored catalog changes must stale the generated registry');
  assert.equal(stale.recoveryIndexCurrent, false, 'authored catalog changes must stale the recovery index');
  await compileRoutingCatalog(tempRoot, { apply: true });
  assert.equal((await auditRoutingCatalog(tempRoot)).status, 'pass');
  assert.equal(
    await fs.readFile(path.join(tempRoot, 'routing', 'root.json'), 'utf8'),
    rootBefore,
    'adding a local leaf must not change the root domain index',
  );

  await cloneCatalog();
  const recoveryOnly = await readJson(productPath);
  const recoveryNode = recoveryOnly.nodes.find((node) => node.id === 'ui-design-standards');
  recoveryNode.when = `${recoveryNode.when} Fixture recovery phrase.`;
  await writeJson(productPath, recoveryOnly);
  const recoveryStale = await auditRoutingCatalog(tempRoot);
  assert.equal(
    recoveryStale.registryCurrent,
    false,
    'semantic node descriptions remain compatibility metadata in the flat registry',
  );
  assert.equal(recoveryStale.recoveryIndexCurrent, false);
  await compileRoutingCatalog(tempRoot, { apply: true });
  assert.equal((await auditRoutingCatalog(tempRoot)).status, 'pass');

  await cloneCatalog();
  const crossDomainLocal = await readJson(productPath);
  crossDomainLocal.nodes.push(fixtureLocalLeaf());
  const fixture = crossDomainLocal.nodes.find((node) => node.id === 'fixture-local-leaf');
  fixture.requires = ['session-start'];
  await writeJson(productPath, crossDomainLocal);
  await assert.rejects(
    compileRoutingCatalog(tempRoot),
    /local routing node fixture-local-leaf cannot require cross-domain node session-start/,
  );

  await cloneCatalog();
  const devrulesPath = 'routing/domains/devrules-system.json';
  const devrulesDomain = await readJson(devrulesPath);
  const templateSync = devrulesDomain.nodes.find((node) => node.id === 'template-sync-propagation');
  templateSync.requires = ['git-multi-device-sync'];
  await writeJson(devrulesPath, devrulesDomain);
  await assert.rejects(
    compileRoutingCatalog(tempRoot),
    /cross-domain dependency template-sync-propagation -> git-multi-device-sync must declare domain core-engineering/,
  );

  await cloneCatalog();
  const corePath = 'routing/domains/core-engineering.json';
  const core = await readJson(corePath);
  const session = core.nodes.find((node) => node.id === 'session-start');
  delete session.impactRationale;
  await writeJson(corePath, core);
  await assert.rejects(
    compileRoutingCatalog(tempRoot),
    /session-start needs impactRationale/,
  );

  await cloneCatalog();
  const invalidInvocation = await readJson(productPath);
  invalidInvocation.nodes.find((node) => node.id === 'ui-design-standards')
    .invocation_policy = 'sometimes_maybe';
  await writeJson(productPath, invalidInvocation);
  await assert.rejects(
    compileRoutingCatalog(tempRoot),
    /ui-design-standards has invalid invocation_policy/,
  );

  await cloneCatalog();
  const cyclicProduct = await readJson(productPath);
  const productGate = cyclicProduct.nodes.find((node) => node.id === 'product-architecture-gate');
  const webReadiness = cyclicProduct.nodes.find((node) => node.id === 'web-product-readiness');
  productGate.requires = ['web-product-readiness'];
  webReadiness.requires = ['product-architecture-gate'];
  await writeJson(productPath, cyclicProduct);
  await assert.rejects(
    compileRoutingCatalog(tempRoot),
    /routing dependency cycle: product-architecture-gate -> web-product-readiness -> product-architecture-gate/,
  );

  console.log('routing catalog selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
