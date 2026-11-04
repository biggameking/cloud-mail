#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyAppleServicePromptRoutes } from './developer-services-apple-routing-tests.mjs';

import {
  validateDeveloperServiceAccount,
  validateDeveloperServicesProject,
} from './devrules-lib/developer-services-validation.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const ACCOUNT_PATH = path.join(
  TEMPLATE_ROOT,
  'templates',
  'ops',
  'examples',
  'developer-service-account-apple.json',
);
const PROJECT_PATH = path.join(
  TEMPLATE_ROOT,
  'templates',
  'ops',
  'examples',
  'developer-services-apple.json',
);
const CODEX_HOOK_PATH = path.join(TEMPLATE_ROOT, 'hooks', 'codex-global-code-health-hook.mjs');
const LOCAL_SIGNING_TEMPLATE_PATH = path.join(
  TEMPLATE_ROOT,
  'templates',
  'ops',
  'apple-local-signing.md',
);
const MACOS_CREDENTIAL_WORKFLOW_PATH = path.join(
  TEMPLATE_ROOT,
  'workflows',
  'macos-credential-prompts.md',
);

function validateProject(project, account) {
  return validateDeveloperServicesProject(project, {
    accountsByRef: new Map([[account.accountRef, account]]),
    filePath: PROJECT_PATH,
  });
}

const APPLE_COORDINATION_WORKFLOWS = new Set([
  'ios-account-data-architecture',
  'ios-build-error-triage',
  'macos-credential-prompts',
  'developer-service-configuration-governance',
  'developer-service-api-credential-automation',
  'apple-developer-api-automation',
  'apple-app-store-launch',
  'revenuecat-integration',
  'supabase-project-operations',
  'cloudflare-project-operations',
]);

function workflowName(route) {
  return String(route?.target || route || '').match(/([^/]+)\.md/)?.[1] || '';
}

function hookWorkflowEdges(hooks) {
  const edges = new Map(
    [...APPLE_COORDINATION_WORKFLOWS].map((workflow) => [workflow, []]),
  );
  for (const hook of hooks) {
    const source = workflowName(
      (hook.workflows || []).find((workflow) => workflow?.primary === true),
    );
    if (!APPLE_COORDINATION_WORKFLOWS.has(source)) continue;
    for (const workflow of hook.workflows || []) {
      const target = workflowName(workflow);
      if (target && target !== source && APPLE_COORDINATION_WORKFLOWS.has(target)) {
        edges.get(source).push(target);
      }
    }
  }
  return edges;
}

function assertRouteConditionNamespaces(hooks) {
  for (const hook of hooks) {
    if (![
      'ios-account-data-model-gate',
      'ios-build-error-triage',
      'macos-credential-prompts',
      'developer-service-configuration-governance',
      'apple-developer-api-automation',
      'apple-app-store-launch',
      'revenuecat-apple-suitability-decision',
      'revenuecat-integration',
      'supabase-project-operations',
      'cloudflare-project-operations',
    ].includes(hook.id)) continue;
    for (const route of [...(hook.read || []), ...(hook.workflows || [])]) {
      const fact = route?.condition?.fact;
      if (fact) {
        assert.match(
          fact,
          new RegExp(`^route\\.${hook.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`),
          `${hook.id} route fact must be namespaced to its own hook`,
        );
      }
    }
  }
}

function assertAcyclic(edges) {
  const visiting = new Set();
  const visited = new Set();
  function visit(node, path) {
    if (visiting.has(node)) {
      assert.fail(`workflow route cycle: ${[...path, node].join(' -> ')}`);
    }
    if (visited.has(node)) return;
    visiting.add(node);
    for (const target of edges.get(node) || []) visit(target, [...path, node]);
    visiting.delete(node);
    visited.add(node);
  }
  for (const node of edges.keys()) visit(node, []);
}

function addCredentialDispatchEdges(edges) {
  const prerequisite = 'developer-service-configuration-governance';
  const leaf = 'developer-service-api-credential-automation';
  const providers = [
    'apple-developer-api-automation',
    'cloudflare-project-operations',
    'git-multi-device-sync',
    'revenuecat-integration',
    'supabase-project-operations',
  ];
  if (!edges.has(leaf)) edges.set(leaf, []);
  for (const provider of providers) {
    if (!edges.has(provider)) edges.set(provider, []);
    edges.get(prerequisite).push(provider);
    edges.get(provider).push(leaf);
  }
  return edges;
}

async function main() {
  const appleAccount = JSON.parse(await fs.readFile(ACCOUNT_PATH, 'utf8'));
  const appleProject = JSON.parse(await fs.readFile(PROJECT_PATH, 'utf8'));
  appleAccount.status = 'active';
  appleAccount.automationProfiles[0].status = 'verified';
  appleProject.serviceBindings[0].status = 'active';
  appleProject.serviceBindings[0].automation[0].status = 'verified';

  const accountValidation = validateDeveloperServiceAccount(appleAccount, {
    filePath: ACCOUNT_PATH,
  });
  assert.equal(accountValidation.valid, true, JSON.stringify(accountValidation.errors, null, 2));
  assert.equal(appleAccount.automationProfiles[0].credentialRef.storage.encoding, 'base64');

  const invalidReadiness = structuredClone(appleAccount);
  invalidReadiness.readiness.banking = 'bank-account-details';
  assert.equal(
    validateDeveloperServiceAccount(invalidReadiness, { filePath: ACCOUNT_PATH }).errors
      .some((entry) => entry.code === 'APPLE_ACCOUNT_READINESS_STATUS_REQUIRED'),
    true,
  );
  const invalidDsaReadiness = structuredClone(appleAccount);
  invalidDsaReadiness.readiness.dsaTraderVerification = { address: 'must-not-be-stored' };
  assert.equal(
    validateDeveloperServiceAccount(invalidDsaReadiness, { filePath: ACCOUNT_PATH }).errors
      .some((entry) => entry.field === 'readiness.dsaTraderVerification'),
    true,
  );

  const projectValidation = validateProject(appleProject, appleAccount);
  assert.equal(projectValidation.valid, true, JSON.stringify(projectValidation.errors, null, 2));

  const missingFallback = structuredClone(appleProject);
  missingFallback.serviceBindings[0].automation[1].fallbackFor = [];
  assert.equal(
    validateProject(missingFallback, appleAccount).errors
      .some((entry) => entry.code === 'APPLE_BROWSER_FALLBACK_REASON_REQUIRED'),
    true,
  );

  const invalidFallback = structuredClone(appleProject);
  invalidFallback.serviceBindings[0].automation[1].fallbackFor = ['api-permission-error'];
  assert.equal(
    validateProject(invalidFallback, appleAccount).errors
      .some((entry) => entry.code === 'APPLE_BROWSER_FALLBACK_REASON_INVALID'),
    true,
  );

  const mismatchedTeam = structuredClone(appleProject);
  mismatchedTeam.serviceBindings[0].target.identifiers
    .find((entry) => entry.kind === 'team-id').value = 'DIFFERENT_TEAM_ID';
  assert.equal(
    validateProject(mismatchedTeam, appleAccount).errors
      .some((entry) => entry.code === 'APPLE_TEAM_ID_MISMATCH'),
    true,
  );

  const invalidOrder = structuredClone(appleProject);
  invalidOrder.serviceBindings[0].automation[1].priority = 5;
  assert.equal(
    validateProject(invalidOrder, appleAccount).errors
      .some((entry) => entry.code === 'APPLE_API_MUST_PRECEDE_BROWSER'),
    true,
  );

  const workflow = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'workflows', 'apple-developer-api-automation.md'),
    'utf8',
  );
  assert.match(workflow, /Apple automation is API-first/);
  assert.match(workflow, /API\/CLI\/Transporter/);
  assert.match(workflow, /private-key file format, not as one universal Apple\s+credential/);
  assert.match(workflow, /Device custody receipts[\s\S]*asc auth status --verbose[\s\S]*never `externally-managed` as[\s\S]*migration transaction/);
  assert.match(workflow, /Agreements, tax, banking, Apple compliance review, and DSA trader-contact\s+verification are not re-entered for every project or release/);
  assert.match(workflow, /## Apple State Lifecycle Matrix/);
  assert.match(workflow, /existing verified contact package is not\s+re-uploaded for every app version/);
  assert.match(workflow, /Do not retain the address, phone, email, bank statement/);
  assert.match(workflow, /`403`[\s\S]*do not silently use a broader browser identity/);

  const localSigningTemplate = await fs.readFile(LOCAL_SIGNING_TEMPLATE_PATH, 'utf8');
  const macosCredentialWorkflow = await fs.readFile(MACOS_CREDENTIAL_WORKFLOW_PATH, 'utf8');
  assert.match(localSigningTemplate, /App Store Connect API `\.p8`[\s\S]*Signing certificate \+ private key/);
  assert.match(localSigningTemplate, /unique, high-entropy password for every dedicated signing keychain/);
  assert.match(localSigningTemplate, /same\s+approved encrypted authority or vault grouping/);
  assert.match(localSigningTemplate, /security unlock-keychain -p[\s\S]*insecure/);
  assert.match(localSigningTemplate, /Do not fall back to the login keychain/);
  assert.match(localSigningTemplate, /Retire or revoke the old identity only after successful readback/);
  assert.match(localSigningTemplate, /do not reset or delete the login\s+keychain and do not repeatedly guess/);
  assert.match(localSigningTemplate, /security find-identity -v -p codesigning/);
  assert.match(localSigningTemplate, /provisioning\s+profile match the project binding/);
  assert.match(localSigningTemplate, /not a reason to persistently prepend it to the[\s\S]*global Keychain search list/);
  assert.match(localSigningTemplate, /security list-keychains -d user -s[\s\S]*persistent project setup/);
  assert.match(localSigningTemplate, /argv-safe[\s\S]*Do not serialize[\s\S]*sed[\s\S]*whitespace splitting/);
  assert.match(localSigningTemplate, /failed restoration[\s\S]*fails the signing task/);
  assert.match(macosCredentialWorkflow, /Recurring Chrome Password Manager Keychain failure/);
  assert.match(macosCredentialWorkflow, /macos-keychain-search-list\.mjs --apply --json/);
  assert.match(macosCredentialWorkflow, /Chrome Safe Storage[\s\S]*-w >\/dev\/null/);
  assert.match(macosCredentialWorkflow, /set-generic-password-partition-list[\s\S]*observed-team-id/);
  assert.match(macosCredentialWorkflow, /never reveals, exports,[\s\S]*saved passwords/);

  const revenueCatWorkflow = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'workflows', 'revenuecat-integration.md'),
    'utf8',
  );
  assert.match(revenueCatWorkflow, /`deferred-no-sdk` \(default\)/);
  assert.match(
    revenueCatWorkflow,
    /Do not add, link, import,\s+configure, or initialize RevenueCat merely to preserve a possible future\s+option/i,
  );
  assert.match(
    revenueCatWorkflow,
    /The suitability decision is local and non-mutating[\s\S]*Do not invoke developer\s+service governance/i,
  );
  assert.match(revenueCatWorkflow, /default build\/composition is disabled and RevenueCat-free/);

  const appleLaunchWorkflow = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'workflows', 'apple-app-store-launch.md'),
    'utf8',
  );
  assert.match(
    appleLaunchWorkflow,
    /Only then route once to `revenuecat-integration\.md`[\s\S]*generic new-app request keeps provider\s+selection deferred/i,
  );
  const hooks = JSON.parse(await fs.readFile(path.join(TEMPLATE_ROOT, 'hooks', 'hooks.json'), 'utf8'));
  const appleHook = hooks.hooks.find((entry) => entry.id === 'apple-developer-api-automation');
  assert.ok(appleHook);
  assert.equal(
    appleHook.workflows.find((entry) => entry.primary === true)?.target,
    'apple-developer-api-automation.md',
  );
  assert.equal(
    appleHook.read.find(
      (entry) => entry.target === 'devrules/workflows/apple-developer-api-automation.md',
    )?.activation,
    'always',
    'the Apple API hook must always load its own execution workflow',
  );
  const suitabilityHook = hooks.hooks.find(
    (entry) => entry.id === 'revenuecat-apple-suitability-decision',
  );
  assert.ok(suitabilityHook, 'evidenced Apple monetization work needs a dedicated RevenueCat suitability route');
  assert.equal(suitabilityHook.activation, 'conditional');
  assert.equal(suitabilityHook.side_effects, 'local');
  assert.equal(
    suitabilityHook.workflows.find((entry) => entry.primary === true)?.target,
    'revenuecat-integration.md',
  );
  const governanceHook = hooks.hooks.find(
    (entry) => entry.id === 'developer-service-configuration-governance',
  );
  assert.deepEqual(
    governanceHook.workflows.map((entry) => entry.target),
    ['developer-service-configuration-governance.md'],
    'shared governance is a prerequisite, not a duplicate provider workflow catalog',
  );
  const iosAccountHook = hooks.hooks.find((entry) => entry.id === 'ios-account-data-model-gate');
  assert.equal(
    iosAccountHook.workflows.some(
      (entry) => entry.target === 'apple-app-store-launch.md',
    ),
    false,
    'the iOS data prerequisite must return regional evidence instead of re-entering Apple launch',
  );
  assertRouteConditionNamespaces(hooks.hooks);
  assertAcyclic(addCredentialDispatchEdges(hookWorkflowEdges(hooks.hooks)));

  const credentialWorkflow = await fs.readFile(
    path.join(TEMPLATE_ROOT, 'workflows', 'developer-service-api-credential-automation.md'),
    'utf8',
  );
  assert.doesNotMatch(
    credentialWorkflow,
    /(?:developer-service-configuration-governance|apple-developer-api-automation|cloudflare-project-operations|git-multi-device-sync|revenuecat-integration|supabase-project-operations)\.md/,
    'the credential leaf may not call back into its prerequisite or provider coordinators',
  );

  await verifyAppleServicePromptRoutes({ TEMPLATE_ROOT, CODEX_HOOK_PATH });

  process.stdout.write('Apple developer services selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`Apple developer services selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
