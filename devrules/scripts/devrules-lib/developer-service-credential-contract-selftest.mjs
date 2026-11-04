import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { validateDeveloperServiceAccount } from './developer-services-validation.mjs';

export async function testCredentialAutomationContract(templateRoot) {
  const read = (...segments) => fs.readFile(path.join(templateRoot, ...segments), 'utf8');
  const workflow = await read(
    'workflows',
    'developer-service-api-credential-automation.md',
  );
  assert.match(workflow, /This is a leaf workflow/);
  assert.match(workflow, /capture-ready → stored → activated → returned/);
  assert.match(workflow, /never selects a provider, account, project/);
  assert.match(workflow, /devrules services credential store --profile <profile-id> --apply/);
  assert.match(workflow, /one deliberate account-holder\s+transfer/);
  assert.match(workflow, /Optional `\.env\.local` Compatibility/);
  assert.match(
    workflow,
    /The caller must still perform the provider's bounded identity\/target readback/,
  );
  assert.doesNotMatch(
    workflow,
    /(?:apple-developer-api-automation|cloudflare-project-operations|git-multi-device-sync|revenuecat-integration|supabase-project-operations)\.md/,
    'the credential leaf must not dispatch to a provider workflow',
  );

  const accountTemplate = JSON.parse(await read(
    'templates',
    'ops',
    'developer-service-account-record.json',
  ));
  const validation = validateDeveloperServiceAccount(accountTemplate, {
    filePath: 'templates/ops/developer-service-account-record.json',
  });
  assert.equal(validation.valid, true, JSON.stringify(validation.errors, null, 2));
  assert.equal(accountTemplate.automationProfiles[0].method, 'rest-api');
  assert.equal(accountTemplate.automationProfiles[1].method, 'browser');
  assert.equal(accountTemplate.automationProfiles[0].credentialRef.schemaVersion, 1);
  assert.equal(
    accountTemplate.automationProfiles[0].credentialRef.storage.backend,
    'system-keychain',
  );
  assert.equal(accountTemplate.automationProfiles[0].credentialRef.storage.encoding, 'utf8');
  assert.deepEqual(
    accountTemplate.automationProfiles[0].credentialRef.activation.allowedModes,
    ['process-env', 'materialized-env-file'],
  );
  assert.ok(
    accountTemplate.automationProfiles[0].priority
      < accountTemplate.automationProfiles[1].priority,
    'API automation must precede browser bootstrap',
  );

  const hooks = JSON.parse(await read('hooks', 'hooks.json'));
  const serviceHook = hooks.hooks.find(
    (entry) => entry.id === 'developer-service-configuration-governance',
  );
  assert.equal(
    serviceHook.read.some(
      (entry) => entry.target === 'devrules/workflows/developer-service-api-credential-automation.md',
    ),
    false,
    'the prerequisite hook must not dispatch directly to the credential leaf',
  );

  const configurationWorkflow = await read(
    'workflows',
    'developer-service-configuration-governance.md',
  );
  assert.match(configurationWorkflow, /This workflow is a prerequisite, not a coordinator/);
  assert.match(
    configurationWorkflow,
    /provider coordinator\s+may invoke `developer-service-api-credential-automation\.md` as a leaf/,
  );
  const workflowManagement = await read('rules', 'workflow-management.md');
  assert.match(workflowManagement, /Workflow Admission And Integration Test/);
  assert.match(workflowManagement, /Extending an existing owner is the default/);
  assert.match(
    workflowManagement,
    /Distinct trigger[\s\S]*Independent contract[\s\S]*Real reuse[\s\S]*Acyclic dispatch[\s\S]*Operational interface[\s\S]*Integration proof/,
  );

  const providerContracts = Object.fromEntries(await Promise.all([
    'cloudflare-project-operations',
    'git-multi-device-sync',
    'revenuecat-integration',
    'supabase-project-operations',
  ].map(async (name) => [name, await read('workflows', `${name}.md`)])));
  assert.match(providerContracts['cloudflare-project-operations'], /Account API token[\s\S]*additional narrower tokens may be\s+created through the API/);
  assert.match(providerContracts['cloudflare-project-operations'], /`401`, `403`[\s\S]*not a reason to switch to the Dashboard/);
  assert.match(providerContracts['supabase-project-operations'], /Supabase PAT is a long-lived user credential/);
  assert.match(providerContracts['supabase-project-operations'], /Prefer scoped, short-lived OAuth2/);
  assert.match(providerContracts['revenuecat-integration'], /V2 secret API key[\s\S]*OAuth access\/refresh token/);
  assert.match(providerContracts['revenuecat-integration'], /`401`, `403`[\s\S]*not a browser fallback/);
  assert.match(providerContracts['git-multi-device-sync'], /installation access tokens are short-lived derived credentials[\s\S]*one hour/);
  assert.match(providerContracts['git-multi-device-sync'], /PAT creation\/one-time reveal/);
}
