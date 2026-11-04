#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { COPY_ROOT_FILES, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-assets.mjs';
import { collectManagedTemplateFiles } from './devrules-lib/template-sync.mjs';
import { classifyManagedTemplateFiles } from './devrules-lib/template-sync-policy.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const guides = [
  'design-hub/evaluation/image-style-cases/README.md',
  'design-hub/evaluation/ui-reconstruction-cases/README.md',
];
const routing = await fs.readFile(path.join(root, 'routing/domains/product-design.json'), 'utf8');
// An extracted runtime consumes filesystem bytes. Use the current source in
// that lane; the Git collector deliberately reads committed HEAD instead.
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-guide-distribution-'));
try {
  for (const guide of guides) {
    const target = path.join(fixture, guide);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(root, guide), target);
    await fs.writeFile(path.join(path.dirname(target), 'source-only-case.json'), '{}\n');
  }
  for (const [lane, roots] of [['initialization', COPY_ROOT_FILES], ['update', TEMPLATE_SYNC_ROOT_FILES]]) {
    const files = await collectManagedTemplateFiles(fixture, [], roots);
    const classified = classifyManagedTemplateFiles(files);
    for (const guide of guides) {
      assert.ok(routing.includes(`devrules/${guide}`), `the routed workflow requires ${guide}`);
      const asset = files.find(({ relPath }) => relPath === guide);
      assert.ok(asset, `${lane} must distribute the routed guide ${guide}`);
      assert.deepEqual(asset.content, await fs.readFile(path.join(root, guide)));
      const policy = classified.files.find(({ relPath }) => relPath === guide);
      assert.equal(policy.integrityIssue, '', `${lane} guide must satisfy managed Markdown policy: ${guide}`);
      assert.equal(policy.sourceOwnership, 'shared');
    }
    assert.ok(!files.some(({ relPath }) => /evaluation\/.*\/[^/]+\.json$/.test(relPath)),
      `${lane} must not distribute the source-only evaluation corpus`);
  }
} finally {
  await fs.rm(fixture, { recursive: true, force: true });
}
console.log('design evaluation distribution selftest: PASS');
