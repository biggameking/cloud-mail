import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initializeRepo, scanRepo } from './devrules-lib/repo-init-audit-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-init-boundary-'));
try {
  for (const kind of ['missing', 'same', 'different', 'new-file', 'new-symlink', 'dangling-symlink', 'parent-symlink']) {
    const repo = path.join(root, kind);
    const template = path.join(root, `template-${kind}`);
    const target = path.join(repo, 'devrules', 'rules', 'race.md');
    const outside = path.join(root, `outside-${kind}.txt`);
    const parentOutside = path.join(root, `outside-dir-${kind}`);
    await fs.mkdir(repo, { recursive: true });
    await fs.mkdir(path.join(template, 'rules'), { recursive: true });
    await fs.writeFile(path.join(template, 'rules', 'race.md'), 'template-content');
    await fs.writeFile(outside, 'preserve-this-content');
    if (['same', 'different', 'dangling-symlink', 'parent-symlink'].includes(kind)) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      if (kind === 'dangling-symlink') await fs.symlink(`${outside}.missing`, target);
      else if (kind === 'parent-symlink') {
        await fs.mkdir(parentOutside); await fs.rmdir(path.dirname(target));
        await fs.symlink(parentOutside, path.dirname(target));
      } else await fs.writeFile(target, kind === 'same' ? 'template-content' : 'user-content', { mode: 0o600 });
    }
    const original = { writeFile: fs.writeFile, open: fs.open };
    let injected = false; let result; let failure;
    const beforeWrite = async file => {
      if (String(file) !== target) throw new Error('fixture-stop-after-copy');
      if (!injected && ['new-file', 'new-symlink'].includes(kind)) {
        injected = true;
        if (kind === 'new-file') await original.writeFile(target, 'concurrent-user-file', { mode: 0o600 });
        else await fs.symlink(outside, target);
      }
    };
    fs.writeFile = async (file, ...args) => { await beforeWrite(file); return original.writeFile(file, ...args); };
    fs.open = async (file, flags, ...args) => {
      if (flags === 'wx') await beforeWrite(file);
      return original.open(file, flags, ...args);
    };
    try {
      result = await initializeRepo(repo, { apply: true }, { templateRoot: template, version: '0.0.0', homeDir: root });
    } catch (error) { failure = error; } finally { Object.assign(fs, original); }
    const actions = result?.actions || failure?.actions || [];
    const action = actions.find(entry => entry.path === target);
    if (kind === 'missing') {
      assert.equal(await fs.readFile(target, 'utf8'), 'template-content');
      assert.equal(action?.action, 'copy'); assert.equal(action.mode, 'applied');
      assert.equal(action.expectedAfter.mode, (await fs.stat(target)).mode & 0o7777);
    } else if (kind === 'same' || kind === 'different') {
      assert.equal(await fs.readFile(target, 'utf8'), kind === 'same' ? 'template-content' : 'user-content');
      assert.equal(action?.action, 'skip'); assert.equal((await fs.stat(target)).mode & 0o777, 0o600);
    } else if (kind === 'new-file') {
      assert.equal(injected, true);
      assert.equal(await fs.readFile(target, 'utf8'), 'concurrent-user-file');
      assert.equal((await fs.stat(target)).mode & 0o777, 0o600); assert.equal(action?.action, 'skip');
    } else if (kind === 'new-symlink') {
      assert.equal(injected, true); assert.equal((await fs.lstat(target)).isSymbolicLink(), true);
      assert.equal(await fs.readFile(outside, 'utf8'), 'preserve-this-content');
      assert.equal(action?.action, 'skip');
    } else if (kind === 'dangling-symlink') {
      assert.equal((await fs.lstat(target)).isSymbolicLink(), true);
      await assert.rejects(fs.lstat(`${outside}.missing`), { code: 'ENOENT' });
      assert.match(failure?.message || '', /regular file|symlink/);
    } else {
      await assert.rejects(fs.lstat(path.join(parentOutside, 'race.md')), { code: 'ENOENT' });
      assert.match(failure?.message || '', /symlinked parent/);
    }
  }
  const dryRepo = path.join(root, 'dry'); const dryTemplate = path.join(root, 'dry-template');
  await fs.mkdir(dryRepo); await fs.mkdir(path.join(dryTemplate, 'rules'), { recursive: true });
  await fs.writeFile(path.join(dryTemplate, 'rules', 'dry.md'), 'dry-template');
  // Later bootstrap requires a complete template. The copy action is observable
  // in the propagated partial receipt while all filesystem operations stay dry.
  let dryResult;
  try { dryResult = await initializeRepo(dryRepo, {}, { templateRoot: dryTemplate, version: '0.0.0', homeDir: root }); }
  catch (error) { dryResult = { actions: error.actions }; }
  const dryAction = dryResult.actions.find(entry => entry.path === path.join(dryRepo, 'devrules', 'rules', 'dry.md'));
  assert.equal(dryAction.mode, 'dry-run'); assert.equal(dryAction.action, 'copy');
  assert.deepEqual(await fs.readdir(dryRepo), []);

  for (const malformed of [true, false]) {
    const repo = path.join(root, `manifest-${malformed}`);
    await fs.mkdir(path.join(repo, 'devrules'), { recursive: true });
    await fs.writeFile(path.join(repo, 'devrules', 'always-readme.md'), '# entry');
    await fs.writeFile(path.join(repo, 'devrules', 'manifest.json'), malformed ? '{' : '{"schemaVersion":1}');
    const status = await scanRepo(repo);
    assert.equal(status.hasManifest, true);
    assert.equal(status.maturityLevel, malformed ? 0 : 2);
    assert.equal(Boolean(status.manifestValidationError), malformed);
  }
} finally { await fs.rm(root, { recursive: true, force: true }); }
console.log('repository initialization boundary selftest: PASS');
