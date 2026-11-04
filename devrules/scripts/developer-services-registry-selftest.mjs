#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  filterDeveloperServicesCatalog,
  loadDeveloperServicesCatalog,
  writeDeveloperServicesCatalog,
} from './devrules-lib/developer-services-registry.mjs';
import {
  testCredentialAutomationContract,
} from './devrules-lib/developer-service-credential-contract-selftest.mjs';
import {
  testDeveloperServicesBootstrapContract,
} from './devrules-lib/developer-services-bootstrap-selftest-support.mjs';
import {
  scanForSecretMaterial,
  validateDeveloperServiceAccount,
  validateDeveloperServicesProject,
} from './devrules-lib/developer-services-validation.mjs';
import { writeJson } from './devrules-lib/selftest-utils.mjs';
import { account, sampleAppInventory, createFixture } from './developer-services-catalog-test-support.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'developer-services-registry.mjs');
const MAIN_CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function testAccountAssignmentValidation(root) {
  const isolatedRoot = path.join(root, 'assignment-workspace');
  const accountsDir = path.join(isolatedRoot, 'assignment-accounts');
  await fs.mkdir(accountsDir, { recursive: true });
  const daily = account('github:daily-dev');
  daily.assignment = {
    role: 'daily-development',
    defaultForProvider: true,
    requiresExplicitUserDesignation: false,
    notes: 'Selftest default account.',
  };
  const openSource = account('github:open-source-release');
  openSource.assignment = {
    role: 'open-source-publication',
    defaultForProvider: false,
    requiresExplicitUserDesignation: true,
    notes: 'Selftest open-source publication account.',
  };
  await writeJson(path.join(accountsDir, 'github-daily-dev.json'), daily);
  await writeJson(path.join(accountsDir, 'github-open-source-release.json'), openSource);
  const validCatalog = await loadDeveloperServicesCatalog({ root: isolatedRoot, accountsDir });
  assert.equal(validCatalog.validation.valid, true, JSON.stringify(validCatalog.validation.errors, null, 2));
  assert.equal(validCatalog.defaults.accountsByProvider.github, 'github:daily-dev');

  const otherDefault = account('github:second-default');
  otherDefault.assignment = {
    role: 'daily-development',
    defaultForProvider: true,
    requiresExplicitUserDesignation: false,
  };
  await writeJson(path.join(accountsDir, 'github-second-default.json'), otherDefault);
  const duplicateDefault = await loadDeveloperServicesCatalog({ root: isolatedRoot, accountsDir });
  assert.equal(duplicateDefault.validation.valid, false);
  assert.match(
    duplicateDefault.validation.errors.map((error) => `${error.code}: ${error.message}`).join('\n'),
    /DUPLICATE_PROVIDER_DEFAULT_ACCOUNT: provider github already declares github:daily-dev as the default account/,
  );
  await fs.rm(path.join(accountsDir, 'github-second-default.json'));

  const invalidAssignment = account('github:broken-assignment');
  invalidAssignment.assignment = {
    role: '',
    defaultForProvider: 'yes',
    requiresExplicitUserDesignation: false,
  };
  await writeJson(path.join(accountsDir, 'github-broken-assignment.json'), invalidAssignment);
  const broken = await loadDeveloperServicesCatalog({ root: isolatedRoot, accountsDir });
  const brokenMessages = broken.validation.errors.map((error) => `${error.code} ${error.field}: ${error.message}`).join('\n');
  assert.match(brokenMessages, /REQUIRED_TEXT assignment\.role: assignment\.role must be a non-empty string/);
  assert.match(brokenMessages, /ASSIGNMENT_FIELD_INVALID assignment\.defaultForProvider: assignment\.defaultForProvider must be a boolean/);
  await fs.rm(path.join(accountsDir, 'github-broken-assignment.json'));

  const restored = await loadDeveloperServicesCatalog({ root: isolatedRoot, accountsDir });
  assert.equal(restored.validation.valid, true, JSON.stringify(restored.validation.errors, null, 2));

  const creativeRoute = account('antigravity:creative-route');
  creativeRoute.assignment = {
    role: 'creative-model-route',
    defaultForProvider: false,
    requiresExplicitUserDesignation: true,
    notes: 'Selftest device-local creative route.',
  };
  const creativeValidation = validateDeveloperServiceAccount(creativeRoute, {
    filePath: 'antigravity-creative-route.json',
  });
  assert.equal(creativeValidation.valid, true, JSON.stringify(creativeValidation.errors, null, 2));
  assert.equal(creativeValidation.warnings.some((warning) => warning.code === 'ASSIGNMENT_ROLE_UNKNOWN'), false);
}

async function testValidMultiBindingCatalog(root, accountsDir) {
  const catalog = await loadDeveloperServicesCatalog({ root, accountsDir });
  assert.equal(catalog.validation.valid, true, JSON.stringify(catalog.validation.errors, null, 2));
  assert.equal(catalog.summary.accounts, 4);
  assert.equal(catalog.summary.projects, 2);
  assert.equal(catalog.summary.bindings, 3);
  assert.equal(catalog.summary.selectionGroups, 1);
  assert.equal(catalog.relationships.selectionGroups[0].bindings.length, 2);
  assert.deepEqual(
    catalog.relationships.selectionGroups[0].bindings.map((binding) => binding.selector.value),
    ['A', 'B'],
  );

  const filtered = filterDeveloperServicesCatalog(catalog, { project: 'sample-app', provider: 'supabase' });
  assert.equal(filtered.summary.projects, 1);
  assert.equal(filtered.summary.bindings, 2);
  assert.equal(filtered.accounts.length, 2);

  const unusedAccount = filterDeveloperServicesCatalog(catalog, { account: 'supabase:spare-free-03' });
  assert.equal(unusedAccount.accounts.length, 1);
  assert.equal(unusedAccount.accounts[0].accountRef, 'supabase:spare-free-03');
  assert.equal(unusedAccount.projects.length, 0);

  const providerAccounts = filterDeveloperServicesCatalog(catalog, { provider: 'supabase' });
  assert.equal(providerAccounts.accounts.length, 3);
  assert.equal(providerAccounts.projects.length, 1);

  const outDir = path.join(root, 'reports');
  const files = await writeDeveloperServicesCatalog(catalog, outDir);
  assert.equal(await fs.access(files.jsonPath).then(() => true), true);
  assert.equal(await fs.access(files.markdownPath).then(() => true), true);
  const markdown = await fs.readFile(files.markdownPath, 'utf8');
  assert.match(markdown, /sample-app \/ application-database/);
  assert.match(markdown, /ACTIVE_SUPABASE_PROFILE=A/);
  assert.match(markdown, /ACTIVE_SUPABASE_PROFILE=B/);
}

function testValidationFailures(accountsDir) {
  const secretRecord = {
    schemaVersion: 1,
    recordType: 'developer-service-account',
    apiToken: 'not-a-real-token-value',
  };
  assert.equal(
    scanForSecretMaterial(secretRecord).some((entry) => entry.code === 'SECRET_FIELD_FORBIDDEN'),
    true,
  );

  const record = sampleAppInventory();
  record.serviceBindings[1].selection.selector.value = 'A';
  const accountsByRef = new Map([
    ['supabase:owner-free-01', account('supabase:owner-free-01')],
    ['supabase:owner-free-02', account('supabase:owner-free-02')],
  ]);
  const duplicateSelector = validateDeveloperServicesProject(record, { accountsByRef, filePath: 'SampleApp.json' });
  assert.equal(
    duplicateSelector.errors.some((entry) => entry.code === 'DUPLICATE_SELECTION_SELECTOR'),
    true,
  );

  const missingAccount = sampleAppInventory();
  missingAccount.serviceBindings[1].accountRef = 'supabase:missing';
  const missingResult = validateDeveloperServicesProject(missingAccount, { accountsByRef, filePath: accountsDir });
  assert.equal(missingResult.errors.some((entry) => entry.code === 'ACCOUNT_REF_UNRESOLVED'), true);
}

async function testCli(root, accountsDir) {
  const validateResult = await execFileAsync(process.execPath, [
    CLI,
    'validate',
    '--root',
    root,
    '--accounts',
    accountsDir,
    '--json',
  ]);
  const validation = JSON.parse(validateResult.stdout);
  assert.equal(validation.valid, true);

  const unifiedValidateResult = await execFileAsync(process.execPath, [
    MAIN_CLI,
    'services',
    'validate',
    '--root',
    root,
    '--json',
  ]);
  assert.equal(JSON.parse(unifiedValidateResult.stdout).valid, true);

  const initProject = path.join(root, 'NewProject');
  await fs.mkdir(initProject, { recursive: true });
  const dryRun = await execFileAsync(process.execPath, [MAIN_CLI, 'services', 'init', '--project', initProject, '--json']);
  const dryRunResult = JSON.parse(dryRun.stdout);
  assert.equal(dryRunResult.action, 'planned');
  assert.equal(dryRunResult.inventory.bootstrap.status, 'not-started');
  assert.deepEqual(dryRunResult.inventory.bootstrap.discoveryOrder, [
    'project-local-evidence',
    'recorded-api-or-cli',
    'in-app-browser',
    'exact-chrome-profile',
    'manual-account-holder',
  ]);
  assert.deepEqual(dryRunResult.inventory.bootstrap.pendingProviders, []);
  const inventoryPath = path.join(initProject, 'devrules', 'memory', 'developer-services-inventory.json');
  assert.equal(await fs.access(inventoryPath).then(() => true).catch(() => false), false);
  await execFileAsync(process.execPath, [MAIN_CLI, 'services', 'init', '--project', initProject, '--apply', '--json']);
  assert.equal(await fs.access(inventoryPath).then(() => true), true);
}

async function testLocatorTemplateWithoutWorkspaceDevrules(root) {
  const templateRoot = path.join(root, 'locator-template');
  const workspaceRoot = path.join(root, 'locator-workspace');
  const accountsDir = path.join(templateRoot, 'registry', 'developer-account-records');
  const runtimeConfigPath = path.join(root, 'runtime.json');
  const accountRef = 'supabase:locator-only-01';

  await writeJson(path.join(templateRoot, 'template.json'), {
    schemaVersion: 1,
    templateId: 'selftest/developer-services-locator',
  });
  await fs.mkdir(path.join(templateRoot, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(templateRoot, 'scripts', 'devrules.mjs'), '// locator fixture\n', 'utf8');
  await writeJson(path.join(accountsDir, 'locator-only.json'), account(accountRef));
  await fs.mkdir(workspaceRoot, { recursive: true });
  await writeJson(runtimeConfigPath, {
    schemaVersion: 1,
    templateRoot,
    workspaceRoots: [workspaceRoot],
  });

  const environment = {
    ...process.env,
    DEVRULES_RUNTIME_CONFIG: runtimeConfigPath,
  };
  delete environment.DEVRULES_TEMPLATE_ROOT;
  delete environment.DEVRULES_WORKSPACE_ROOTS;

  const inspected = await execFileAsync(process.execPath, [
    CLI,
    'inspect',
    '--account',
    accountRef,
    '--json',
  ], {
    cwd: workspaceRoot,
    env: environment,
  });
  const catalog = JSON.parse(inspected.stdout);
  assert.equal(await fs.access(path.join(workspaceRoot, 'devrules')).then(() => true).catch(() => false), false);
  assert.equal(path.resolve(workspaceRoot, catalog.accountDirectory), accountsDir);
  assert.deepEqual(catalog.accounts.map((entry) => entry.accountRef), [accountRef]);
}

async function testSchemasParse() {
  const files = [
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'schemas', 'developer-service-account.schema.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'schemas', 'developer-services-inventory.schema.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'developer-service-account-record.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'developer-services-inventory.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'examples', 'developer-service-account-apple.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'examples', 'developer-services-apple.json'),
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'examples', 'developer-services-multi-supabase.json'),
    path.join(TEMPLATE_ROOT, 'hooks', 'hooks.json'),
  ];
  for (const filePath of files) JSON.parse(await fs.readFile(filePath, 'utf8'));

  const hooks = JSON.parse(await fs.readFile(path.join(TEMPLATE_ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const serviceHook = hooks.hooks.find((entry) => entry.id === 'developer-service-configuration-governance');
  assert.ok(serviceHook);
  assert.equal(
    serviceHook.run.includes('devrules services validate --root <workspace>'),
    true,
  );
}

async function testGovernanceProfiles() {
  const config = JSON.parse(await fs.readFile(path.join(TEMPLATE_ROOT, 'config.json'), 'utf8'));
  assert.equal(
    config.developerServices.mode,
    'safety-only',
    'the shared default must not require a managed registry',
  );
  assert.deepEqual(
    config.developerServices.managedProviders,
    [],
    'provider adapters must be selected by the project instead of globally activated',
  );
  assert.equal(
    config.automation.githubActionsPolicy,
    'deny',
    'GitHub Actions must remain universally denied',
  );

  const workflow = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'workflows', 'developer-service-configuration-governance.md'),
    'utf8',
  );
  const registryRule = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'rules', 'developer-service-registry-governance.md'),
    'utf8',
  );
  assert.match(workflow, /`safety-only` \(default\)/);
  assert.match(workflow, /`managed-registry` \(explicit profile\)/);
  assert.match(workflow, /Load a provider adapter only after the project or task has selected that\s+provider/);
  assert.match(workflow, /No detailed devrules Markdown or JSON service inventory is required/);
  assert.match(workflow, /Apple\s+Developer\/App Store Connect API automation/);
  assert.match(workflow, /automatic reconciliation sequence/i);
  assert.match(workflow, /逻辑项目 \+ provider \+ 逻辑设备/);
  assert.match(workflow, /projects service-account set --apply/);
  assert.match(workflow, /needs-review`\/`unobserved/);
  assert.match(registryRule, /bounded automatic reconciliation sequence/i);
  assert.match(registryRule, /global account record alone is not enough/i);
  assert.match(registryRule, /Ask the\s+user once only for the genuinely missing/i);

  const inventoryTemplate = JSON.parse(await fs.readFile(
    path.join(TEMPLATE_ROOT, 'templates', 'ops', 'developer-services-inventory.json'),
    'utf8',
  ));
  assert.deepEqual(
    inventoryTemplate.serviceBindings,
    [],
    'the generic managed-registry template must not preselect a provider',
  );
  assert.equal(inventoryTemplate.bootstrap.status, 'not-started');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'developer-services-registry-selftest-'));
  try {
    const accountsDir = await createFixture(root);
    await testValidMultiBindingCatalog(root, accountsDir);
    await testAccountAssignmentValidation(root);
    testValidationFailures(accountsDir);
    await testCli(root, accountsDir);
    await testLocatorTemplateWithoutWorkspaceDevrules(root);
    await testSchemasParse();
    await testCredentialAutomationContract(TEMPLATE_ROOT);
    await testDeveloperServicesBootstrapContract(TEMPLATE_ROOT);
    await testGovernanceProfiles();
    process.stdout.write('developer services registry selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`developer services registry selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
