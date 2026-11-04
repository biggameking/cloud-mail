import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createCredentialBackend } from './developer-service-credential-backends.mjs';
import {
  credentialReferenceSummary,
  validateCredentialReference,
} from './developer-service-credential-reference.mjs';
import { loadDeveloperServiceAccounts } from './developer-services-registry.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import { inspectSafeguardOutput } from '../../hooks/safeguard-core.mjs';
import {
  assertNoHumanCredentialVariable,
  renderCredentialBlock,
  replaceCredentialBlock,
  resolveMaterializationTarget,
} from './developer-service-credential-materialization.mjs';

export { createCredentialBackend } from './developer-service-credential-backends.mjs';

const ENVIRONMENT_VARIABLE_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SAFE_CHILD_ENVIRONMENT = [
  'COMSPEC',
  'HOME',
  'HOMEDRIVE',
  'HOMEPATH',
  'LANG',
  'LC_ALL',
  'LOCALAPPDATA',
  'PATH',
  'PATHEXT',
  'SHELL',
  'SYSTEMROOT',
  'TEMP',
  'TMP',
  'TMPDIR',
  'USER',
  'USERPROFILE',
  'WINDIR',
];

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function decodeDotEnvValue(rawValue, variableName) {
  const value = String(rawValue || '').trim();
  if (!value) return '';
  if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
    const quote = value[0];
    const inner = value.slice(1, -1);
    if (quote === "'" && inner.includes("'")) {
      throw new Error(`${variableName} in the local environment file contains an unsupported quote`);
    }
    if (quote === '"' && /\\(?:n|r|0)/.test(inner)) {
      throw new Error(`${variableName} in the local environment file must remain single-line`);
    }
    return quote === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner;
  }
  if (/\s+#/.test(value)) return value.replace(/\s+#.*$/, '').trim();
  return value;
}

export async function loadCredentialSourceEnvironment(resolved, options = {}) {
  const reference = requireStructuredReference(resolved);
  if (reference.storage.backend !== 'runtime-environment') {
    throw new Error('--credential-env-file is valid only for a runtime-environment credential profile');
  }
  const target = await resolveMaterializationTarget(options.repo || process.cwd(), options.envFile, {
    ...options,
    requireIgnored: true,
    requireSecurePermissions: false,
  });
  if (!target.exists) throw new Error(`local credential environment file is missing: ${target.relativePath}`);
  if ((options.platform || process.platform) !== 'win32') {
    const mode = (await fs.stat(target.target)).mode & 0o777;
    if (mode !== 0o600) {
      throw new Error(`local credential environment file mode is ${mode.toString(8)}, expected 600`);
    }
  }
  const content = await fs.readFile(target.target, 'utf8');
  const sourceVariable = reference.storage.locator;
  const assignment = content.split(/\r?\n/).find((line) => {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    return match?.[1] === sourceVariable;
  });
  if (!assignment) {
    throw new Error(`local credential environment file does not declare ${sourceVariable}`);
  }
  const rawValue = assignment.slice(assignment.indexOf('=') + 1);
  const secret = decodeDotEnvValue(rawValue, sourceVariable);
  if (!hasText(secret)) throw new Error(`local credential environment variable is empty: ${sourceVariable}`);
  return {
    ...process.env,
    [sourceVariable]: secret,
  };
}
export async function resolveCredentialProfile({ accountsDir, profileId }) {
  if (!hasText(profileId)) throw new Error('credential operation requires --profile <profile-id>');
  const state = await loadDeveloperServiceAccounts(accountsDir);
  if (state.errors.length > 0) {
    throw new Error(`developer-service account registry has ${state.errors.length} validation error(s); run devrules services validate first`);
  }
  const matches = [];
  for (const account of state.accounts) {
    for (const profile of account.record?.automationProfiles || []) {
      if (profile?.profileId === profileId) matches.push({ account, profile });
    }
  }
  if (matches.length === 0) throw new Error(`automation profile not found: ${profileId}`);
  if (matches.length > 1) throw new Error(`automation profile is ambiguous across account records: ${profileId}`);
  const [{ account, profile }] = matches;
  return {
    accountsDir: state.directory,
    accountPath: account.filePath,
    account: account.record,
    profile,
    credentialRef: profile.credentialRef,
  };
}

function requireStructuredReference(resolved) {
  const reference = resolved?.credentialRef;
  if (typeof reference === 'string') {
    throw new Error(
      `profile ${resolved.profile.profileId} uses a legacy string credentialRef; migrate it to the structured credentialRef schema before secret activation`,
    );
  }
  const validation = validateCredentialReference(reference);
  if (!validation.valid) {
    throw new Error(`profile ${resolved.profile.profileId} has invalid credentialRef: ${validation.errors.join('; ')}`);
  }
  return reference;
}

export async function inspectCredentialProfile(resolved, options = {}) {
  const summary = credentialReferenceSummary(resolved.credentialRef);
  if (summary.status !== 'structured') {
    return {
      schemaVersion: 1,
      profileId: resolved.profile.profileId,
      accountRef: resolved.account.accountRef,
      provider: resolved.account.provider,
      credential: summary,
      credentialId: '',
      backend: '',
      state: summary.status,
    };
  }
  const backend = options.backend || createCredentialBackend(resolved.credentialRef, options);
  const status = await backend.status();
  return {
    schemaVersion: 1,
    profileId: resolved.profile.profileId,
    accountRef: resolved.account.accountRef,
    provider: resolved.account.provider,
    credential: summary,
    credentialId: summary.credentialId,
    backend: summary.backend,
    encoding: summary.encoding,
    activationMode: summary.activation.defaultMode,
    environmentVariable: summary.activation.environmentVariable,
    state: status.state,
    detail: status.detail || '',
  };
}

export async function storeCredentialProfile(resolved, options = {}) {
  const reference = requireStructuredReference(resolved);
  const backend = options.backend || createCredentialBackend(reference, options);
  if (backend.canStore !== true) {
    throw new Error(`${backend.kind} is not writable through devrules; use its approved native authority`);
  }
  if (options.apply !== true) {
    const current = await backend.status();
    return {
      schemaVersion: 1,
      action: 'planned',
      profileId: resolved.profile.profileId,
      accountRef: resolved.account.accountRef,
      credentialId: reference.credentialId,
      backend: backend.kind,
      encoding: reference.storage.encoding || 'utf8',
      currentState: current.state,
      replace: options.replace === true,
      requiresSecureInput: true,
    };
  }
  const status = await backend.storeInteractive({
    replace: options.replace === true,
    label: `devrules ${resolved.account.accountRef} ${resolved.profile.profileId}`,
  });
  return {
    schemaVersion: 1,
    action: status.replaced ? 'replaced' : 'stored',
    profileId: resolved.profile.profileId,
    accountRef: resolved.account.accountRef,
    credentialId: reference.credentialId,
    backend: backend.kind,
    encoding: reference.storage.encoding || 'utf8',
    state: status.state,
  };
}

function buildChildEnvironment(reference, options = {}) {
  const source = options.environment || process.env;
  const names = new Set([
    ...SAFE_CHILD_ENVIRONMENT,
    ...(options.inheritEnvironment || []),
  ]);
  const childEnvironment = {};
  for (const name of names) {
    if (!ENVIRONMENT_VARIABLE_PATTERN.test(name)) {
      throw new Error(`invalid inherited environment-variable name: ${name}`);
    }
    if (reference.storage.backend === 'runtime-environment' && name === reference.storage.locator) {
      throw new Error('the protected source variable may not be inherited into the child; only its selected activation interface is allowed');
    }
    if (source[name] !== undefined) childEnvironment[name] = source[name];
  }
  if (!childEnvironment.PATH && source.PATH) childEnvironment.PATH = source.PATH;
  if (!reference.activation.environmentVariable) {
    throw new Error('credential activation does not declare environmentVariable');
  }
  return childEnvironment;
}

function validateCredentialCommand(command) {
  if (!Array.isArray(command) || command.length === 0 || command.some((entry) => !hasText(entry))) {
    throw new Error('credential exec requires a command after --');
  }
}

function validateCredentialExecActivation(reference, options = {}) {
  const mode = reference.activation.defaultMode;
  if (!['process-env', 'protected-file'].includes(mode)) {
    throw new Error(`credential exec does not support activation mode ${mode}; use the declared tool profile or materialize command`);
  }
  if (mode === 'protected-file' && (options.platform || process.platform) === 'win32') {
    throw new Error('protected-file activation is unsupported on Windows until a verified user-only ACL adapter is available');
  }
}

async function runCredentialChild(reference, secret, command, options = {}) {
  const mode = reference.activation.defaultMode;
  const childEnvironment = buildChildEnvironment(reference, options);
  let protectedDirectory = '';
  try {
    if (mode === 'process-env') {
      if (secret.includes('\0')) throw new Error('credential contains NUL and cannot be injected into a process environment');
      childEnvironment[reference.activation.environmentVariable] = secret;
    } else {
      protectedDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-credential-'));
      const fileName = reference.activation.fileName || 'credential';
      const protectedPath = path.join(protectedDirectory, fileName);
      await fs.writeFile(protectedPath, secret, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      await fs.chmod(protectedPath, 0o600);
      const actualMode = (await fs.stat(protectedPath)).mode & 0o777;
      if (actualMode !== 0o600) {
        throw new Error(`protected credential file mode is ${actualMode.toString(8)}, expected 600`);
      }
      childEnvironment[reference.activation.environmentVariable] = protectedPath;
    }
    const spawn = options.spawnSyncImpl || spawnSync;
    const result = spawn(command[0], command.slice(1), {
      cwd: options.cwd || process.cwd(),
      env: childEnvironment,
      // Credential taint is unconditional. Discard at the OS child boundary,
      // before terminal/model/log visibility, even for direct API callers.
      // No buffer, callback or detector can accidentally return transformed text.
      stdio: ['inherit', 'ignore', 'ignore'],
      // --timeout-ms is validated by the command (1 s to 30 min); archive
      // export and upload children routinely exceed the 120 s default.
      timeout: Number.isSafeInteger(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(options.timeoutMs, 1_800_000) : 120_000,
      windowsHide: true,
    });
    if (result?.error?.code === 'ETIMEDOUT') {
      throw new Error('credential-bearing child process timed out and was stopped');
    }
    if (result?.error) throw new Error('credential-bearing child process failed to start; diagnostic withheld');
    return {
      status: result?.status ?? 1,
      signal: typeof result?.signal === 'string' && Object.hasOwn(os.constants.signals, result.signal) ? result.signal : null,
      activationMode: mode,
      outputDisposition: 'quarantined',
      outputBoundary: 'child-before-visible',
      receipt: inspectSafeguardOutput('', { host: 'credential-child', taint: 'secret', stage: 'implementation' }).receipt,
      cleanup: mode === 'protected-file' ? 'removed' : 'not-applicable',
    };
  } finally {
    if (protectedDirectory) {
      await fs.rm(protectedDirectory, { recursive: true, force: true }).catch(() => {
        throw new Error('protected credential file cleanup failed; stop before another credential operation');
      });
    }
  }
}

export async function executeCredentialProfile(resolved, command, options = {}) {
  const reference = requireStructuredReference(resolved);
  validateCredentialCommand(command);
  validateCredentialExecActivation(reference, options);
  if (options.apply !== true) {
    return {
      schemaVersion: 1,
      action: 'planned',
      activationMode: reference.activation.defaultMode,
      commandPrepared: true,
      argumentCount: command.length - 1,
    };
  }
  const backend = options.backend || createCredentialBackend(reference, options);
  let secret;
  try { secret = await backend.read(); } catch { throw new Error('credential backend read failed; diagnostic withheld'); }
  let result;
  try { result = await runCredentialChild(reference, secret, command, options); }
  catch (error) {
    const safeReasons = [
      'the protected source variable may not be inherited into the child; only its selected activation interface is allowed',
      'credential-bearing child process timed out and was stopped',
      'protected credential file cleanup failed; stop before another credential operation',
    ];
    throw new Error(safeReasons.includes(error?.message) ? error.message : 'credential-bearing child execution failed; diagnostic withheld');
  }
  return {
    schemaVersion: 1,
    action: 'executed',
    ...result,
  };
}

export async function materializeCredentialEnvironment(resolved, options = {}) {
  const reference = requireStructuredReference(resolved);
  if (!reference.activation.allowedModes.includes('materialized-env-file')) {
    throw new Error(`profile ${resolved.profile.profileId} does not allow materialized-env-file activation`);
  }
  const target = await resolveMaterializationTarget(options.repo || process.cwd(), options.output, {
    ...options,
    requireIgnored: true,
    requireSecurePermissions: true,
  });
  let content = target.exists ? await fs.readFile(target.target, 'utf8') : '';
  assertNoHumanCredentialVariable(content, reference);
  if (options.apply !== true) {
    return {
      schemaVersion: 1,
      action: 'planned',
      profileId: resolved.profile.profileId,
      accountRef: resolved.account.accountRef,
      credentialId: reference.credentialId,
      output: target.relativePath,
      mode: '0600',
      gitIgnored: true,
    };
  }
  const backend = options.backend || createCredentialBackend(reference, options);
  const secret = await backend.read();
  const recheckedTarget = await resolveMaterializationTarget(options.repo || process.cwd(), options.output, {
    ...options,
    requireIgnored: true,
    requireSecurePermissions: true,
  });
  if (
    recheckedTarget.repoRoot !== target.repoRoot
    || recheckedTarget.target !== target.target
  ) {
    throw new Error('materialization target changed during credential retrieval; no write was attempted');
  }
  content = recheckedTarget.exists ? await fs.readFile(recheckedTarget.target, 'utf8') : '';
  assertNoHumanCredentialVariable(content, reference);
  const next = replaceCredentialBlock(content, reference, renderCredentialBlock(reference, secret));
  if (next !== content) await atomicWriteFile(recheckedTarget.target, next, { mode: 0o600 });
  else await fs.chmod(recheckedTarget.target, 0o600);
  const actualMode = (await fs.stat(recheckedTarget.target)).mode & 0o777;
  if (actualMode !== 0o600) {
    throw new Error(`materialized credential file mode is ${actualMode.toString(8)}, expected 600`);
  }
  return {
    schemaVersion: 1,
    action: next === content ? 'current' : 'materialized',
    profileId: resolved.profile.profileId,
    accountRef: resolved.account.accountRef,
    credentialId: reference.credentialId,
    output: target.relativePath,
    mode: '0600',
    gitIgnored: true,
  };
}

export async function clearCredentialEnvironment(resolved, options = {}) {
  const reference = requireStructuredReference(resolved);
  if (!reference.activation.allowedModes.includes('materialized-env-file')) {
    throw new Error(`profile ${resolved.profile.profileId} does not allow materialized-env-file activation`);
  }
  const target = await resolveMaterializationTarget(options.repo || process.cwd(), options.output, {
    ...options,
    requireIgnored: false,
    requireSecurePermissions: false,
  });
  let content = target.exists ? await fs.readFile(target.target, 'utf8') : '';
  let next = replaceCredentialBlock(content, reference, '');
  let changes = next !== content;
  if (options.apply === true && changes) {
    const recheckedTarget = await resolveMaterializationTarget(options.repo || process.cwd(), options.output, {
      ...options,
      requireIgnored: false,
      requireSecurePermissions: false,
    });
    if (
      recheckedTarget.repoRoot !== target.repoRoot
      || recheckedTarget.target !== target.target
    ) {
      throw new Error('materialization target changed before cleanup; no write was attempted');
    }
    content = recheckedTarget.exists ? await fs.readFile(recheckedTarget.target, 'utf8') : '';
    next = replaceCredentialBlock(content, reference, '');
    changes = next !== content;
    if (changes && next) {
      await atomicWriteFile(recheckedTarget.target, next, { mode: 0o600 });
      if ((options.platform || process.platform) !== 'win32') {
        const actualMode = (await fs.stat(recheckedTarget.target)).mode & 0o777;
        if (actualMode !== 0o600) {
          throw new Error(`cleaned environment file mode is ${actualMode.toString(8)}, expected 600`);
        }
      }
    } else if (changes) {
      await fs.rm(recheckedTarget.target, { force: true });
    }
  }
  return {
    schemaVersion: 1,
    action: options.apply === true ? changes ? 'cleared' : 'current' : changes ? 'planned' : 'current',
    profileId: resolved.profile.profileId,
    accountRef: resolved.account.accountRef,
    credentialId: reference.credentialId,
    output: target.relativePath,
    removedManagedBlock: changes,
  };
}
