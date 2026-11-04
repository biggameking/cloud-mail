#!/usr/bin/env node
import assert from 'node:assert/strict';

import {
  assessSearchList,
  buildRepairedSearchList,
  normalizeLoginAlias,
  parseKeychainList,
} from './macos-keychain-search-list.mjs';

const loginPath = '/Users/example/Library/Keychains/login.keychain-db';
const signingPath = '/Users/example/Library/Keychains/Product Signing.keychain-db';
const systemPath = '/Library/Keychains/System.keychain';

assert.deepEqual(
  parseKeychainList(`    "${signingPath}"\n    "${loginPath}"\n`),
  [signingPath, loginPath],
  'quoted security output must preserve paths containing spaces',
);

assert.equal(
  normalizeLoginAlias(`${loginPath} -db`, loginPath),
  loginPath,
  'the previously observed malformed login-keychain alias must normalize safely',
);

const brokenEntries = [signingPath, `${loginPath} -db`, signingPath, systemPath];
const broken = assessSearchList(brokenEntries, signingPath, loginPath);
assert.equal(broken.status, 'repair-needed');
assert.deepEqual(
  broken.issues,
  [
    'login-keychain-not-first',
    'login-keychain-not-default',
    'malformed-login-keychain-alias',
    'duplicate-keychain-entry',
  ],
);
assert.deepEqual(
  buildRepairedSearchList(brokenEntries, loginPath),
  [loginPath, signingPath, systemPath],
  'repair must keep every unrelated keychain while placing login first and removing duplicates',
);

const healthyEntries = [loginPath, signingPath, systemPath];
const healthy = assessSearchList(healthyEntries, loginPath, loginPath);
assert.equal(healthy.status, 'pass');
assert.deepEqual(healthy.proposedSearchList, healthyEntries, 'healthy state must be idempotent');

process.stdout.write('macOS Keychain search-list selftest: PASS\n');
