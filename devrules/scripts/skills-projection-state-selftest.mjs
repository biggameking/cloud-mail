#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildSkillsBundleStatus, commandSkillsBundleSync } from './devrules-lib/skills-bundle-authority.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-projection-state-'));
const statePath = path.join(root, 'state.json');
const bundleRepo = path.join(root, 'missing-bundle');
const options = { env: { ...process.env, HOME: root, USERPROFILE: root }, statePath, bundleRepo };
const invalid = [null, false, 'invalid', [], {}, { schemaVersion: 1, projections: [] }, { schemaVersion: 1, projections: null },
  ...[null, false, [], {}, { baseDigest: [] }, { baseDigest: 'not-a-digest' }].map((entry) => ({ schemaVersion: 1, projections: { '/fixture/skill': entry } })),
];
try {
  const missing = await buildSkillsBundleStatus(options);
  assert.equal(missing.authority.sourceState, 'missing', 'absent state is a supported first-use state');
  await assert.rejects(fs.access(statePath), { code: 'ENOENT' });
  for (const candidate of invalid) {
    const bytes = `${JSON.stringify(candidate)}\n`;
    await fs.writeFile(statePath, bytes);
    await assert.rejects(buildSkillsBundleStatus(options), /projection state has an invalid schema/);
    for (const apply of [false, true]) {
      await assert.rejects(commandSkillsBundleSync({ ...options, apply }, { output() {} }), /projection state has an invalid schema/);
      assert.equal(await fs.readFile(statePath, 'utf8'), bytes, 'invalid state must never be silently replaced');
      await assert.rejects(fs.access(bundleRepo), { code: 'ENOENT' });
      await assert.rejects(fs.access(path.join(root, 'bundle-sync.lock')), { code: 'ENOENT' });
    }
  }
  for (const projections of [{}, { '/fixture/skill': { baseDigest: `sha256:${'a'.repeat(64)}` } }]) {
    const bytes = `${JSON.stringify({ schemaVersion: 1, projections })}\n`;
    await fs.writeFile(statePath, bytes);
    assert.equal((await buildSkillsBundleStatus(options)).authority.sourceState, 'missing');
    assert.equal(await fs.readFile(statePath, 'utf8'), bytes);
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('skills projection state selftest: PASS (13 invalid states rejected before bootstrap/write; missing and valid states preserved)');
