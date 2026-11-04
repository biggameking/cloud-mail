#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { prepareTemplateReleaseUpdate, removePreparedTemplateRelease } from './devrules-lib/template-auto-update-release.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-release-reference-'));
const source = path.join(root, 'source');
const remote = pathToFileURL(path.join(root, 'remote.git')).href;
const runtime = path.join(root, 'releases', 'v3.3.0');
const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
}).trim();
const options = { templateRoot: runtime, sourceRoot: source, temporaryDirectory: root, apply: false };
let prepared;
async function publish(version, revision) {
  await fs.writeFile(path.join(source, 'template.json'), JSON.stringify({
    schemaVersion: 1, templateId: 'selftest/reference-cache', version, revision,
    sourceRepository: remote, gitHosting: { defaultBranch: 'main' },
  }));
  await fs.writeFile(path.join(source, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-09-10\n`);
  await fs.writeFile(path.join(source, 'always-readme.md'), `# ${version}\n`);
  await fs.writeFile(path.join(source, 'scripts', 'devrules.mjs'), `const VERSION = '${version}';\n`);
  git(source, 'add', '.');
  git(source, 'commit', '-m', `release ${version}`);
  git(source, 'tag', '-a', `v${version}`, '-m', version);
  git(source, 'push', 'origin', 'main', `v${version}`);
}
try {
  git(root, 'init', '--bare', '--initial-branch=main', path.join(root, 'remote.git'));
  git(root, 'init', '--initial-branch=main', source);
  git(source, 'config', 'user.name', 'Reference fixture');
  git(source, 'config', 'user.email', 'reference@example.invalid');
  git(source, 'remote', 'add', 'origin', remote);
  await fs.mkdir(path.join(source, 'scripts'));
  await fs.mkdir(path.dirname(runtime), { recursive: true });
  await publish('3.3.0', 35);
  git(root, 'clone', remote, runtime);
  await publish('3.4.0', 36);
  git(source, 'tag', '-a', 'v3.99.0', '-m', 'unpublished local tag');
  prepared = await prepareTemplateReleaseUpdate(options);
  assert.equal(prepared.referenceRoot, source, 'the verified local object cache is selected');
  assert.equal(prepared.candidate.source.version, '3.4.0', 'unpublished local tags never become release authority');
  const alternates = await fs.readFile(path.join(prepared.stagingRoot, '.git/objects/info/alternates'), 'utf8').catch(() => '');
  assert.equal(alternates.trim(), '', 'the prepared release must own its objects');
  await fs.rename(source, `${source}-offline`);
  try {
    git(prepared.stagingRoot, 'fsck', '--connectivity-only');
    assert.match(git(prepared.stagingRoot, 'show', 'HEAD:template.json'), /3\.4\.0/);
  } finally {
    await fs.rename(`${source}-offline`, source);
  }
  await removePreparedTemplateRelease(prepared);
  git(source, 'remote', 'set-url', 'origin', pathToFileURL(path.join(root, 'other.git')).href);
  prepared = await prepareTemplateReleaseUpdate(options);
  assert.equal(prepared.referenceRoot, '', 'an unrelated origin is not admitted as a cache');
  assert.equal(prepared.candidate.source.version, '3.4.0');
  console.log('template release reference selftest: PASS');
} finally {
  await removePreparedTemplateRelease(prepared);
  await fs.rm(root, { recursive: true, force: true });
}
