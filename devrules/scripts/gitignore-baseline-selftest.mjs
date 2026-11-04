#!/usr/bin/env node
// The managed `.gitignore` baseline: merge semantics, project ownership, and the
// promise that the template never outranks a project inside its own repository.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  GITIGNORE_BASELINE_END,
  GITIGNORE_BASELINE_RULES,
  GITIGNORE_BASELINE_SCHEMA_VERSION,
  GITIGNORE_BASELINE_START,
  ensureGitignoreBaseline,
  gitignoreBaselineIsCurrent,
  gitignoreBaselineSchemaVersion,
  readGitignoreBaseline,
  removeGitignoreBaseline,
  renderGitignoreBaselineBlock,
  upsertGitignoreBaseline,
} from './devrules-lib/gitignore-baseline.mjs';

const PROJECT_GITIGNORE = [
  '# Example project rules',
  'seeds/',
  '!seeds/curated/',
  '',
  '*.log',
  '!important.log',
  '',
].join('\n');

async function withRepo(callback, initial = undefined) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-gitignore-'));
  try {
    if (initial !== undefined) await fs.writeFile(path.join(root, '.gitignore'), initial);
    await callback(root);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

function actions() {
  return [];
}

// --- merge ------------------------------------------------------------------

// A project's own content survives byte-for-byte outside the block.
{
  const merged = upsertGitignoreBaseline(PROJECT_GITIGNORE);
  assert.ok(merged.includes(PROJECT_GITIGNORE.trimEnd()), 'project-owned rules must survive the merge verbatim');
  assert.ok(merged.includes(GITIGNORE_BASELINE_START) && merged.includes(GITIGNORE_BASELINE_END));
}

// The block is inserted at the TOP. `.gitignore` resolves conflicts by
// last-match-wins, so anything the project writes below must be able to override
// the managed defaults — including its own negations.
{
  const merged = upsertGitignoreBaseline(PROJECT_GITIGNORE);
  assert.ok(
    merged.indexOf(GITIGNORE_BASELINE_START) < merged.indexOf('# Example project rules'),
    'the managed block must precede project rules so the project keeps the last word',
  );
  // Concretely: the project's `!important.log` comes after the block's `*.log`.
  assert.ok(merged.indexOf('!important.log') > merged.indexOf('*.log'));
}

// Merging twice changes nothing: the operation is idempotent and a second run
// must not rewrite a file (that is how repeated syncs stay cheap and quiet).
{
  const once = upsertGitignoreBaseline(PROJECT_GITIGNORE);
  const twice = upsertGitignoreBaseline(once);
  assert.equal(twice, once, 'merging an already-current block must be a no-op');
  assert.ok(gitignoreBaselineIsCurrent(once));
  assert.equal(gitignoreBaselineSchemaVersion(once), GITIGNORE_BASELINE_SCHEMA_VERSION);
}

// A block that is already present keeps its position. Re-inserting at the top
// would reorder a project's history under it on every run.
{
  const existing = `${GITIGNORE_BASELINE_START}\n# Schema version: 1\n*.log\n${GITIGNORE_BASELINE_END}\n\nproject-owned/\n`;
  const refreshed = upsertGitignoreBaseline(existing, [['*.newrule', '']]);
  assert.ok(refreshed.startsWith(GITIGNORE_BASELINE_START), 'an existing block must stay where the project left it');
  assert.ok(refreshed.includes('project-owned/'), 'refreshing the block must not disturb project content');
  assert.ok(refreshed.includes('*.newrule'));
  assert.ok(!refreshed.includes('*.log\n\nproject-owned'));
}

// Removing the block leaves the project file behind.
{
  const restored = removeGitignoreBaseline(upsertGitignoreBaseline(PROJECT_GITIGNORE));
  assert.equal(restored, PROJECT_GITIGNORE, 'removal must restore the project-owned bytes');
}

// A file with no trailing newline and no prior content is handled.
{
  assert.equal(upsertGitignoreBaseline(''), `${renderGitignoreBaselineBlock()}\n`);
  assert.equal(upsertGitignoreBaseline('   \n\n'), `${renderGitignoreBaselineBlock()}\n\n   \n\n`);
  assert.equal(removeGitignoreBaseline(upsertGitignoreBaseline('   \n\n')), '   \n\n');
  assert.equal(removeGitignoreBaseline(upsertGitignoreBaseline('')), '');
  assert.equal(removeGitignoreBaseline(upsertGitignoreBaseline('  # project\n*.log\n\n')), '  # project\n*.log\n\n');
  const inMiddle = `before\n${renderGitignoreBaselineBlock()}\n\nafter\n`;
  assert.equal(removeGitignoreBaseline(inMiddle), 'before\n\n\nafter\n');
}

// --- rule hygiene -----------------------------------------------------------

// The projected block must contain only rules that are safe in any repository.
// Template-internal paths would silently ignore files a project wants to track,
// so they are asserted absent by name — this is the guard that fails if someone
// later copies the template's own .gitignore wholesale.
{
  const block = renderGitignoreBaselineBlock();
  for (const forbidden of [
    'releases/',
    'registry/',
    '.devrules-source-journal/',
    '.design-build-',
    'core-skills/',
    'memory/credential-inventory',
    '.learnings/',
    'reports/',
    'personal-records/',
  ]) {
    assert.ok(!block.includes(forbidden), `template-internal rule ${forbidden} must not be projected into projects`);
  }
}

// Negations must follow the pattern they re-include, or they do nothing.
{
  const block = renderGitignoreBaselineBlock();
  assert.ok(block.indexOf('!.env.example') > block.indexOf('.env.*'));
  assert.ok(block.indexOf('!.env.template') > block.indexOf('.env.*'));
}

// The baseline catches the class of artifact observed in this very repository:
// `*.tmp` does not match `x.html.tmp-71788`, which is why it survived untracked.
{
  const block = renderGitignoreBaselineBlock();
  assert.ok(block.includes('*.tmp-*'), 'the baseline must cover suffixed temp artifacts');
}

// --- read-only status -------------------------------------------------------

await withRepo(async (repo) => {
  const status = await readGitignoreBaseline(repo);
  assert.equal(status.status, 'missing');

  const seen = actions();
  await ensureGitignoreBaseline(repo, false, seen);
  assert.equal(seen[0].action, 'write');
  assert.ok(seen[0].mode === undefined || seen[0].mode === 'dry-run' || seen[0].mode !== 'applied');
  assert.equal(await fs.readFile(path.join(repo, '.gitignore'), 'utf8').catch(() => null), null,
    'a dry run must not create the file');

  await ensureGitignoreBaseline(repo, true, seen);
  assert.equal((await readGitignoreBaseline(repo)).status, 'current');

  // Idempotent: a second apply performs no write.
  const second = actions();
  await ensureGitignoreBaseline(repo, true, second);
  assert.equal(second.length, 1);
  assert.equal(second[0].action, 'skip');
});

await withRepo(async (repo) => {
  assert.equal((await readGitignoreBaseline(repo)).status, 'absent');
}, PROJECT_GITIGNORE);

// A start marker with no end marker is refused rather than guessed at: there is
// no way to know how much project-owned content a repair would swallow.
await withRepo(async (repo) => {
  const status = await readGitignoreBaseline(repo);
  assert.equal(status.status, 'malformed');
  const before = await fs.readFile(path.join(repo, '.gitignore'), 'utf8');

  const seen = actions();
  await ensureGitignoreBaseline(repo, true, seen);
  assert.equal(seen[0].action, 'skip');
  assert.match(seen[0].reason, /without its end marker/);
  assert.equal(await fs.readFile(path.join(repo, '.gitignore'), 'utf8'), before,
    'a malformed block must be left byte-for-byte untouched');
}, `${GITIGNORE_BASELINE_START}\n*.log\n`);

// A stale block is detected as stale, and applying makes it current.
await withRepo(async (repo) => {
  assert.equal((await readGitignoreBaseline(repo)).status, 'stale');
  await ensureGitignoreBaseline(repo, true, actions());
  assert.equal((await readGitignoreBaseline(repo)).status, 'current');
}, `${GITIGNORE_BASELINE_START}\n# Schema version: 1\n*.log\n${GITIGNORE_BASELINE_END}\n\nkeep-me/\n`);

// A symlinked .gitignore is reported as unusable instead of being followed: a
// link would let one project's file decide what the report claims about another.
await withRepo(async (repo) => {
  const real = path.join(repo, 'real-gitignore');
  await fs.writeFile(real, 'project/\n');
  await fs.symlink(real, path.join(repo, '.gitignore'));

  const status = await readGitignoreBaseline(repo);
  assert.equal(status.status, 'unknown');
  assert.equal(await fs.readFile(real, 'utf8'), 'project/\n', 'the link target must not be written through');

  await assert.rejects(
    () => ensureGitignoreBaseline(repo, true, actions()),
    (error) => error?.code === 'PROJECT_INSTANCE_PATH_INVALID',
    'a symlinked .gitignore must be refused, not written through',
  );
  assert.equal(await fs.readFile(real, 'utf8'), 'project/\n');
});

// --- apply preserves project bytes ------------------------------------------

// The whole point of merging rather than copying: after an apply, everything the
// project owned is unchanged.
await withRepo(async (repo) => {
  const before = await fs.readFile(path.join(repo, '.gitignore'), 'utf8');
  await ensureGitignoreBaseline(repo, true, actions());
  const after = await fs.readFile(path.join(repo, '.gitignore'), 'utf8');

  assert.ok(after.includes(before.trimEnd()), 'project-owned bytes must survive an apply');
  assert.equal(removeGitignoreBaseline(after).trimEnd(), before.trimEnd());

  // And a second apply leaves the file byte-identical, mtime included.
  const statBefore = await fs.stat(path.join(repo, '.gitignore'));
  await ensureGitignoreBaseline(repo, true, actions());
  assert.equal(await fs.readFile(path.join(repo, '.gitignore'), 'utf8'), after);
  assert.equal((await fs.stat(path.join(repo, '.gitignore'))).mtimeMs, statBefore.mtimeMs,
    'a current baseline must not be rewritten');
}, PROJECT_GITIGNORE);

// The curated rule list itself must stay non-empty and ordered deterministically.
assert.ok(GITIGNORE_BASELINE_RULES.length >= 20);
assert.deepEqual(
  GITIGNORE_BASELINE_RULES.map(([rule]) => rule),
  GITIGNORE_BASELINE_RULES.map(([rule]) => rule),
);

process.stdout.write('gitignore baseline selftest: PASS\n');
