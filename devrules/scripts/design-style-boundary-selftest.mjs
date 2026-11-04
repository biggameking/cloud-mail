#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { validateStyle, applyStyle, publishStyle, rebuildCatalog } from './design-lib/style-library.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'design-style-boundary-'));
const pack = path.join(root, 'fixture-pack');
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); };
const metadata = { schemaVersion: 1, id: 'fixture-pack', name: 'Fixture', version: '1.0.0', description: 'Boundary fixture', status: 'published', sources: ['fixture'] };
const design = '---\nfixture: true\n---\n' + ['Overview', 'Colors', 'Typography', 'Components', "Do's and Don'ts"].map(section => `## ${section}\n`).join('\n');
function reset() {
  fs.rmSync(pack, { recursive: true, force: true });
  write(path.join(pack, 'style.json'), metadata);
  write(path.join(pack, 'DESIGN.md'), design);
  write(path.join(pack, 'evidence.json'), { sources: [{ revision: 'fixture' }] });
  write(path.join(pack, 'application.md'), 'Fixture application');
}
function rejected(label) {
  const result = validateStyle(pack);
  assert.equal(result.valid, false, `${label} must be rejected without throwing`);
  assert.ok(result.errors.length);
  for (const apply of [false, true]) {
    const destination = path.join(root, 'target');
    const library = path.join(root, 'library');
    assert.equal(applyStyle({ styleRoot: pack, targetRoot: destination, apply }).status, 'invalid');
    assert.equal(publishStyle({ sourceRoot: pack, libraryRoot: library, apply }).status, 'invalid');
    assert.equal(fs.existsSync(destination), false, 'invalid pack must not create a partial target');
    assert.equal(fs.existsSync(library), false, 'invalid pack must not create a partial library');
  }
}
try {
  reset();
  assert.equal(validateStyle(pack).valid, true);
  const before = fs.readFileSync(path.join(pack, 'DESIGN.md'));
  for (const value of [null, false, [], 'invalid', 1]) {
    reset(); write(path.join(pack, 'style.json'), value);
    rejected('non-object metadata');
  }
  for (const field of ['id', 'name', 'version', 'description']) {
    reset(); write(path.join(pack, 'style.json'), { ...metadata, [field]: { toString: null } });
    rejected(`non-text ${field}`);
  }
  for (const name of ['style.json', 'DESIGN.md', 'evidence.json', 'application.md']) {
    reset();
    const target = path.join(pack, name);
    const outside = path.join(root, `outside-${name}`);
    fs.copyFileSync(target, outside);
    fs.unlinkSync(target); fs.symlinkSync(outside, target);
    rejected(`external ${name} symlink`);
    assert.deepEqual(fs.readFileSync(outside), fs.readFileSync(target), 'rejection does not modify external bytes');
  }
  reset(); fs.unlinkSync(path.join(pack, 'application.md')); fs.mkdirSync(path.join(pack, 'application.md'));
  rejected('directory instead of v1 file');

  // Use a repository-owned valid v2 pack to protect current generated output semantics.
  const libraryRoot = path.resolve('design-hub/styles');
  const id = JSON.parse(fs.readFileSync(path.join(libraryRoot, 'catalog.json'), 'utf8')).styles[0].id;
  const v2 = path.join(root, 'v2', id);
  const resetV2 = () => { fs.rmSync(v2, { recursive: true, force: true }); fs.cpSync(path.join(libraryRoot, id), v2, { recursive: true }); };
  resetV2(); assert.equal(validateStyle(v2).valid, true);
  const v2Metadata = JSON.parse(fs.readFileSync(path.join(v2, 'style.json'), 'utf8'));
  for (const source of [{}, { sources: null }, { sources: [null] }]) {
    resetV2();
    write(path.join(v2, 'style.json'), { ...v2Metadata, rights: { ...v2Metadata.rights, mode: 'reference-only' } });
    write(path.join(v2, v2Metadata.files.evidence), source);
    assert.equal(validateStyle(v2).valid, false, 'malformed evidence must return invalid');
  }
  resetV2(); write(path.join(v2, v2Metadata.files.manifest), null);
  assert.equal(validateStyle(v2).valid, false, 'null generated manifest must return invalid');
  for (const key of ['css', 'design', 'preview']) {
    resetV2(); const target = path.join(v2, v2Metadata.files[key]);
    fs.unlinkSync(target); fs.mkdirSync(target);
    assert.equal(validateStyle(v2).valid, false, 'directories must not be read as style files');
  }
  resetV2();
  const outside = path.join(root, 'external-directory'); fs.mkdirSync(outside);
  fs.copyFileSync(path.join(v2, v2Metadata.files.application), path.join(outside, 'application.md'));
  fs.symlinkSync(outside, path.join(v2, 'linked'));
  write(path.join(v2, 'style.json'), { ...v2Metadata, status: 'draft', files: { ...v2Metadata.files, application: 'linked/application.md' } });
  const escaped = validateStyle(v2);
  assert.equal(escaped.valid, false, 'a linked ancestor cannot escape containment');
  assert.ok(escaped.errors.some(error => error.includes('non-symlink file inside')), 'containment itself must reject the escape, not unrelated generated hashes');
  const result = spawnSync(process.execPath, ['scripts/design-style-library.mjs', 'validate', '--style', v2, '--json'], { encoding: 'utf8', timeout: 30000 });
  assert.notEqual(result.status, 0);
  assert.equal(JSON.parse(result.stdout).valid, false, 'public CLI retains structured invalid output');

  reset();
  assert.equal(applyStyle({ styleRoot: pack, targetRoot: path.join(root, 'target'), apply: true }).status, 'applied');
  assert.deepEqual(fs.readFileSync(path.join(root, 'target', 'DESIGN.md')), before);
  assert.equal(publishStyle({ sourceRoot: pack, libraryRoot: path.join(root, 'library'), apply: true }).status, 'published');
  assert.equal(rebuildCatalog(path.join(root, 'library')).catalog.styles.length, 1);
  resetV2();
  assert.equal(validateStyle(v2).valid, true);
  assert.equal(applyStyle({ styleRoot: v2, targetRoot: path.join(root, 'v2-target'), apply: true }).status, 'applied');
  // Model a Windows junction to another drive through the public validator.
  // Only filesystem/path observations are virtual; the validation code is real.
  const pathMethods = ['join', 'resolve', 'relative', 'isAbsolute'];
  const savedPath = Object.fromEntries(pathMethods.map(key => [key, path[key]]));
  const savedFs = Object.fromEntries(['existsSync', 'realpathSync', 'lstatSync', 'statSync', 'readFileSync'].map(key => [key, fs[key]]));
  let externalReads = 0;
  try {
    for (const key of pathMethods) path[key] = path.win32[key];
    fs.existsSync = () => true;
    fs.realpathSync = value => value === 'C:\\fixture-pack' ? value : 'D:\\outside\\style.json';
    fs.lstatSync = () => ({ isSymbolicLink: () => false });
    fs.statSync = () => ({ isFile: () => true });
    fs.readFileSync = () => { externalReads += 1; return 'null'; };
    assert.equal(validateStyle('C:\\fixture-pack').valid, false);
    assert.equal(externalReads, 0, 'a cross-drive real path must be refused before reading metadata');
  } finally {
    Object.assign(path, savedPath);
    Object.assign(fs, savedFs);
  }
  console.log('design style boundary selftest: PASS (invalid metadata/files, contained v1/v2 and structured CLI rejection)');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
