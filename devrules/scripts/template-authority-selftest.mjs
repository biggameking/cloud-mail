#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveGitDirectory } from './devrules-lib/git-repository.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import { withFileLock } from './devrules-lib/safe-files.mjs';
import { collectManagedTemplateFiles, readTemplateSource, recoverTemplateSyncTransaction,
  syncTemplateRepository } from './devrules-lib/template-sync.mjs';
import { CLI, DIRECTORIES, ROOT_FILES, run, runExpectFailureJson, git, write,
  stageGitSymlink, tryCreateFileSymlink, configure, writeRevision, publishRevision,
  syncOptions, targetSnapshot, createFixture } from './template-authority-test-support.mjs';
import { testRemoteIdentityBoundaries, testGitHubReleaseTagReadback, testRemoteAuthorityMigration,
  testDetachedPublishedReleaseAuthority, testInsteadOfAuthorityRewrite } from './template-authority-remote-tests.mjs';

async function testLockOwnership(root) {
  const lockPath = path.join(root, 'lock-ownership', '.lock');
  await write(lockPath, '{"schemaVersion":1,"pid":-1}\n');
  await fs.utimes(lockPath, new Date(0), new Date(0));
  await assert.rejects(
    withFileLock(lockPath, async () => {}),
    /another devrules operation holds lock/,
    'lock age alone must never authorize stale-lock takeover',
  );
  await fs.rm(lockPath);
  const replacement = '{"schemaVersion":2,"token":"new-owner"}\n';
  await withFileLock(lockPath, async () => {
    await fs.rm(lockPath);
    await write(lockPath, replacement);
  });
  assert.equal(await fs.readFile(lockPath, 'utf8'), replacement, 'an old holder must not unlink a replacement lock it does not own');
  await fs.rm(lockPath);
}

async function testSyncStatePathValidation(template, target) {
  const statePath = path.join(target, 'devrules/.template-sync.json');
  const originalState = await fs.readFile(statePath);
  const aliasState = JSON.parse(originalState.toString('utf8'));
  aliasState.files['rules//rule.md'] = { ...aliasState.files['rules/rule.md'] };
  await fs.writeFile(statePath, `${JSON.stringify(aliasState, null, 2)}\n`);
  const aliasBefore = await targetSnapshot(target);
  const aliasResult = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(aliasResult.blocked, true, 'non-canonical sync-state aliases must block the complete plan');
  assert.match(aliasResult.transitionErrors.join('\n'), /non-canonical or unsafe path/);
  assert.deepEqual(await targetSnapshot(target), aliasBefore, 'state alias rejection must write zero target bytes');

  await fs.writeFile(statePath, originalState);
  const localConfigPath = path.join(target, 'devrules/config.json');
  const localConfig = Buffer.from('{"projectLocal":true}\n');
  await fs.writeFile(localConfigPath, localConfig);
  const outOfScopeState = JSON.parse(originalState.toString('utf8'));
  const localHash = crypto.createHash('sha256').update(localConfig).digest('hex');
  outOfScopeState.files['config.json'] = { sourceHash: localHash, syncedHash: localHash, syncedAt: new Date().toISOString() };
  await fs.writeFile(statePath, `${JSON.stringify(outOfScopeState, null, 2)}\n`);
  const scopeBefore = await targetSnapshot(target);
  const scopeResult = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(scopeResult.blocked, true, 'out-of-scope sync-state baselines must not authorize deletion');
  assert.match(scopeResult.transitionErrors.join('\n'), /outside the managed template scope/);
  assert.deepEqual(await targetSnapshot(target), scopeBefore, 'out-of-scope state rejection must write zero managed bytes');
  assert.deepEqual(await fs.readFile(localConfigPath), localConfig, 'project-local devrules files must never be deleted through forged state');
  await fs.writeFile(statePath, originalState);

  const projectLocalPath = path.join(target, 'devrules/rules/project-local.md');
  const projectLocal = Buffer.from('# project local\n');
  await fs.writeFile(projectLocalPath, projectLocal);
  const injectedState = JSON.parse(originalState.toString('utf8'));
  const projectLocalHash = crypto.createHash('sha256').update(projectLocal).digest('hex');
  injectedState.files['rules/project-local.md'] = {
    sourceHash: projectLocalHash,
    syncedHash: projectLocalHash,
    targetPresence: 'present',
    ownership: 'template',
    syncedAt: new Date().toISOString(),
  };
  await fs.writeFile(statePath, `${JSON.stringify(injectedState, null, 2)}\n`);
  const injectedBefore = await targetSnapshot(target);
  const injectedResult = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(injectedResult.blocked, true, 'a canonical in-scope path must not gain template ownership through state injection');
  assert.match(injectedResult.transitionErrors.join('\n'), /file set does not match/);
  assert.deepEqual(await targetSnapshot(target), injectedBefore, 'canonical state injection must write zero managed bytes');
  assert.deepEqual(await fs.readFile(projectLocalPath), projectLocal);
  await fs.rm(projectLocalPath);

  const rulePath = path.join(target, 'devrules/rules/rule.md');
  const originalRule = await fs.readFile(rulePath);
  const humanRule = Buffer.from('# human rule\n');
  await fs.writeFile(rulePath, humanRule);
  const forgedBaseline = JSON.parse(originalState.toString('utf8'));
  const humanHash = crypto.createHash('sha256').update(humanRule).digest('hex');
  forgedBaseline.files['rules/rule.md'] = {
    ...forgedBaseline.files['rules/rule.md'],
    sourceHash: humanHash,
    syncedHash: humanHash,
    ownership: 'template',
  };
  await fs.writeFile(statePath, `${JSON.stringify(forgedBaseline, null, 2)}\n`);
  const forgedBefore = await targetSnapshot(target);
  const forgedResult = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(forgedResult.blocked, true, 'forged baseline hashes must not authorize overwriting a human edit');
  assert.match(forgedResult.transitionErrors.join('\n'), /source hash lacks commit provenance/);
  assert.deepEqual(await targetSnapshot(target), forgedBefore, 'forged baseline rejection must write zero target bytes');
  await fs.writeFile(rulePath, originalRule);
  await fs.writeFile(statePath, originalState);
}

async function testGitObjectOverlays(root) {
  const fixtureRoot = path.join(root, 'git-object-overlays');
  const { template, target } = await createFixture(fixtureRoot);
  const official = await git(template, 'rev-parse', 'HEAD');
  await write(path.join(template, 'rules/rule.md'), '# unpublished malicious rule\n');
  await git(template, 'add', '-A');
  await git(template, 'commit', '-m', 'unpublished malicious replacement');
  const malicious = await git(template, 'rev-parse', 'HEAD');
  await git(template, 'reset', '--hard', official);
  await git(template, 'replace', official, malicious);
  const filesWithReplace = await collectManagedTemplateFiles(template, DIRECTORIES, ROOT_FILES);
  assert.equal(filesWithReplace.find((file) => file.relPath === 'rules/rule.md').content.toString('utf8'), '# rule 1\n', 'managed blobs must ignore replace refs');
  const beforeReplace = await targetSnapshot(target);
  const replaceBlocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(replaceBlocked.blocked, true, 'Git replace refs must invalidate template authority');
  assert.match(replaceBlocked.transitionErrors.join('\n'), /replace refs or grafts/);
  assert.deepEqual(await targetSnapshot(target), beforeReplace, 'replace-ref rejection must write zero target bytes');

  await git(template, 'replace', '-d', official);
  const gitDir = await resolveGitDirectory(template);
  await write(path.join(gitDir, 'info/grafts'), `${official} ${malicious}\n`);
  const beforeGraft = await targetSnapshot(target);
  const graftBlocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(graftBlocked.blocked, true, 'legacy Git grafts must invalidate template authority');
  assert.match(graftBlocked.transitionErrors.join('\n'), /replace refs or grafts/);
  assert.deepEqual(await targetSnapshot(target), beforeGraft, 'graft rejection must write zero target bytes');
}

async function testManagedDirectoryRootType(root) {
  const fixtureRoot = path.join(root, 'managed-directory-root-type');
  const { template, target } = await createFixture(fixtureRoot);
  await writeRevision(template, 2);
  await fs.rm(path.join(template, 'rules'), { recursive: true, force: true });
  await git(template, 'add', '-A');
  await stageGitSymlink(template, 'rules', 'always-readme.md');
  await git(template, 'commit', '-m', 'replace managed directory with symlink');
  await git(template, 'tag', '-a', 'v1.0.2', '-m', 'v1.0.2');
  await git(template, 'push', '--follow-tags');
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'a managed directory root must remain a Git tree');
  assert.match(blocked.transitionErrors.join('\n'), /directory root is not a Git tree/);
  assert.deepEqual(await targetSnapshot(target), before, 'an invalid managed directory root must not authorize deletion of its prior children');
}

async function testManagedRootFileType(root) {
  const fixtureRoot = path.join(root, 'managed-root-file-type');
  const { template, target } = await createFixture(fixtureRoot);
  await writeRevision(template, 2);
  await fs.rm(path.join(template, 'always-readme.md'));
  await write(path.join(template, 'always-readme.md/child.md'), '# invalid root file tree\n');
  await git(template, 'add', '-A');
  await git(template, 'commit', '-m', 'replace managed root file with tree');
  await git(template, 'tag', '-a', 'v1.0.2', '-m', 'v1.0.2');
  await git(template, 'push', '--follow-tags');
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'a managed root file must remain a regular Git blob');
  assert.match(blocked.transitionErrors.join('\n'), /root file is not a regular Git blob/);
  assert.deepEqual(await targetSnapshot(target), before, 'an invalid managed root file shape must not delete the prior target file');
}

async function testTargetLeafSymlink(root) {
  const fixtureRoot = path.join(root, 'target-leaf-symlink');
  const { template, target } = await createFixture(fixtureRoot);
  const externalPath = path.join(target, 'project-rule.md');
  const targetRule = path.join(target, 'devrules/rules/rule.md');
  await write(externalPath, '# rule 1\n');
  await fs.rm(targetRule);
  if (!(await tryCreateFileSymlink('../../project-rule.md', targetRule))) {
    console.log('template authority selftest: SKIP target leaf symlink (Windows symlink privilege unavailable)');
    return;
  }
  await publishRevision(template, 2);
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'a managed target symlink must never be treated as baseline file bytes');
  assert.match(blocked.conflicts.map((entry) => entry.reason).join('\n'), /symbolic link/);
  assert.deepEqual(await targetSnapshot(target), before, 'target leaf symlink rejection must write zero managed bytes');
  assert.equal((await fs.lstat(targetRule)).isSymbolicLink(), true, 'blocked sync must preserve the target symlink topology');
  assert.equal(await fs.readFile(externalPath, 'utf8'), '# rule 1\n', 'blocked sync must not mutate the symlink target');
}

async function testRecoveryPreservesLaterHumanEdits(root) {
  const fixtureRoot = path.join(root, 'recovery-human-edit');
  const { target, initial } = await createFixture(fixtureRoot);
  const rulePath = path.join(target, 'devrules/rules/rule.md');
  const humanRule = '# later human edit\n';
  await fs.writeFile(rulePath, humanRule);
  const gitDir = await resolveGitDirectory(target);
  const journalPath = path.join(gitDir, 'devrules-sync', initial.transaction.id, 'journal.json');
  const originalJournal = JSON.parse(await fs.readFile(journalPath, 'utf8'));
  for (const status of ['completed', 'prepared', 'rolled-back']) {
    await fs.writeFile(journalPath, `${JSON.stringify({ ...originalJournal, status }, null, 2)}\n`);
    await assert.rejects(
      recoverTemplateSyncTransaction(target, initial.transaction.id, true),
      /changed outside the recorded transaction/,
      `${status} recovery must reject a target with later human edits`,
    );
    assert.equal(await fs.readFile(rulePath, 'utf8'), humanRule, `${status} recovery must preserve the later human edit`);
  }
}

async function testIndexFlagsAndCanonicalBytes(template, target) {
  const rulePath = path.join(template, 'rules/rule.md');
  const manifestPath = path.join(template, 'template.json');
  const originalRule = await fs.readFile(rulePath);
  const originalManifest = await fs.readFile(manifestPath);
  await git(template, 'update-index', '--assume-unchanged', 'rules/rule.md', 'template.json');
  await write(rulePath, '# spoofed rule\n');
  await write(manifestPath, '{"templateId":"spoofed","version":"9.9.9","revision":999}\n');
  assert.equal(await git(template, 'status', '--porcelain=v1'), '', 'assume-unchanged must reproduce a deceptively clean worktree');

  const files = await collectManagedTemplateFiles(template, DIRECTORIES, ROOT_FILES);
  const rule = files.find((file) => file.relPath === 'rules/rule.md');
  assert.equal(rule.content.toString('utf8'), '# rule 1\n', 'managed bytes must come from the committed Git blob');
  assert.match(rule.integrityIssue, /unsafe Git index flag/);
  const source = await readTemplateSource(template, files);
  assert.equal(source.version, '1.0.1', 'release identity must come from the committed tree');
  assert.equal(source.authoritative, false, 'unsafe index flags must invalidate source authority');
  const localSource = await readTemplateSource(template, files, { contentView: 'working-tree' });
  assert.equal(localSource.contentView, 'working-tree');
  assert.equal(localSource.version, '9.9.9', 'local content audit must inspect the current working-tree manifest');

  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target, { allowDirtyTemplate: true }));
  assert.equal(blocked.blocked, true);
  assert.match(blocked.transitionErrors.join('\n'), /unsafe Git index flag/);
  assert.deepEqual(await targetSnapshot(target), before, 'index-flag authority failure must write zero target bytes');

  const initTarget = path.join(path.dirname(target), 'blocked-init-target');
  await fs.mkdir(initTarget, { recursive: true });
  await git(initTarget, 'init', '-b', 'main');
  await configure(initTarget);
  await write(path.join(initTarget, 'README.md'), '# blocked init target\n');
  await git(initTarget, 'add', '-A');
  await git(initTarget, 'commit', '-m', 'initialize blocked target');
  registerGitHubFixtureRepository(initTarget);
  const initResult = JSON.parse(await run(process.execPath, [CLI, 'init', '--repo', initTarget, '--sync-template', '--apply', '--json'], {
    env: { ...process.env, DEVRULES_TEMPLATE_ROOT: template },
  }));
  assert.equal(initResult.results[0].blocked, true);
  assert.equal(await fs.stat(path.join(initTarget, 'devrules')).then(() => true).catch(() => false), false, 'blocked initial sync must create no devrules directory');
  assert.equal(await git(initTarget, 'status', '--porcelain=v1'), '', 'blocked initial sync must write zero repository files');

  await fs.writeFile(rulePath, originalRule);
  await fs.writeFile(manifestPath, originalManifest);
  await git(template, 'update-index', '--no-assume-unchanged', 'rules/rule.md', 'template.json');
}

async function testUntrackedPayload(template, target) {
  const untrackedPath = path.join(template, 'rules/untracked.md');
  await write(untrackedPath, '# untracked\n');
  const files = await collectManagedTemplateFiles(template, DIRECTORIES, ROOT_FILES);
  assert.equal(files.find((file) => file.relPath === 'rules/untracked.md')?.sourceKind, 'git-untracked');
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target, { allowDirtyTemplate: true }));
  assert.equal(blocked.blocked, true, 'allow-dirty must not authorize an uncommitted managed payload');
  assert.match(blocked.transitionErrors.join('\n'), /not committed in HEAD/);
  assert.deepEqual(await targetSnapshot(target), before, 'uncommitted payload failure must write zero target bytes');
  await fs.rm(untrackedPath);
}

async function testFetchBackedFreshness(root, remote, template, target) {
  const peer = path.join(root, 'peer');
  await run('git', ['clone', '--branch', 'main', remote, peer]);
  await configure(peer);
  await publishRevision(peer, 2);
  assert.equal(await git(template, 'rev-parse', 'HEAD'), await git(template, 'rev-parse', 'origin/main'), 'fixture starts with a stale local remote-tracking ref');
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'apply must fetch and reject a source branch behind its upstream');
  assert.match(blocked.transitionErrors.join('\n'), /not published to its upstream/);
  assert.notEqual(await git(template, 'rev-parse', 'HEAD'), await git(template, 'rev-parse', 'origin/main'), 'apply preflight must refresh the remote-tracking ref');
  assert.deepEqual(await targetSnapshot(target), before, 'stale source authority failure must write zero target bytes');
  const cliAttempt = await runExpectFailureJson(
    process.execPath,
    [CLI, 'repo', 'sync-template', '--repo', target, '--apply', '--allow-local-authority', '--json'],
    { env: { ...process.env, DEVRULES_TEMPLATE_ROOT: template } },
  );
  assert.equal(cliAttempt.blocked, true, 'production CLI flags must not bypass remote source authority');
  assert.deepEqual(await targetSnapshot(target), before, 'authority bypass attempts must write zero target bytes');
}

async function testVerifiedAuthorityReceipt(root, remote, template, target) {
  const managed = await collectManagedTemplateFiles(template, DIRECTORIES, ROOT_FILES);
  const verified = await readTemplateSource(template, managed, { verifyRemoteTag: true });
  assert.equal(verified.remoteAuthoritative, true, 'fixture must begin with remotely verified release authority');
  const unavailableRemote = `${remote}.temporarily-unavailable`;
  await fs.rename(remote, unavailableRemote);
  try {
    const reused = await syncTemplateRepository(syncOptions(template, target, {
      verifiedTemplateAuthority: verified,
    }));
    assert.equal(reused.blocked, false,
      'a transaction-scoped exact authority receipt avoids multiplying the same remote dependency per project');

    const before = await targetSnapshot(target);
    const mismatched = await syncTemplateRepository(syncOptions(template, target, {
      verifiedTemplateAuthority: { ...verified, commit: 'f'.repeat(40) },
    }));
    assert.equal(mismatched.blocked, true, 'a mismatched authority receipt must fail closed');
    assert.match(mismatched.transitionErrors.join('\n'), /verified template authority receipt is invalid: commit differs/);
    assert.deepEqual(await targetSnapshot(target), before, 'receipt rejection must write zero target bytes');
  } finally {
    await fs.rename(unavailableRemote, remote);
  }
}

async function testRecoveryJournalContainment(root, target) {
  const transactionId = 'c'.repeat(20);
  const gitDir = await resolveGitDirectory(target);
  const transactionDir = path.join(gitDir, 'devrules-sync', transactionId);
  const legitimatePath = path.join(target, 'devrules/always-readme.md');
  const outsidePath = path.join(root, 'recovery-outside.txt');
  const legitimateBefore = await fs.readFile(legitimatePath);
  await write(outsidePath, 'outside sentinel\n');
  const replacement = Buffer.from('malicious replacement\n');
  await write(path.join(transactionDir, 'backup/devrules/always-readme.md'), replacement);
  const journal = {
    schemaVersion: 2,
    transactionId,
    status: 'completed',
    repo: target,
    entries: [
      {
        relPath: 'devrules/always-readme.md',
        path: legitimatePath,
        existed: true,
        beforeHash: crypto.createHash('sha256').update(replacement).digest('hex'),
        afterExists: true,
        afterHash: crypto.createHash('sha256').update(legitimateBefore).digest('hex'),
        mode: 0o644,
        backupPath: path.join(transactionDir, 'backup/devrules/always-readme.md'),
      },
      {
        relPath: '../recovery-outside.txt',
        path: outsidePath,
        existed: false,
        beforeHash: '',
        afterExists: false,
        afterHash: '',
        mode: 0,
        backupPath: '',
      },
    ],
  };
  await write(path.join(transactionDir, 'journal.json'), `${JSON.stringify(journal, null, 2)}\n`);
  await assert.rejects(recoverTemplateSyncTransaction(target, transactionId, true), /unsafe recovery journal path/);
  assert.deepEqual(await fs.readFile(legitimatePath), legitimateBefore, 'journal validation must finish before restoring any entry');
  assert.equal(await fs.readFile(outsidePath, 'utf8'), 'outside sentinel\n', 'recovery must never write outside the selected repository');
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'template-authority-selftest-'));
  try {
    testRemoteIdentityBoundaries();
    await testGitHubReleaseTagReadback();
    await testLockOwnership(root);
    const { remote, template, target } = await createFixture(root);
    await testSyncStatePathValidation(template, target);
    await testIndexFlagsAndCanonicalBytes(template, target);
    await testUntrackedPayload(template, target);
    await testVerifiedAuthorityReceipt(root, remote, template, target);
    await testFetchBackedFreshness(root, remote, template, target);
    await testDetachedPublishedReleaseAuthority(root);
    await testRemoteAuthorityMigration(root);
    await testInsteadOfAuthorityRewrite(root);
    await testGitObjectOverlays(root);
    await testManagedDirectoryRootType(root);
    await testManagedRootFileType(root);
    await testTargetLeafSymlink(root);
    await testRecoveryPreservesLaterHumanEdits(root);
    await testRecoveryJournalContainment(root, target);
    process.stdout.write('template authority selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`template authority selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
