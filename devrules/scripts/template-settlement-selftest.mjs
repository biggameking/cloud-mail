#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { entryChangeIsManaged, settleTemplateSync } from './devrules-lib/template-settlement.mjs';

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-template-settlement-'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = async (repo, relative, text) => {
  await fs.mkdir(path.dirname(path.join(repo, relative)), { recursive: true });
  await fs.writeFile(path.join(repo, relative), text);
};
const read = (repo, relative) => fs.readFile(path.join(repo, relative), 'utf8');
const porcelain = (repo) => execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' })
  .split('\n').filter(Boolean);

const entry = (card) => `# AGENTS.md\n\n<!-- DEVRULES:ENTRY-START -->\nRead devrules.\n<!-- DEVRULES:ROUTING-START -->\n${card}\n<!-- DEVRULES:ROUTING-END -->\n<!-- DEVRULES:ENTRY-END -->\n\n## Repository Context\n\nProject guidance.\n`;
const context = '<!-- DEVRULES:README-CONTEXT-START -->\n## Project Context\n\nOwned by the project.\n<!-- DEVRULES:README-CONTEXT-END -->';
const anchor = (rows) => `<!-- DEVRULES:README-ANCHOR-START -->\n## devrules Directory Map\n\n- Path: \`src\`\n- Schema version: 2\n\n${rows}\n<!-- DEVRULES:README-ANCHOR-END -->`;
const readme = (rows, ctx = context) => `# src\n\n${anchor(rows)}\n\n${ctx}\n`;

// Real Git topology: one bare remote, the maintaining device, and a replica.
const remote = path.join(temp, 'remote.git');
git(temp, 'init', '--quiet', '--bare', '-b', 'main', remote);
const clone = (name) => {
  const repo = path.join(temp, name);
  git(temp, 'clone', '--quiet', remote, repo);
  git(repo, 'config', 'user.name', 'devrules selftest');
  git(repo, 'config', 'user.email', 'devrules@example.invalid');
  return repo;
};
const seed = clone('seed');
await write(seed, 'AGENTS.md', entry('- core -> v1'));
await write(seed, 'src/README.md', readme('| `a.js` | source file |'));
await write(seed, 'src/a.js', 'export const a = 1;\n');
const cursorRule = (card) => `---\nalwaysApply: true\n---\n\n<!-- DEVRULES:ROUTING-START -->\n${card}\n<!-- DEVRULES:ROUTING-END -->\n`;
await write(seed, '.cursor/rules/devrules.mdc', cursorRule('- core -> v1'));
await write(seed, 'devrules/always-readme.md', 'template v1\n');
await write(seed, 'devrules/memory/project-truth.md', 'project truth v1\n');
await write(seed, 'devrules/.template-sync.json', JSON.stringify({ files: {
  'always-readme.md': { ownership: 'template' },
  'memory/project-truth.md': { ownership: 'project', sourceOwnership: 'seed' },
} }));
git(seed, 'add', '-A');
git(seed, 'commit', '--quiet', '-m', 'initial');
// A later ignore rule covers an already tracked template entry file.
await write(seed, '.gitignore', '.cursor/\n');
git(seed, 'add', '.gitignore');
git(seed, 'commit', '--quiet', '-m', 'ignore cursor state');
git(seed, 'push', '--quiet', 'origin', 'HEAD:main');
const primary = clone('primary');
const replica = clone('replica');

const plan = (repo) => ({ source: { version: '9.9.9', revision: 99 }, actions: [
  { action: 'skip', path: path.join(repo, 'AGENTS.md'), reason: 'AGENTS.md routing card already current' },
  { action: 'skip', path: path.join(repo, '.cursor/rules/devrules.mdc'), reason: 'Cursor routing card already current' },
  { action: 'skip', path: path.join(repo, 'src/README.md'), reason: 'README context anchor already current' },
  { action: 'skip', path: path.join(repo, 'devrules/always-readme.md'), reason: 'current' },
] });
const settle = (repo, publish = true) => settleTemplateSync({ repoPath: repo, syncPlan: plan(repo),
  revalidateSyncPlan: async () => plan(repo), publish });
const applyRelease = async (repo) => {
  await write(repo, 'devrules/always-readme.md', 'template v2\n');
  await write(repo, 'AGENTS.md', entry('- core -> v2'));
  await write(repo, '.cursor/rules/devrules.mdc', cursorRule('- core -> v2'));
  await write(repo, 'src/README.md', readme('| `a.js` | source file |\n| `b.js` | source file |'));
};

// Managed-region comparison accepts only devrules-owned changes.
assert.equal(entryChangeIsManaged(entry('- a'), entry('- b')), true);
assert.equal(entryChangeIsManaged(entry('- a'), entry('- b').replace('Project guidance.', 'Edited.')), false);
const unbound = '# AGENTS.md\n\n## Repository Context\n\nProject guidance.\n';
assert.equal(entryChangeIsManaged(unbound, entry('- a')), true, 'inserting the managed block alone is template-owned');
assert.equal(entryChangeIsManaged(unbound, entry('- a').replace('## Repository Context', '## Context')), false);
assert.equal(entryChangeIsManaged(null, entry('- a')), false);

// Nothing template-owned is dirty: no fetch, no commit.
assert.equal((await settle(primary)).status, 'current');

// The maintaining device commits and publishes only template-owned bytes.
await applyRelease(primary);
await write(primary, 'src/a.js', 'export const a = 2;\n');
await write(primary, 'src/b.js', 'export const b = 1;\n');
await write(primary, 'devrules/memory/project-truth.md', 'project truth v2\n');
const settled = await settle(primary);
assert.equal(settled.status, 'settled', JSON.stringify(settled));
assert.equal(settled.pushed, true);
assert.equal(git(primary, 'log', '-1', '--format=%s'), 'chore(devrules): sync template 9.9.9 (revision 99)');
assert.deepEqual(git(primary, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort(),
  ['.cursor/rules/devrules.mdc', 'AGENTS.md', 'devrules/always-readme.md', 'src/README.md'],
  'a tracked template file under an ignored directory is settled too');
assert.equal(git(primary, 'rev-parse', 'HEAD'), git(primary, 'ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0]);
assert.deepEqual(porcelain(primary).map((line) => line.slice(3)).sort(),
  ['devrules/memory/project-truth.md', 'src/a.js', 'src/b.js'], 'project-owned and product work stay with the project');

// A replica that already holds the identical bytes fast-forwards losslessly.
await applyRelease(replica);
await write(replica, 'src/a.js', 'export const a = 3;\n');
const followed = await settle(replica, false);
assert.equal(followed.status, 'followed', JSON.stringify(followed));
assert.equal(git(replica, 'rev-parse', 'HEAD'), git(primary, 'rev-parse', 'HEAD'));
assert.deepEqual(porcelain(replica), [' M src/a.js']);

// Different local bytes never follow; nothing is touched.
const divergent = clone('divergent');
git(divergent, 'reset', '--quiet', '--hard', 'HEAD~1');
await write(divergent, 'devrules/always-readme.md', 'template v2 with a local edit\n');
const refused = await settle(divergent, false);
assert.equal(refused.status, 'pending');
assert.match(refused.reasons.join(' '), /differs from the published template sync/);
assert.equal(await read(divergent, 'devrules/always-readme.md'), 'template v2 with a local edit\n');

// Edits outside managed regions keep the file with the project.
await write(primary, 'AGENTS.md', entry('- core -> v3').replace('Project guidance.', 'Project guidance, edited.'));
await write(primary, 'src/README.md', readme('| `a.js` | source file |', context.replace('Owned by the project.', 'Edited context.')));
await write(primary, 'devrules/always-readme.md', 'template v3\n');
const narrowed = await settle(primary);
assert.equal(narrowed.status, 'settled', JSON.stringify(narrowed));
assert.deepEqual(git(primary, 'show', '--name-only', '--format=', 'HEAD').split('\n'), ['devrules/always-readme.md']);
assert.match(porcelain(primary).join('\n'), / M AGENTS\.md[\s\S]* M src\/README\.md/);

// Incoming project commits are the project's workflow, not the updater's.
git(replica, 'checkout', '--quiet', '--', '.');
git(replica, 'pull', '--quiet', '--ff-only');
await write(replica, 'src/c.js', 'export const c = 1;\n');
git(replica, 'add', 'src/c.js');
git(replica, 'commit', '--quiet', '-m', 'feat: add c');
git(replica, 'push', '--quiet', 'origin', 'HEAD:main');
await write(primary, 'devrules/always-readme.md', 'template v4\n');
const behind = await settle(primary);
assert.equal(behind.status, 'pending');
assert.match(behind.reasons.join(' '), /project commits/);
assert.equal(git(primary, 'log', '-1', '--format=%s'), 'chore(devrules): sync template 9.9.9 (revision 99)');

// Staged work blocks settlement instead of being absorbed.
git(primary, 'pull', '--quiet', '--ff-only');
git(primary, 'add', 'src/a.js');
const staged = await settle(primary);
assert.equal(staged.status, 'pending');
assert.match(staged.reasons.join(' '), /staged/);
git(primary, 'reset', '--quiet', '--', 'src/a.js');

// A settlement commit whose push failed is published by the next run.
const offline = await settle(primary, true);
assert.equal(offline.status, 'settled');
await write(primary, 'devrules/always-readme.md', 'template v5\n');
git(primary, 'add', 'devrules/always-readme.md');
git(primary, 'commit', '--quiet', '-m', 'chore(devrules): sync template 9.9.10 (revision 100)');
const retried = await settle(primary);
assert.equal(retried.status, 'settled', JSON.stringify(retried));
assert.equal(git(primary, 'rev-parse', 'HEAD'), git(primary, 'ls-remote', 'origin', 'refs/heads/main').split(/\s+/)[0]);

await fs.rm(temp, { recursive: true, force: true });
console.log('template settlement selftest: PASS');
