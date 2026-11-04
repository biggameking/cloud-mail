#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STANDALONE_ASSETS, standaloneWorkspace } from './devrules-lib/workrules/standalone.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'workrules-standalone-')));
const source = path.join(temporary, 'source');
const workspace = path.join(temporary, 'office workspace');

async function exists(target) {
  return fs.access(target).then(() => true, () => false);
}

try {
  await fs.mkdir(source, { recursive: true });
  await fs.mkdir(workspace, { recursive: true });
  await fs.copyFile(path.join(repository, 'template.json'), path.join(source, 'template.json'));
  for (const [from] of STANDALONE_ASSETS) {
    const target = path.join(source, from);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(repository, from), target);
  }

  const human = '# Project guidance\n\nHuman-owned creative contract.\n\n';
  await fs.writeFile(path.join(workspace, 'AGENTS.md'), human);
  await fs.writeFile(path.join(workspace, 'GEMINI.md'), 'Existing host guidance.\n');
  await fs.mkdir(path.join(workspace, '.agents', 'skills'), { recursive: true });

  assert.equal((await standaloneWorkspace('status', { root: workspace, sourceRoot: source })).status, 'not-adopted');
  await assert.rejects(() => standaloneWorkspace('adopt', { sourceRoot: source }), /explicit absolute directory/);
  const preview = await standaloneWorkspace('adopt', { root: workspace, sourceRoot: source });
  assert.equal(preview.status, 'update-available');
  assert.equal(await exists(path.join(workspace, 'workrules')), false);

  const adopted = await standaloneWorkspace('adopt', { root: workspace, sourceRoot: source, apply: true });
  assert.equal(adopted.status, 'applied');
  assert.equal(adopted.changedPaths.length, STANDALONE_ASSETS.length + 2);
  assert.equal(await exists(path.join(workspace, 'devrules')), false);
  const entry = await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8');
  assert.ok(entry.startsWith(human), 'human-owned AGENTS.md bytes must be retained');
  assert.equal((entry.match(/WORKRULES:ENTRY-START/g) || []).length, 1);
  assert.match(entry, /workrules\/always-readme\.md/);
  assert.equal(await fs.readFile(path.join(workspace, 'GEMINI.md'), 'utf8'), 'Existing host guidance.\n');
  assert.equal((await standaloneWorkspace('status', { root: workspace, sourceRoot: source })).status, 'current');
  assert.equal((await standaloneWorkspace('update', { root: workspace, sourceRoot: source, apply: true })).changedPaths.length, 0);

  const sourceReadme = path.join(source, 'workrules', 'standalone', 'README.md');
  await fs.appendFile(sourceReadme, '\nNew shared instruction.\n');
  const update = await standaloneWorkspace('update', { root: workspace, sourceRoot: source, apply: true });
  assert.equal(update.status, 'applied');
  assert.ok(update.changedPaths.includes('workrules/README.md'));
  assert.ok(update.changedPaths.includes('workrules/.managed-state.json'));
  assert.equal(await fs.readFile(path.join(workspace, 'AGENTS.md'), 'utf8'), entry);
  assert.match(await fs.readFile(path.join(workspace, 'workrules', 'README.md'), 'utf8'), /New shared instruction/);

  await fs.appendFile(path.join(workspace, 'workrules', 'README.md'), '\nLocal change.\n');
  const beforeConflict = await fs.readFile(path.join(workspace, 'workrules', '.managed-state.json'));
  await assert.rejects(
    () => standaloneWorkspace('update', { root: workspace, sourceRoot: source, apply: true }),
    /locally changed managed file: workrules\/README.md/,
  );
  assert.deepEqual(await fs.readFile(path.join(workspace, 'workrules', '.managed-state.json')), beforeConflict);
  assert.match(await fs.readFile(path.join(workspace, 'workrules', 'README.md'), 'utf8'), /Local change/);

  const second = path.join(temporary, 'second workspace');
  await fs.mkdir(second);
  await standaloneWorkspace('adopt', { root: second, sourceRoot: source, apply: true });
  await fs.appendFile(path.join(second, 'AGENTS.md'), '\nProject-owned note.\n');
  assert.equal((await standaloneWorkspace('status', { root: second, sourceRoot: source })).status, 'current');
  const editedEntry = (await fs.readFile(path.join(second, 'AGENTS.md'), 'utf8'))
    .replace('This exact directory was explicitly enrolled', 'This directory was silently enrolled');
  await fs.writeFile(path.join(second, 'AGENTS.md'), editedEntry);
  await assert.rejects(
    () => standaloneWorkspace('update', { root: second, sourceRoot: source, apply: true }),
    /AGENTS.md WorkRules entry was locally changed/,
  );
  assert.equal(await fs.readFile(path.join(second, 'AGENTS.md'), 'utf8'), editedEntry);

  const devrules = path.join(temporary, 'devrules workspace');
  await fs.mkdir(devrules);
  await fs.writeFile(path.join(devrules, 'AGENTS.md'), '<!-- DEVRULES:ENTRY-START -->\n<!-- DEVRULES:ENTRY-END -->\n');
  await assert.rejects(
    () => standaloneWorkspace('adopt', { root: devrules, sourceRoot: source, apply: true }),
    /DevRules project entry/,
  );
  assert.equal(await exists(path.join(devrules, 'workrules')), false);

  const existingDevRules = path.join(temporary, 'existing DevRules directory');
  await fs.mkdir(path.join(existingDevRules, 'devrules'), { recursive: true });
  await assert.rejects(
    () => standaloneWorkspace('adopt', { root: existingDevRules, sourceRoot: source, apply: true }),
    /already contains devrules\//,
  );
  assert.equal(await exists(path.join(existingDevRules, 'workrules')), false);

  const unowned = path.join(temporary, 'unowned destination');
  await fs.mkdir(path.join(unowned, 'workrules'), { recursive: true });
  await fs.writeFile(path.join(unowned, 'workrules', 'README.md'), 'Local document.\n');
  await assert.rejects(
    () => standaloneWorkspace('adopt', { root: unowned, sourceRoot: source, apply: true }),
    /unmanaged destination already exists: workrules\/README.md/,
  );
  assert.equal(await fs.readFile(path.join(unowned, 'workrules', 'README.md'), 'utf8'), 'Local document.\n');

  const linked = path.join(temporary, 'linked destination');
  await fs.mkdir(linked);
  await fs.symlink(path.join(workspace, 'workrules'), path.join(linked, 'workrules'));
  await assert.rejects(
    () => standaloneWorkspace('adopt', { root: linked, sourceRoot: source, apply: true }),
    /unsafe managed parent/,
  );
  assert.equal(await exists(path.join(linked, 'AGENTS.md')), false);

  console.log('workrules standalone selftest: PASS');
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
