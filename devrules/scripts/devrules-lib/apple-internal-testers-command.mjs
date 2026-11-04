import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { loadDeveloperServiceAccounts } from './developer-services-registry.mjs';
import { createAppStoreConnectClient } from './apple-internal-testers-api.mjs';
import { syncAppleInternalTester } from './apple-internal-testers.mjs';
import { validateCredentialReference } from './developer-service-credential-reference.mjs';

const SECURE_ARTIFACT_LOCATOR_PREFIX = 'codex-secure-artifact:apple-signing:key-id:';

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function permissions(stat) {
  return stat.mode & 0o777;
}

async function resolveAccountsDir(options) {
  return path.resolve(
    options.accounts
      || path.join(options.templateRoot, 'registry', 'developer-account-records'),
  );
}

async function resolveAccount(options) {
  if (!hasText(options.account)) throw new Error('apple internal-testers sync requires --account <account-ref>');
  const accounts = await loadDeveloperServiceAccounts(await resolveAccountsDir(options));
  if (accounts.errors.length > 0) {
    throw new Error(`developer account registry is invalid: ${accounts.errors.map((entry) => entry.message).join('; ')}`);
  }
  const account = accounts.accountsByRef.get(String(options.account));
  if (!account) throw new Error(`developer account record not found: ${options.account}`);
  if (account.record.provider !== 'apple') throw new Error(`${options.account} is not an Apple account`);
  return account.record;
}

function resolveProfile(account, options) {
  const profiles = (account.automationProfiles || []).filter((profile) => (
    ['rest-api', 'cli'].includes(profile.method)
    && profile.capabilities?.includes('testflight')
    && profile.status !== 'retired'
  ));
  const profile = options.profile
    ? profiles.find((entry) => entry.profileId === options.profile)
    : profiles.sort((left, right) => left.priority - right.priority)[0];
  if (!profile) throw new Error('no App Store Connect API profile with TestFlight capability was found');
  const validation = validateCredentialReference(profile.credentialRef);
  if (!validation.valid) {
    throw new Error(`Apple API profile credentialRef is not executable: ${validation.errors.join('; ')}`);
  }
  return profile;
}

async function resolvePrivateKey(profile) {
  const keyId = String(profile.expectedIdentity?.keyId || '');
  const locator = String(profile.credentialRef?.storage?.locator || '');
  if (locator !== `${SECURE_ARTIFACT_LOCATOR_PREFIX}${keyId}`) {
    throw new Error('Apple API credential must use the canonical key-id secure-artifact locator');
  }
  const secureRoot = path.join(os.homedir(), '.codex', 'secure-artifacts', 'apple-signing');
  const rootStat = await fs.lstat(secureRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || permissions(rootStat) !== 0o700) {
    throw new Error('canonical Apple signing directory must be a non-symlink directory with mode 700');
  }
  const entries = await fs.readdir(secureRoot, { withFileTypes: true });
  const candidates = entries.filter((entry) => (
    entry.isFile()
    && entry.name.endsWith('.p8')
    && entry.name.includes(keyId)
  ));
  if (candidates.length !== 1) {
    throw new Error(`canonical Apple API key lookup must resolve exactly once for key ID ${keyId}`);
  }
  const keyPath = path.join(secureRoot, candidates[0].name);
  const keyStat = await fs.lstat(keyPath);
  if (!keyStat.isFile() || keyStat.isSymbolicLink() || permissions(keyStat) !== 0o600) {
    throw new Error('canonical Apple API key must be a non-symlink regular file with mode 600');
  }
  return fs.readFile(keyPath, 'utf8');
}

function resolveEmail(options) {
  if (hasText(options.email)) return String(options.email).trim();
  const variable = String(options['email-env'] || 'DEVRULES_APPLE_INTERNAL_TESTER_EMAIL');
  const value = process.env[variable];
  if (!hasText(value)) {
    throw new Error(`provide --email <address> or protected runtime variable ${variable}`);
  }
  return value.trim();
}

export async function runAppleInternalTestersCommand(action, options = {}) {
  if (action !== 'sync') throw new Error(`unknown apple internal-testers action: ${action}`);
  const account = await resolveAccount(options);
  const profile = resolveProfile(account, options);
  const privateKey = await resolvePrivateKey(profile);
  const issuerId = String(profile.expectedIdentity?.issuerId || account.identity?.issuerId || '');
  const keyId = String(profile.expectedIdentity?.keyId || '');
  if (!issuerId || !keyId) throw new Error('Apple API profile is missing issuer ID or key ID');
  const client = createAppStoreConnectClient({ issuerId, keyId, privateKey });
  return syncAppleInternalTester({
    client,
    email: resolveEmail(options),
    apply: options.apply === true,
    resend: options.resend === true,
    groupName: String(options['group-name'] || account.internalTesting?.defaultGroupName || 'Internal Testers'),
    accountRef: account.accountRef,
  });
}

export function appleInternalTestersCommandFailed(result) {
  return ['blocked', 'partial'].includes(result.status);
}

export function renderAppleInternalTestersResult(data) {
  const lines = [
    `Apple internal tester sync: ${data.status}`,
    `Tester: ${data.tester.email} (${data.tester.userId})`,
    `Apps: ${data.apps.length}`,
  ];
  for (const app of data.apps) {
    lines.push(
      `- ${app.app.name}: ${app.membership}; invitation=${app.invitation}; group=${app.group?.name || 'unresolved'}`,
    );
    for (const error of app.errors) lines.push(`  error: ${error}`);
  }
  if (!data.applied) lines.push('Dry-run only; add --apply to mutate App Store Connect.');
  return lines.join('\n');
}
