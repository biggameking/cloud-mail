#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_ENTRY_BIND_IF_PRESENT_FILES,
  DEFAULT_ENTRY_CREATE_FILES,
  normalizeConfig,
} from './devrules-lib/repo-config.mjs';
import {
  bindConfiguredEntryFiles,
  countManagedBlocks,
} from './devrules-lib/project-entry-files.mjs';

const defaults = {
  create: DEFAULT_ENTRY_CREATE_FILES,
  bindIfPresent: DEFAULT_ENTRY_BIND_IF_PRESENT_FILES,
};

const normalizedDefault = normalizeConfig({});
assert.deepEqual(normalizedDefault.entryFiles.create.slice(0, 2), ['AGENTS.md', 'CLAUDE.md']);
assert.equal(normalizedDefault.entryFiles.bindIfPresent.includes('CLAUDE.md'), false);
assert.equal(normalizedDefault.entryFiles.bindIfPresent.includes('.cursorrules'), true);
assert.equal(normalizedDefault.entryFiles.bindIfPresent.includes('.windsurfrules'), true);

const normalizedLegacy = normalizeConfig({
  entryFiles: {
    create: ['CUSTOM.md', 'AGENTS.md', 'CUSTOM.md'],
    bindIfPresent: ['CLAUDE.md', '.cursorrules', 'CUSTOM.md', '.cursorrules'],
  },
});
assert.deepEqual(normalizedLegacy.entryFiles.create, ['AGENTS.md', 'CLAUDE.md', 'CUSTOM.md']);
assert.deepEqual(normalizedLegacy.entryFiles.bindIfPresent, ['.cursorrules']);

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-claude-entry-'));
try {
  const canonicalRepo = await fs.realpath(repo);
  const dryRunActions = [];
  const dryRunResults = await bindConfiguredEntryFiles(repo, normalizedDefault, false, dryRunActions, defaults);
  assert.equal(dryRunResults.find((entry) => entry.file === 'AGENTS.md')?.created, true);
  assert.equal(dryRunResults.find((entry) => entry.file === 'CLAUDE.md')?.created, true);
  await assert.rejects(fs.access(path.join(repo, 'AGENTS.md')));
  await assert.rejects(fs.access(path.join(repo, 'CLAUDE.md')));
  assert.equal(dryRunActions.filter((action) => action.action === 'write').length, 2);

  const applyActions = [];
  await bindConfiguredEntryFiles(repo, normalizedDefault, true, applyActions, defaults);
  const agents = await fs.readFile(path.join(repo, 'AGENTS.md'), 'utf8');
  const claude = await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8');
  assert.equal(countManagedBlocks(agents).valid, true);
  assert.equal(countManagedBlocks(claude).valid, true);
  assert.equal(claude.includes('devrules/always-readme.md'), true);

  const firstClaude = claude;
  const secondApplyActions = [];
  await bindConfiguredEntryFiles(repo, normalizedDefault, true, secondApplyActions, defaults);
  assert.equal(await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8'), firstClaude);
  assert.equal(
    secondApplyActions.some((action) => action.path === path.join(canonicalRepo, 'CLAUDE.md') && action.action === 'skip'),
    true,
  );

  const crlfClaude = firstClaude.replaceAll('\n', '\r\n');
  await fs.writeFile(path.join(repo, 'CLAUDE.md'), crlfClaude);
  const crlfActions = [];
  await bindConfiguredEntryFiles(repo, normalizedDefault, false, crlfActions, defaults);
  assert.equal(crlfActions.some((action) => action.path === path.join(canonicalRepo, 'CLAUDE.md') && action.action === 'write'), false);
  await bindConfiguredEntryFiles(repo, normalizedDefault, true, [], defaults);
  assert.equal(await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8'), crlfClaude);

  await fs.writeFile(
    path.join(repo, 'CLAUDE.md'),
    '# CLAUDE.md\n\n## Local Guidance\n\nPreserve this text.\n',
  );
  await bindConfiguredEntryFiles(repo, normalizedDefault, true, [], defaults);
  const preserved = await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8');
  assert.equal(preserved.includes('Preserve this text.'), true);
  assert.equal(countManagedBlocks(preserved).valid, true);
  assert.equal(preserved.includes('devrules/always-readme.md'), true);
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('claude entry default selftest: PASS');
