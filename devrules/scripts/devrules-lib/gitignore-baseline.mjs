/**
 * A managed `.gitignore` baseline that the template can merge into a project.
 *
 * Why this is not simply an entry in `TEMPLATE_SYNC_ROOT_FILES`:
 *
 * That list is the template's *whole-file* ownership ledger. Every member is
 * copied wholesale by `collectManagedTemplateFiles` and then audited, tracked
 * for ownership, and published against by `repo-content-audit`,
 * `git-publish-readiness`, `template-auto-update-release`, and
 * `repo-template-sync`. A `.gitignore` is the one root file that every project
 * legitimately owns and edits, so adding it to that list would overwrite each
 * project's own rules — silently changing what Git tracks in a hundred
 * repositories. Measured: `TEMPLATE_SYNC_ROOT_FILES` has 13 members and
 * `.gitignore` is not among them, which is why this gap existed.
 *
 * So this module follows the one mechanism in the repository that already solves
 * exactly this shape of problem: the managed README anchor. A marker-delimited
 * block is merged into the project's existing file and everything outside the
 * markers is left byte-for-byte alone.
 *
 * Two deliberate decisions:
 *
 * 1. The block is inserted at the TOP of a file that does not already carry it.
 *    `.gitignore` resolves conflicts by last-match-wins, so putting the managed
 *    defaults first means any rule the project writes below — including its own
 *    `!` negations — overrides them. The template supplies defaults; the project
 *    keeps the last word over its own repository. Appending the block instead
 *    would let the template silently defeat project rules.
 * 2. A file that already carries the block keeps the block in place. Re-inserting
 *    at the top on every run would reorder a project's history under it for no
 *    reason, and the position is not this module's to change.
 *
 * The block carries only rules that are safe in *any* repository. Template
 * internal paths (release snapshots, the mutable-source journal, the device
 * registry, review records) are deliberately excluded: projecting them into
 * projects would ignore files those projects actually want to track.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { readText, writeText } from './fs-actions.mjs';
import { projectInstancePathError } from './project-instance-manifest.mjs';

export const GITIGNORE_BASELINE_SCHEMA_VERSION = 1;
export const GITIGNORE_BASELINE_START = '# DEVRULES:GITIGNORE-BASELINE-START';
export const GITIGNORE_BASELINE_END = '# DEVRULES:GITIGNORE-BASELINE-END';
export const GITIGNORE_FILE = '.gitignore';

/**
 * The projected rules, in order. Order is semantic in `.gitignore`: a `!`
 * negation only re-includes a path when it appears after the pattern that
 * excluded it, so `!.env.example` must follow `.env.*` or it does nothing.
 * Each entry is `[rule, comment]`.
 */
export const GITIGNORE_BASELINE_RULES = Object.freeze([
  ['node_modules/', 'Dependencies are installed, never tracked.'],
  ['*.log', 'Local logs, scratch output, and editor backups.'],
  ['*.tmp', ''],
  ['*.tmp-*', ''],
  ['*.bak', ''],
  ['*~', ''],
  ['coverage/', 'Generated build and test output.'],
  ['dist/', ''],
  ['build/', ''],
  ['DerivedData/', 'Xcode and Swift generated output.'],
  ['.build/', ''],
  ['.swiftpm/', ''],
  ['*.xcarchive/', ''],
  ['*.xcresult/', ''],
  ['.pytest_cache/', 'Python and general interpreter caches.'],
  ['**/__pycache__/', ''],
  ['*.py[cod]', ''],
  ['__pycache__/', ''],
  ['.venv/', 'Local virtual environments.'],
  ['venv/', ''],
  ['.env', 'Environment files and material. Examples stay tracked.'],
  ['.env.*', ''],
  ['!.env.example', ''],
  ['!.env.template', ''],
  ['*.pem', 'Credentials, signing material, and provisioning profiles.'],
  ['*.key', ''],
  ['*.p8', ''],
  ['*.p12', ''],
  ['*.pfx', ''],
  ['*.ipa', ''],
  ['*.mobileprovision', ''],
  ['*.provisionprofile', ''],
  ['*credentials*.json', ''],
  ['*secrets*.json', ''],
  ['.DS_Store', 'Operating-system metadata.'],
  ['._*', ''],
  ['Thumbs.db', ''],
]);

function sectionRange(content) {
  const start = content.indexOf(GITIGNORE_BASELINE_START);
  if (start === -1) return null;
  const end = content.indexOf(GITIGNORE_BASELINE_END, start);
  if (end === -1) return null;
  return { start, end, after: end + GITIGNORE_BASELINE_END.length };
}

/** Render the managed block exactly as it is merged into a project file. */
export function renderGitignoreBaselineBlock(rules = GITIGNORE_BASELINE_RULES) {
  const lines = [
    GITIGNORE_BASELINE_START,
    '# Managed by devrules. Rules inside this block are refreshed on upgrade and',
    '# are project-overridable: any rule you add below this block wins.',
    `# Schema version: ${GITIGNORE_BASELINE_SCHEMA_VERSION}`,
  ];
  for (const [rule, comment] of rules) {
    if (comment) lines.push(`# ${comment}`);
    lines.push(rule);
  }
  lines.push(GITIGNORE_BASELINE_END);
  return lines.join('\n');
}

/** The block's schema version, or 0 when the file carries no block. */
export function gitignoreBaselineSchemaVersion(content) {
  const range = sectionRange(String(content || ''));
  if (!range) return 0;
  const managed = String(content).slice(range.start, range.after);
  const version = Number(managed.match(/# Schema version:\s*(\d+)/)?.[1] || 1);
  return Number.isSafeInteger(version) && version > 0 ? version : 1;
}

/**
 * Merge the managed block into a `.gitignore` value. Pure: no I/O, so the
 * merge rule can be tested directly.
 *
 * Returns the new content, or the original string when it is already current —
 * an unchanged result is how the caller learns a write is unnecessary.
 */
export function upsertGitignoreBaseline(content, rules = GITIGNORE_BASELINE_RULES) {
  const current = typeof content === 'string' ? content : '';
  const block = renderGitignoreBaselineBlock(rules);
  const range = sectionRange(current);

  if (range) {
    const existing = current.slice(range.start, range.after);
    if (existing === block) return current;
    return `${current.slice(0, range.start)}${block}${current.slice(range.after)}`;
  }

  return current ? `${block}\n\n${current}` : `${block}\n`;
}

/**
 * Remove the managed block, leaving project-owned content untouched.
 *
 * The merge inserts the block followed by a blank-line separator, so removal has
 * to take that separator with it: leaving it behind would push the project's
 * first line further down the file on every apply/remove cycle. Only the exact
 * separator inserted by this module is removed; other project bytes survive.
 */
export function removeGitignoreBaseline(content) {
  const current = typeof content === 'string' ? content : '';
  const range = sectionRange(current);
  if (!range) return current;
  const suffix = current.slice(range.after);
  if (range.start === 0 && suffix.startsWith('\n\n')) return suffix.slice(2);
  if (range.start === 0 && suffix === '\n') return '';
  return `${current.slice(0, range.start)}${suffix}`;
}

/** True when the file's block is current, so nothing needs to be written. */
export function gitignoreBaselineIsCurrent(content) {
  const range = sectionRange(String(content || ''));
  if (!range) return false;
  return String(content).slice(range.start, range.after) === renderGitignoreBaselineBlock();
}

/**
 * Resolve the project's `.gitignore` under the same boundary rules the rest of
 * the projection uses.
 *
 * This deliberately does not reuse `assertSafeProjectDirectory`: that helper
 * requires every path segment to be a directory, so pointing it at a file
 * rejects the target it was given. The boundary rules that matter for a root
 * file are different, and are enforced here instead:
 *
 *   - the relative name must stay inside the repository (no `..`, not absolute),
 *     so a caller cannot use this to reach out of the project;
 *   - the repository root must itself be a real directory, not a symlink;
 *   - the target must be a regular file, never a symlink or a directory, so a
 *     link cannot make one project's file decide what is written for another;
 *   - where the file exists, its real path must remain inside the real
 *     repository root, which also catches a symlinked parent directory.
 */
function assertContainedRelative(relative) {
  const normalized = String(relative || '').replaceAll(path.sep, '/').replace(/^\.\/+/, '');
  if (!normalized
    || normalized === '.'
    || normalized === '..'
    || normalized.startsWith('/')
    || normalized.startsWith('../')
    || normalized.includes('/../')
    || path.isAbsolute(normalized)) {
    throw projectInstancePathError(`gitignore baseline target ${relative}`, relative);
  }
  return normalized;
}

async function safeGitignoreTarget(repoPath, relative = GITIGNORE_FILE) {
  const normalized = assertContainedRelative(relative);
  const rootPath = path.resolve(String(repoPath || ''));

  const rootStat = await fs.lstat(rootPath).catch((error) => {
    if (error?.code === 'ENOENT') throw projectInstancePathError('gitignore baseline repository', repoPath);
    throw error;
  });
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw projectInstancePathError('gitignore baseline repository', repoPath);
  }

  const filePath = path.join(rootPath, normalized);
  let stat;
  try {
    stat = await fs.lstat(filePath);
  } catch (error) {
    if (error?.code === 'ENOENT') return { relative: normalized, filePath, stat: null };
    throw error;
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw projectInstancePathError(`gitignore baseline target ${normalized}`, filePath);
  }

  const [rootReal, fileReal] = await Promise.all([fs.realpath(rootPath), fs.realpath(filePath)]);
  const containment = path.relative(rootReal, fileReal);
  if (!containment || containment.startsWith('..') || path.isAbsolute(containment)) {
    throw projectInstancePathError(`gitignore baseline target ${normalized}`, filePath);
  }
  return { relative: normalized, filePath, stat };
}

/**
 * Read-only status of one project's baseline block. Never writes, and reports a
 * symlinked or non-regular `.gitignore` as unusable rather than following it.
 */
export async function readGitignoreBaseline(repoPath) {
  let target;
  try {
    target = await safeGitignoreTarget(repoPath);
  } catch (error) {
    return {
      status: 'unknown',
      reason: `the baseline target could not be inspected: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (!target.stat) return { status: 'missing', path: target.filePath, reason: 'the project has no .gitignore' };

  const content = await readText(target.filePath);
  if (!content.includes(GITIGNORE_BASELINE_START)) {
    return { status: 'absent', path: target.filePath, reason: 'the project .gitignore carries no managed baseline block' };
  }
  if (!sectionRange(content)) {
    return {
      status: 'malformed',
      path: target.filePath,
      reason: 'the baseline start marker is present without its end marker',
    };
  }
  const schemaVersion = gitignoreBaselineSchemaVersion(content);
  return {
    status: gitignoreBaselineIsCurrent(content) ? 'current' : 'stale',
    path: target.filePath,
    schemaVersion,
    reason: gitignoreBaselineIsCurrent(content)
      ? 'the managed baseline block matches the template'
      : `the managed baseline block is schema ${schemaVersion} but no longer matches the template rules`,
  };
}

/**
 * Merge the managed baseline into one project's `.gitignore`.
 *
 * Dry-run unless `apply`. A project with no `.gitignore` gains one; a project
 * whose block is already current is skipped without a write, so repeated runs
 * are idempotent.
 */
export async function ensureGitignoreBaseline(repoPath, apply, actions) {
  const target = await safeGitignoreTarget(repoPath);
  const block = renderGitignoreBaselineBlock();

  if (!target.stat) {
    await writeText(target.filePath, `${block}\n`, apply, actions, `create .gitignore with managed baseline schema ${GITIGNORE_BASELINE_SCHEMA_VERSION}`);
    return;
  }

  const current = await readText(target.filePath);
  if (!sectionRange(current) && current.includes(GITIGNORE_BASELINE_START)) {
    actions.push({
      action: 'skip',
      path: target.filePath,
      reason: 'baseline start marker is present without its end marker; refusing to guess where the block ends',
    });
    return;
  }

  const next = upsertGitignoreBaseline(current);
  if (current === next) {
    actions.push({ action: 'skip', path: target.filePath, reason: 'managed .gitignore baseline already current' });
    return;
  }

  const reason = gitignoreBaselineSchemaVersion(current) < GITIGNORE_BASELINE_SCHEMA_VERSION
    ? `add managed .gitignore baseline schema ${GITIGNORE_BASELINE_SCHEMA_VERSION}`
    : 'refresh managed .gitignore baseline rules';
  await writeText(target.filePath, next, apply, actions, reason);
}
