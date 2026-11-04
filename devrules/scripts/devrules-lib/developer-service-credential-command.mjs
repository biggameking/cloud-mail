import fs from 'node:fs/promises';
import path from 'node:path';

import {
  clearCredentialEnvironment,
  executeCredentialProfile,
  inspectCredentialProfile,
  loadCredentialSourceEnvironment,
  materializeCredentialEnvironment,
  resolveCredentialProfile,
  storeCredentialProfile,
} from './developer-service-credentials.mjs';

const CREDENTIAL_ACTIONS = new Set([
  'clear-env',
  'exec',
  'materialize-env',
  'status',
  'store',
]);

function parseTimeout(value) {
  if (value === undefined) return 120_000;
  const timeout = Number(value);
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 1_800_000) {
    throw new Error('--timeout-ms must be an integer from 1000 to 1800000');
  }
  return timeout;
}

function inheritedEnvironment(value) {
  if (!value) return [];
  return String(value).split(',').map((entry) => entry.trim()).filter(Boolean);
}

async function defaultAccountsDir(options, templateRoot) {
  if (options.accounts) return path.resolve(String(options.accounts));
  const workspaceRoot = path.resolve(String(options.root || process.cwd()));
  const workspaceAccounts = path.join(workspaceRoot, 'devrules', 'registry', 'developer-account-records');
  if (await fs.access(workspaceAccounts).then(() => true).catch(() => false)) return workspaceAccounts;
  return path.join(templateRoot, 'registry', 'developer-account-records');
}

function humanOutput(result) {
  const lines = [
    `Developer-service credential ${result.profileId}: ${result.action || result.state}`,
    `Account: ${result.accountRef}`,
  ];
  if (result.credentialId) lines.push(`Credential: ${result.credentialId}`);
  if (result.backend) lines.push(`Backend: ${result.backend}`);
  if (result.encoding) lines.push(`Storage encoding: ${result.encoding}`);
  if (result.activationMode) lines.push(`Activation: ${result.activationMode}`);
  if (result.environmentVariable) lines.push(`Interface: ${result.environmentVariable}`);
  if (result.output) lines.push(`Materialization: ${result.output}`);
  if (result.cleanup) lines.push(`Cleanup: ${result.cleanup}`);
  if (result.detail) lines.push(`Detail: ${result.detail}`);
  if (result.action === 'planned' && result.command?.length) {
    lines.push(`Command: ${JSON.stringify(result.command)}`);
  }
  console.log(lines.join('\n'));
}

export async function runDeveloperServiceCredentialCommand(action, options = {}, context = {}) {
  if (!CREDENTIAL_ACTIONS.has(action)) {
    throw new Error(`unknown services credential action: ${action || '(missing)'}`);
  }
  const accountsDir = await defaultAccountsDir(options, context.templateRoot);
  const resolved = await resolveCredentialProfile({
    accountsDir,
    profileId: String(options.profile || ''),
  });
  const commandOptions = {
    apply: options.apply === true,
    replace: options.replace === true,
    repo: options.repo ? path.resolve(String(options.repo)) : process.cwd(),
    output: options.output ? String(options.output) : '.env.local',
    cwd: options.cwd ? path.resolve(String(options.cwd)) : process.cwd(),
    timeoutMs: parseTimeout(options['timeout-ms']),
    inheritEnvironment: inheritedEnvironment(options['inherit-env']),
    envFile: options['credential-env-file'] ? String(options['credential-env-file']) : '',
  };
  if (commandOptions.envFile) {
    commandOptions.environment = await loadCredentialSourceEnvironment(resolved, commandOptions);
  }

  let result;
  if (action === 'status') {
    result = await inspectCredentialProfile(resolved, commandOptions);
  } else if (action === 'store') {
    if (commandOptions.apply) {
      const encoding = resolved.credentialRef?.storage?.encoding || 'utf8';
      process.stderr.write(
        `Secure credential input for ${resolved.profile.profileId}: the next macOS Keychain prompt expects one ${encoding === 'base64' ? 'single-line base64-encoded payload' : 'single-line UTF-8 value'} without returning it to devrules output. One attempt only.\n`,
      );
    }
    result = await storeCredentialProfile(resolved, commandOptions);
  } else if (action === 'exec') {
    if (options.json === true && commandOptions.apply) {
      throw new Error('--json is not supported for applied credential exec because child output owns stdout');
    }
    result = await executeCredentialProfile(resolved, options.passthrough || [], commandOptions);
    if (result.action === 'executed' && result.status !== 0) process.exitCode = result.status;
  } else if (action === 'materialize-env') {
    result = await materializeCredentialEnvironment(resolved, commandOptions);
  } else {
    result = await clearCredentialEnvironment(resolved, commandOptions);
  }

  if (options.json === true) console.log(JSON.stringify(result, null, 2));
  else humanOutput(result);
  return result;
}
