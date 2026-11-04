import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { inspectFreshness, inspectGitPublishReadiness } from './devrules-lib/git-publish-readiness.mjs';
import { runGit } from './devrules-lib/git-repository.mjs';
import { TEMPLATE_SYNC_DIRS, TEMPLATE_SYNC_ROOT_FILES } from './devrules-lib/repo-init-audit.mjs';
import { syncTemplateRepository } from './devrules-lib/template-sync.mjs';

async function writeTemplateRevision(repo, revision) {
  const version = `1.0.${revision}`;
  const sourceRepository = (await runGit(repo, ['config', '--get', 'remote.origin.url'])).stdout;
  await fs.writeFile(
    path.join(repo, 'template.json'),
    `${JSON.stringify({
      schemaVersion: 1,
      templateId: 'selftest/publish-readiness',
      version,
      revision,
      sourceRepository,
    }, null, 2)}\n`,
  );
  await fs.writeFile(path.join(repo, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-07-15\n`);
  await fs.mkdir(path.join(repo, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(repo, 'scripts/devrules.mjs'), `const VERSION = '${version}';\n`);
  await fs.writeFile(path.join(repo, 'always-readme.md'), `# template ${revision}\n`);
  await fs.mkdir(path.join(repo, 'rules'), { recursive: true });
  await fs.writeFile(path.join(repo, 'rules/rule.md'), `# rule ${revision}\n`);
}

export async function runFreshnessTests(commitAll) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-publish-readiness-freshness-'));
  try {
    const template = path.join(root, 'template');
    const templateRemote = path.join(root, 'template.git');
    const product = path.join(root, 'product');
    const productRemote = path.join(root, 'product.git');

    // Template authority at revision 1.
    await runGit(root, ['init', '--bare', templateRemote]);
    await fs.mkdir(template, { recursive: true });
    await runGit(template, ['init', '-b', 'main']);
    await runGit(template, ['config', 'user.name', 'devrules selftest']);
    await runGit(template, ['config', 'user.email', 'devrules@example.invalid']);
    await runGit(template, ['remote', 'add', 'origin', templateRemote]);
    await writeTemplateRevision(template, 1);
    await commitAll(template, 'template revision 1');
    await runGit(template, ['tag', '-a', 'v1.0.1', '-m', 'v1.0.1']);
    await runGit(template, ['push', '-u', 'origin', 'main', '--follow-tags']);

    // Adopted product synced to revision 1.
    await runGit(root, ['init', '--bare', productRemote]);
    await fs.mkdir(path.join(product, 'devrules'), { recursive: true });
    await runGit(product, ['init', '-b', 'main']);
    await runGit(product, ['config', 'user.name', 'devrules selftest']);
    await runGit(product, ['config', 'user.email', 'devrules@example.invalid']);
    await runGit(product, ['remote', 'add', 'origin', productRemote]);
    await fs.writeFile(path.join(product, '.gitignore'), '*.log\n', 'utf8');
    await fs.writeFile(path.join(product, 'devrules/always-readme.md'), '# template 1\n');
    await fs.writeFile(path.join(product, 'devrules/manifest.json'), '{"schemaVersion":1,"projectId":"freshness-product"}\n');
    await commitAll(product, 'initialize adopted product');
    const installed = await syncTemplateRepository({
      repoPath: product,
      templateRoot: template,
      directoryNames: TEMPLATE_SYNC_DIRS,
      rootFiles: TEMPLATE_SYNC_ROOT_FILES,
      apply: true,
      verifyRemoteTag: true,
    });
    assert.equal(installed.applied, true);
    await commitAll(product, 'sync template revision 1');
    await runGit(product, ['push', '-u', 'origin', 'main']);

    // Template advances to revision 2.
    await writeTemplateRevision(template, 2);
    await commitAll(template, 'template revision 2');
    await runGit(template, ['tag', '-a', 'v1.0.2', '-m', 'v1.0.2']);
    await runGit(template, ['push', 'origin', 'main', '--follow-tags']);

    // (a) Project baseline now lags the released authority.
    const behind = await inspectGitPublishReadiness(product, { fetch: true, templateRoot: template });
    assert.equal(behind.freshness.status, 'behind');
    assert.equal(behind.status, 'review');
    assert.deepEqual(behind.blockingReasons, []);
    assert.match(behind.reviewReasons.join('\n'), /behind the released authority/);
    assert.match(behind.actions.join('\n'), /checkpoint-template-sync/);

    // (b) Converge to revision 2: freshness clears.
    await syncTemplateRepository({
      repoPath: product,
      templateRoot: template,
      directoryNames: TEMPLATE_SYNC_DIRS,
      rootFiles: TEMPLATE_SYNC_ROOT_FILES,
      apply: true,
      verifyRemoteTag: true,
    });
    await commitAll(product, 'sync template revision 2');
    await runGit(product, ['push', 'origin', 'main']);
    const current = await inspectGitPublishReadiness(product, { fetch: true, templateRoot: template });
    assert.equal(current.freshness.status, 'current');
    assert.equal(current.status, 'ready');
    assert.doesNotMatch(current.reviewReasons.join('\n') || '', /behind the released authority/);

    // (c) Non-adopted repository: freshness skips silently.
    const foreign = path.join(root, 'foreign');
    const foreignRemote = path.join(root, 'foreign.git');
    await runGit(root, ['init', '--bare', foreignRemote]);
    await fs.mkdir(foreign, { recursive: true });
    await runGit(foreign, ['init', '-b', 'main']);
    await runGit(foreign, ['config', 'user.name', 'devrules selftest']);
    await runGit(foreign, ['config', 'user.email', 'devrules@example.invalid']);
    await runGit(foreign, ['remote', 'add', 'origin', foreignRemote]);
    await fs.writeFile(path.join(foreign, '.gitignore'), '*.log\n', 'utf8');
    await fs.writeFile(path.join(foreign, 'README.md'), '# Foreign\n');
    await commitAll(foreign, 'initial');
    await runGit(foreign, ['push', '-u', 'origin', 'main']);
    const foreignReady = await inspectGitPublishReadiness(foreign, { fetch: true, templateRoot: template });
    assert.equal(foreignReady.freshness.status, 'not-adopted');
    assert.equal(foreignReady.status, 'ready');

    // (d) The template authority repo never freshness-checks itself.
    const selfSkip = await inspectFreshness(template, { templateRoot: template });
    assert.equal(selfSkip.status, 'skipped');
    assert.equal(selfSkip.reason, 'template-authority-repo');

    console.log('devrules freshness self-test passed');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

