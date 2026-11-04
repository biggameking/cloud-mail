// Continuous version-sync and Git-handoff scenarios share the same template fixture.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHandoffRecord, inspectGitRepository, resolveGitDirectory } from './devrules-lib/git-repository.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';
import { exists } from './devrules-lib/selftest-utils.mjs';
import { recoverTemplateSyncTransaction, syncTemplateRepository } from './devrules-lib/template-sync.mjs';
import { mergeSeedContent } from './devrules-lib/template-seed-merge.mjs';
import {
  run, git, write, read, configureRepository, commitAll, setTemplateRevision,
  tagTemplateRevision, publishTemplate, expectFileSet, syncOptions,
} from './devrules-sync-test-support.mjs';

export async function testTemplateSynchronization(root) {
  const template = path.join(root, 'template');
  const target = path.join(root, 'target');
  const remote = path.join(root, 'template.git');
  await fs.mkdir(template, { recursive: true });
  await fs.mkdir(target, { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configureRepository(template);
  await setTemplateRevision(template, 1, {
    'always-readme.md': '# template 1\n',
    'rules/rule.md': '# rule 1\n',
    'workflows/flow.md': '# flow 1\n',
    'hooks/hooks.json': '{"schemaVersion":1,"hooks":[]}\n',
  }, remote);
  await commitAll(template, 'template revision 1');
  await tagTemplateRevision(template, 1);
  await git(template, 'remote', 'add', 'origin', remote);
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');

  await git(target, 'init', '-b', 'main');
  await configureRepository(target);
  await write(path.join(target, 'README.md'), '# target\n');
  await commitAll(target, 'initialize target');

  const initial = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(initial.applied, true, `initial authoritative sync should apply:\n${JSON.stringify(initial, null, 2)}`);
  assert.equal(await read(path.join(target, 'devrules/rules/rule.md')), '# rule 1\n');
  const recoveryPreview = await recoverTemplateSyncTransaction(target, initial.transaction.id, false);
  assert.equal(recoveryPreview.previousStatus, 'completed');
  assert.equal(recoveryPreview.entryCount > 0, true);
  const recovered = await recoverTemplateSyncTransaction(target, initial.transaction.id, true);
  assert.equal(recovered.status, 'recovered');
  await assert.rejects(read(path.join(target, 'devrules/rules/rule.md')), /ENOENT/, 'manual recovery should restore the pre-sync absence');
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true, 'sync should be repeatable after manual recovery');
  await commitAll(target, 'apply template revision 1');

  const idempotent = await syncTemplateRepository(syncOptions(template, target, false));
  assert.equal(idempotent.blocked, false);
  assert.equal(idempotent.actions.some((action) => ['copy', 'delete', 'write'].includes(action.action)), false, 'current template sync must be a true no-op');

  await publishTemplate(template, 2, {
    'always-readme.md': '# template 2\n',
    'rules/rule.md': '# rule 2\n',
  });
  const targetGitDir = await resolveGitDirectory(target);
  const syncLockPath = path.join(targetGitDir, 'devrules-sync', '.sync.lock');
  let releaseSyncLock;
  const syncLockGate = new Promise((resolve) => { releaseSyncLock = resolve; });
  const syncLockHolder = withFileLock(syncLockPath, async () => syncLockGate);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (await exists(syncLockPath)) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const beforeConcurrentApply = await expectFileSet(target, [
    'devrules/always-readme.md',
    'devrules/rules/rule.md',
    'devrules/.template-sync.json',
  ]);
  await assert.rejects(syncTemplateRepository(syncOptions(template, target)), /another devrules operation holds lock/);
  assert.deepEqual(
    await expectFileSet(target, Object.keys(beforeConcurrentApply)),
    beforeConcurrentApply,
    'a competing template sync must be rejected before planning or writes',
  );
  releaseSyncLock();
  await syncLockHolder;
  await write(syncLockPath, `${JSON.stringify({ schemaVersion: 2, token: '01234567-89ab-cdef-0123-456789abcdef',
    pid: 2_147_483_647, createdAt: new Date().toISOString() })}\n`);
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  assert.equal(await exists(syncLockPath), false, 'a dead owner sync lock is recovered only after ownership is revalidated');
  await commitAll(target, 'apply template revision 2');

  await publishTemplate(template, 2, { 'rules/rule.md': '# mutable revision\n' }, 'mutate revision 2');
  const mutableRevision = await syncTemplateRepository({ ...syncOptions(template, target), allowMutableRevision: true });
  assert.equal(mutableRevision.blocked, true, 'changed content at the same revision must be blocked');
  assert.match(mutableRevision.transitionErrors.join('\n'), /without a revision bump/);

  await publishTemplate(template, 3, { 'rules/rule.md': '# rule 3\n' });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  await commitAll(target, 'apply template revision 3');

  const beforeDowngrade = await expectFileSet(target, ['devrules/rules/rule.md', 'devrules/.template-sync.json']);
  await publishTemplate(template, 2, { 'rules/rule.md': '# downgrade attempt\n' }, 'attempt downgrade');
  const downgrade = await syncTemplateRepository({ ...syncOptions(template, target), allowDowngrade: true });
  assert.equal(downgrade.blocked, true, 'downgrade must be blocked');
  assert.match(downgrade.transitionErrors.join('\n'), /downgrade blocked/);
  assert.deepEqual(await expectFileSet(target, Object.keys(beforeDowngrade)), beforeDowngrade, 'blocked downgrade must write nothing');

  await publishTemplate(template, 4, {
    'always-readme.md': '# template 4\n',
    'rules/rule.md': '# rule 4\n',
  });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  await commitAll(target, 'apply template revision 4');

  await publishTemplate(template, 5, {
    'always-readme.md': '# template 5\n',
    'rules/rule.md': '# rule 5\n',
  });
  await write(path.join(target, 'devrules/rules/rule.md'), '# project-local edit\n');
  const beforeConflict = await expectFileSet(target, [
    'devrules/always-readme.md',
    'devrules/rules/rule.md',
    'devrules/.template-sync.json',
  ]);
  const conflict = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(conflict.blocked, true, 'one conflict must block the whole repository plan');
  assert.deepEqual(await expectFileSet(target, Object.keys(beforeConflict)), beforeConflict, 'conflict plan must write nothing, including unrelated files and state');

  await write(path.join(target, 'devrules/rules/rule.md'), '# rule 4\n');
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  await commitAll(target, 'apply template revision 5');

  await fs.rm(path.join(template, 'workflows/flow.md'));
  await setTemplateRevision(template, 6, {});
  await commitAll(template, 'template revision 6 removes flow');
  await tagTemplateRevision(template, 6);
  await git(template, 'push', '--follow-tags');
  await write(path.join(target, 'devrules/workflows/flow.md'), '# project-local flow\n');
  const deletionConflictState = await read(path.join(target, 'devrules/.template-sync.json'));
  const deletionConflict = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(deletionConflict.blocked, true, 'source deletion must not remove a locally modified target file');
  assert.equal(await read(path.join(target, 'devrules/workflows/flow.md')), '# project-local flow\n');
  assert.equal(await read(path.join(target, 'devrules/.template-sync.json')), deletionConflictState, 'deletion conflict must not update sync state');
  await write(path.join(target, 'devrules/workflows/flow.md'), '# flow 1\n');
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  await assert.rejects(read(path.join(target, 'devrules/workflows/flow.md')), /ENOENT/, 'unchanged source deletion should propagate');
  await commitAll(target, 'apply template revision 6');

  // Exact whole-file provenance may converge to a released seed. Ambiguous
  // hunks and project-authored deletions remain conflicts.
  const ambiguous = await mergeSeedContent(target,
    Buffer.from('alpha\nbase\nomega\n'),
    Buffer.from('alpha\nold\nomega\n'),
    Buffer.from('alpha\nnew\nomega\n'),
    { templateRoot: template, relPath: 'rules/rule.md', historicalContentCache: new Map() });
  assert.equal(ambiguous.status, 'conflict', 'ambiguous conflicting text must retain manual semantic resolution');
  assert.equal(ambiguous.content, null, 'a conflict must not return overwrite-ready bytes');
  const deletedByProject = await mergeSeedContent(target,
    Buffer.from('alpha\nbase\nomega\n'),
    Buffer.from('alpha\nomega\n'),
    Buffer.from('alpha\nnew\nomega\n'));
  assert.equal(deletedByProject.status, 'conflict', 'an empty project side is not permission to restore deleted content');
  const twoHunks = await mergeSeedContent(target,
    Buffer.from('one\ntwo\nthree\nfour\n'),
    Buffer.from('one\nPROJECT-A\nthree\nPROJECT-B\n'),
    Buffer.from('one\nTEMPLATE-A\nthree\nTEMPLATE-B\n'));
  assert.equal(twoHunks.status, 'conflict', 'a two-hunk conflict is a conflict, not a command error');
  assert.equal(twoHunks.conflictCount, 2, 'git merge-file exits with the conflict count');

  await publishTemplate(template, 7, {
    'always-readme.md': '# template 7\n',
    'rules/rule.md': 'alpha\nzeta\nomega\n',
  });
  assert.equal((await syncTemplateRepository(syncOptions(template, target))).applied, true);
  await commitAll(target, 'apply template revision 7');

  await publishTemplate(template, 8, {
    'always-readme.md': '# template 8\n',
    'rules/rule.md': 'alpha\nconverged\nomega\n',
  });
  await write(path.join(target, 'devrules/rules/rule.md'), 'alpha\nPROJECT-SPECIFIC\nomega\n');
  const authoredConflict = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(authoredConflict.blocked, true, 'authored conflict hunks must still block');
  assert.equal(await read(path.join(target, 'devrules/rules/rule.md')), 'alpha\nPROJECT-SPECIFIC\nomega\n');

  await write(path.join(target, 'devrules/rules/rule.md'), 'alpha\nzeta\nomega\n');
  await publishTemplate(template, 9, {
    'always-readme.md': '# template 9\n',
    'rules/rule.md': 'alpha\nrenamed\nomega\n',
  });
  const triaged = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(triaged.blocked, false, 'an exact known whole-file baseline can converge to the released seed');
  assert.equal(await read(path.join(target, 'devrules/rules/rule.md')), 'alpha\nrenamed\nomega\n');

  await publishTemplate(template, 10, {
    'always-readme.md': '# template 10\n',
    'rules/rule.md': '# rule 10\n',
    'hooks/hooks.json': '{"schemaVersion":1,"hooks":[{"id":"revision-10"}]}\n',
  });
  const rollbackPaths = [
    'devrules/always-readme.md',
    'devrules/rules/rule.md',
    'devrules/hooks/hooks.json',
    'devrules/.template-sync.json',
  ];
  const beforeRollback = await expectFileSet(target, rollbackPaths);
  process.env.DEVRULES_TEST_FAIL_AFTER_OPERATIONS = '1';
  await assert.rejects(
    syncTemplateRepository(syncOptions(template, target)),
    /was rolled back/,
    'injected partial failure should report automatic rollback',
  );
  delete process.env.DEVRULES_TEST_FAIL_AFTER_OPERATIONS;
  assert.deepEqual(await expectFileSet(target, rollbackPaths), beforeRollback, 'rollback must restore every file and sync state byte-for-byte');

  await write(path.join(template, 'uncommitted.txt'), 'dirty\n');
  const dirtySource = await syncTemplateRepository({ ...syncOptions(template, target), allowDirtyTemplate: true });
  assert.equal(dirtySource.blocked, true, 'dirty template authority must be blocked');
  assert.match(dirtySource.transitionErrors.join('\n'), /worktree is dirty/);
  await fs.rm(path.join(template, 'uncommitted.txt'));

  const origin = await git(template, 'config', '--get', 'remote.origin.url');
  await git(template, 'remote', 'remove', 'origin');
  await setTemplateRevision(template, 11, {}, origin);
  await commitAll(template, 'declared remote without configured origin');
  const declarationOnly = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(declarationOnly.blocked, true, 'a manifest declaration must not replace an actual configured Git remote');
  assert.match(declarationOnly.transitionErrors.join('\n'), /no configured remote authority/);
  await git(template, 'remote', 'add', 'origin', origin);
  await git(template, 'fetch', 'origin');
  await git(template, 'branch', '--set-upstream-to=origin/main', 'main');
  const unpublished = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(unpublished.blocked, true, 'an unpushed template commit must not become source authority');
  assert.match(unpublished.transitionErrors.join('\n'), /not published to its upstream/);
  await git(template, 'push', '-u', 'origin', 'main');

  return template;
}

export async function testGitHandoff(template) {
  const ready = await inspectGitRepository(template, { fetch: true });
  assert.equal(ready.state, 'ready');
  assert.equal(ready.head, ready.upstreamSha);

  const trackedPath = path.join(template, 'always-readme.md');
  const trackedContent = await read(trackedPath);
  await write(trackedPath, `${trackedContent.trimEnd()}\n\nworktree-only change\n`);
  const worktreeOnly = await inspectGitRepository(template, { fetch: true });
  assert.deepEqual(
    worktreeOnly.changes,
    [{ status: ' M', path: 'always-readme.md' }],
    'porcelain parsing must preserve a worktree-only status and the complete path',
  );
  await write(trackedPath, trackedContent);

  await write(trackedPath, `${trackedContent.trimEnd()}\n\nstaged-only change\n`);
  await git(template, 'add', 'always-readme.md');
  const stagedOnly = await inspectGitRepository(template, { fetch: true });
  assert.deepEqual(
    stagedOnly.changes,
    [{ status: 'M ', path: 'always-readme.md' }],
    'porcelain parsing must preserve a staged-only status and the complete path',
  );
  await write(trackedPath, trackedContent);
  await git(template, 'add', 'always-readme.md');

  const renamedPath = path.join(template, 'always-readme-renamed.md');
  await git(template, 'mv', 'always-readme.md', 'always-readme-renamed.md');
  const renamed = await inspectGitRepository(template, { fetch: true });
  assert.deepEqual(
    renamed.changes,
    [{ status: 'R ', path: 'always-readme-renamed.md', originalPath: 'always-readme.md' }],
    'one NUL-delimited rename must remain one change with both paths',
  );
  await git(template, 'mv', path.basename(renamedPath), 'always-readme.md');

  await write(path.join(template, 'scratch.txt'), 'dirty\n');
  assert.equal((await inspectGitRepository(template, { fetch: true })).state, 'blocked');
  await fs.rm(path.join(template, 'scratch.txt'));

  await write(path.join(template, 'ahead.txt'), 'ahead\n');
  await commitAll(template, 'local commit awaiting push');
  const ahead = await inspectGitRepository(template, { fetch: true });
  assert.equal(ahead.state, 'handoff-required');
  assert.equal((await createHandoffRecord(template, { fetch: true })).ready, false, 'unpushed commit cannot be handed off');
  await git(template, 'push');

  const handoff = await createHandoffRecord(template, { fetch: true, deviceId: 'selftest-device' });
  assert.equal(handoff.ready, true);
  assert.equal(handoff.commit, handoff.upstreamCommit);
  assert.match(handoff.nextDeviceCommand, new RegExp(handoff.commit));
  assert.equal((await inspectGitRepository(template, { fetch: true, expectedSha: '0'.repeat(40) })).state, 'blocked');

  const origin = await git(template, 'config', '--get', 'remote.origin.url');
  const peer = path.join(path.dirname(template), 'peer');
  await run('git', ['clone', '--branch', 'main', origin, peer]);
  await configureRepository(peer);
  await write(path.join(peer, 'remote-ahead.txt'), 'remote ahead\n');
  await commitAll(peer, 'remote advances main');
  await git(peer, 'push');
  const behind = await inspectGitRepository(template, { fetch: true });
  assert.equal(behind.state, 'blocked');
  assert.equal(behind.behind, 1);
  assert.equal(behind.ahead, 0);

  await write(path.join(template, 'local-divergence.txt'), 'local divergence\n');
  await commitAll(template, 'local diverges from fetched upstream');
  const diverged = await inspectGitRepository(template, { fetch: true });
  assert.equal(diverged.state, 'blocked');
  assert.equal(diverged.ahead, 1);
  assert.equal(diverged.behind, 1);
  assert.match(diverged.reasons.join('\n'), /branch diverged/);
}
