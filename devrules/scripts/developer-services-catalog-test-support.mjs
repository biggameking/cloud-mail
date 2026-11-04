// Explicit catalog fixture data and temporary workspace construction; no tests run on import.
import path from 'node:path';
import { writeJson } from './devrules-lib/selftest-utils.mjs';

function automationProfile(accountRef, provider) {
  return {
    profileId: `${accountRef}:mcp-readonly`,
    method: 'mcp-oauth',
    toolName: provider,
    endpoint: provider === 'supabase' ? 'https://mcp.supabase.com/mcp' : 'https://mcp.cloudflare.com/mcp',
    credentialRef: `Test credential profile: ${accountRef}`,
    defaultMode: 'read-only',
    writesRequireExplicitApproval: true,
    expectedIdentity: { landmark: `${accountRef}-identity` },
    status: 'verified',
    lastVerified: '2026-07-14T00:00:00.000Z',
  };
}

export function account(accountRef) {
  const provider = accountRef.split(':')[0];
  return {
    schemaVersion: 1,
    recordType: 'developer-service-account',
    accountRef,
    provider,
    displayName: accountRef,
    owner: 'selftest',
    plan: { name: 'test', quotaPolicy: 'Selftest fixture only.' },
    identity: { landmark: `${accountRef}-identity` },
    login: { profileRef: `Selftest profile: ${accountRef}`, notes: 'No credential values.' },
    automationProfiles: [automationProfile(accountRef, provider)],
    status: 'active',
    lastVerified: '2026-07-14T00:00:00.000Z',
  };
}

function supabaseBinding(profileId, accountRef, isDefault) {
  return {
    bindingId: `supabase-profile-${profileId.toLowerCase()}`,
    provider: 'supabase',
    accountRef,
    environment: 'production',
    role: 'alternative',
    status: 'active',
    target: {
      kind: 'supabase-project',
      name: `Profile ${profileId}`,
      identifiers: [
        { kind: 'project-ref', sourceRef: `.env.local:PROFILE_${profileId}_PROJECT_REF` },
        { kind: 'api-url', sourceRef: `.env.local:PROFILE_${profileId}_SUPABASE_URL` },
      ],
    },
    selection: {
      group: 'application-database',
      mode: 'operator-selected',
      selector: { type: 'environment-variable', name: 'ACTIVE_SUPABASE_PROFILE', value: profileId },
      default: isDefault,
      dataRelationship: 'independent',
      switchProcedure: `node scripts/apply-supabase-profile.mjs --active=${profileId}`,
      compatibilityRequirements: ['Both profiles run compatible migrations before switching.'],
    },
    dataAuthority: {
      mode: 'authoritative-when-selected',
      migrationSource: 'supabase/migrations',
      notes: `Profile ${profileId} owns writes while selected.`,
    },
    resources: [],
    environmentContract: [
      {
        name: `PROFILE_${profileId}_PROJECT_REF`,
        classification: 'identity',
        sourceRef: `.env.local:PROFILE_${profileId}_PROJECT_REF`,
        consumers: ['profile-adapter', 'release-guard'],
        required: true,
        status: 'verified',
      },
      {
        name: `PROFILE_${profileId}_SUPABASE_SECRET_KEY`,
        classification: 'privileged-secret',
        sourceRef: `Encrypted secret manager: ${accountRef} / profile-${profileId}`,
        consumers: ['profile-adapter'],
        required: true,
        status: 'verified',
      },
    ],
    automation: [
      {
        profileRef: `${accountRef}:mcp-readonly`,
        scope: 'project',
        defaultMode: 'read-only',
        expectedIdentity: [{ kind: 'project-ref', sourceRef: `.env.local:PROFILE_${profileId}_PROJECT_REF` }],
        status: 'verified',
      },
    ],
    lastVerified: '2026-07-14T00:00:00.000Z',
  };
}

export function sampleAppInventory() {
  return {
    schemaVersion: 1,
    recordType: 'developer-services-project',
    project: { id: 'sample-app', repository: 'SampleApp', displayName: 'SampleApp', status: 'active' },
    serviceBindings: [
      supabaseBinding('A', 'supabase:owner-free-01', true),
      supabaseBinding('B', 'supabase:owner-free-02', false),
    ],
    lastReviewed: '2026-07-14',
  };
}

function cloudflareInventory() {
  return {
    schemaVersion: 1,
    recordType: 'developer-services-project',
    project: { id: 'web-app', repository: 'WebApp', displayName: 'Web App', status: 'active' },
    serviceBindings: [
      {
        bindingId: 'cloudflare-production',
        provider: 'cloudflare',
        accountRef: 'cloudflare:owner-free-01',
        environment: 'production',
        role: 'primary',
        status: 'active',
        target: {
          kind: 'cloudflare-worker',
          name: 'web-app',
          identifiers: [{ kind: 'worker-name', value: 'web-app' }],
        },
        dataAuthority: { mode: 'none', notes: 'Stateless Worker.' },
        resources: [],
        environmentContract: [
          {
            name: 'CLOUDFLARE_ACCOUNT_ID',
            classification: 'identity',
            sourceRef: '.env.local:CLOUDFLARE_ACCOUNT_ID',
            consumers: ['wrangler'],
            required: true,
            status: 'verified',
          },
        ],
        automation: [
          {
            profileRef: 'cloudflare:owner-free-01:mcp-readonly',
            scope: 'account',
            defaultMode: 'read-only',
            expectedIdentity: [{ kind: 'worker-name', value: 'web-app' }],
            status: 'verified',
          },
        ],
        lastVerified: '2026-07-14T00:00:00.000Z',
      },
    ],
    lastReviewed: '2026-07-14',
  };
}

export async function createFixture(root) {
  const accountsDir = path.join(root, 'devrules', 'registry', 'developer-account-records');
  await writeJson(path.join(accountsDir, 'supabase-a.json'), account('supabase:owner-free-01'));
  await writeJson(path.join(accountsDir, 'supabase-b.json'), account('supabase:owner-free-02'));
  await writeJson(path.join(accountsDir, 'supabase-spare.json'), account('supabase:spare-free-03'));
  await writeJson(path.join(accountsDir, 'cloudflare.json'), account('cloudflare:owner-free-01'));
  await writeJson(
    path.join(root, 'SampleApp', 'devrules', 'memory', 'developer-services-inventory.json'),
    sampleAppInventory(),
  );
  await writeJson(
    path.join(root, 'WebApp', 'devrules', 'memory', 'developer-services-inventory.json'),
    cloudflareInventory(),
  );
  return accountsDir;
}

