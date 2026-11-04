#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditPersonalDataManifest } from './devrules-lib/personal-data-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canonical = await auditPersonalDataManifest(root);
assert.equal(canonical.status, 'pass', JSON.stringify(canonical.issues, null, 2));
assert.ok(canonical.declaredFiles.includes('registry/apple-signing-records/apple-xuwei-qin-yqddb7p4hc.json'));
assert.ok(!canonical.declaredFiles.includes('registry/README.md'));

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-personal-data-'));
try {
  await fs.mkdir(path.join(temporary, 'registry', 'device-records'), { recursive: true });
  await fs.writeFile(path.join(temporary, 'registry', 'device-records', 'device.json'), '{}');
  await fs.writeFile(path.join(temporary, 'template.json'), JSON.stringify({ gitHosting: { visibility: 'public' } }));
  await fs.writeFile(path.join(temporary, 'personal-data.json'), JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-personal-data-manifest',
    repositoryVisibilityRequired: 'private',
    syncPolicy: {
      authority: 'mutable-source-git',
      destinations: ['immutable-device-runtime'],
      excludedDestinations: ['project-template-payload'],
      secretMaterialAllowed: false,
    },
    entries: [{ path: 'registry/device-records', recursive: true, classification: 'personal-device-inventory' }],
  }));
  const publicAudit = await auditPersonalDataManifest(temporary);
  assert.equal(publicAudit.status, 'fail');
  assert.ok(publicAudit.issues.some((issue) => issue.code === 'personal-data-repository-not-private'));
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}

console.log('personal data manifest selftest passed');
