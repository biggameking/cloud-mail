#!/usr/bin/env node
import assert from 'node:assert/strict';
import { testSkillsInventory } from './skills-inventory-tests.mjs';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

async function runJson(args, env = process.env) {
  const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    env,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

function assertKeys(value, expected, label) {
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort(), `${label} keys changed`);
}

async function testSkills(tempRoot) {
  const fixtureHome = path.join(tempRoot, 'home');
  await write(
    path.join(fixtureHome, '.codex', 'skills', 'swift-build-doctor', 'SKILL.md'),
    [
      '---',
      'name: swift-build-doctor',
      'description: Diagnose Swift iOS build errors in Xcode projects.',
      '---',
      '# Swift Build Doctor',
      '',
    ].join('\n'),
  );
  await write(
    path.join(fixtureHome, '.claude', 'skills', 'web-release-helper', 'SKILL.md'),
    [
      '---',
      'name: web-release-helper',
      'description: Prepare frontend web releases and deployment notes.',
      '---',
      '# Web Release Helper',
      '',
    ].join('\n'),
  );
  await write(
    path.join(fixtureHome, '.agents', 'skills', 'short-story-series-concepts', 'SKILL.md'),
    [
      '---',
      'name: short-story-series-concepts',
      'description: Check short-story series concepts and semantic continuity.',
      '---',
      '# Short Story Series Concepts',
      '',
    ].join('\n'),
  );
  // Keep discovery scoped to this fixture. Windows has a device-default
  // Codex data root (D:\\UserData\\.codex\\skills), and the source checkout
  // itself may become a project root in future. Neither is part of this
  // fixture's three-skill inventory contract.
  const isolatedCodexDataRoot = path.join(tempRoot, 'default-codex-data-skills');
  const isolatedProjectRoot = path.join(tempRoot, 'default-project');
  const env = {
    ...process.env,
    HOME: fixtureHome,
    USERPROFILE: fixtureHome,
    DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
    DEVRULES_CODEX_DATA_SKILLS: isolatedCodexDataRoot,
    DEVRULES_PROJECT_ROOT: isolatedProjectRoot,
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
    DEVRULES_SKILLS_BUNDLE_REPO: '',
  };
  const list = await runJson(['skills', 'list', '--json'], env);

  assertKeys(list, [
    'schemaVersion', 'lastUpdated', 'totalSkills', 'hostCapabilityCount',
    'roots', 'hostRoots', 'skills', 'hostCapabilities',
  ], 'skills list');
  assert.equal(list.schemaVersion, 1);
  assert.match(list.lastUpdated, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(list.totalSkills, 3, `unexpected skills: ${list.skills.map((skill) => skill.name).join(', ')}`);
  assert.equal(list.totalSkills, list.skills.length);
  assert.equal(list.hostCapabilityCount, 0);
  assert.equal(list.hostCapabilityCount, list.hostCapabilities.length);
  assert.deepEqual(list.skills.map((skill) => skill.name), [
    'short-story-series-concepts', 'swift-build-doctor', 'web-release-helper',
  ]);
  assert.ok(list.roots.some((root) => root.surface === 'codex' && root.exists === true));
  assert.ok(list.roots.some((root) => root.surface === 'claude' && root.exists === true));
  const globalRoot = list.roots.find((root) => root.surface === 'claude');
  const nonGlobalRoot = list.roots.find((root) => root.surface === 'agents');
  assert.equal(globalRoot.scope, 'global');
  assert.equal(globalRoot.authority, true);
  assert.equal(nonGlobalRoot.scope, 'non-global');
  assert.equal(nonGlobalRoot.authority, false);

  const projectRoot = path.join(tempRoot, 'project-skills');
  await write(
    path.join(projectRoot, '.agents', 'skills', 'project-only-skill', 'SKILL.md'),
    [
      '---',
      'name: project-only-skill',
      'description: A project-local skill discovered outside global authority.',
      '---',
      '# Project Only Skill',
      '',
    ].join('\n'),
  );
  const projectList = await runJson(['skills', 'list', '--json'], {
    ...env,
    DEVRULES_PROJECT_ROOT: projectRoot,
  });
  assert.equal(projectList.totalSkills, 4);
  const projectSkill = projectList.skills.find((skill) => skill.name === 'project-only-skill');
  assert.equal(projectSkill.scope, 'non-global');
  assert.equal(projectSkill.sources.length, 1);
  assert.equal(projectSkill.sources[0].surface, 'agents-project');
  assert.equal(projectSkill.sources[0].project, true);

  const seriesConcepts = list.skills.find((skill) => skill.name === 'short-story-series-concepts');
  assert.equal(seriesConcepts.scope, 'non-global');
  assert.deepEqual(seriesConcepts.scopes, ['non-global']);
  assert.equal(seriesConcepts.sources.length, 1);
  assert.equal(seriesConcepts.sources[0].surface, 'agents');
  assert.equal(seriesConcepts.sources[0].scope, 'non-global');
  assert.equal(seriesConcepts.sources[0].authority, false);

  const swiftSkill = list.skills.find((skill) => skill.name === 'swift-build-doctor');
  assert.ok(swiftSkill.categories.includes('ios'));
  assert.ok(list.skills.some((skill) => skill.categories.includes('web')));
  assertKeys(
    swiftSkill,
    ['skillId', 'name', 'surface', 'surfaces', 'scope', 'scopes', 'path', 'paths', 'sources', 'description', 'route', 'routeSource', 'categories', 'keywords', 'aliases', 'health', 'closureDigest', 'skillMdDigest', 'authority'],
    'skill entry',
  );
  assert.equal(swiftSkill.route, null);
  assert.equal(swiftSkill.routeSource, 'none');
  assertKeys(swiftSkill.health, ['hasSkillMd', 'hasDescription', 'duplicatePaths', 'issues'], 'skill health');

  const codexDataHome = path.join(tempRoot, 'codex-data-skills');
  await write(
    path.join(codexDataHome, 'data-skill', 'SKILL.md'),
    [
      '---',
      'name: data-skill',
      'description: Analyze spreadsheets and SQL data.',
      '---',
      '# Data Skill',
      '',
    ].join('\n'),
  );
  const overridden = await runJson(['skills', 'list', '--json'], {
    ...env,
    DEVRULES_CODEX_DATA_SKILLS: codexDataHome,
  });
  assert.ok(overridden.roots.some((root) => root.surface === 'codex-data' && root.exists === true));
  assert.ok(overridden.skills.some((skill) => skill.name === 'data-skill'));

  const malformed = await runJson(['skills', 'list', '--json'], {
    ...env,
    DEVRULES_CODEX_DATA_SKILLS: 'D:\\UserData\\.codex\\skills',
  });
  assert.ok(
    malformed.roots.every((root) => !/\/[A-Za-z]:\//.test(root.path)),
    'skills roots must never contain an embedded drive-letter segment',
  );

  const recommendation = await runJson(
    ['skills', 'recommend', '--query', 'Swift iOS build error', '--json'],
    env,
  );
  assertKeys(recommendation, [
    'query', 'count', 'recommendations', 'hostCapabilityCount', 'hostCapabilities',
  ], 'skills recommendation');
  assert.equal(recommendation.query, 'Swift iOS build error');
  assert.equal(recommendation.count, recommendation.recommendations.length);
  assert.ok(recommendation.count > 0);
  assert.equal(recommendation.recommendations[0].name, 'swift-build-doctor');
  assert.ok(recommendation.recommendations[0].score > 0);
  assert.ok(recommendation.recommendations[0].categories.includes('ios'));
  assert.ok(recommendation.recommendations[0].reasons.includes('category:ios'));
  assertKeys(
    recommendation.recommendations[0],
    ['skillId', 'name', 'surface', 'scope', 'path', 'score', 'categories', 'reasons', 'description'],
    'skill recommendation entry',
  );
  assert.equal(recommendation.hostCapabilityCount, recommendation.hostCapabilities.length);

  for (let index = 1; index < recommendation.recommendations.length; index += 1) {
    const previous = recommendation.recommendations[index - 1];
    const current = recommendation.recommendations[index];
    assert.ok(
      previous.score > current.score
        || (previous.score === current.score && previous.name.localeCompare(current.name) <= 0),
      'recommendations must be sorted by descending score and then ascending name',
    );
  }

}

async function testTerminalAudit(tempRoot) {
  const repo = path.join(tempRoot, 'terminal-fixture');
  await fs.mkdir(repo, { recursive: true });
  await execFileAsync('git', ['init', '--quiet', repo], {
    encoding: 'utf8',
    windowsHide: true,
  });

  const childMethod = ['sp', 'awn'].join('');
  const riskySource = [
    `import { ${childMethod} } from 'node:child_process';`,
    `${childMethod}('npm', ['run', 'build']);`,
    '',
  ].join('\n');
  await write(path.join(repo, 'scripts', 'visible-process.mjs'), riskySource);
  await write(path.join(repo, 'src', 'benign.mjs'), 'export const answer = 42;\n');
  await write(
    path.join(repo, 'devrules', 'config.json'),
    `${JSON.stringify({ codeHealth: { excludePaths: ['.derivedData*/**'] } })}\n`,
  );
  await write(
    path.join(repo, '.derivedData-audit', 'vendor', 'ignored-process.mjs'),
    riskySource,
  );

  const report = await runJson(['terminal-audit', '--repo', repo, '--json']);
  assertKeys(report, ['count', 'totals', 'results'], 'terminal audit report');
  assert.equal(report.count, 1);
  assertKeys(report.totals, ['high', 'medium', 'low', 'total'], 'terminal audit totals');
  assert.deepEqual(report.totals, { high: 1, medium: 0, low: 0, total: 1 });

  const result = report.results[0];
  assertKeys(result, ['repo', 'name', 'findings', 'summary'], 'terminal audit repository');
  assert.equal(result.name, path.basename(repo));
  assert.deepEqual(result.summary, report.totals);
  assert.equal(result.findings.length, 1);

  const finding = result.findings[0];
  assertKeys(finding, ['severity', 'file', 'line', 'category', 'message', 'evidence'], 'terminal audit finding');
  assert.equal(finding.severity, 'high');
  assert.equal(finding.file, 'scripts/visible-process.mjs');
  assert.equal(finding.line, 2);
  assert.equal(finding.category, 'node-child-process-without-window-hide');
  assert.match(finding.message, /windowsHide: true/);
  assert.ok(finding.evidence.includes("'npm'"));
  assert.ok(!result.findings.some((item) => item.file === 'src/benign.mjs'));
  assert.ok(!result.findings.some((item) => item.file.startsWith('.derivedData-audit/')));

  await fs.rm(path.join(repo, 'scripts', 'visible-process.mjs'));
  const cleanReport = await runJson(['terminal-audit', '--repo', repo, '--json']);
  assert.equal(cleanReport.count, 1);
  assert.deepEqual(cleanReport.totals, { high: 0, medium: 0, low: 0, total: 0 });
  assert.deepEqual(cleanReport.results[0].summary, cleanReport.totals);
  assert.deepEqual(cleanReport.results[0].findings, []);
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-terminal-selftest-'));
  try {
    await testSkills(tempRoot);
    await testSkillsInventory(tempRoot, { runJson, write, TEMPLATE_ROOT });
    await execFileAsync(process.execPath, [path.join(SCRIPT_DIR, 'skills-profile-selftest.mjs')], {
      encoding: 'utf8',
      windowsHide: true,
    });
    await execFileAsync(process.execPath, [path.join(SCRIPT_DIR, 'skills-ranking-selftest.mjs')], {
      encoding: 'utf8',
      windowsHide: true,
    });
    await execFileAsync(process.execPath, [path.join(SCRIPT_DIR, 'skills-host-capabilities-selftest.mjs')], {
      encoding: 'utf8',
      windowsHide: true,
    });
    await testTerminalAudit(tempRoot);
    process.stdout.write('skills and terminal selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`skills and terminal selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
