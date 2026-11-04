#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COPY_DIRS,
  REQUIRED_SCRIPTS,
  REQUIRED_WORK_SYSTEM_ASSETS,
  TEMPLATE_SYNC_DIRS,
} from '../devrules-lib/repo-init-assets.mjs';
import {
  classifyManagedTemplateFiles,
  defaultTemplateModule,
  readInstalledTemplateModules,
} from '../devrules-lib/template-sync-policy.mjs';
import {
  GOVERNED_TOP_LEVEL_DIRECTORIES,
  FUNCTIONAL_PREFIXES,
} from './model.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const temporaryRoots = [];

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function temporaryDirectory(prefix) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  temporaryRoots.push(directory);
  return directory;
}

try {
  assert.ok(COPY_DIRS.includes('workrules'), 'fresh initialization must copy workrules');
  assert.ok(TEMPLATE_SYNC_DIRS.includes('workrules'), 'template sync must manage workrules');
  assert.ok(
    REQUIRED_WORK_SYSTEM_ASSETS.includes('workrules/README.md'),
    'template audit must require the WorkRules facade',
  );
  assert.ok(
    REQUIRED_SCRIPTS.includes('repository-self-model/workrules-domain-selftest.mjs'),
    'template audit must retain the focused WorkRules selftest',
  );
  assert.ok(
    REQUIRED_SCRIPTS.includes('workrules-standalone-selftest.mjs'),
    'template audit must retain standalone WorkRules validation',
  );
  assert.equal(defaultTemplateModule('workrules/README.md'), 'work-system-assets');
  assert.ok(
    GOVERNED_TOP_LEVEL_DIRECTORIES.includes('workrules'),
    'repository self-model must govern the WorkRules root',
  );
  assert.ok(
    FUNCTIONAL_PREFIXES.includes('workrules/'),
    'WorkRules behavior changes must require a system-map update',
  );

  const facadePath = path.join(root, 'workrules', 'README.md');
  const facade = await fs.readFile(facadePath, 'utf8');
  assert.match(facade, /^---\n[\s\S]*?ownership: shared\n/m);
  assert.match(facade, /^sync_module: work-system-assets$/m);
  assert.match(facade, /two explicit deployment modes/i);
  assert.match(facade, /Global or stateless task/);
  assert.match(facade, /Persistent adopted workspace/);
  assert.match(facade, /Explicit standalone WorkRules workspace/);

  const classified = classifyManagedTemplateFiles([{
    relPath: 'workrules/README.md',
    sourcePath: facadePath,
    content: Buffer.from(facade, 'utf8'),
    integrityIssue: '',
  }]);
  assert.equal(classified.policyMode, 'classified');
  assert.equal(classified.files[0].sourceOwnership, 'shared');
  assert.equal(classified.files[0].moduleId, 'work-system-assets');
  assert.equal(classified.files[0].integrityIssue, '');

  const workrulesEntries = (await fs.readdir(path.join(root, 'workrules'))).sort();
  assert.deepEqual(
    workrulesEntries,
    ['README.md', 'standalone'],
    'WorkRules must retain one façade and one explicit standalone package source',
  );
  assert.equal(await exists(path.join(root, 'workrules', 'standalone', 'always-readme.md')), true);
  assert.equal(
    await exists(path.join(root, 'workrules', 'manifest.json')),
    false,
    'P1A must not add decorative WorkRules authority',
  );

  const rootReadme = await fs.readFile(path.join(root, 'README.md'), 'utf8');
  const systemMap = await fs.readFile(path.join(root, 'system-map.md'), 'utf8');
  assert.match(rootReadme, /\| `workrules\/` \|/);
  assert.match(systemMap, /\| `workrules\/` \|/);

  const freshProject = await temporaryDirectory('devrules-workrules-fresh-');
  const freshTarget = path.join(freshProject, 'devrules', 'workrules');
  await fs.mkdir(path.dirname(freshTarget), { recursive: true });
  await fs.cp(path.join(root, 'workrules'), freshTarget, { recursive: true });
  assert.equal(
    await fs.readFile(path.join(freshTarget, 'README.md'), 'utf8'),
    facade,
    'the managed source directory must project the exact facade bytes',
  );

  const manifestProject = await temporaryDirectory('devrules-workrules-manifest-');
  await fs.mkdir(path.join(manifestProject, 'devrules'), { recursive: true });
  await fs.writeFile(
    path.join(manifestProject, 'devrules', 'manifest.json'),
    `${JSON.stringify({ installedModules: ['work-system-assets'] }, null, 2)}\n`,
    'utf8',
  );
  const manifestModules = await readInstalledTemplateModules(manifestProject, fs);
  assert.ok(manifestModules.has('work-system-assets'));

  const narrowedProject = await temporaryDirectory('devrules-workrules-narrowed-');
  await fs.mkdir(path.join(narrowedProject, 'devrules'), { recursive: true });
  await fs.writeFile(
    path.join(narrowedProject, 'devrules', 'config.json'),
    `${JSON.stringify({
      templateSync: {
        moduleSelection: 'explicit',
        modules: ['core-orchestration'],
      },
    }, null, 2)}\n`,
    'utf8',
  );
  const narrowedModules = await readInstalledTemplateModules(narrowedProject, fs);
  assert.equal(
    narrowedModules.has('work-system-assets'),
    false,
    'explicit project module narrowing must remain observable and respected',
  );

  console.log('workrules domain selftest: PASS');
} finally {
  await Promise.all(
    temporaryRoots.map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
}
