#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { exists } from './devrules-lib/selftest-utils.mjs';
import { normalizeTemplateSyncState, syncTemplateRepository } from './devrules-lib/template-sync.mjs';
import { recoverTemplateSyncTransaction } from './devrules-lib/template-sync-storage.mjs';
import {
  auditTemplateContent,
  formatTemplateContentAudit,
  templateContentAuditIssue,
} from './devrules-lib/template-content-audit.mjs';

const execFileAsync = promisify(execFile);

async function run(command, args, options = {}) {
  const result = await execFileAsync(command, args, {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: options.env || process.env,
  });
  return result.stdout.trim();
}

async function git(repo, ...args) {
  return run('git', ['-C', repo, ...args]);
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
}

async function read(filePath) {
  return fs.readFile(filePath, 'utf8');
}

async function configureRepository(repo) {
  await git(repo, 'config', 'user.name', 'template ownership selftest');
  await git(repo, 'config', 'user.email', 'template-ownership@example.invalid');
}

async function commitAll(repo, message) {
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-m', message);
}

async function setTemplateRevision(template, remote, revision, files = {}) {
  const version = `1.0.${revision}`;
  await write(path.join(template, 'template.json'), `${JSON.stringify({
    schemaVersion: 1,
    templateId: 'selftest/template-ownership',
    version,
    revision,
    sourceRepository: remote,
  }, null, 2)}\n`);
  await write(path.join(template, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await write(path.join(template, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-15\n`);
  for (const [relPath, content] of Object.entries(files)) await write(path.join(template, relPath), content);
}

async function publishTemplate(template, remote, revision, files = {}) {
  await setTemplateRevision(template, remote, revision, files);
  await commitAll(template, `template revision ${revision}`);
  await git(template, 'tag', '-a', `v1.0.${revision}`, '-m', `v1.0.${revision}`);
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');
}

function syncOptions(template, target, options = {}) {
  return {
    repoPath: target,
    templateRoot: template,
    directoryNames: ['rules'],
    rootFiles: ['template.json', 'always-readme.md'],
    apply: true,
    ...options,
  };
}

function auditOptions(template, target) {
  return {
    repoPath: target,
    templateRoot: template,
    directoryNames: ['rules'],
    rootFiles: ['template.json', 'always-readme.md'],
  };
}

async function snapshot(repo, relPaths) {
  return Promise.all(relPaths.map(async (relPath) => [
    relPath,
    await fs.readFile(path.join(repo, relPath)).catch((error) => error?.code === 'ENOENT' ? null : Promise.reject(error)),
  ])).then(Object.fromEntries);
}

async function testLegacyStateMigrationAndProjectOwnership(root) {
  const template = path.join(root, 'template');
  const target = path.join(root, 'target');
  const remote = path.join(root, 'template.git');
  await fs.mkdir(template, { recursive: true });
  await fs.mkdir(path.join(target, 'devrules/rules'), { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configureRepository(template);
  await git(template, 'remote', 'add', 'origin', remote);
  await setTemplateRevision(template, remote, 1, {
    'always-readme.md': '# template 1\n',
    'rules/adopted.md': '# source revision 1\n',
    'rules/divergent.md': '# source divergent\n',
  });
  await commitAll(template, 'template revision 1');
  await git(template, 'tag', '-a', 'v1.0.1', '-m', 'v1.0.1');
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');

  await git(target, 'init', '-b', 'main');
  await configureRepository(target);
  await write(path.join(target, 'devrules/rules/adopted.md'), '# project-owned\n');
  await write(path.join(target, 'devrules/rules/divergent.md'), '# project divergent\n');
  await write(path.join(target, 'devrules/rules/legacy-extra.md'), '# legacy project file\n');
  await write(path.join(target, 'devrules/rules/._legacy.md'), 'appledouble metadata\n');
  const legacyState = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    files: {
      'rules/adopted.md': { sourceHash: 'a'.repeat(64), syncedHash: 'b'.repeat(64), syncedAt: new Date().toISOString() },
      'rules/legacy-extra.md': { sourceHash: 'c'.repeat(64), syncedHash: 'c'.repeat(64), syncedAt: new Date().toISOString() },
      'rules/._legacy.md': { sourceHash: 'd'.repeat(64), syncedHash: 'd'.repeat(64), syncedAt: new Date().toISOString() },
    },
  };
  await write(path.join(target, 'devrules/.template-sync.json'), `${JSON.stringify(legacyState, null, 2)}\n`);
  await commitAll(target, 'initialize legacy devrules state');

  const protectedPaths = [
    'devrules/.template-sync.json',
    'devrules/rules/adopted.md',
    'devrules/rules/divergent.md',
    'devrules/rules/legacy-extra.md',
    'devrules/rules/._legacy.md',
  ];
  const beforeBlocked = await snapshot(target, protectedPaths);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'legacy state without source provenance must fail closed');
  assert.match(blocked.transitionErrors.join('\n'), /invalid template sync state/);
  assert.deepEqual(await snapshot(target, protectedPaths), beforeBlocked, 'ordinary legacy sync must write zero target bytes');
  const blockedAudit = await auditTemplateContent(auditOptions(template, target));
  assert.equal(blockedAudit.status, 'blocked', 'template content audit must fail closed when sync-state provenance is untrusted');
  assert.equal(templateContentAuditIssue(blockedAudit).severity, 'error');

  const migrated = await syncTemplateRepository(syncOptions(template, target, { adoptCurrentBaseline: true }));
  assert.equal(migrated.applied, true, 'explicit adopt must safely rebuild legacy state');
  assert.equal(await read(path.join(target, 'devrules/rules/adopted.md')), '# project-owned\n');
  assert.equal(await read(path.join(target, 'devrules/rules/divergent.md')), '# project divergent\n');
  assert.equal(await read(path.join(target, 'devrules/rules/legacy-extra.md')), '# legacy project file\n');
  assert.equal(await read(path.join(target, 'devrules/rules/._legacy.md')), 'appledouble metadata\n');
  let state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.schemaVersion, 4);
  assert.equal(state.files['rules/adopted.md'].ownership, 'project');
  assert.equal(state.files['rules/divergent.md'].ownership, 'project');
  assert.equal(state.files['rules/legacy-extra.md'], undefined);
  const currentAudit = await auditTemplateContent(auditOptions(template, target));
  assert.equal(currentAudit.status, 'current', 'template content audit must accept a current instance with protected project-owned files');
  assert.match(formatTemplateContentAudit(currentAudit)[0], /CURRENT$/);

  await fs.rm(path.join(target, 'devrules/always-readme.md'));
  const conflictAudit = await auditTemplateContent(auditOptions(template, target));
  assert.equal(conflictAudit.status, 'conflict', 'template content audit must expose local changes to template-owned files before the adoption audit');
  assert.equal(conflictAudit.summary.conflictCount, 1);
  assert.equal(templateContentAuditIssue(conflictAudit).severity, 'error');
  const beforeDeletionConflict = await snapshot(target, [
    'devrules/.template-sync.json',
    'devrules/always-readme.md',
    'devrules/rules/adopted.md',
  ]);
  const deletionConflict = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(deletionConflict.blocked, true, 'a project-local deletion of a template-owned file must conflict by default');
  assert.equal(deletionConflict.conflicts.some((entry) => entry.templatePath === 'always-readme.md'), true);
  assert.deepEqual(await snapshot(target, Object.keys(beforeDeletionConflict)), beforeDeletionConflict, 'local deletion conflict must write zero target bytes');
  const adoptedDeletion = await syncTemplateRepository(syncOptions(template, target, { adoptCurrentBaseline: true }));
  assert.equal(adoptedDeletion.applied, true);
  assert.equal(await exists(path.join(target, 'devrules/always-readme.md')), false);
  state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.files['always-readme.md'].ownership, 'project');
  assert.equal(state.files['always-readme.md'].targetPresence, 'absent');

  await publishTemplate(template, remote, 2, {
    'always-readme.md': '# template 2\n',
    'rules/adopted.md': '# project-owned\n',
    'rules/divergent.md': '# source divergent 2\n',
  });
  const updateAudit = await auditTemplateContent(auditOptions(template, target));
  assert.equal(updateAudit.status, 'update-available', 'template content audit must expose published template changes before synchronization');
  assert.ok(updateAudit.summary.contentChangeCount > 0);
  assert.equal(templateContentAuditIssue(updateAudit).severity, 'warn');
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await exists(path.join(target, 'devrules/always-readme.md')), false);
  state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.files['rules/adopted.md'].ownership, 'project');
  assert.equal(state.files['rules/divergent.md'].ownership, 'project');

  await fs.rm(path.join(template, 'rules/adopted.md'));
  await fs.rm(path.join(template, 'rules/divergent.md'));
  await publishTemplate(template, remote, 3, { 'always-readme.md': '# template 3\n' });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/adopted.md')), '# project-owned\n');
  assert.equal(await read(path.join(target, 'devrules/rules/divergent.md')), '# project divergent\n');
  state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.removedFiles['rules/adopted.md'].ownership, 'project');
  assert.notEqual(state.removedFiles['rules/divergent.md'].sourceHash, state.removedFiles['rules/divergent.md'].syncedHash);

  await publishTemplate(template, remote, 4, {
    'always-readme.md': '# template 4\n',
    'rules/adopted.md': '# project-owned\n',
  });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/divergent.md')), '# project divergent\n');
  state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.files['rules/adopted.md'].ownership, 'project');

  await fs.rm(path.join(template, 'rules/adopted.md'));
  await publishTemplate(template, remote, 5, { 'always-readme.md': '# template 5\n' });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/adopted.md')), '# project-owned\n');
}

const SHARED_HEADER = `---
description: shared selftest fixture
ownership: shared
governs: agent
activation: conditional
enforcement: advisory
decision_owner: devrules
side_effects: none
---
`;

const SEED_HEADER = `---
description: seed selftest fixture
ownership: seed
governs: agent
activation: conditional
enforcement: example
decision_owner: project
side_effects: none
---
`;

const LOCAL_HEADER = `---
description: local selftest fixture
ownership: local
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---
`;

function seedBody(templateValue, projectValue, footerValue = 'stable') {
  return `${SEED_HEADER}
# Seed

Template value: ${templateValue}

Project value: ${projectValue}

Footer value: ${footerValue}
`;
}

function historicalSeedBody(templateValue) {
  return `${SEED_HEADER}
# Historical Seed

Template value: ${templateValue}
`;
}

async function testSeedInheritanceMerge(root) {
  const template = path.join(root, 'classified-template');
  const target = path.join(root, 'classified-target');
  const remote = path.join(root, 'classified-template.git');
  await fs.mkdir(template, { recursive: true });
  await fs.mkdir(target, { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configureRepository(template);
  await git(template, 'remote', 'add', 'origin', remote);
  await git(target, 'init', '-b', 'main');
  await configureRepository(target);

  const revisionFiles = (templateValue, projectValue = 'default', footerValue = 'stable') => ({
    'always-readme.md': `${SHARED_HEADER}\n# Shared ${templateValue}\n`,
    'rules/seed.md': seedBody(templateValue, projectValue, footerValue),
    'rules/historical.md': historicalSeedBody(templateValue),
    'rules/removable.md': `${SEED_HEADER}\n# Removable seed\n`,
    'rules/retired-shared.md': `${SHARED_HEADER}\n# Retired shared rule\n`,
    'rules/customized-removal.md': `${SEED_HEADER}\n# Keep customized seed\n`,
    'rules/project-only.md': `${LOCAL_HEADER}\n# Project-only rule\n`,
  });

  await publishTemplate(template, remote, 1, revisionFiles('one'));
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/seed.md')), seedBody('one', 'default'));
  const initialState = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  const historicalRevisionOne = structuredClone(initialState.files['rules/historical.md']);
  const sharedRevisionOne = structuredClone(initialState.files['always-readme.md']);
  assert.equal(await exists(path.join(target, 'devrules/rules/project-only.md')), false, 'local template content must never install');

  await write(path.join(target, 'devrules/rules/seed.md'), seedBody('one', 'custom'));
  await write(path.join(target, 'devrules/rules/customized-removal.md'), `${SEED_HEADER}\n# Project keeps this customized seed\n`);
  await write(path.join(target, 'devrules/always-readme.md'), `${SHARED_HEADER}\r\n# Shared one\r\n`);
  await write(path.join(target, 'devrules/rules/historical.md'), historicalSeedBody('one').replace(/\n/g, '\r\n'));
  await publishTemplate(template, remote, 2, revisionFiles('two'));
  const merged = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(merged.applied, true);
  assert.equal(await read(path.join(target, 'devrules/always-readme.md')), `${SHARED_HEADER}\n# Shared two\n`,
    'a shared file changed only by Git line-ending conversion must follow the template update');
  assert.equal(await read(path.join(target, 'devrules/rules/historical.md')), historicalSeedBody('two'),
    'an uncustomized seed changed only by Git line-ending conversion must follow the template update');
  assert.equal(await read(path.join(target, 'devrules/rules/seed.md')), seedBody('two', 'custom'),
    'non-overlapping template and project seed changes must merge automatically');
  const staleState = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  staleState.files['rules/historical.md'] = historicalRevisionOne;
  staleState.files['always-readme.md'] = sharedRevisionOne;
  await write(path.join(target, 'devrules/.template-sync.json'), `${JSON.stringify(staleState, null, 2)}\n`);

  await publishTemplate(template, remote, 3, revisionFiles('three', 'default', 'template-three'));
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/historical.md')), historicalSeedBody('three'),
    'an exact historical template seed must upgrade even when its recorded baseline skipped a release');
  assert.equal(await read(path.join(target, 'devrules/always-readme.md')), `${SHARED_HEADER}\n# Shared three\n`,
    'an exact historical shared file must upgrade even when its recorded baseline skipped a release');
  assert.equal(await read(path.join(target, 'devrules/rules/seed.md')), seedBody('three', 'custom', 'template-three'),
    'later template changes must continue to merge over the previous merged seed result');

  await write(path.join(target, 'devrules/rules/seed.md'), seedBody('three', 'custom-again', 'template-three'));
  await publishTemplate(template, remote, 4, {
    ...revisionFiles('three', 'default', 'template-three'),
    'always-readme.md': `${SHARED_HEADER}\n# Shared four\n`,
  });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await read(path.join(target, 'devrules/rules/seed.md')), seedBody('three', 'custom-again', 'template-three'),
    'project-only seed changes must survive a release whose seed source is unchanged');

  await write(path.join(target, 'devrules/rules/seed.md'), seedBody('project-override', 'custom-again', 'template-three'));
  await fs.rm(path.join(template, 'rules/removable.md'));
  await fs.rm(path.join(template, 'rules/retired-shared.md'));
  await fs.rm(path.join(template, 'rules/customized-removal.md'));
  await publishTemplate(template, remote, 5, {
    'always-readme.md': `${SHARED_HEADER}\n# Shared five\n`,
    'rules/seed.md': seedBody('template-five', 'default', 'template-three'),
    'rules/project-only.md': `${LOCAL_HEADER}\n# Project-only rule five\n`,
  });
  const conflicted = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(conflicted.blocked, true);
  assert.equal(conflicted.conflicts.some((entry) => entry.templatePath === 'rules/seed.md'
    && /semantic merge/.test(entry.reason)), true, 'overlapping seed changes must request semantic resolution');
  assert.equal(await exists(path.join(target, 'devrules/rules/removable.md')), true,
    'an atomic module conflict must defer seed removals in the same module');

  await write(path.join(target, 'devrules/rules/seed.md'), seedBody('template-five + project-override', 'custom-again', 'template-three'));
  const accepted = await syncTemplateRepository(syncOptions(template, target, { adoptCurrentBaseline: true }));
  assert.equal(accepted.applied, true, 'an explicitly resolved semantic seed merge must advance the baseline');
  assert.equal(await exists(path.join(target, 'devrules/rules/removable.md')), false,
    'an uncustomized seed must follow template removal after conflict resolution');
  assert.equal(await read(path.join(target, 'devrules/rules/customized-removal.md')),
    `${SEED_HEADER}\n# Project keeps this customized seed\n`,
    'a customized seed must survive template removal as project-owned content');
  const state = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(state.files['rules/seed.md'].sourceRevision, 5);
  assert.equal(state.files['rules/seed.md'].ownership, 'project');
  assert.equal(state.removedFiles['rules/customized-removal.md'].ownership, 'project');

  // Old copies can restore a file after a successful removal. Retirement must
  // converge again, rather than silently turn template bytes into project data.
  const restoredFiles = {
    'rules/removable.md': `${SEED_HEADER}\n# Removable seed\n`,
    'rules/retired-shared.md': `${SHARED_HEADER}\n# Retired shared rule\n`,
  };
  for (const [relative, content] of Object.entries(restoredFiles)) {
    await write(path.join(target, 'devrules', relative), content);
  }
  await write(path.join(target, 'devrules/rules/unknown-project.md'), '# Unmanaged project content\n');
  const beforeCleanup = await snapshot(target, [
    'devrules/.template-sync.json', ...Object.keys(restoredFiles).map((relative) => `devrules/${relative}`),
  ]);
  const preview = await syncTemplateRepository(syncOptions(template, target, { apply: false }));
  for (const relative of Object.keys(restoredFiles)) {
    assert.ok(preview.actions.some((entry) => entry.templatePath === relative && entry.action === 'delete'),
      `a restored original retired file must be planned for deletion: ${relative}; ${JSON.stringify(preview.actions)}`);
  }
  assert.deepEqual(await snapshot(target, Object.keys(beforeCleanup)), beforeCleanup, 'dry-run must preserve every byte');
  const cleaned = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(cleaned.applied, true);
  for (const relative of Object.keys(restoredFiles)) {
    assert.equal(await exists(path.join(target, 'devrules', relative)), false, 'retired template files must stay absent');
  }
  const cleanedState = JSON.parse(await read(path.join(target, 'devrules/.template-sync.json')));
  assert.equal(cleanedState.schemaVersion, 4);
  assert.deepEqual(normalizeTemplateSyncState(cleanedState, ['rules'], ['template.json', 'always-readme.md']).validationErrors, [],
    'the writer must produce a valid absent retirement record for an uncustomized seed');
  for (const invalidRetirement of [
    { targetPresence: 'present', syncedHash: cleanedState.removedFiles['rules/removable.md'].sourceHash },
    { sourceOwnership: 'local' },
    { sourceHash: '' },
  ]) {
    const invalidState = structuredClone(cleanedState);
    Object.assign(invalidState.removedFiles['rules/removable.md'], invalidRetirement);
    assert.ok(normalizeTemplateSyncState(invalidState, ['rules'], ['template.json', 'always-readme.md']).validationErrors.length,
      'the retired-seed repair must still reject active template-owned seeds, local ownership and invalid hashes');
  }
  for (const relative of Object.keys(restoredFiles)) {
    assert.equal(cleanedState.removedFiles[relative].ownership, 'template', 'cleanup must retain verified retirement provenance');
  }
  assert.equal((await recoverTemplateSyncTransaction(target, cleaned.transaction.id, true)).status, 'recovered');
  assert.deepEqual(await snapshot(target, Object.keys(beforeCleanup)), beforeCleanup, 'recovery must restore original files and sync state byte-for-byte');
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true, 'recovered old input must converge again');
  for (const relative of Object.keys(restoredFiles)) {
    assert.equal(await exists(path.join(target, 'devrules', relative)), false);
  }
  const stablePaths = ['devrules/.template-sync.json', 'devrules/rules/customized-removal.md', 'devrules/rules/unknown-project.md'];
  const stable = await snapshot(target, stablePaths);
  const repeated = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(repeated.actions.some((entry) => ['copy', 'delete', 'write'].includes(entry.action)), false);
  assert.deepEqual(await snapshot(target, stablePaths), stable, 'repeat convergence must change no state or project bytes');

  await write(path.join(target, 'devrules/rules/retired-shared.md'), `${SHARED_HEADER}\n# Valuable local additions\n`);
  const beforeConflict = await snapshot(target, [...stablePaths, 'devrules/rules/retired-shared.md']);
  const modifiedRetirement = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(modifiedRetirement.blocked, true, 'changed retired template content needs semantic migration');
  assert.ok(modifiedRetirement.conflicts.some((entry) => entry.templatePath === 'rules/retired-shared.md'));
  assert.deepEqual(await snapshot(target, Object.keys(beforeConflict)), beforeConflict, 'unresolved retirement must preserve local content and ownership');
  await fs.rm(path.join(target, 'devrules/rules/retired-shared.md'));
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).blocked, false, 'resolved retirement must resume without a new release');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'template-sync-ownership-selftest-'));
  try {
    await testLegacyStateMigrationAndProjectOwnership(root);
    await testSeedInheritanceMerge(root);
    process.stdout.write('template sync ownership selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`template sync ownership selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
