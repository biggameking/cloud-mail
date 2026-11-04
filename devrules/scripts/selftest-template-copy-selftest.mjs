#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';

import { templateFixtureCopyAllowed } from './devrules-lib/selftest-template-copy.mjs';

const root = path.resolve('/tmp/devrules-template-fixture');
assert.equal(templateFixtureCopyAllowed(root, root), true);
assert.equal(templateFixtureCopyAllowed(root, path.join(root, 'scripts', 'devrules.mjs')), true);
for (const excluded of ['.git', '.codegraph', '.devrules-source-journal', '.selftest', '.selftest-out', 'node_modules', 'releases']) {
  assert.equal(templateFixtureCopyAllowed(root, path.join(root, excluded)), false);
  assert.equal(templateFixtureCopyAllowed(root, path.join(root, excluded, 'private-state')), false);
}

console.log('selftest template copy selftest: PASS');
