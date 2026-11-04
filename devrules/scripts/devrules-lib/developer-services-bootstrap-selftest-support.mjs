import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  validateDeveloperServiceAccount,
  validateDeveloperServicesProject,
} from './developer-services-validation.mjs';

function account(accountRef) {
  const provider = accountRef.split(':')[0];
  return {
    schemaVersion: 1,
    recordType: 'developer-service-account',
    accountRef,
    provider,
    displayName: accountRef,
    owner: 'selftest',
    identity: { landmark: `${accountRef}-identity` },
    automationProfiles: [
      {
        profileId: `${accountRef}:api`,
        method: 'rest-api',
        credentialRef: `Selftest API profile: ${accountRef}`,
        defaultMode: 'read-only',
        writesRequireExplicitApproval: true,
        status: 'verified',
      },
    ],
    status: 'active',
  };
}

function testBrowserProfileValidation() {
  const missingBrowserRuntime = account('supabase:browser-runtime-missing');
  missingBrowserRuntime.automationProfiles.push({
    profileId: 'supabase:browser-runtime-missing:dashboard',
    method: 'browser',
    credentialRef: 'Supabase browser profile: missing metadata',
    defaultMode: 'read-only',
    writesRequireExplicitApproval: true,
    status: 'configured',
  });
  assert.equal(
    validateDeveloperServiceAccount(missingBrowserRuntime).errors
      .some((entry) => entry.code === 'BROWSER_RUNTIME_REQUIRED'),
    true,
  );

  const chromeProfileMissingRef = account('cloudflare:chrome-profile-missing');
  chromeProfileMissingRef.automationProfiles.push({
    profileId: 'cloudflare:chrome-profile-missing:dashboard',
    method: 'browser',
    credentialRef: 'Cloudflare browser profile: exact Chrome profile missing',
    browser: {
      lane: 'chrome',
      sessionRef: 'Chrome session: cloudflare:chrome-profile-missing',
      humanGates: ['passkey-or-biometric'],
      resumePolicy: 'pause-and-resume',
    },
    defaultMode: 'read-only',
    writesRequireExplicitApproval: true,
    status: 'verified',
  });
  assert.equal(
    validateDeveloperServiceAccount(chromeProfileMissingRef).errors
      .some((entry) => entry.code === 'REQUIRED_TEXT' && entry.message.includes('profileRef')),
    true,
  );
}

function testBootstrapValidation() {
  const invalidBootstrap = {
    schemaVersion: 1,
    recordType: 'developer-services-project',
    project: { id: 'unbound-project', repository: 'UnboundProject', displayName: 'Unbound Project', status: 'draft' },
    bootstrap: {
      status: 'discovering',
      discoveryOrder: ['in-app-browser', 'manual-account-holder'],
      pendingProviders: ['supabase'],
      lastAttempt: null,
      nextAction: 'Inspect project-local evidence.',
    },
    serviceBindings: [],
    lastReviewed: null,
  };
  assert.equal(
    validateDeveloperServicesProject(invalidBootstrap).errors
      .some((entry) => entry.code === 'BOOTSTRAP_DISCOVERY_ORDER_INVALID'),
    true,
  );
}

export async function testDeveloperServicesBootstrapContract(templateRoot) {
  testBrowserProfileValidation();
  testBootstrapValidation();

  const workflow = await fs.readFile(
    path.join(templateRoot, 'workflows', 'developer-service-configuration-governance.md'),
    'utf8',
  );
  assert.match(workflow, /Missing Or Unresolved Binding Bootstrap/);
  assert.match(workflow, /project-local evidence[\s\S]*Recorded API or CLI[\s\S]*Selected browser lane[\s\S]*Exact Chrome fallback for other sites[\s\S]*Manual account-holder handoff/i);
  assert.match(workflow, /account-paired Chrome directly\s+for ChatGPT web/);
  assert.match(workflow, /in-app browser first for other sites/);
  assert.match(workflow, /fallback gate\s+proves an in-app capability gap or an exact non-transferable Chrome session/);
  assert.match(workflow, /never guess a default, recent, or ambient profile/);
  assert.match(workflow, /skip `in-app-browser` for ChatGPT web/);
  assert.match(workflow, /Passkey, Touch ID, MFA, CAPTCHA/);

  for (const relativePath of [
    'scripts/developer-services-registry.README.md',
    'templates/ops/developer-services-inventory.md',
  ]) {
    const guidance = await fs.readFile(path.join(templateRoot, relativePath), 'utf8');
    assert.match(guidance, /ChatGPT web[\s\S]*Chrome[\s\S]*current Codex login/);
    assert.match(guidance, /skip `in-app-browser`/);
    assert.match(guidance, /other sites[\s\S]*in-app[\s\S]*fallback/i);
  }

  const accountTemplate = JSON.parse(await fs.readFile(
    path.join(templateRoot, 'templates', 'ops', 'developer-service-account-record.json'),
    'utf8',
  ));
  const browserProfiles = accountTemplate.automationProfiles.filter((profile) => profile.method === 'browser');
  assert.deepEqual(browserProfiles.map((profile) => profile.browser.lane), ['in-app-browser', 'chrome']);
  assert.equal(browserProfiles[0].browser.resumePolicy, 'pause-and-resume');
  assert.match(browserProfiles[1].browser.profileRef, /exact-recorded-chrome-profile-reference/);
}
