import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseGitHubRepository, readGitHubReleaseTag } from './devrules-lib/github-release-tag-readback.mjs';
import { remoteIdentity, templateReleaseAuditIssues, templateRuntimeAuditIssues } from './devrules-lib/template-authority.mjs';
import { collectManagedTemplateFiles, readTemplateSource, syncTemplateRepository } from './devrules-lib/template-sync.mjs';
import { DIRECTORIES, ROOT_FILES, run, git, write, configure, writeRevision,
  publishRevision, syncOptions, targetSnapshot, createFixture } from './template-authority-test-support.mjs';

export function testRemoteIdentityBoundaries() {
  assert.notEqual(
    remoteIdentity('ssh://host.example:2222/Org/repo.git'),
    remoteIdentity('ssh://host.example:3333/Org/repo.git'),
    'non-default ports identify different Git authorities',
  );
  assert.notEqual(
    remoteIdentity('ssh://host.example/Org/repo.git'),
    remoteIdentity('ssh://host.example/org/repo.git'),
    'repository path case must remain authority-significant',
  );
  assert.notEqual(
    remoteIdentity('https://host.example/Org/repo.git?tenant=good'),
    remoteIdentity('https://host.example/Org/repo.git?tenant=evil'),
    'URL query parameters must remain authority-significant',
  );
  assert.notEqual(
    remoteIdentity('https://host.example/Org/repo.git#authority-one'),
    remoteIdentity('https://host.example/Org/repo.git#authority-two'),
    'URL fragments must remain authority-significant',
  );
  assert.equal(
    remoteIdentity('https://HOST.EXAMPLE/Org/repo.git/?tenant=good'),
    remoteIdentity('https://host.example/Org/repo?tenant=good'),
    'repository suffix normalization must not discard the query identity',
  );
  assert.equal(
    remoteIdentity('git@HOST.EXAMPLE:Org/repo.git'),
    'host.example/Org/repo',
    'scp-like remotes normalize only the host and transport syntax',
  );
}

export async function testGitHubReleaseTagReadback() {
  assert.deepEqual(parseGitHubRepository('git@github.com:Example/Widget.git'), {
    owner: 'Example', repository: 'Widget',
  });
  assert.deepEqual(parseGitHubRepository('https://github.com/Example/Widget'), {
    owner: 'Example', repository: 'Widget',
  });
  assert.equal(parseGitHubRepository('https://github.example/Example/Widget.git'), null);
  assert.equal(parseGitHubRepository('https://github.com/Example/Widget/extra'), null);
  const tagObject = 'a'.repeat(40), tagCommit = 'b'.repeat(40);
  const requests = [];
  const result = await readGitHubReleaseTag('https://github.com/Example/Widget.git', 'v1.2.3', {
    credentialProvider: async () => 'credential-that-must-not-be-returned',
    requestJson: async (url) => {
      requests.push(url);
      return url.endsWith('/ref/tags/v1.2.3')
        ? { ref: 'refs/tags/v1.2.3', object: { type: 'tag', sha: tagObject } }
        : { sha: tagObject, tag: 'v1.2.3', object: { type: 'commit', sha: tagCommit } };
    },
  });
  assert.deepEqual(result, { ok: true, tagObject, tagCommit, transport: 'github-rest' });
  assert.equal(requests.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /credential-that-must-not-be-returned/);
  let credentialRequested = false;
  const unsupported = await readGitHubReleaseTag('https://gitlab.example/Example/Widget.git', 'v1.2.3', {
    credentialProvider: async () => { credentialRequested = true; return 'unused'; },
  });
  assert.equal(unsupported.ok, false);
  assert.equal(credentialRequested, false, 'unsupported authorities must not request GitHub credentials');
  const lightweight = await readGitHubReleaseTag('https://github.com/Example/Widget.git', 'v1.2.3', {
    credentialProvider: async () => 'credential',
    requestJson: async () => ({ ref: 'refs/tags/v1.2.3', object: { type: 'commit', sha: tagCommit } }),
  });
  assert.equal(lightweight.ok, false, 'a lightweight remote tag must not satisfy annotated release authority');
}

export async function testRemoteAuthorityMigration(root) {
  const fixtureRoot = path.join(root, 'remote-authority-migration');
  const { remote, template, target } = await createFixture(fixtureRoot);
  const fork = path.join(fixtureRoot, 'template-fork.git');
  await run('git', ['clone', '--bare', remote, fork]);
  await git(template, 'remote', 'set-url', 'origin', fork);
  await publishRevision(template, 2);
  const before = await targetSnapshot(target);
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'a descendant fork must not silently replace the recorded template authority');
  assert.match(blocked.transitionErrors.join('\n'), /authority repository changed/);
  assert.deepEqual(await targetSnapshot(target), before, 'remote authority migration must require an explicit state re-adoption and write zero bytes by default');
}

export async function testDetachedPublishedReleaseAuthority(root) {
  const fixtureRoot = path.join(root, 'detached-published-release');
  const { remote, template } = await createFixture(fixtureRoot);
  const pinned = path.join(fixtureRoot, 'pinned-release');
  await run('git', ['clone', remote, pinned]);
  await git(pinned, 'checkout', '--detach', 'v1.0.1');

  await publishRevision(template, 2);
  await git(pinned, 'fetch', '--prune', '--tags', 'origin');
  const files = await collectManagedTemplateFiles(pinned, DIRECTORIES, ROOT_FILES);
  const source = await readTemplateSource(pinned, files, { verifyRemoteTag: true });
  assert.equal(source.detached, true);
  assert.equal(source.published, false, 'an immutable release must not pretend to track the advancing default branch');
  assert.equal(source.tagPublished, true, 'the pinned annotated release tag must be verified at origin');
  assert.equal(source.fixedReleaseAuthority, true);
  assert.equal(source.authoritative, true, 'a clean detached release is valid local template authority');
  assert.equal(source.remoteAuthoritative, true, 'the exact published annotated tag authorizes immutable release use');
  assert.deepEqual(
    templateRuntimeAuditIssues(source, { remoteVerificationRequested: true }),
    [],
    'runtime status accepts an exact detached annotated release verified at origin',
  );
  assert.equal(
    templateReleaseAuditIssues(source, { remoteVerificationRequested: true }).some((issue) => issue.code === 'upstream'),
    true,
    'canonical release audit remains branch/upstream strict',
  );
  const fallback = await readTemplateSource(pinned, files, {
    verifyRemoteTag: true,
    remoteTagQuery: async () => ({ ok: false, stdout: '' }),
    githubTagReadback: async () => ({ ok: true, tagObject: source.tagObject,
      tagCommit: source.commit, transport: 'github-rest' }),
  });
  assert.equal(fallback.tagPublished, true, 'an exact REST readback may replace only a failed Git transport query');
  assert.equal(fallback.remoteTagTransport, 'github-rest');
  const mismatch = await readTemplateSource(pinned, files, {
    verifyRemoteTag: true,
    remoteTagQuery: async () => ({ ok: false, stdout: '' }),
    githubTagReadback: async () => ({ ok: true, tagObject: source.tagObject,
      tagCommit: '0'.repeat(40), transport: 'github-rest' }),
  });
  assert.equal(mismatch.tagRemoteVerified, true);
  assert.equal(mismatch.tagPublished, false, 'REST fallback must still match the exact peeled release commit');
}

export async function testInsteadOfAuthorityRewrite(root) {
  const fixtureRoot = path.join(root, 'instead-of-authority-rewrite');
  const redirectedRoot = path.join(fixtureRoot, 'redirected');
  const remote = path.join(redirectedRoot, 'repo.git');
  const template = path.join(fixtureRoot, 'template');
  const target = path.join(fixtureRoot, 'target');
  await fs.mkdir(template, { recursive: true });
  await run('git', ['init', '--bare', remote]);
  await git(template, 'init', '-b', 'main');
  await configure(template);
  await git(template, 'remote', 'add', 'origin', 'https://authority.invalid/repo.git');
  await git(template, 'config', `url.file://${redirectedRoot}/.insteadOf`, 'https://authority.invalid/');
  await writeRevision(template, 1);
  await git(template, 'add', '-A');
  await git(template, 'commit', '-m', 'rewritten authority revision');
  await git(template, 'tag', '-a', 'v1.0.1', '-m', 'v1.0.1');
  await git(template, 'push', '-u', 'origin', 'main', '--follow-tags');

  await fs.mkdir(target, { recursive: true });
  await git(target, 'init', '-b', 'main');
  await configure(target);
  await write(path.join(target, 'README.md'), '# target\n');
  await git(target, 'add', '-A');
  await git(target, 'commit', '-m', 'initialize target');
  const blocked = await syncTemplateRepository(syncOptions(template, target));
  assert.equal(blocked.blocked, true, 'insteadOf must not redirect a declared authority to another repository');
  assert.match(blocked.transitionErrors.join('\n'), /rewritten to a different repository/);
  assert.equal(await git(target, 'status', '--porcelain=v1'), '', 'authority rewrite rejection must write zero target bytes');
}

