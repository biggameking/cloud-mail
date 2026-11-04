import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { PROJECT_INVENTORY_RELATIVE_PATH, loadDeveloperServiceAccounts } from './developer-services-registry.mjs';
import { validateDeveloperServicesProject } from './developer-services-validation.mjs';
import { pathExists, readJson } from './fs-actions.mjs';
import { parseGitHubRemote, runGit } from './git-repository.mjs';
import { mergeProxyEnvironment, systemProxyEnvironment } from './system-proxy.mjs';
import { normalizePath, unique } from './git-publish-primitives.mjs';

const execFileAsync = promisify(execFile);

const GH_PROXY_ENVIRONMENT = systemProxyEnvironment();

const ACTIVE_BINDING_STATUSES = new Set(['active']);

function identifierValue(binding, kinds) {
  const wanted = new Set(kinds);
  const identifier = (binding?.target?.identifiers || []).find((item) => wanted.has(item.kind));
  return String(identifier?.value || '');
}

function accountIdentityValues(account) {
  return Object.values(account?.identity || {}).filter((value) => typeof value === 'string');
}

export function expectedLogin(account, binding) {
  const direct = account?.identity?.login || account?.identity?.userLogin || '';
  if (direct) return String(direct);
  for (const automation of binding?.automation || []) {
    const login = (automation.expectedIdentity || []).find((item) => item.kind === 'login');
    if (login?.value) return String(login.value);
  }
  return '';
}

export function normalizedCommitIdentity(identity) {
  const name = typeof identity?.name === 'string' ? identity.name.trim() : '';
  const email = typeof identity?.email === 'string' ? identity.email.trim() : '';
  return name && email ? { name, email } : null;
}

async function gitConfigValue(repoPath, key, scope = '') {
  const args = ['config'];
  if (scope) args.push(`--${scope}`);
  args.push('--get', key);
  const result = await runGit(repoPath, args, { allowFailure: true });
  return result.ok ? result.stdout.trim() : '';
}

export async function inspectCommitIdentity(repoPath) {
  const [effectiveName, effectiveEmail, localName, localEmail, globalName, globalEmail] = await Promise.all([
    gitConfigValue(repoPath, 'user.name'),
    gitConfigValue(repoPath, 'user.email'),
    gitConfigValue(repoPath, 'user.name', 'local'),
    gitConfigValue(repoPath, 'user.email', 'local'),
    gitConfigValue(repoPath, 'user.name', 'global'),
    gitConfigValue(repoPath, 'user.email', 'global'),
  ]);
  return {
    effective: { name: effectiveName, email: effectiveEmail },
    local: { name: localName, email: localEmail },
    global: { name: globalName, email: globalEmail },
    source: {
      name: localName && localName === effectiveName ? 'local' : effectiveName ? 'inherited' : 'unset',
      email: localEmail && localEmail === effectiveEmail ? 'local' : effectiveEmail ? 'inherited' : 'unset',
    },
  };
}

async function loadProjectGitHubBinding(repoPath, accountsDir, github, templateBinding) {
  const inventoryPath = path.join(repoPath, PROJECT_INVENTORY_RELATIVE_PATH);
  const accountState = await loadDeveloperServiceAccounts(accountsDir);
  let inventory = null;
  let inventoryError = '';
  const inventoryPresent = await pathExists(inventoryPath);
  if (inventoryPresent) {
    try {
      inventory = await readJson(inventoryPath);
    } catch (error) {
      inventoryError = error.message;
    }
  }
  const accountRecords = new Map([...accountState.accountsByRef].map(([ref, value]) => [ref, value.record]));
  const validation = inventoryPresent && !inventoryError
    ? validateDeveloperServicesProject(inventory, { filePath: inventoryPath, accountsByRef: accountRecords })
    : { errors: [], warnings: [] };
  const bindings = (validation.errors.length ? [] : inventory?.serviceBindings || []).filter((binding) => (
    binding.provider === 'github' && ACTIVE_BINDING_STATUSES.has(binding.status)
  ));
  const normalizedTarget = github.nameWithOwner.toLowerCase();
  let binding = bindings.find((item) => (
    identifierValue(item, ['repository', 'name-with-owner', 'github-repository']).toLowerCase() === normalizedTarget
  )) || null;
  let source = binding ? normalizePath(path.relative(repoPath, inventoryPath)) : '';
  if (!binding && templateBinding?.provider === 'github'
    && String(templateBinding.repository || '').toLowerCase() === normalizedTarget) {
    binding = {
      bindingId: 'shared-template-github-authority',
      provider: 'github',
      accountRef: templateBinding.accountRef,
      status: 'active',
      target: { identifiers: [{ kind: 'repository', value: templateBinding.repository }] },
      automation: [],
    };
    source = 'template.json:gitHosting';
  }
  const account = binding ? accountRecords.get(binding.accountRef) || null : null;
  const ownerMatches = accountIdentityValues(account)
    .some((value) => value.toLowerCase() === github.owner.toLowerCase());
  return {
    inventoryPath: normalizePath(path.relative(repoPath, inventoryPath)),
    inventoryPresent,
    inventoryError,
    validationErrors: [...accountState.errors, ...validation.errors],
    binding,
    bindingSource: source,
    account,
    expectedLogin: expectedLogin(account, binding),
    ownerMatches,
  };
}

async function runGh(args) {
  try {
    const result = await execFileAsync('gh', args, {
      encoding: 'utf8',
      env: {
        ...mergeProxyEnvironment(process.env, GH_PROXY_ENVIRONMENT),
        GH_PROMPT_DISABLED: '1',
        GIT_TERMINAL_PROMPT: '0',
      },
      maxBuffer: 1024 * 1024,
      timeout: 30_000,
      windowsHide: true,
    });
    return { ok: true, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error?.stdout || '').trim(),
      stderr: String(error?.stderr || error?.message || '').trim(),
    };
  }
}

function isTransientGhTransportFailure(result) {
  return !result.ok && /(?:^Get .+: EOF$|connection reset|ECONNRESET|timed? out)/i.test(result.stderr);
}

export async function runGhWithTransportRetry(ghRunner, args) {
  const first = await ghRunner(args);
  return isTransientGhTransportFailure(first) ? ghRunner(args) : first;
}

function completeRepositoryReadback(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && typeof value.nameWithOwner === 'string' && value.nameWithOwner.trim()
    && typeof value.visibility === 'string' && ['public', 'private', 'internal'].includes(value.visibility.toLowerCase())
    && typeof value.defaultBranchRef?.name === 'string' && value.defaultBranchRef.name.trim());
}

export async function inspectGitHubHost(github, enabled, ghRunner = runGh) {
  if (!enabled) return { attempted: false, ok: false, login: '', repository: null, error: '' };
  const loginResult = await runGhWithTransportRetry(ghRunner, ['api', 'user', '--jq', '.login']);
  const repositoryResult = await runGhWithTransportRetry(ghRunner, [
    'repo', 'view', github.nameWithOwner, '--json', 'nameWithOwner,visibility,defaultBranchRef',
  ]);
  let repository = null;
  if (repositoryResult.ok) {
    try {
      repository = JSON.parse(repositoryResult.stdout);
      if (!completeRepositoryReadback(repository)) repository = null;
    } catch {
      repository = null;
    }
  }
  let finalRepositoryResult = repositoryResult;
  if (!repository) {
    const restResult = await runGhWithTransportRetry(
      ghRunner,
      ['api', `repos/${github.owner}/${github.repository}`],
    );
    finalRepositoryResult = restResult;
    if (restResult.ok) {
      try {
        const parsed = JSON.parse(restResult.stdout);
        repository = {
          nameWithOwner: parsed.full_name || '',
          visibility: parsed.visibility || '',
          defaultBranchRef: { name: parsed.default_branch || '' },
        };
        if (!completeRepositoryReadback(repository)) repository = null;
      } catch {
        repository = null;
      }
    }
  }
  const login = loginResult.ok && typeof loginResult.stdout === 'string' ? loginResult.stdout.trim() : '';
  return {
    attempted: true,
    ok: Boolean(loginResult.ok && login && finalRepositoryResult.ok && repository),
    login,
    repository,
    error: unique([
      loginResult.ok ? '' : loginResult.stderr,
      finalRepositoryResult.ok ? '' : finalRepositoryResult.stderr,
      loginResult.ok && !login ? 'GitHub authenticated login is missing or invalid' : '',
      finalRepositoryResult.ok && !repository ? 'GitHub repository readback is missing or invalid: identity, visibility and default branch are required' : '',
    ]).join('; '),
  };
}

export async function inspectHosting(repoPath, repoState, options) {
  const remoteUrl = repoState.remote || repoState.configuredOrigin || '';
  if (!remoteUrl) {
    const kind = repoState.configuredOriginStatus === 'ambiguous'
      ? 'ambiguous'
      : repoState.configuredOriginStatus === 'unavailable' ? 'unavailable' : 'missing';
    return {
      kind,
      github: null,
      binding: null,
      hostVerification: null,
      remoteSource: 'none',
      configuredOriginUrlCount: Number(repoState.configuredOriginUrlCount || 0),
    };
  }
  const github = parseGitHubRemote(remoteUrl);
  const remoteSource = repoState.remote ? 'upstream-remote' : 'configured-origin';
  if (!github) return { kind: 'other', github: null, binding: null, hostVerification: null, remoteSource };
  const [binding, hostVerification, commitIdentity] = await Promise.all([
    loadProjectGitHubBinding(repoPath, options.accountsDir, github, options.templateBinding),
    inspectGitHubHost(github, options.verifyHost === true, options.ghRunner),
    inspectCommitIdentity(repoPath),
  ]);
  return { kind: 'github', github, binding, hostVerification, commitIdentity, remoteSource };
}
