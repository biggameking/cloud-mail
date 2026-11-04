#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPersonalDataManifest } from './devrules-lib/personal-data-manifest.mjs';
import { collectManagedTemplateFiles } from './devrules-lib/template-sync.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-assets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const canonical = await auditPersonalDataManifest(root);
assert.equal(canonical.status, 'pass', JSON.stringify(canonical.issues));
for (const name of ['credential-custody', 'source-project-profile', 'engineering-errors', 'engineering-learnings']) {
  assert.ok(canonical.declaredFiles.includes(`personal-records/${name}.md`), `missing shared record ${name}`);
}
const managed = await collectManagedTemplateFiles(root, TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES);
assert.ok(managed.some((entry) => entry.relPath === 'scripts/devrules-lib/personal-data-manifest.mjs'), 'template collector returned no audit module');
assert.ok(!managed.some((entry) => entry.relPath.startsWith('personal-records/') || entry.relPath.startsWith('registry/')), 'private records entered application payload');

const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-private-records-'));
const fixture = path.join(temporary, 'repo');
await fs.mkdir(path.join(fixture, 'registry'), { recursive: true });
await fs.mkdir(path.join(fixture, 'personal-records'));
await fs.writeFile(path.join(fixture, 'template.json'), JSON.stringify({ gitHosting: { visibility: 'private' } }));
const policy = JSON.parse(await fs.readFile(path.join(root, 'personal-data.json'), 'utf8'));
const note = 'personal-records/note.md';
const noteEntry = { path: 'personal-records', recursive: true, classification: 'personal-project-portfolio' };
async function manifest(entries = [noteEntry]) {
  await fs.writeFile(path.join(fixture, 'personal-data.json'), JSON.stringify({ ...policy, entries }));
}
async function auditText(text) {
  await manifest();
  await fs.writeFile(path.join(fixture, note), text);
  return auditPersonalDataManifest(fixture);
}
function rejects(result, code) {
  assert.equal(result.status, 'fail');
  assert.ok(result.issues.some((item) => item.code === `personal-data-${code}`), JSON.stringify(result.issues));
}

try {
  assert.equal((await auditText('# Historical note\nCredential reference: apple-main\nAPI_KEY=<configured-locally>\n')).status, 'pass');
  assert.equal((await auditText('The account identity is not a token: never put credentials in a project record.\n')).status, 'pass');
  const samples = [
    'ghp_' + 'a'.repeat(36),
    'sk-' + 'b'.repeat(30),
    'AIza' + 'c'.repeat(35),
    'Bearer ' + 'd'.repeat(24),
    'eyJ' + 'e'.repeat(12) + '.' + 'f'.repeat(16) + '.' + 'g'.repeat(16),
    '-----BEGIN ' + 'PRIVATE KEY-----',
    'https://user:example-password@internal.example',
    'APP_PASSWORD=example-password',
    '**Password**: example-password',
    '{"password": "example-password"}',
  ];
  for (const sample of samples) {
    const result = await auditText(`<historical-context>\n${sample}\n`);
    rejects(result, 'secret-material');
    assert.ok(!JSON.stringify(result).includes(sample), 'audit echoed sensitive content');
  }
  const binary = await auditText(Buffer.from([0, 1, 2, 3]));
  rejects(binary, 'file-type-forbidden');
  rejects(await auditText(Buffer.from([0xff, 0xfe])), 'text-unreadable');
  await auditText('# Safe note\n');

  await manifest([]);
  rejects(await auditPersonalDataManifest(fixture), 'record-undeclared');

  for (const name of ['asset.png', 'history.bundle', '.env.local', 'private.pem']) {
    const relative = `personal-records/${name}`;
    await fs.writeFile(path.join(fixture, relative), 'not allowed');
    await manifest();
    rejects(await auditPersonalDataManifest(fixture), 'file-type-forbidden');
    await fs.unlink(path.join(fixture, relative));
  }
  for (const unsafe of ['../outside.md', '/outside.md', 'C:\\outside.md', 'personal-records/../note.md']) {
    await manifest([{ ...noteEntry, path: unsafe }]);
    rejects(await auditPersonalDataManifest(fixture), 'path-invalid');
  }
  await manifest([{ ...noteEntry, path: 'scripts/private.md' }]);
  rejects(await auditPersonalDataManifest(fixture), 'project-payload-forbidden');
  await manifest([{ ...noteEntry, path: 'references', recursive: true }]);
  rejects(await auditPersonalDataManifest(fixture), 'project-payload-forbidden');
  await manifest([{ ...noteEntry, recursive: false }]);
  rejects(await auditPersonalDataManifest(fixture), 'recursive-required');
  await manifest([{ ...noteEntry, path: 'personal-records/missing.md' }]);
  rejects(await auditPersonalDataManifest(fixture), 'path-missing');

  const external = path.join(temporary, 'external');
  await fs.mkdir(external);
  await fs.writeFile(path.join(external, 'outside.md'), samples[0]);
  await fs.symlink(external, path.join(fixture, 'personal-records/linked'), 'dir');
  await manifest([{ ...noteEntry, path: 'personal-records/linked' }]);
  rejects(await auditPersonalDataManifest(fixture), 'symlink-forbidden');
  await manifest([{ ...noteEntry, path: 'personal-records', recursive: true }]);
  rejects(await auditPersonalDataManifest(fixture), 'symlink-forbidden');
  await fs.unlink(path.join(fixture, 'personal-records/linked'));

  const jsonNote = 'personal-records/note.JSON';
  await fs.writeFile(path.join(fixture, jsonNote), JSON.stringify({ password: 'example-password' }));
  await manifest();
  rejects(await auditPersonalDataManifest(fixture), 'secret-material');
  await fs.writeFile(path.join(fixture, jsonNote), '{"broken": "private-observation"');
  const malformed = await auditPersonalDataManifest(fixture);
  rejects(malformed, 'json-invalid');
  assert.ok(!JSON.stringify(malformed).includes('private-observation'), 'JSON error echoed source text');
  await fs.unlink(path.join(fixture, jsonNote));

  await manifest();
  await fs.writeFile(path.join(fixture, 'template.json'), JSON.stringify({ gitHosting: { visibility: 'public' } }));
  rejects(await auditPersonalDataManifest(fixture), 'repository-not-private');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
console.log('personal data records selftest passed: shared records, payload exclusion, text privacy, local artifacts, path and symlink boundaries');
