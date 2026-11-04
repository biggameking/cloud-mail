#!/usr/bin/env node
import assert from 'node:assert/strict';

import { resolveDeveloperDir } from './devrules-lib/xcode-developer-dir.mjs';

const executablePaths = new Set([
  '/Applications/Xcode-16.3.0.app/Contents/Developer/usr/bin/simctl',
  '/Applications/Xcode-16.4.0.app/Contents/Developer/usr/bin/simctl',
]);
const pathExists = (candidate) => executablePaths.has(candidate);

assert.equal(
  resolveDeveloperDir({
    platform: 'darwin',
    env: {},
    selectDeveloperDir: () => '/Applications/Xcode-16.3.0.app/Contents/Developer',
    readDirectory: () => [],
    pathExists,
  }),
  '/Applications/Xcode-16.3.0.app/Contents/Developer',
  'xcode-select must support versioned Xcode installations',
);

assert.equal(
  resolveDeveloperDir({
    platform: 'darwin',
    env: { DEVELOPER_DIR: '/Applications/Xcode-16.4.0.app/Contents/Developer' },
    selectDeveloperDir: () => '/Applications/Xcode-16.3.0.app/Contents/Developer',
    readDirectory: () => [],
    pathExists,
  }),
  '/Applications/Xcode-16.4.0.app/Contents/Developer',
  'an explicit Developer directory must remain the first valid candidate',
);

assert.equal(
  resolveDeveloperDir({
    platform: 'darwin',
    env: {},
    selectDeveloperDir: () => '',
    readDirectory: () => ['Xcode-16.3.0.app', 'Not-Xcode.app'],
    pathExists,
  }),
  '/Applications/Xcode-16.3.0.app/Contents/Developer',
  'bounded Xcode application discovery must handle missing xcode-select output',
);

assert.equal(
  resolveDeveloperDir({ platform: 'linux',
    readDirectory: () => { throw new Error('must not enumerate macOS applications on Linux'); },
    selectDeveloperDir: () => { throw new Error('must not invoke xcode-select on Linux'); },
    pathExists: () => { throw new Error('must not probe simctl on Linux'); } }),
  null,
  'non-macOS callers must not probe a host-specific Developer directory',
);

process.stdout.write('xcode developer directory selftest: PASS\n');
