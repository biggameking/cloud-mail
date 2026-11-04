import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const ACTIONS = new Set(['status', 'audit', 'account-set', 'plan', 'import']);
const ACCOUNT_STATES = new Set(['active', 'history-only', 'retired']);
const DISPOSITIONS = new Set(['accepted', 'research-complete', 'superseded', 'deferred', 'blocked']);
const TERMINAL = new Set(['accepted', 'research-complete', 'superseded']);
const ACCOUNT_REF = /^[a-z0-9][a-z0-9._:-]{1,79}$/u;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u;

function usage() {
  return [
    'Usage:',
    '  devrules chatgpt-cloud status|audit [--state <private-index.json>] [--json]',
    '  devrules chatgpt-cloud account-set --account-ref <alias> --login-email <address> --repository <name>... [--account-status active|history-only|retired] [--browser-profile-ref <ref>] --apply [--json]',
    '  devrules chatgpt-cloud plan --account-ref <alias> --repository <name> --locators <private-locators.json> [--force-review] [--json]',
    '  devrules chatgpt-cloud import --account-ref <alias> --repository <name> --locators <private-locators.json> [--ledger <shared-ledger.json>|--disposition <state>] [--evidence <ref>]... --apply [--json]',
    '',
    'The device-private index stores account identities and exact URLs. Shared',
    'output exposes only aliases, locator refs, dispositions, and counts.',
  ].join('\n');
}

function defaultStateFile(homeDir = os.homedir()) {
  return path.join(homeDir, '.local', 'share', 'devrules', 'chatgpt-cloud-development', 'index.json');
}

function emptyState() {
  return {
    schemaVersion: 1,
    recordType: 'devrules-private-chatgpt-cloud-development-index',
    updatedAt: null,
    accounts: [],
    conversations: [],
  };
}

function parseArgs(argv) {
  const values = [...argv];
  const action = values.shift() || 'status';
  const options = { apply: false, json: false, forceReview: false, repositories: [], evidence: [] };
  while (values.length) {
    const token = values.shift();
    if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--force-review') options.forceReview = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else if (token === '--repository') options.repositories.push(values.shift());
    else if (token === '--evidence') options.evidence.push(values.shift());
    else if (token.startsWith('--')) {
      const value = values.shift();
      if (value === undefined || value.startsWith('--')) throw new Error(token + ' requires a value');
      options[token.slice(2).replace(/-([a-z])/gu, (_, letter) => letter.toUpperCase())] = value;
    } else throw new Error('unexpected chatgpt-cloud argument: ' + token);
  }
  options.stateFile = path.resolve(options.state || defaultStateFile());
  return { action, options };
}

function sha256(value) {
  return 'sha256:' + crypto.createHash('sha256').update(value).digest('hex');
}

function email(value) {
  const normalized = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)) throw new Error('a valid login email is required');
  return normalized;
}

function accountRef(value) {
  const normalized = String(value || '').trim();
  if (!ACCOUNT_REF.test(normalized)) throw new Error('a stable lowercase account reference is required');
  return normalized;
}

function repository(value) {
  const normalized = String(value || '').trim();
  if (!REPOSITORY.test(normalized)) throw new Error('a valid repository name is required');
  return normalized;
}

function canonicalChatgptUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    throw new Error('locator URL must be a canonical ChatGPT conversation URL');
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port
    || !['chatgpt.com', 'www.chatgpt.com', 'chat.openai.com'].includes(host)
    || !/^\/(?:c|share)\/[^/]+\/?$/u.test(parsed.pathname)) {
    throw new Error('locator URL must be a canonical ChatGPT conversation URL');
  }
  parsed.protocol = 'https:';
  parsed.hostname = host === 'www.chatgpt.com' ? 'chatgpt.com' : host;
  parsed.search = '';
  parsed.hash = '';
  parsed.pathname = parsed.pathname.replace(/\/$/u, '');
  return parsed.toString();
}

function conversationKey(owner, repo, url) {
  return sha256(JSON.stringify([owner, repo.toLowerCase(), canonicalChatgptUrl(url)]));
}

function validateState(state) {
  if (state?.schemaVersion !== 1 || state?.recordType !== 'devrules-private-chatgpt-cloud-development-index'
    || !Array.isArray(state.accounts) || !Array.isArray(state.conversations)) {
    throw new Error('invalid ChatGPT cloud development index');
  }
  const accountIds = new Set();
  for (const item of state.accounts) {
    const id = accountRef(item.accountRef);
    if (accountIds.has(id)) throw new Error('duplicate ChatGPT account reference');
    accountIds.add(id);
    email(item.loginEmail);
    if (!ACCOUNT_STATES.has(item.status)) throw new Error('invalid ChatGPT account state');
    if (!Array.isArray(item.repositories) || !item.repositories.length) {
      throw new Error('ChatGPT account requires repository scope');
    }
    item.repositories.forEach(repository);
  }
  const conversationIds = new Set();
  for (const item of state.conversations) {
    const owner = state.accounts.find((candidate) => candidate.accountRef === item.accountRef);
    if (!owner || !owner.repositories.includes(item.repository)) {
      throw new Error('ChatGPT conversation is outside configured account scope');
    }
    if (item.key !== conversationKey(item.accountRef, item.repository, item.url)
      || conversationIds.has(item.key)) throw new Error('invalid or duplicate ChatGPT conversation key');
    conversationIds.add(item.key);
    if (!DISPOSITIONS.has(item.disposition) || !String(item.locatorRef || '').trim()) {
      throw new Error('invalid ChatGPT conversation record');
    }
  }
  return state;
}

async function regularJson(filePath, label) {
  const stat = await fs.lstat(filePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(label + ' must be a regular JSON file');
  if (stat.size > 8 * 1024 * 1024) throw new Error(label + ' exceeds the 8 MiB intake limit');
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function readState(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('private index must be a regular file');
    return { value: validateState(JSON.parse(await fs.readFile(filePath, 'utf8'))), stat };
  } catch (error) {
    if (error?.code === 'ENOENT') return { value: emptyState(), stat: null };
    throw error;
  }
}

async function containingGitRoot(filePath) {
  let current = path.dirname(path.resolve(filePath));
  while (current !== path.dirname(current)) {
    try {
      await fs.lstat(path.join(current, '.git'));
      return current;
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
    }
    current = path.dirname(current);
  }
  return '';
}

async function writeState(filePath, state) {
  const directory = path.dirname(filePath);
  if (filePath === os.homedir() || filePath === path.parse(filePath).root) throw new Error('unsafe private index path');
  if (await containingGitRoot(filePath)) throw new Error('private index must remain outside a Git worktree');
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.chmod(directory, 0o700);
  await withFileLock(filePath + '.lock', async () => {
    await atomicWriteFile(filePath, JSON.stringify(validateState(state), null, 2) + '\n', { mode: 0o600 });
    await fs.chmod(filePath, 0o600);
  }, { waitMs: 1_000, staleMs: 60_000 });
}

function locators(document) {
  if (!Array.isArray(document?.locators)) throw new Error('locator file must contain a locators array');
  const refs = new Set();
  const urls = new Set();
  return document.locators.map((item) => {
    const locatorRef = String(item?.ref || '').trim();
    if (!locatorRef) throw new Error('every locator requires a stable ref');
    const url = canonicalChatgptUrl(item.url);
    if (refs.has(locatorRef) || urls.has(url)) throw new Error('locator file contains a duplicate ref or URL');
    refs.add(locatorRef);
    urls.add(url);
    return {
      locatorRef,
      url,
      titleFingerprint: sha256(String(item.title || '').trim().normalize('NFKC')),
    };
  });
}

function configuredAccount(state, owner, repo) {
  const item = state.accounts.find((candidate) => candidate.accountRef === owner);
  if (!item) throw new Error('account reference is not configured in the private index');
  if (!item.repositories.includes(repo)) throw new Error('repository is outside the configured account scope');
  if (item.status === 'retired') throw new Error('account reference is retired');
  return item;
}

function publicAccount(item, conversations) {
  return {
    accountRef: item.accountRef,
    status: item.status,
    repositories: [...item.repositories],
    loginEmailConfigured: Boolean(item.loginEmail),
    browserProfileConfigured: Boolean(item.browserProfileRef),
    conversationCount: conversations.filter((entry) => entry.accountRef === item.accountRef).length,
  };
}

function statusResult(state, stat, command = 'status') {
  const dispositionNames = [...new Set(state.conversations.map((item) => item.disposition))].sort();
  return {
    command,
    status: 'pass',
    accountCount: state.accounts.length,
    conversationCount: state.conversations.length,
    accounts: state.accounts.map((item) => publicAccount(item, state.conversations)),
    dispositions: Object.fromEntries(dispositionNames.map((name) => [
      name,
      state.conversations.filter((item) => item.disposition === name).length,
    ])),
    privacy: {
      devicePrivate: true,
      emailAndUrlRedacted: true,
      fileMode: stat ? (stat.mode & 0o777).toString(8).padStart(3, '0') : null,
    },
  };
}

async function mutate(options, callback) {
  const observed = await readState(options.stateFile);
  const state = structuredClone(observed.value);
  const result = await callback(state);
  state.updatedAt = new Date().toISOString();
  if (options.apply) await writeState(options.stateFile, state);
  return { ...result, applied: options.apply, status: options.apply ? 'pass' : 'dry-run' };
}

async function setAccount(options) {
  const owner = accountRef(options.accountRef);
  const repositories = [...new Set(options.repositories.map(repository))].sort();
  const stateName = options.accountStatus || 'active';
  if (!repositories.length) throw new Error('account-set requires at least one --repository');
  if (!ACCOUNT_STATES.has(stateName)) throw new Error('invalid --account-status');
  return mutate(options, async (state) => {
    const existing = state.accounts.find((candidate) => candidate.accountRef === owner);
    const nextEmail = email(options.loginEmail);
    if (existing && existing.loginEmail !== nextEmail) {
      throw new Error('account reference cannot be rebound to a different login identity');
    }
    const item = {
      accountRef: owner,
      loginEmail: nextEmail,
      status: stateName,
      repositories,
      browserProfileRef: String(options.browserProfileRef || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    const index = state.accounts.findIndex((candidate) => candidate.accountRef === owner);
    if (index < 0) state.accounts.push(item);
    else state.accounts[index] = item;
    state.accounts.sort((left, right) => left.accountRef.localeCompare(right.accountRef));
    return { command: 'account-set', account: publicAccount(item, state.conversations) };
  });
}

async function plan(options) {
  const owner = accountRef(options.accountRef);
  const repo = repository(options.repositories[0]);
  if (options.repositories.length !== 1 || !options.locators) throw new Error('plan requires one --repository and --locators');
  const state = (await readState(options.stateFile)).value;
  const account = configuredAccount(state, owner, repo);
  const document = await regularJson(path.resolve(options.locators), 'locator file');
  if (document.accountHint && email(document.accountHint) !== account.loginEmail) {
    throw new Error('locator account does not match the configured account reference');
  }
  const source = locators(document);
  const byKey = new Map(state.conversations.map((item) => [item.key, item]));
  const byRef = new Map(state.conversations.map((item) => [
    [item.accountRef, item.repository, item.locatorRef].join('\0'),
    item,
  ]));
  const items = source.map((locator) => {
    const existing = byKey.get(conversationKey(owner, repo, locator.url));
    if (options.forceReview) return { locatorRef: locator.locatorRef, action: 'review-forced', reason: 'explicit-force-review' };
    if (existing && TERMINAL.has(existing.disposition)) {
      return { locatorRef: locator.locatorRef, action: 'skip-processed', reason: existing.disposition };
    }
    if (existing) return { locatorRef: locator.locatorRef, action: 'review-resume', reason: existing.disposition };
    if (byRef.has([owner, repo, locator.locatorRef].join('\0'))) {
      return { locatorRef: locator.locatorRef, action: 'review-source-changed', reason: 'locator-url-changed' };
    }
    return { locatorRef: locator.locatorRef, action: 'review-new', reason: 'not-recorded' };
  });
  const actions = [...new Set(items.map((item) => item.action))].sort();
  return {
    command: 'plan',
    status: 'pass',
    accountRef: owner,
    repository: repo,
    counts: Object.fromEntries(actions.map((action) => [action, items.filter((item) => item.action === action).length])),
    items,
    privacy: { emailAndUrlRedacted: true },
  };
}

function ledgerDispositions(ledger) {
  return new Map((ledger?.changes || []).flatMap((change) => {
    const ref = String(change?.source?.locatorRef || '').trim();
    if (!ref) return [];
    const disposition = change.disposition === 'accepted'
      ? 'accepted'
      : change.disposition === 'research-disposition' ? 'research-complete' : 'deferred';
    return [[ref, disposition]];
  }));
}

async function importLocators(options) {
  const owner = accountRef(options.accountRef);
  const repo = repository(options.repositories[0]);
  if (options.repositories.length !== 1 || !options.locators) throw new Error('import requires one --repository and --locators');
  const document = await regularJson(path.resolve(options.locators), 'locator file');
  const source = locators(document);
  const mapping = options.ledger
    ? ledgerDispositions(await regularJson(path.resolve(options.ledger), 'change ledger'))
    : new Map();
  if (!options.ledger && !DISPOSITIONS.has(options.disposition)) {
    throw new Error('import requires --ledger or a valid --disposition');
  }
  return mutate(options, async (state) => {
    const account = configuredAccount(state, owner, repo);
    if (document.accountHint && email(document.accountHint) !== account.loginEmail) {
      throw new Error('locator account does not match the configured account reference');
    }
    let created = 0;
    let updated = 0;
    for (const locator of source) {
      const key = conversationKey(owner, repo, locator.url);
      const record = {
        key,
        accountRef: owner,
        repository: repo,
        locatorRef: locator.locatorRef,
        url: locator.url,
        sourceFingerprint: sha256(locator.url),
        titleFingerprint: locator.titleFingerprint,
        disposition: mapping.get(locator.locatorRef) || options.disposition || 'deferred',
        evidenceRefs: [...new Set(options.evidence.filter(Boolean))].sort(),
        processedAt: new Date().toISOString(),
      };
      const index = state.conversations.findIndex((item) => item.key === key);
      if (index < 0) {
        state.conversations.push(record);
        created += 1;
      } else {
        state.conversations[index] = record;
        updated += 1;
      }
    }
    state.conversations.sort((left, right) => left.key.localeCompare(right.key));
    return {
      command: 'import',
      accountRef: owner,
      repository: repo,
      locatorCount: source.length,
      created,
      updated,
      privacy: { emailAndUrlRedacted: true },
    };
  });
}

function render(result) {
  const lines = ['ChatGPT cloud ' + result.command + ': ' + String(result.status).toUpperCase()];
  if (Number.isInteger(result.accountCount)) lines.push('Accounts: ' + result.accountCount + '; conversations: ' + result.conversationCount);
  if (result.counts) lines.push(Object.entries(result.counts).map(([key, value]) => key + '=' + value).join('; '));
  if (Number.isInteger(result.locatorCount)) lines.push('Locators: ' + result.locatorCount + '; created=' + result.created + '; updated=' + result.updated);
  return lines.join('\n');
}

export async function runChatgptCloudCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const parsed = parseArgs(argv);
  if (parsed.options.help || !ACTIONS.has(parsed.action)) {
    if (!parsed.options.help && !ACTIONS.has(parsed.action)) throw new Error('unknown chatgpt-cloud command: ' + parsed.action);
    stdout(usage() + '\n');
    return { exitCode: 0, status: 'help' };
  }
  let result;
  if (parsed.action === 'account-set') result = await setAccount(parsed.options);
  else if (parsed.action === 'plan') result = await plan(parsed.options);
  else if (parsed.action === 'import') result = await importLocators(parsed.options);
  else {
    const observed = await readState(parsed.options.stateFile);
    result = statusResult(observed.value, observed.stat, parsed.action);
    if (parsed.action === 'audit') {
      const directoryMode = observed.stat
        ? ((await fs.stat(path.dirname(parsed.options.stateFile))).mode & 0o777).toString(8).padStart(3, '0')
        : null;
      result.issues = [];
      if (result.privacy.fileMode && result.privacy.fileMode !== '600') result.issues.push('private-index-mode-must-be-600');
      if (directoryMode && directoryMode !== '700') result.issues.push('private-index-directory-mode-must-be-700');
      if (await containingGitRoot(parsed.options.stateFile)) result.issues.push('private-index-must-remain-outside-git');
      result.privacy.directoryMode = directoryMode;
      result.status = result.issues.length ? 'blocked' : 'pass';
    }
  }
  stdout(parsed.options.json ? JSON.stringify(result, null, 2) + '\n' : render(result) + '\n');
  return { exitCode: result.status === 'blocked' ? 1 : 0, status: result.status, result };
}

export { canonicalChatgptUrl, conversationKey, defaultStateFile, validateState };
