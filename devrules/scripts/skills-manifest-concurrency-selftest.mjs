#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  commandSkillsManifestSeal,
  commandSkillsTrustSet,
  commandSkillsProvenanceSet,
  reconcileMaintainedSkillsManifest,
} from './devrules-lib/skills-manifest.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-manifest-concurrency-'));
const authorityRoot = path.join(root, 'skills');
const target = path.join(authorityRoot, '.devrules', 'manifest.json');
const lockPath = path.join(authorityRoot, '.devrules', 'maintained-manifest.lock');
const observationPath = path.join(authorityRoot, '.devrules', 'observations', 'concurrency-test.json');
const sourcePath = path.join(authorityRoot, 'alpha', 'SKILL.md');
const source = '---\nname: alpha\ndescription: An isolated concurrent writer fixture.\n---\n\n# Alpha\n';
const options = {
  env: { ...process.env, HOME: root, USERPROFILE: root, DEVRULES_SKILLS_ROOT: authorityRoot, DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '' },
  deviceId: 'concurrency-test', apply: true,
};
const context = { output() {} };
const operations = [
  ['seal', (o) => commandSkillsManifestSeal(o, context), true],
  ['trust', (o) => commandSkillsTrustSet({ ...o, skill: 'alpha', status: 'trusted', reason: 'reviewed fixture' }, context), false],
  ['provenance', (o) => commandSkillsProvenanceSet({ ...o, skill: 'alpha', kind: 'local', locator: 'new-locator' }, context), false],
  ['maintained', (o) => reconcileMaintainedSkillsManifest({ ...o, managedSkillIds: ['alpha'], provenanceLocator: 'https://github.com/fixture/skills.git', provenanceRef: '1'.repeat(40) }), false],
];

// Stop at real filesystem boundaries in this isolated process; no sleeps,
// production hooks or guessed scheduling delays are needed.
async function interceptOnce(method, matches, before, run) {
  const original = fs[method];
  let triggered = false;
  fs[method] = async (...args) => {
    if (!triggered && matches(args)) {
      triggered = true;
      await before();
    }
    return original(...args);
  };
  try {
    const result = await run();
    assert.equal(triggered, true, `expected ${method} boundary`);
    return result;
  } finally { fs[method] = original; }
}

try {
  await fs.mkdir(path.dirname(sourcePath), { recursive: true });
  await fs.writeFile(sourcePath, source);
  await commandSkillsManifestSeal(options, context);
  await commandSkillsProvenanceSet({ ...options, skill: 'alpha', kind: 'local', locator: 'original' }, context);
  const original = await fs.readFile(target, 'utf8');
  const originalObservation = await fs.readFile(observationPath, 'utf8');
  async function reset(changedSource = false) {
    await fs.writeFile(sourcePath, source + (changedSource ? '\nPlanned source change.\n' : ''));
    await fs.writeFile(target, original);
    await fs.writeFile(observationPath, originalObservation);
  }
  const unchanged = async (bytes = original) => {
    assert.equal(await fs.readFile(target, 'utf8'), bytes);
    assert.equal(await fs.readFile(observationPath, 'utf8'), originalObservation);
  };

  // Before the repair both public commands returned applied, but the first
  // writer silently erased the second writer's completed provenance update.
  let competing;
  await interceptOnce('stat', ([file]) => file === target, async () => {
    competing = await Promise.allSettled([operations[2][1](options)]);
  }, () => operations[1][1](options));
  let final = JSON.parse(await fs.readFile(target, 'utf8'));
  assert.equal(competing[0].status, 'rejected', `overlapping writers must share the lock; competing=${competing[0].value?.mode}, finalLocator=${final.skills[0].provenance.locator}`);
  assert.match(competing[0].reason.message, /holds lock/);
  assert.equal(final.skills[0].trust.status, 'trusted');
  assert.equal(final.skills[0].provenance.locator, 'original');
  assert.equal(final.revision, JSON.parse(original).revision + 1);

  for (const [label, operation, changedSource] of operations) {
    await reset(changedSource);
    await withFileLock(lockPath, async () => {
      const lockBytes = await fs.readFile(lockPath, 'utf8');
      await assert.rejects(operation(options), /holds lock/, `${label}: shared write lock`);
      await unchanged();
      const preview = await operation({ ...options, apply: false });
      assert.equal(preview.mode, 'dry-run', `${label}: preview is read-only under contention`);
      await unchanged();
      assert.equal(await fs.readFile(lockPath, 'utf8'), lockBytes);
    });

    // A writer that completed before lock acquisition must retain its bytes.
    for (const patch of [{ revision: 100 }, { extraOwnerNote: 'preserve annotation-only concurrent edit' }]) {
      await reset(changedSource);
      const concurrent = `${JSON.stringify({ ...JSON.parse(original), ...patch })}\n`;
      await interceptOnce('open', ([file, flags]) => file === lockPath && flags === 'wx',
        () => fs.writeFile(target, concurrent),
        () => assert.rejects(operation(options), /manifest changed/, `${label}: stale manifest plan`));
      await unchanged(concurrent);
    }

    // Source changes invalidate a plan even when the manifest itself is stable.
    await reset(changedSource);
    await interceptOnce('open', ([file, flags]) => file === lockPath && flags === 'wx',
      () => fs.appendFile(sourcePath, '\nConcurrent source edit.\n'),
      () => assert.rejects(operation(options), /catalog changed/, `${label}: stale source plan`));
    await unchanged();

    await reset(changedSource);
    const result = await operation(options);
    assert.equal(result.mode, 'applied', `${label}: unchanged plan remains writable`);
    assert.equal(JSON.parse(await fs.readFile(target, 'utf8')).revision, JSON.parse(original).revision + 1);
    await assert.rejects(fs.access(lockPath), { code: 'ENOENT' });
  }

  await reset();
  await fs.rm(target);
  await interceptOnce('open', ([file, flags]) => file === lockPath && flags === 'wx',
    () => fs.writeFile(target, original),
    () => assert.rejects(commandSkillsManifestSeal(options, context), /manifest changed/));
  await unchanged();

  // A newer unsealed payload appearing after the audit read must not become
  // the basis for a trust/provenance write merely because a second read sees it.
  for (const operation of [operations[1][1], operations[2][1]]) {
    await reset();
    const changed = JSON.parse(original);
    changed.skills[0].digest = `sha256:${'0'.repeat(64)}`;
    const bytes = `${JSON.stringify(changed)}\n`;
    const readFile = fs.readFile;
    let injected = false;
    fs.readFile = async (...args) => {
      const content = await readFile(...args);
      if (!injected && args[0] === target) {
        injected = true;
        await fs.writeFile(target, bytes);
      }
      return content;
    };
    try { await assert.rejects(operation(options), /manifest changed/); }
    finally { fs.readFile = readFile; }
    assert.equal(injected, true);
    await unchanged(bytes);
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('skills manifest concurrency selftest: PASS (real overlapping commands; 4 writers with lock, dry-run, stale manifest/source and normal apply)');
