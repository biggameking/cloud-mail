#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  gitChangedPaths, pathClaimCovers, runCli, validateChangedPathCoverage,
  validateDeliveryManifest, validateDeliveryManifestFile, validateSourceIdentity,
} from './self-iteration-delivery.mjs';
import { baseManifest, report, withBundle } from './self-iteration-delivery-test-support.mjs';

const failures = [];
function test(name, callback) {
  try { callback(); }
  catch (error) { failures.push({ name, message: error.message }); }
}
const cli = fileURLToPath(new URL('./self-iteration-delivery.mjs', import.meta.url));
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'delivery-boundaries-'));
function init(root, extra = []) {
  return runCli(['init', '--root', root, '--change-id', 'boundary-fixture',
    '--title', 'Boundary fixture', '--base-commit', 'abcdef1', '--json', ...extra]);
}

try {
  for (const args of [['--require-exact-identity'], ['--require-exact-identity=true'],
    ['--require-exact-identity', 'true']]) test(`exact identity ${args.join(' ')}`, () => {
    assert.throws(() => runCli(['validate', ...args], temporary), /requires --base-ref/);
  });
  for (const args of [['--require-exact-identity=false'], ['--require-exact-identity', 'false']]) {
    test(`explicit disabled identity ${args.join(' ')}`, () => withBundle(({ directory }) => {
      const result = runCli(['validate', '--manifest', path.join(directory, 'manifest.json'), ...args], temporary);
      assert.equal(result.ok, true); assert.equal(result.identity, null);
    }));
  }
  for (const flag of ['require-exact-identity', 'json']) for (const value of ['', 'yes', '1']) {
    test(`invalid boolean ${flag}=${value} before writes`, () => {
      const root = fs.mkdtempSync(path.join(temporary, 'invalid-boolean-'));
      assert.throws(() => init(root, [`--${flag}=${value}`]), /requires true or false/);
      assert.deepEqual(fs.readdirSync(root), []);
    });
  }
  test('inline string values preserve every equals suffix', () => {
    const root = path.join(temporary, 'root=A=B'); fs.mkdirSync(root);
    const result = runCli(['init', `--root=${root}`, '--change-id=inline-equals',
      '--title=A=B=C', '--base-commit=abcdef1', '--json=true'], temporary);
    assert.equal(result.root, root);
    assert.equal(JSON.parse(fs.readFileSync(result.manifestPath)).title, 'A=B=C');
  });
  for (const value of ['true', 'false']) test(`CLI JSON output ${value}`, () => withBundle(({ directory }) => {
    const result = spawnSync(process.execPath, [cli, 'validate', '--manifest', path.join(directory, 'manifest.json'),
      `--json=${value}`], { encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 0); assert.equal(result.stderr, '');
    if (value === 'true') assert.equal(JSON.parse(result.stdout).ok, true);
    else assert.match(result.stdout, /Delivery packet validation: PASS/);
  }));
  test('spawned CLI inline exact identity fails closed', () => withBundle(({ directory }) => {
    const result = spawnSync(process.execPath, [cli, 'validate', '--manifest', path.join(directory, 'manifest.json'),
      '--require-exact-identity=true', '--json'], { encoding: 'utf8', timeout: 15_000 });
    assert.equal(result.status, 1); assert.match(result.stderr, /requires --base-ref/);
    assert.equal(result.stdout, '');
  }));

  const malformed = [
    ['executed null', v => v.validation.executed.push(null), 'validation.executed[1]'],
    ['deferred null', v => v.validation.deferred.push(null), 'validation.deferred[1]'],
    ['executed object', v => { v.validation.executed = {}; }, 'validation.executed'],
    ['criteria object', v => { v.acceptanceCriteria = {}; }, 'acceptanceCriteria'],
    ['decisions object', v => { v.requirementLineage.decisions = {}; }, 'requirementLineage.decisions'],
    ['requirements object', v => { v.requirementLineage.requirements = {}; }, 'requirementLineage.requirements'],
  ];
  for (const [name, edit, field] of malformed) test(name, () => withBundle(({ directory, manifest }) => {
    edit(manifest);
    const manifestPath = path.join(directory, 'manifest.json');
    const direct = validateDeliveryManifest(manifest, { manifestPath });
    assert.equal(direct.ok, false);
    assert(direct.errors.some(x => x.field === field));
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.deepEqual(validateDeliveryManifestFile(manifestPath), { path: manifestPath, ...direct });
    const result = spawnSync(process.execPath, [cli, 'validate', '--manifest', manifestPath, '--json'], {
      encoding: 'utf8', timeout: 15_000,
    });
    assert.equal(result.status, 1);
    assert.equal(JSON.parse(result.stdout).results[0].ok, false);
    assert.equal(result.stderr, '');
  }));

  for (const [date, valid] of [['2026-02-30', false], ['2026-02-29', false], ['2026-04-31', false],
    ['2024-02-29', true], ['2000-02-29', true], ['1900-02-29', false], ['0001-01-01', true]]) {
    test(`calendar ${date}`, () => withBundle(({ directory, manifest }) => {
      manifest.createdAt = date; manifest.updatedAt = date;
      const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
      assert.equal(result.ok, valid, JSON.stringify(result.errors));
    }));
  }
  for (const claim of ['src/bad\0.mjs', 'C:outside.mjs', 'C:\\outside.mjs', '/outside.mjs',
    '../outside', 'src/../outside', 'src/\tbad', 'src/bad\nname', 'src/ /../outside']) {
    test(`unsafe claim ${JSON.stringify(claim)}`, () => withBundle(({ directory, manifest }) => {
      manifest.scope.changedPaths = [claim]; manifest.requirementLineage.requirements[0].changedPaths = [claim];
      const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
      assert.equal(result.ok, false);
      assert(result.errors.some(x => x.field === 'scope.changedPaths[0]'));
    }));
  }
  test('compatible path normalization', () => {
    assert(pathClaimCovers('./src/**', 'src/feature.mjs'));
    assert(pathClaimCovers('src\\**', 'src/feature.mjs'));
    assert(!pathClaimCovers('src/a', 'src/a '), 'filename whitespace must not be trimmed away');
  });

  test('report directory is a structured error', () => withBundle(({ directory, manifest }) => {
    fs.unlinkSync(path.join(directory, 'report.md')); fs.mkdirSync(path.join(directory, 'report.md'));
    const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    assert.equal(result.ok, false); assert(result.errors.some(x => x.field === 'report'));
  }));
  if (process.platform !== 'win32') test('report symlink is rejected', () => withBundle(({ directory, manifest }) => {
    const target = path.join(temporary, 'outside-report.md'); fs.writeFileSync(target, report(manifest));
    fs.unlinkSync(path.join(directory, 'report.md')); fs.symlinkSync(target, path.join(directory, 'report.md'));
    const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    assert.equal(result.ok, false); assert(result.errors.some(x => x.field === 'report'));
    assert.equal(fs.readFileSync(target, 'utf8'), report(manifest));
  }));
  // An absent path, a directory and a symlink are three different conditions. The
  // diagnostic used to report all of them as a symlink problem, which sends a
  // reader looking for a symlink that was never there; the two sibling readers in
  // the repository already name the actual condition, so this one was the outlier.
  const bodyFailure = (errors) => errors.filter(x => x.field === 'report').map(x => x.message).join(' | ');
  test('an absent manifest names absence rather than a symlink', () => {
    const result = validateDeliveryManifestFile(path.join(temporary, 'absent-manifest.json'));
    assert.equal(result.ok, false); assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].message, /does not exist/);
    assert.doesNotMatch(result.errors[0].message, /symlink/);
    assert.match(result.errors[0].message, /absent-manifest\.json/, 'the message names the path');
  });
  test('an absent report names absence rather than a symlink', () => withBundle(({ directory, manifest }) => {
    fs.unlinkSync(path.join(directory, 'report.md'));
    const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    assert.equal(result.ok, false);
    assert.match(bodyFailure(result.errors), /does not exist/);
    assert.doesNotMatch(bodyFailure(result.errors), /symlink/);
  }));
  test('a report that is not a regular file names the file requirement', () => withBundle(({ directory, manifest }) => {
    fs.unlinkSync(path.join(directory, 'report.md')); fs.mkdirSync(path.join(directory, 'report.md'));
    const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    assert.equal(result.ok, false);
    assert.match(bodyFailure(result.errors), /must be a regular file/);
    assert.doesNotMatch(bodyFailure(result.errors), /symlink/);
  }));
  if (process.platform !== 'win32') test('a symlinked report still names the symlink', () => withBundle(({ directory, manifest }) => {
    const target = path.join(temporary, 'named-outside-report.md'); fs.writeFileSync(target, report(manifest));
    fs.unlinkSync(path.join(directory, 'report.md')); fs.symlinkSync(target, path.join(directory, 'report.md'));
    const result = validateDeliveryManifest(manifest, { manifestPath: path.join(directory, 'manifest.json') });
    assert.equal(result.ok, false);
    assert.match(bodyFailure(result.errors), /must not be a symlink/);
  }));
  test('symlinked delivery parent preserves outside directory', () => {
    const root = path.join(temporary, 'linked-root'), outside = path.join(temporary, 'outside');
    fs.mkdirSync(root); fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(root, 'delivery'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => init(root), /symlink|physical|symbolic/i);
    assert.deepEqual(fs.readdirSync(outside), []);
  });
  test('invalid head does not create bundle directories', () => {
    const root = path.join(temporary, 'invalid-head'); fs.mkdirSync(root);
    assert.throws(() => init(root, ['--head-commit', 'invalid']), /exact commit/);
    assert.deepEqual(fs.readdirSync(root), []);
  });
  test('existing bundle file prevents all new file writes', () => {
    const root = path.join(temporary, 'existing');
    const directory = path.join(root, 'delivery/changes/boundary-fixture');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'report.md'), 'human-owned report\n');
    assert.throws(() => init(root), /already exists/);
    assert.deepEqual(fs.readdirSync(directory), ['report.md']);
    assert.equal(fs.readFileSync(path.join(directory, 'report.md'), 'utf8'), 'human-owned report\n');
  });
  if (process.platform !== 'win32') test('dangling bundle target is preserved', () => {
    const root = path.join(temporary, 'dangling');
    const directory = path.join(root, 'delivery/changes/boundary-fixture');
    fs.mkdirSync(directory, { recursive: true });
    const target = path.join(temporary, 'absent-outside-report');
    fs.symlinkSync(target, path.join(directory, 'report.md'));
    assert.throws(() => init(root), /already exists/);
    assert.equal(fs.lstatSync(path.join(directory, 'report.md')).isSymbolicLink(), true);
    assert.equal(fs.existsSync(target), false);
    assert.deepEqual(fs.readdirSync(directory), ['report.md']);
  });

  test('literal Git coverage and post-test identity', () => {
    const root = path.join(temporary, 'git'); fs.mkdirSync(root);
    const git = (...args) => execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    git('init', '-b', 'main'); git('config', 'user.name', 'delivery fixture');
    git('config', 'user.email', 'fixture@example.invalid'); git('config', 'commit.gpgsign', 'false');
    git('config', 'core.hooksPath', path.join(temporary, 'no-hooks'));
    git('commit', '--allow-empty', '-m', 'base'); const base = git('rev-parse', 'HEAD');
    const paths = ['src/中文.mjs', 'src/space .mjs'];
    if (process.platform !== 'win32') paths.push('src/new\nline.mjs', 'src/tab\tname.mjs', 'src/trailing ');
    fs.mkdirSync(path.join(root, 'src'));
    for (const file of paths) fs.writeFileSync(path.join(root, file), 'fixture\n');
    git('add', 'src'); git('commit', '-m', 'implementation'); const tested = git('rev-parse', 'HEAD');
    assert.deepEqual(gitChangedPaths(root, base).sort(), [...paths].sort());
    const manifest = baseManifest(); manifest.scope.changedPaths = ['src/**'];
    manifest.source.baseCommit = base; manifest.source.headCommit = tested;
    manifest.source.acceptanceOnlyPaths = ['notes/**'];
    const manifestPath = path.join(temporary, 'identity-manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.equal(validateChangedPathCoverage(root, base, [{ path: manifestPath }]).ok, true);
    const notes = ['notes/中文.md'];
    if (process.platform !== 'win32') notes.push('notes/new\nline.md', 'notes/trailing ');
    fs.mkdirSync(path.join(root, 'notes'));
    for (const file of notes) fs.writeFileSync(path.join(root, file), 'acceptance\n');
    git('add', 'notes'); git('commit', '-m', 'acceptance');
    const identity = validateSourceIdentity(root, base, { path: manifestPath }, { headRef: 'HEAD', requireExactIdentity: true });
    assert.equal(identity.ok, true, JSON.stringify(identity));
    assert.deepEqual(identity.changedAfterTest.sort(), [...notes].sort());
    assert.deepEqual(identity.nonAcceptanceChanges, []);
  });
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }

if (failures.length) {
  process.stderr.write(`${JSON.stringify({ failures }, null, 2)}\n`);
  process.exitCode = 1;
} else process.stdout.write('Self-iteration delivery boundary selftest: PASS\n');
