#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  canonicalChatgptUrl,
  runChatgptCloudCli,
} from './devrules-lib/chatgpt-cloud-development-command.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-chatgpt-cloud-'));
const privateRoot = path.join(root, 'private');
const stateFile = path.join(privateRoot, 'index.json');
const locatorsFile = path.join(root, 'locators.json');
const expandedLocatorsFile = path.join(root, 'locators-expanded.json');
const wrongAccountFile = path.join(root, 'wrong-account.json');
const ledgerFile = path.join(root, 'ledger.json');

async function invoke(args) {
  let output = '';
  const returned = await runChatgptCloudCli([...args, '--json'], {
    stdout: (text) => { output += text; },
  });
  return { returned, output, value: JSON.parse(output) };
}

try {
  assert.equal(
    canonicalChatgptUrl('https://www.chatgpt.com/c/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?query=private'),
    'https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  );
  assert.throws(
    () => canonicalChatgptUrl('https://user:secret@chatgpt.com/c/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    /canonical ChatGPT conversation URL/u,
  );
  const common = ['--state', stateFile];
  const account = await invoke([
    'account-set', ...common,
    '--account-ref', 'chatgpt:history-fixture',
    '--login-email', 'history@example.com',
    '--account-status', 'history-only',
    '--repository', 'devrules',
    '--apply',
  ]);
  assert.equal(account.value.status, 'pass');
  assert.equal(account.value.account.loginEmailConfigured, true);
  assert(!account.output.includes('history@example.com'), 'account output must redact login email');

  await invoke([
    'account-set', ...common,
    '--account-ref', 'chatgpt:pro20x-fixture',
    '--login-email', 'active@example.com',
    '--repository', 'devrules',
    '--repository', 'AutoGrowth',
    '--apply',
  ]);

  const source = {
    schemaVersion: 1,
    accountHint: 'history@example.com',
    locators: [
      {
        ref: 'chatgpt-origin:one',
        title: 'First private title',
        url: 'https://chatgpt.com/c/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?query=private',
      },
      {
        ref: 'chatgpt-origin:two',
        title: 'Second private title',
        url: 'https://chatgpt.com/share/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      },
    ],
  };
  await fs.writeFile(locatorsFile, JSON.stringify(source, null, 2) + '\n');
  await fs.writeFile(expandedLocatorsFile, JSON.stringify({
    ...source,
    locators: [...source.locators, {
      ref: 'chatgpt-origin:three',
      title: 'New private title',
      url: 'https://chatgpt.com/c/cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    }],
  }, null, 2) + '\n');
  await fs.writeFile(wrongAccountFile, JSON.stringify({
    ...source,
    accountHint: 'wrong@example.com',
  }, null, 2) + '\n');
  await fs.writeFile(ledgerFile, JSON.stringify({
    changes: [
      { disposition: 'accepted', source: { locatorRef: 'chatgpt-origin:one' } },
      { disposition: 'research-disposition', source: { locatorRef: 'chatgpt-origin:two' } },
    ],
  }, null, 2) + '\n');

  const imported = await invoke([
    'import', ...common,
    '--account-ref', 'chatgpt:history-fixture',
    '--repository', 'devrules',
    '--locators', locatorsFile,
    '--ledger', ledgerFile,
    '--evidence', 'docs/acceptance.md',
    '--apply',
  ]);
  assert.deepEqual(
    {
      count: imported.value.locatorCount,
      created: imported.value.created,
      updated: imported.value.updated,
    },
    { count: 2, created: 2, updated: 0 },
  );
  assert(!imported.output.includes('chatgpt.com'), 'import output must redact URLs');
  assert.equal((await fs.stat(stateFile)).mode & 0o777, 0o600);
  assert.equal((await fs.stat(privateRoot)).mode & 0o777, 0o700);

  const plan = await invoke([
    'plan', ...common,
    '--account-ref', 'chatgpt:history-fixture',
    '--repository', 'devrules',
    '--locators', expandedLocatorsFile,
  ]);
  assert.equal(plan.value.counts['skip-processed'], 2);
  assert.equal(plan.value.counts['review-new'], 1);
  assert(!plan.output.includes('private title'));
  assert(!plan.output.includes('chatgpt.com'));

  const forced = await invoke([
    'plan', ...common,
    '--account-ref', 'chatgpt:history-fixture',
    '--repository', 'devrules',
    '--locators', locatorsFile,
    '--force-review',
  ]);
  assert.equal(forced.value.counts['review-forced'], 2);
  await assert.rejects(
    invoke([
      'plan', ...common,
      '--account-ref', 'chatgpt:history-fixture',
      '--repository', 'devrules',
      '--locators', wrongAccountFile,
    ]),
    /locator account does not match/u,
  );

  const status = await invoke(['status', ...common]);
  assert.equal(status.value.accountCount, 2);
  assert.equal(status.value.conversationCount, 2);
  assert(!status.output.includes('@'));
  assert(!status.output.includes('chatgpt.com'));

  const audit = await invoke(['audit', ...common]);
  assert.equal(audit.value.status, 'pass');
  assert.deepEqual(audit.value.issues, []);

  await assert.rejects(
    invoke([
      'account-set', ...common,
      '--account-ref', 'chatgpt:history-fixture',
      '--login-email', 'different@example.com',
      '--repository', 'devrules',
      '--apply',
    ]),
    /cannot be rebound/u,
  );

  await assert.rejects(
    invoke([
      'import', ...common,
      '--account-ref', 'chatgpt:history-fixture',
      '--repository', 'devrules',
      '--locators', wrongAccountFile,
      '--disposition', 'accepted',
      '--apply',
    ]),
    /locator account does not match/u,
  );

  const state = JSON.parse(await fs.readFile(stateFile, 'utf8'));
  assert.equal(state.conversations.length, 2, 'failed import must preserve the existing index');
  assert(state.conversations.every((entry) => entry.url.startsWith('https://')));
  assert(state.conversations.every((entry) => !Object.hasOwn(entry, 'title')));

  const gitRoot = path.join(root, 'git-root');
  await fs.mkdir(path.join(gitRoot, '.git'), { recursive: true });
  await assert.rejects(
    invoke([
      'account-set',
      '--state', path.join(gitRoot, 'private-index.json'),
      '--account-ref', 'chatgpt:git-fixture',
      '--login-email', 'git@example.com',
      '--repository', 'devrules',
      '--apply',
    ]),
    /outside a Git worktree/u,
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

process.stdout.write('ChatGPT cloud development selftest: PASS\n');
