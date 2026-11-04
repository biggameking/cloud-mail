import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { createCredentialBackend } from './developer-service-credential-backends.mjs';
import { validateDeveloperServiceAccount } from './developer-services-validation.mjs';
import { writeJson } from './selftest-utils.mjs';

const execFileAsync = promisify(execFile);

export const PROFILE_ID = 'cloudflare:selftest-account:api';
export const SOURCE_VARIABLE = 'DEVRULES_CREDENTIAL_SELFTEST_SOURCE';
export const TARGET_VARIABLE = 'DEVRULES_CREDENTIAL_SELFTEST_TARGET';
export const FIXTURE_VALUE = 'fixture-value-not-a-real-credential';

export function credentialReference(overrides = {}) {
  return {
    schemaVersion: 1,
    credentialId: 'cloudflare:selftest-account:project-api',
    storage: {
      backend: 'runtime-environment',
      locator: SOURCE_VARIABLE,
    },
    activation: {
      defaultMode: 'process-env',
      allowedModes: ['process-env', 'materialized-env-file'],
      environmentVariable: TARGET_VARIABLE,
    },
    ...overrides,
  };
}

export function accountRecord() {
  return {
    schemaVersion: 1,
    recordType: 'developer-service-account',
    accountRef: 'cloudflare:selftest-account',
    provider: 'cloudflare',
    displayName: 'Credential selftest account',
    owner: 'selftest',
    identity: {
      accountId: 'selftest-account-id',
    },
    automationProfiles: [
      {
        profileId: PROFILE_ID,
        method: 'rest-api',
        priority: 10,
        toolName: 'selftest API',
        credentialRef: credentialReference(),
        capabilities: ['identity-readback'],
        fallbackFor: [],
        defaultMode: 'read-only',
        writesRequireExplicitApproval: true,
        expectedIdentity: {
          accountId: 'selftest-account-id',
        },
        status: 'verified',
        lastVerified: '2026-07-23',
      },
    ],
    status: 'active',
    lastVerified: '2026-07-23',
  };
}

export async function testKeychainAdapterContract() {
  const reference = credentialReference({
    storage: { backend: 'system-keychain' },
  });
  const calls = [];
  const backend = createCredentialBackend(reference, {
    platform: 'darwin',
    spawnSyncImpl(command, args) {
      calls.push({ command, args });
      if (args[0] === 'find-generic-password') {
        return { status: 44, stdout: '', stderr: 'could not be found' };
      }
      return { status: 0, stdout: '', stderr: '' };
    },
  });
  await backend.storeInteractive();
  const storeCall = calls.find((entry) => entry.args[0] === 'add-generic-password');
  assert.ok(storeCall);
  assert.equal(storeCall.command, '/usr/bin/security');
  assert.equal(storeCall.args.at(-1), '-w');
  assert.equal(storeCall.args.includes(FIXTURE_VALUE), false);

  const existingBackend = createCredentialBackend(reference, {
    platform: 'darwin',
    spawnSyncImpl(command, args) {
      if (args[0] === 'find-generic-password') {
        return { status: 0, stdout: '', stderr: '' };
      }
      assert.fail(`existing credential must not run ${command} ${args.join(' ')}`);
    },
  });
  await assert.rejects(existingBackend.storeInteractive(), /already exists/);

  const encoded = Buffer.from(
    'fixture-multiline-one\nfixture-multiline-two\n',
    'utf8',
  ).toString('base64');
  const encodedBackend = createCredentialBackend(credentialReference({
    storage: {
      backend: 'system-keychain',
      encoding: 'base64',
    },
  }), {
    platform: 'darwin',
    spawnSyncImpl(command, args) {
      assert.equal(command, '/usr/bin/security');
      assert.equal(args.includes('-w'), true);
      return { status: 0, stdout: `${encoded}\n`, stderr: '' };
    },
  });
  assert.equal(
    await encodedBackend.read(),
    'fixture-multiline-one\nfixture-multiline-two\n',
  );

  const aliasCalls = [];
  const aliasedBackend = createCredentialBackend(credentialReference({
    storage: {
      backend: 'system-keychain',
      encoding: 'base64',
      locator: 'keychain-account:cloudflare:legacy-account:api',
    },
  }), {
    platform: 'darwin',
    spawnSyncImpl(command, args) {
      aliasCalls.push({ command, args });
      return { status: 0, stdout: `${encoded}\n`, stderr: '' };
    },
  });
  assert.equal(aliasedBackend.canStore, false);
  assert.equal((await aliasedBackend.status()).state, 'present');
  assert.equal(await aliasedBackend.read(), 'fixture-multiline-one\nfixture-multiline-two\n');
  assert.equal(aliasCalls.every((entry) => entry.args.includes('cloudflare:legacy-account:api')), true);
  await assert.rejects(aliasedBackend.storeInteractive(), /alias locators are read-only/);

  const invalidUtf8Backend = createCredentialBackend(credentialReference({
    storage: {
      backend: 'system-keychain',
      encoding: 'base64',
    },
  }), {
    platform: 'darwin',
    spawnSyncImpl() {
      return { status: 0, stdout: '/w==\n', stderr: '' };
    },
  });
  await assert.rejects(invalidUtf8Backend.read(), /not valid UTF-8 text/);
}

export async function testGitHubCliProfileAdapterContract() {
  const reference = credentialReference({
    storage: {
      backend: 'tool-profile',
      locator: 'gh:github.com:selftest-user',
    },
    activation: {
      defaultMode: 'process-env',
      allowedModes: ['process-env'],
      environmentVariable: 'GH_TOKEN',
      toolProfileRef: 'gh:github.com:selftest-user',
    },
  });
  const calls = [];
  const backend = createCredentialBackend(reference, {
    environment: {
      PATH: process.env.PATH,
      GH_TOKEN: 'ambient-token-must-not-win',
      GITHUB_TOKEN: 'ambient-github-token-must-not-win',
    },
    spawnSyncImpl(command, args, options) {
      calls.push({ command, args, options });
      return { status: 0, stdout: `${FIXTURE_VALUE}\n`, stderr: '' };
    },
  });
  assert.equal((await backend.status()).state, 'present');
  assert.equal(await backend.read(), FIXTURE_VALUE);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.command, 'gh');
    assert.deepEqual(call.args, [
      'auth',
      'token',
      '--hostname',
      'github.com',
      '--user',
      'selftest-user',
    ]);
    assert.equal(call.options.env.GH_TOKEN, undefined);
    assert.equal(call.options.env.GITHUB_TOKEN, undefined);
  }

  const missingBackend = createCredentialBackend(reference, {
    spawnSyncImpl() {
      return {
        status: 1,
        stdout: '',
        stderr: 'no oauth token found for github.com account selftest-user',
      };
    },
  });
  assert.equal((await missingBackend.status()).state, 'absent');
  await assert.rejects(missingBackend.read(), /failed with exit code 1/);

  const malformed = credentialReference({
    storage: {
      backend: 'tool-profile',
      locator: 'gh:missing-login',
    },
    activation: {
      defaultMode: 'process-env',
      allowedModes: ['process-env'],
      environmentVariable: 'GH_TOKEN',
    },
  });
  assert.throws(
    () => createCredentialBackend(malformed),
    /gh:<hostname>:<login>/,
  );
}

export async function testAppleSecureArtifactAdapterContract(root) {
  const keyId = 'SELFTEST01';
  const reference = credentialReference({
    credentialId: 'apple:selftest-account:asc-api-private-key',
    storage: {
      backend: 'external-secret-manager',
      locator: `codex-secure-artifact:apple-signing:key-id:${keyId}`,
      encoding: 'utf8',
    },
    activation: {
      defaultMode: 'protected-file',
      allowedModes: ['protected-file'],
      environmentVariable: 'APP_STORE_CONNECT_PRIVATE_KEY_PATH',
    },
  });
  const secureRoot = path.join(root, 'apple-signing');
  const backend = createCredentialBackend(reference, { secureArtifactRoot: secureRoot });
  assert.equal((await backend.status()).state, 'absent');

  await fs.mkdir(secureRoot, { recursive: true, mode: 0o700 });
  const keyPath = path.join(secureRoot, `AuthKey_${keyId}.p8`);
  await fs.writeFile(keyPath, FIXTURE_VALUE, { mode: 0o600 });
  assert.equal((await backend.status()).state, 'present');
  assert.equal(await backend.read(), FIXTURE_VALUE);

  if (process.platform !== 'win32') {
    await fs.chmod(keyPath, 0o644);
    assert.equal((await backend.status()).state, 'misconfigured');
  }
}

export async function testUnifiedCli(accountsDir, repo, mainCli) {
  await writeJson(path.join(accountsDir, 'cloudflare.json'), accountRecord());
  const environment = {
    ...process.env,
    [SOURCE_VARIABLE]: FIXTURE_VALUE,
  };
  const dryRun = await execFileAsync(process.execPath, [
    mainCli,
    'services',
    'credential',
    'exec',
    '--profile',
    PROFILE_ID,
    '--accounts',
    accountsDir,
    '--json',
    '--',
    process.execPath,
    '--version',
  ], { env: environment });
  const dryRunResult = JSON.parse(dryRun.stdout);
  assert.equal(dryRunResult.action, 'planned');
  assert.equal(dryRunResult.environmentVariable, undefined);
  assert.equal(dryRunResult.command, undefined);
  assert.equal(dryRunResult.commandPrepared, true);
  assert.equal(dryRun.stdout.includes(TARGET_VARIABLE), false);
  assert.equal(dryRun.stdout.includes(FIXTURE_VALUE), false);

  const marker = path.join(repo, 'cli-exec-marker');
  await execFileAsync(process.execPath, [
    mainCli,
    'services',
    'credential',
    'exec',
    '--profile',
    PROFILE_ID,
    '--accounts',
    accountsDir,
    '--cwd',
    repo,
    '--apply',
    '--',
    process.execPath,
    '-e',
    [
      "const fs=require('node:fs');",
      `if(process.env.${TARGET_VARIABLE} !== '${FIXTURE_VALUE}') process.exit(19);`,
      "fs.writeFileSync(process.argv[1],'cli-injected');",
    ].join(''),
    marker,
  ], { env: environment });
  assert.equal(await fs.readFile(marker, 'utf8'), 'cli-injected');

  const envFile = path.join(repo, '.env.local');
  await fs.writeFile(envFile, `${SOURCE_VARIABLE}='${FIXTURE_VALUE}'\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  if (process.platform !== 'win32') await fs.chmod(envFile, 0o600);
  const envFileMarker = path.join(repo, 'cli-env-file-marker');
  const environmentWithoutSource = { ...process.env };
  delete environmentWithoutSource[SOURCE_VARIABLE];
  await execFileAsync(process.execPath, [
    mainCli,
    'services',
    'credential',
    'exec',
    '--profile',
    PROFILE_ID,
    '--accounts',
    accountsDir,
    '--repo',
    repo,
    '--credential-env-file=.env.local',
    '--cwd',
    repo,
    '--apply',
    '--',
    process.execPath,
    '-e',
    [
      "const fs=require('node:fs');",
      `if(process.env.${TARGET_VARIABLE} !== '${FIXTURE_VALUE}') process.exit(21);`,
      `if(process.env.${SOURCE_VARIABLE} !== undefined) process.exit(22);`,
      "fs.writeFileSync(process.argv[1],'env-file-injected');",
    ].join(''),
    envFileMarker,
  ], { env: environmentWithoutSource });
  assert.equal(await fs.readFile(envFileMarker, 'utf8'), 'env-file-injected');
  await fs.rm(envFile);

  if (process.platform === 'win32') {
    await assert.rejects(
      execFileAsync(process.execPath, [
        mainCli,
        'services',
        'credential',
        'materialize-env',
        '--profile',
        PROFILE_ID,
        '--accounts',
        accountsDir,
        '--repo',
        repo,
        '--output',
        '.env.local',
        '--apply',
      ], { env: environment }),
      /unsupported on Windows/,
    );
    return;
  }

  const materialized = await execFileAsync(process.execPath, [
    mainCli,
    'services',
    'credential',
    'materialize-env',
    '--profile',
    PROFILE_ID,
    '--accounts',
    accountsDir,
    '--repo',
    repo,
    '--output',
    '.env.local',
    '--apply',
    '--json',
  ], { env: environment });
  assert.equal(JSON.parse(materialized.stdout).action, 'materialized');
  assert.equal((await fs.stat(path.join(repo, '.env.local'))).mode & 0o777, 0o600);

  const cleared = await execFileAsync(process.execPath, [
    mainCli,
    'services',
    'credential',
    'clear-env',
    '--profile',
    PROFILE_ID,
    '--accounts',
    accountsDir,
    '--repo',
    repo,
    '--output',
    '.env.local',
    '--apply',
    '--json',
  ], { env: environment });
  assert.equal(JSON.parse(cleared.stdout).action, 'cleared');
  assert.equal(
    await fs.access(path.join(repo, '.env.local')).then(() => true).catch(() => false),
    false,
  );
}

export async function testValidationBoundaries() {
  const mismatched = accountRecord();
  mismatched.automationProfiles[0].credentialRef.credentialId = 'cloudflare:another-account:api';
  assert.equal(
    validateDeveloperServiceAccount(mismatched).errors
      .some((entry) => entry.code === 'CREDENTIAL_ACCOUNT_NAMESPACE'),
    true,
  );

  const invalidEncoding = accountRecord();
  invalidEncoding.automationProfiles[0].credentialRef.storage.encoding = 'plaintext';
  assert.equal(
    validateDeveloperServiceAccount(invalidEncoding).errors
      .some((entry) => entry.code === 'INVALID_CREDENTIAL_REF'),
    true,
  );

  const reservedEnvironment = accountRecord();
  reservedEnvironment.automationProfiles[0].credentialRef.activation.environmentVariable = 'Path';
  assert.equal(
    validateDeveloperServiceAccount(reservedEnvironment).errors
      .some((entry) => entry.code === 'INVALID_CREDENTIAL_REF'),
    true,
  );

  const unsupported = createCredentialBackend(
    credentialReference({ storage: { backend: 'system-keychain' } }),
    { platform: 'linux' },
  );
  assert.equal((await unsupported.status()).state, 'unsupported');
}
