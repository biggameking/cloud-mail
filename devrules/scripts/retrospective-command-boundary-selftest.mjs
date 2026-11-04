#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runRetrospective } from './devrules-lib/retrospective-command.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-options-'));
async function snapshot(directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const result = {};
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name);
    result[entry.name] = entry.isDirectory() ? await snapshot(file) : {
      bytes: (await fs.readFile(file)).toString('base64'), mode: (await fs.stat(file)).mode,
    };
  }
  return result;
}
try {
  const source = path.join(root, 'source');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'fixture.jsonl'), [
    { type: 'session', id: 'fixture', timestamp: '2026-09-01T00:00:00Z' },
    { type: 'message', timestamp: '2026-09-01T00:01:00Z', message: { role: 'user', content: 'Verify the fixture.' } },
  ].map(JSON.stringify).join('\n') + '\n');
  const common = {
    homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config'),
    registryRoot: path.join(root, 'registry'), workReceiptDataRoot: path.join(root, 'receipts'),
    runtimeDeviceId: 'fixture-device', portfolio: { status: 'pass', projects: [], deviceProfiles: [] },
    sharedHealthDir: false, sharedDeliveryDir: false, now: '2026-09-20T00:00:00.000Z',
    sourceDescriptors: [{ id: 'pi-agent', adapter: 'pi-jsonl', roots: [source], extensions: ['.jsonl'] }],
  };
  // Invalid options must fail before a lock directory, source scan or derived write.
  for (const apply of [false, true]) {
    const before = await snapshot(root);
    await assert.rejects(runRetrospective({ ...common, apply, retentionDays: 'bad' }), /invalid --retention-days/);
    assert.deepEqual(await snapshot(root), before);
  }
  const baseline = await runRetrospective({ ...common, apply: true, retentionDays: '180', maxEvidenceChars: '600' });
  assert.equal(baseline.applied, true);
  assert.equal(baseline.coverage.sources[0].counts.malformed, 0);
  const saved = await snapshot(root);
  for (const [key, flag] of [
    ['maxEvidenceChars', 'max-evidence-chars'],
    ['maxRetainedPerCategory', 'max-retained-per-category'],
    ['maxEvidencePerCandidate', 'max-evidence-per-candidate'],
    ['sinceDays', 'since-days'],
    ['retentionDays', 'retention-days'],
  ]) {
    for (const spelling of [key, flag]) {
      for (const apply of [false, true]) {
        await assert.rejects(runRetrospective({ ...common, apply, [spelling]: 'bad' }), new RegExp(`invalid --${flag}`));
        assert.deepEqual(await snapshot(root), saved, `${spelling}: invalid configuration must preserve prior evidence`);
      }
    }
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('Retrospective command boundary selftest: PASS');
