// Template propagation scenarios use only owned temporary Git repositories.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { templateFixtureCopyAllowed } from './devrules-lib/selftest-template-copy.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';
import { templateRoot, scripts, run, runCommand, assert } from './design-test-support.mjs';

const DESIGN_ROOT_FILES = [
  'DESIGN.template.md',
  'DESIGN.example.md',
  'design-readme.md',
  'design.config.json',
  'design-guard.allow.json',
];

const TEMPLATE_RELEASE_FILES = ['template.json', 'CHANGELOG.md'];
const PRODUCT_ARCHITECTURE_FILES = [
  'workflows/product-architecture-review.md',
  'templates/product-architecture-brief.md',
];

function publishNextTemplateRevision(authoritativeTemplate, fixtureManifest) {
  const versionMatch = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.exec(fixtureManifest.version);
  assert(versionMatch, `propagation fixture version must be semver: ${fixtureManifest.version}`);
  const nextVersion = `${versionMatch[1]}.${versionMatch[2]}.${Number(versionMatch[3]) + 1}`;
  const nextRevision = Number(fixtureManifest.revision) + 1;
  const propagationMarker = `<!-- design-selftest propagated ${nextVersion} -->`;

  fixtureManifest.version = nextVersion;
  fixtureManifest.revision = nextRevision;
  const manifestPath = path.join(authoritativeTemplate, 'template.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(fixtureManifest, null, 2)}\n`, 'utf8');

  const cliPath = path.join(authoritativeTemplate, 'scripts', 'devrules.mjs');
  const cli = fs.readFileSync(cliPath, 'utf8');
  const updatedCli = cli.replace(/\bconst\s+VERSION\s*=\s*['"][^'"]+['"];/, `const VERSION = '${nextVersion}';`);
  assert(updatedCli !== cli, 'propagation fixture must update the CLI version');
  fs.writeFileSync(cliPath, updatedCli, 'utf8');

  const legacyCliPath = path.join(authoritativeTemplate, 'scripts', 'devrules-legacy.mjs');
  if (fs.existsSync(legacyCliPath)) {
    const legacyCli = fs.readFileSync(legacyCliPath, 'utf8');
    const updatedLegacyCli = legacyCli.replace(/\bconst\s+VERSION\s*=\s*['"][^'"]+['"];/, `const VERSION = '${nextVersion}';`);
    assert(updatedLegacyCli !== legacyCli, 'propagation fixture must update the legacy CLI version');
    fs.writeFileSync(legacyCliPath, updatedLegacyCli, 'utf8');
  }

  const changelogPath = path.join(authoritativeTemplate, 'CHANGELOG.md');
  const changelog = fs.readFileSync(changelogPath, 'utf8');
  const updatedChangelog = changelog.replace(
    /^## \[/m,
    `## [${nextVersion}] - 2026-07-15\n\n- Exercise authoritative template propagation.\n\n## [`,
  );
  assert(updatedChangelog !== changelog, 'propagation fixture must update the changelog release');
  fs.writeFileSync(changelogPath, updatedChangelog, 'utf8');

  fs.appendFileSync(path.join(authoritativeTemplate, 'design-readme.md'), `\n${propagationMarker}\n`, 'utf8');
  runCommand('git add next template revision', 'git', ['add', '-A'], { expectStatus: 0, cwd: authoritativeTemplate });
  runCommand('git commit next template revision', 'git', ['commit', '-m', `authoritative template ${nextVersion}`], { expectStatus: 0, cwd: authoritativeTemplate });
  runCommand('git tag next template revision', 'git', ['tag', '-a', `v${nextVersion}`, '-m', `devrules v${nextVersion}`], { expectStatus: 0, cwd: authoritativeTemplate });
  runCommand('git push next template revision', 'git', ['push', 'origin', 'main', '--follow-tags'], { expectStatus: 0, cwd: authoritativeTemplate });
  return propagationMarker;
}

export function runTemplatePropagationSelftest() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-selftest-'));
  try {
    const authoritativeTemplate = path.join(tempRoot, 'template');
    const templateRemote = path.join(tempRoot, 'template.git');
    fs.cpSync(templateRoot, authoritativeTemplate, {
      recursive: true,
      filter: (source) => templateFixtureCopyAllowed(templateRoot, source),
    });
    const fixtureManifestPath = path.join(authoritativeTemplate, 'template.json');
    const fixtureManifest = JSON.parse(fs.readFileSync(fixtureManifestPath, 'utf8'));
    fixtureManifest.sourceRepository = templateRemote;
    fs.writeFileSync(fixtureManifestPath, `${JSON.stringify(fixtureManifest, null, 2)}\n`, 'utf8');
    const fixtureChangelogPath = path.join(authoritativeTemplate, 'CHANGELOG.md');
    const fixtureChangelog = fs.readFileSync(fixtureChangelogPath, 'utf8');
    fs.writeFileSync(
      fixtureChangelogPath,
      fixtureChangelog.replace(/\n## \[Unreleased\]\n[\s\S]*?(?=\n## \[)/, '\n'),
      'utf8',
    );
    runCommand('git init template remote', 'git', ['init', '--bare', templateRemote], { expectStatus: 0, cwd: tempRoot });
    runCommand('git init authoritative template', 'git', ['init', '-b', 'main'], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git configure template user', 'git', ['config', 'user.name', 'devrules design selftest'], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git configure template email', 'git', ['config', 'user.email', 'devrules-design-selftest@example.invalid'], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git add authoritative template', 'git', ['add', '-A'], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git commit authoritative template', 'git', ['commit', '-m', 'authoritative template fixture'], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git tag authoritative template', 'git', ['tag', '-a', `v${fixtureManifest.version}`, '-m', `devrules v${fixtureManifest.version}`], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git add template remote', 'git', ['remote', 'add', 'origin', templateRemote], { expectStatus: 0, cwd: authoritativeTemplate });
    runCommand('git push authoritative template', 'git', ['push', '-u', 'origin', 'main', '--follow-tags'], { expectStatus: 0, cwd: authoritativeTemplate });
    const authoritativeEnv = { ...process.env, DEVRULES_TEMPLATE_ROOT: authoritativeTemplate };

    const workspace = path.join(tempRoot, 'workspace');
    const repo = path.join(workspace, 'sample-app');
    fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'src', 'index.ts'), 'export const ok = true;\n', 'utf8');

    runCommand('git init propagation fixture', 'git', ['init', '-b', 'main'], { expectStatus: 0, cwd: repo });
    registerGitHubFixtureRepository(repo);
    const initResult = run('devrules init propagation fixture', [scripts.devrules, 'init', '--repo', repo, '--apply', '--sync-template', '--json'], {
      expectStatus: 0,
      cwd: templateRoot,
      env: authoritativeEnv,
    });
    assert(fs.existsSync(path.join(repo, 'devrules', 'manifest.json')), `devrules init exited successfully without creating devrules/manifest.json; stdout=${JSON.stringify(initResult.stdout)}; stderr=${JSON.stringify(initResult.stderr)}`);
    const initializedManifest = JSON.parse(fs.readFileSync(path.join(repo, 'devrules', 'manifest.json'), 'utf8'));
    assert(initializedManifest.adoptionProfile === 'minimal', 'default initialization must record the minimal adoption profile');
    assert(initializedManifest.selectedProfileLevel === 1, 'manifest must keep selected profile separate from observed adoption');
    assert(initializedManifest.observedAdoptionLevel >= 2, 'installed instance must record its separately observed adoption level');
    assert(!fs.existsSync(path.join(repo, '.cursor', 'rules', 'devrules.mdc')), 'default initialization must not create an unselected Cursor entry');
    assertDesignRootFiles(repo, 'init');
    assertTemplateReleaseFiles(repo, 'init');
    assertStyleLibrary(repo, 'init');
    assertExperienceLibrary(repo, 'init');
    assertProductArchitectureFiles(repo, 'init');

    const propagationMarker = publishNextTemplateRevision(authoritativeTemplate, fixtureManifest);
    run('devrules batch sync-template propagation fixture', [scripts.devrules, 'batch', 'sync-template', '--root', workspace, '--apply', '--json'], {
      expectStatus: 0,
      cwd: templateRoot,
      env: authoritativeEnv,
    });
    assertDesignRootFiles(repo, 'batch sync-template');
    assertTemplateReleaseFiles(repo, 'batch sync-template');
    assertStyleLibrary(repo, 'batch sync-template');
    assertExperienceLibrary(repo, 'batch sync-template');
    assertProductArchitectureFiles(repo, 'batch sync-template');
    assert(
      fs.readFileSync(path.join(repo, 'devrules', 'design-readme.md'), 'utf8').includes(propagationMarker),
      'batch sync-template did not propagate the next authoritative release',
    );

    return `init copied the full template and sync-template propagated the next authoritative release`;
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function assertDesignRootFiles(repo, phase) {
  for (const file of DESIGN_ROOT_FILES) {
    assert(fs.existsSync(path.join(repo, 'devrules', file)), `${phase} missing devrules/${file}`);
  }
}

function assertTemplateReleaseFiles(repo, phase) {
  for (const file of TEMPLATE_RELEASE_FILES) {
    assert(fs.existsSync(path.join(repo, 'devrules', file)), `${phase} missing devrules/${file}`);
  }
}

function assertStyleLibrary(repo, phase) {
  assert(fs.existsSync(path.join(repo, 'devrules', 'design-hub/styles', 'catalog.json')), `${phase} missing design style catalog`);
  assert(fs.existsSync(path.join(repo, 'devrules', 'design-hub/styles', 'signal-newsroom', 'style.json')), `${phase} missing signal-newsroom style pack`);
}

function assertExperienceLibrary(repo, phase) {
  assert(fs.existsSync(path.join(repo, 'devrules', 'design-hub/experience-packs', 'README.md')), `${phase} missing experience pack guidance`);
  assert(fs.existsSync(path.join(repo, 'devrules', 'design-hub/experience-packs', 'catalog.json')), `${phase} missing experience pack catalog`);
  assert(fs.existsSync(path.join(repo, 'devrules', 'design-hub/experience-packs', 'agent-workspace', 'experience.json')), `${phase} missing bundled experience pack`);
}

function assertProductArchitectureFiles(repo, phase) {
  for (const file of PRODUCT_ARCHITECTURE_FILES) {
    assert(fs.existsSync(path.join(repo, 'devrules', file)), `${phase} missing devrules/${file}`);
  }
}
