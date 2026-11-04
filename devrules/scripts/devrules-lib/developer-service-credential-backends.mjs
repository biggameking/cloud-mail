import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { validateCredentialReference } from './developer-service-credential-reference.mjs';

export const MACOS_KEYCHAIN_SERVICE = 'devrules.developer-service-credentials.v1';
const GITHUB_CLI_PROFILE_PREFIX = 'gh:';
const MACOS_KEYCHAIN_ACCOUNT_PREFIX = 'keychain-account:';
const CODEX_APPLE_SECURE_ARTIFACT_PREFIX = 'codex-secure-artifact:apple-signing:key-id:';

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function cleanSecurityOutput(value) {
  const text = String(value || '');
  if (text.endsWith('\r\n')) return text.slice(0, -2);
  if (text.endsWith('\n')) return text.slice(0, -1);
  return text;
}

function decodeStoredPayload(value, reference) {
  if ((reference.storage.encoding || 'utf8') === 'utf8') return value;
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error(`credential ${reference.credentialId} is not valid single-line base64`);
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length === 0) throw new Error(`credential ${reference.credentialId} decodes to an empty value`);
  const text = decoded.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(decoded)) {
    throw new Error(`credential ${reference.credentialId} base64 payload is not valid UTF-8 text`);
  }
  return text;
}

function assertSuccessfulProcess(result, operation) {
  if (result?.error?.code === 'ETIMEDOUT') {
    throw new Error(`${operation} timed out; stop after this one credential authorization attempt`);
  }
  if (result?.error) throw new Error(`${operation} failed to start: ${result.error.message}`);
  if (result?.status !== 0) {
    throw new Error(`${operation} failed with exit code ${result?.status ?? 'unknown'}; no retry was attempted`);
  }
}

function keychainItemMissing(result) {
  return result?.status === 44
    || /could not be found|item not found|The specified item could not be found/i.test(String(result?.stderr || ''));
}

function githubCliProfile(reference) {
  const locator = String(
    reference.storage.locator || reference.activation.toolProfileRef || '',
  ).trim();
  if (!locator.startsWith(GITHUB_CLI_PROFILE_PREFIX)) return null;
  const segments = locator.slice(GITHUB_CLI_PROFILE_PREFIX.length).split(':');
  if (segments.length !== 2 || !hasText(segments[0]) || !hasText(segments[1])) {
    throw new Error(
      `GitHub CLI tool profile locator must use gh:<hostname>:<login>: ${locator || '(missing)'}`,
    );
  }
  return {
    hostname: segments[0],
    login: segments[1],
    locator,
  };
}

function githubCliEnvironment(environment = process.env) {
  const result = { ...environment };
  delete result.GH_TOKEN;
  delete result.GITHUB_TOKEN;
  return result;
}

function githubCliCredentialMissing(result) {
  return /no oauth token found|not logged into any github hosts|not logged in to .* account/i
    .test(String(result?.stderr || ''));
}

function createGitHubCliProfileBackend(reference, profile, options = {}) {
  const spawn = options.spawnSyncImpl || spawnSync;
  const timeout = options.keychainTimeoutMs || 60_000;
  const ghCommand = options.ghCommand || 'gh';

  function readProfileToken() {
    return spawn(ghCommand, [
      'auth',
      'token',
      '--hostname',
      profile.hostname,
      '--user',
      profile.login,
    ], {
      encoding: 'utf8',
      env: githubCliEnvironment(options.environment),
      timeout,
      windowsHide: true,
    });
  }

  return {
    kind: 'tool-profile',
    canStore: false,
    async status() {
      const result = readProfileToken();
      if (result?.status === 0 && hasText(cleanSecurityOutput(result.stdout))) {
        return {
          state: 'present',
          detail: `resolved from GitHub CLI profile ${profile.locator}`,
        };
      }
      if (githubCliCredentialMissing(result)) {
        return {
          state: 'absent',
          detail: `GitHub CLI profile is not authenticated: ${profile.locator}`,
        };
      }
      if (result?.error?.code === 'ETIMEDOUT') {
        return {
          state: 'blocked',
          detail: 'GitHub CLI credential status timed out; no retry was attempted',
        };
      }
      return {
        state: 'blocked',
        detail: `GitHub CLI credential status failed with exit code ${result?.status ?? 'unknown'}; no retry was attempted`,
      };
    },
    async storeInteractive() {
      throw new Error(
        `tool-profile is written through GitHub CLI; run gh auth login for ${profile.hostname} account ${profile.login}`,
      );
    },
    async read() {
      const result = readProfileToken();
      assertSuccessfulProcess(result, 'GitHub CLI credential read');
      const secret = cleanSecurityOutput(result.stdout);
      if (!secret) throw new Error(`GitHub CLI profile credential is empty: ${profile.locator}`);
      return decodeStoredPayload(secret, reference);
    },
  };
}

function createMacOSKeychainBackend(reference, options = {}) {
  const platform = options.platform || process.platform;
  const spawn = options.spawnSyncImpl || spawnSync;
  const timeout = options.keychainTimeoutMs || 60_000;
  const credentialId = reference.credentialId;
  const locator = String(reference.storage.locator || '').trim();
  if (locator && !locator.startsWith(MACOS_KEYCHAIN_ACCOUNT_PREFIX)) {
    throw new Error(`system-keychain locator must use ${MACOS_KEYCHAIN_ACCOUNT_PREFIX}<account>`);
  }
  const keychainAccount = locator
    ? locator.slice(MACOS_KEYCHAIN_ACCOUNT_PREFIX.length).trim()
    : credentialId;
  if (!keychainAccount) throw new Error('system-keychain locator account must not be empty');
  const aliasedAccount = keychainAccount !== credentialId;

  if (platform !== 'darwin') {
    return {
      kind: 'system-keychain',
      canStore: false,
      async status() {
        return {
          state: 'unsupported',
          detail: `system-keychain currently has a native adapter only on macOS; detected ${platform}`,
        };
      },
      async storeInteractive() {
        throw new Error(`system-keychain storage is unsupported on ${platform}; configure an approved external secret-manager or tool profile`);
      },
      async read() {
        throw new Error(`system-keychain retrieval is unsupported on ${platform}; configure an approved external secret-manager or tool profile`);
      },
    };
  }

  async function status() {
    const result = spawn('/usr/bin/security', [
      'find-generic-password',
      '-a',
      keychainAccount,
      '-s',
      MACOS_KEYCHAIN_SERVICE,
    ], {
      encoding: 'utf8',
      timeout,
      windowsHide: true,
    });
    if (result?.status === 0) return { state: 'present' };
    if (keychainItemMissing(result)) return { state: 'absent' };
    if (result?.error?.code === 'ETIMEDOUT') {
      return { state: 'blocked', detail: 'Keychain status timed out; no retry was attempted' };
    }
    return {
      state: 'blocked',
      detail: `Keychain status failed with exit code ${result?.status ?? 'unknown'}; no retry was attempted`,
    };
  }

  return {
    kind: 'system-keychain',
    canStore: !aliasedAccount,
    status,
    async storeInteractive({ replace = false, label = credentialId } = {}) {
      if (aliasedAccount) {
        throw new Error('system-keychain alias locators are read-only; migrate through the approved secret-safe custody workflow');
      }
      const current = await status();
      if (current.state === 'present' && !replace) {
        throw new Error(`credential ${credentialId} already exists; use a new credentialId or pass --replace for an explicitly authorized replacement`);
      }
      if (current.state === 'blocked') throw new Error(current.detail);
      const args = [
        'add-generic-password',
        ...(replace ? ['-U'] : []),
        '-a',
        credentialId,
        '-s',
        MACOS_KEYCHAIN_SERVICE,
        '-l',
        label,
        '-w',
      ];
      const result = spawn('/usr/bin/security', args, {
        stdio: 'inherit',
        timeout,
        windowsHide: true,
      });
      assertSuccessfulProcess(result, 'macOS Keychain credential store');
      return { state: 'present', replaced: current.state === 'present' };
    },
    async read() {
      const result = spawn('/usr/bin/security', [
        'find-generic-password',
        '-w',
        '-a',
        keychainAccount,
        '-s',
        MACOS_KEYCHAIN_SERVICE,
      ], {
        encoding: 'utf8',
        timeout,
        windowsHide: true,
      });
      assertSuccessfulProcess(result, 'macOS Keychain credential read');
      const secret = cleanSecurityOutput(result.stdout);
      if (!secret) throw new Error(`credential ${credentialId} is empty`);
      return decodeStoredPayload(secret, reference);
    },
  };
}

function createRuntimeEnvironmentBackend(reference, options = {}) {
  const environment = options.environment || process.env;
  const sourceVariable = reference.storage.locator;
  return {
    kind: 'runtime-environment',
    canStore: false,
    async status() {
      return {
        state: hasText(environment[sourceVariable]) ? 'present' : 'absent',
        detail: `resolved from protected runtime variable ${sourceVariable}`,
      };
    },
    async storeInteractive() {
      throw new Error('runtime-environment is injected by its external authority and cannot be written by devrules');
    },
    async read() {
      const secret = environment[sourceVariable];
      if (!hasText(secret)) throw new Error(`protected runtime variable is unavailable: ${sourceVariable}`);
      return decodeStoredPayload(secret, reference);
    },
  };
}

function createExternallyManagedBackend(reference) {
  return {
    kind: reference.storage.backend,
    canStore: false,
    async status() {
      return {
        state: 'externally-managed',
        detail: `use the configured ${reference.storage.backend} adapter at ${reference.storage.locator}`,
      };
    },
    async storeInteractive() {
      throw new Error(`${reference.storage.backend} must be written through its verified native adapter`);
    },
    async read() {
      throw new Error(`${reference.storage.backend} has no devrules value-returning adapter; use its tool profile directly`);
    },
  };
}

function createCodexAppleSecureArtifactBackend(reference, options = {}) {
  const keyId = reference.storage.locator.slice(CODEX_APPLE_SECURE_ARTIFACT_PREFIX.length);
  const platform = options.platform || process.platform;
  const supportsPosixPrivateModes = platform !== 'win32';
  const secureRoot = options.secureArtifactRoot || path.join(
    os.homedir(),
    '.codex',
    'secure-artifacts',
    'apple-signing',
  );

  function resolve() {
    let rootStat;
    try {
      rootStat = fs.lstatSync(secureRoot);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return { state: 'absent', detail: 'canonical Apple secure-artifact directory is absent' };
      }
      return { state: 'blocked', detail: 'canonical Apple secure-artifact directory cannot be inspected' };
    }
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || (supportsPosixPrivateModes && (rootStat.mode & 0o777) !== 0o700)) {
      return { state: 'misconfigured', detail: 'canonical Apple secure-artifact directory must be a non-symlink directory with mode 700' };
    }
    const candidates = fs.readdirSync(secureRoot, { withFileTypes: true }).filter((entry) => (
      entry.isFile() && entry.name.endsWith('.p8') && entry.name.includes(keyId)
    ));
    if (candidates.length === 0) {
      return { state: 'absent', detail: `no canonical Apple secure artifact matches key ID ${keyId}` };
    }
    if (candidates.length !== 1) {
      return { state: 'misconfigured', detail: `canonical Apple secure-artifact lookup matched ${candidates.length} files for key ID ${keyId}` };
    }
    const filePath = path.join(secureRoot, candidates[0].name);
    const fileStat = fs.lstatSync(filePath);
    if (!fileStat.isFile() || fileStat.isSymbolicLink() || (supportsPosixPrivateModes && (fileStat.mode & 0o777) !== 0o600)) {
      return { state: 'misconfigured', detail: 'canonical Apple secure artifact must be a non-symlink regular file with mode 600' };
    }
    return { state: 'present', detail: `resolved canonical Apple secure artifact for key ID ${keyId}`, filePath };
  }

  return {
    kind: reference.storage.backend,
    canStore: false,
    async status() {
      const { filePath: _filePath, ...status } = resolve();
      return status;
    },
    async storeInteractive() {
      throw new Error('canonical Apple secure artifacts must be imported through the approved secret-safe custody workflow');
    },
    async read() {
      const result = resolve();
      if (result.state !== 'present') throw new Error(result.detail);
      return decodeStoredPayload(fs.readFileSync(result.filePath, 'utf8'), reference);
    },
  };
}

export function createCredentialBackend(reference, options = {}) {
  const validation = validateCredentialReference(reference);
  if (!validation.valid) throw new Error(`invalid credentialRef: ${validation.errors.join('; ')}`);
  if (reference.storage.backend === 'system-keychain') {
    return createMacOSKeychainBackend(reference, options);
  }
  if (reference.storage.backend === 'runtime-environment') {
    return createRuntimeEnvironmentBackend(reference, options);
  }
  if (reference.storage.backend === 'tool-profile') {
    const profile = githubCliProfile(reference);
    if (profile) return createGitHubCliProfileBackend(reference, profile, options);
  }
  if (
    reference.storage.backend === 'external-secret-manager'
    && reference.storage.locator.startsWith(CODEX_APPLE_SECURE_ARTIFACT_PREFIX)
  ) {
    return createCodexAppleSecureArtifactBackend(reference, options);
  }
  return createExternallyManagedBackend(reference);
}
