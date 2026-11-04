#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { PRIVATE_PROJECT_IGNORE_RULES } from './devrules-lib/project-publication-governance.mjs';
import {
  auditGovernanceMetadata,
  classifyGovernanceOwnership,
  migrateGovernanceTree,
} from './devrules-lib/governance-metadata.mjs';
import { registerGitHubFixtureRepository } from './devrules-lib/selftest-github-repository.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-governance-v3-'));
const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const execFileAsync = promisify(execFile);

async function auditCurrentGovernanceTree(treeRoot) {
  let installedProject = false;
  try {
    await fs.access(path.join(treeRoot, '.template-sync.json'));
    installedProject = true;
  } catch {
    // Mutable source and immutable release roots do not carry project sync state.
  }
  return {
    installedProject,
    audit: await auditGovernanceMetadata(treeRoot, { templateMode: !installedProject }),
  };
}

try {
  const productRule = path.join(root, 'rules', 'ios-account-data-model.md');
  const releaseWorkflow = path.join(root, 'workflows', 'release.md');
  const optionalTemplate = path.join(root, 'templates', 'ui', 'component-brief.md');
  const globalSkill = path.join(root, 'templates', 'global-skills', 'fixture-skill', 'SKILL.md');
  const globalSkillReference = path.join(root, 'templates', 'global-skills', 'fixture-skill', 'references', 'contract.md');
  await fs.mkdir(path.dirname(productRule), { recursive: true });
  await fs.mkdir(path.dirname(releaseWorkflow), { recursive: true });
  await fs.mkdir(path.dirname(optionalTemplate), { recursive: true });
  await fs.mkdir(path.dirname(globalSkillReference), { recursive: true });
  await fs.writeFile(productRule, '---\nmodel_support: { default: codex }\ndescription: legacy product rule\nscope: universal\n---\n\n# Product\n');
  await fs.writeFile(releaseWorkflow, '---\ndescription: legacy release workflow\nscope: seed\n---\n\n# Release\n');
  await fs.writeFile(optionalTemplate, '# Optional component brief\n');
  await fs.writeFile(globalSkill, '---\nname: fixture-skill\ndescription: Fixture managed Skill.\n---\n\n# Fixture Skill\n');
  await fs.writeFile(globalSkillReference, '# Fixture reference\n');

  const before = await fs.readFile(productRule, 'utf8');
  const dryRun = await migrateGovernanceTree(root);
  // Managed global Skills are independently validated modules and are only
  // included when a bounded migration explicitly targets that Skill.
  assert.equal(dryRun.actions.length, 3);
  assert.equal(dryRun.actions.some((action) => action.path.startsWith('templates/global-skills/')), false);
  assert.equal(dryRun.actions.find((action) => action.path === 'rules/ios-account-data-model.md')?.ownership, 'shared');
  assert.equal(dryRun.actions.find((action) => action.path === 'workflows/release.md')?.ownership, 'seed');
  assert.equal(dryRun.actions.find((action) => action.path === 'templates/ui/component-brief.md')?.ownership, 'seed');
  const skillOnly = await migrateGovernanceTree(root, { includePrefixes: ['templates/global-skills/fixture-skill'] });
  assert.equal(skillOnly.actions.length, 2, 'bounded migration must not rewrite unrelated governance files');
  assert.equal(await fs.readFile(productRule, 'utf8'), before, 'dry-run must not write');

  await migrateGovernanceTree(root, { apply: true });
  await migrateGovernanceTree(root, {
    includePrefixes: ['templates/global-skills/fixture-skill'],
    apply: true,
  });
  const product = await fs.readFile(productRule, 'utf8');
  const release = await fs.readFile(releaseWorkflow, 'utf8');
  const template = await fs.readFile(optionalTemplate, 'utf8');
  const migratedGlobalSkill = await fs.readFile(globalSkill, 'utf8');
  const migratedGlobalSkillReference = await fs.readFile(globalSkillReference, 'utf8');
  assert.match(product, /ownership: shared/);
  assert.match(product, /governs: product/);
  assert.match(product, /decision_owner: project/);
  assert.doesNotMatch(product, /model_support:|scope:/);
  assert.match(release, /ownership: seed/);
  assert.match(release, /governs: release/);
  assert.match(release, /activation: explicit/);
  assert.match(release, /side_effects: external/);
  assert.match(template, /ownership: seed/);
  assert.match(template, /activation: conditional/);
  assert.match(template, /enforcement: example/);
  assert.match(migratedGlobalSkill, /metadata: \{"ownership":"shared","governs":"agent","activation":"conditional","enforcement":"advisory","decision_owner":"project","side_effects":"local"\}/);
  assert.doesNotMatch(migratedGlobalSkill, /^ownership:/m, 'Skill governance belongs under standards-compliant metadata');
  assert.match(migratedGlobalSkillReference, /ownership: shared/);
  assert.match(migratedGlobalSkillReference, /governs: agent/);
  assert.deepEqual(classifyGovernanceOwnership('rules/global.md', '', { intent: 'global' }).ownership, 'shared');
  assert.deepEqual(classifyGovernanceOwnership('workflows/customizable.md', '', { intent: 'customizable' }).ownership, 'seed');
  assert.deepEqual(classifyGovernanceOwnership('rules/project.local.md', '').ownership, 'local');
  assert.deepEqual(classifyGovernanceOwnership('templates/ui/new-component.md', '').ownership, 'seed');
  assert.deepEqual(classifyGovernanceOwnership('templates/global-skills/new-skill/references/contract.md', '').ownership, 'shared');
  assert.deepEqual((await auditGovernanceMetadata(root, { templateMode: true })).issues, []);

  const misplacedLocal = path.join(root, 'rules', 'project.local.md');
  await fs.writeFile(misplacedLocal, `---
description: misplaced local fixture
ownership: local
governs: agent
activation: conditional
enforcement: advisory
decision_owner: project
side_effects: local
---

# Local
`);
  assert.match(
    (await auditGovernanceMetadata(root, { templateMode: true })).issues.map((item) => item.message).join('\n'),
    /declares local ownership inside the shared template/,
  );
  await fs.writeFile(path.join(root, '.template-sync.json'), '{}\n');
  assert.deepEqual(
    (await auditCurrentGovernanceTree(root)).audit.issues,
    [],
    'an installed project must be allowed to retain valid local governance content',
  );
  await fs.rm(path.join(root, '.template-sync.json'));
  await fs.rm(misplacedLocal);

  await fs.writeFile(path.join(root, 'rules', 'bad-product.md'), `---
description: overreaching product rule
ownership: shared
governs: product
activation: always
enforcement: hard
decision_owner: devrules
side_effects: external
---

# Bad
`);
  const badAudit = await auditGovernanceMetadata(root, { templateMode: true });
  const messages = badAudit.issues.map((item) => item.message).join('\n');
  assert.match(messages, /cannot make product governance always-on/);
  assert.match(messages, /cannot make devrules the decision owner/);
  assert.match(messages, /cannot encode a hard product/);
  assert.match(messages, /cannot run external side effects/);

  await fs.writeFile(optionalTemplate, `${template}\nFixed shared gate: >= 85 passes.\n`);
  const semanticAudit = await auditGovernanceMetadata(root, { templateMode: true });
  assert.match(
    semanticAudit.issues.map((item) => item.message).join('\n'),
    /must not impose fixed universal score thresholds/,
  );

  const currentTree = await auditCurrentGovernanceTree(templateRoot);
  assert.deepEqual(
    currentTree.audit.issues,
    [],
    currentTree.installedProject
      ? 'an installed project may retain valid local governance content'
      : 'the current shared template must pass v3 metadata and overreach checks',
  );
  if (!currentTree.installedProject) {
    for (const fileName of ['DESIGN.example.md', 'DESIGN.template.md']) {
      const content = await fs.readFile(path.join(templateRoot, fileName), 'utf8');
      assert.match(
        content,
        /^---\r?\nownership: shared\r?$/m,
        `${fileName} must declare shared ownership so first-time template initialization is not blocked`,
      );
    }
    const config = JSON.parse(await fs.readFile(path.join(templateRoot, 'config.json'), 'utf8'));
    assert.equal(config.initialization.defaultAdoptionProfile, 'minimal');
    assert.equal(config.agentSurfaces.selectionOwner, 'host-user');
    assert.deepEqual(config.entryFiles.create, ['AGENTS.md']);
    assert(config.entryFiles.bindIfPresent.includes('.cursor/rules/devrules.mdc'));
    assert.equal(config.automation.githubActionsPolicy, 'deny');
    assert.equal(config.developerServices.mode, 'safety-only');
    assert.deepEqual(config.skills, { profiles: [], required: [], optional: [] });
    const globalInstaller = await fs.readFile(path.join(templateRoot, 'scripts', 'global-devrules.mjs'), 'utf8');
    const codexHook = await fs.readFile(path.join(templateRoot, 'hooks', 'codex-global-code-health-hook.mjs'), 'utf8');
    const cursorHook = await fs.readFile(path.join(templateRoot, 'hooks', 'cursor-global-routing-hook.mjs'), 'utf8');
    const designLint = await fs.readFile(path.join(templateRoot, 'scripts', 'design-lint.mjs'), 'utf8');
    assert.doesNotMatch(globalInstaller, /automatically run[^\n]*[\s\S]{0,120}ensure-agent --apply/i);
    assert.doesNotMatch(codexHook, /appendFile|devrules-code-health-hook\.jsonl/);
    assert.doesNotMatch(cursorHook, /appendLog|devrules-cursor-hook\.jsonl/);
    assert.match(designLint, /if \(flags\.online && !flags\.offline(?: && [^)]+)?\)/, 'external design CLI must require explicit online selection');
    await assert.rejects(
      fs.access(path.join(templateRoot, 'templates', 'ai', 'model-overlays', 'openai-gpt-5.6.md')),
      /ENOENT/,
      'the removed model overlay must not return',
    );
  }

  const workspace = path.join(root, 'profile-workspace');
  const minimalRepo = path.join(workspace, 'minimal-project');
  await fs.mkdir(path.join(minimalRepo, 'devrules'), { recursive: true });
  await execFileAsync('git', ['init', '--quiet', minimalRepo]);
  await fs.writeFile(path.join(minimalRepo, '.gitignore'), `# devrules device-local state and credentials\n${PRIVATE_PROJECT_IGNORE_RULES.join('\n')}\n`);
  await fs.writeFile(path.join(minimalRepo, 'AGENTS.md'), '<!-- DEVRULES:ENTRY-START -->\nRead `devrules/always-readme.md`.\n<!-- DEVRULES:ENTRY-END -->\n');
  await fs.writeFile(path.join(minimalRepo, 'devrules', 'always-readme.md'), '# Minimal project contract\n');
  const minimalManifest = {
    schemaVersion: 1,
    adoptionProfile: 'minimal',
    selectedProfileLevel: 1,
    observedAdoptionLevel: 2,
    maturityLevel: 2,
    installedModules: ['core-orchestration'],
    enabledModules: ['core-orchestration'],
    dormantModules: [],
  };
  const minimalManifestPath = path.join(minimalRepo, 'devrules', 'manifest.json');
  await fs.writeFile(minimalManifestPath, `${JSON.stringify(minimalManifest, null, 2)}\n`);
  registerGitHubFixtureRepository(minimalRepo);
  const readinessRun = await execFileAsync(process.execPath, [
    path.join(templateRoot, 'scripts', 'devrules.mjs'),
    'batch',
    'readiness',
    '--root', workspace,
    '--json',
  ], { maxBuffer: 16 * 1024 * 1024 });
  const readiness = JSON.parse(readinessRun.stdout);
  assert.equal(readiness.groups.alreadyReady.length, 1, `minimal profile must not inherit full-profile file, source-root, or anchor requirements: ${JSON.stringify(readiness.groups, null, 0).slice(0, 1500)}`);
  assert.equal(readiness.groups.alreadyReady[0].adoptionProfile, 'minimal');

  const validAuditRun = await execFileAsync(process.execPath, [
    path.join(templateRoot, 'scripts', 'devrules.mjs'),
    'audit',
    '--repo', minimalRepo,
    '--strict',
    '--json',
  ], { maxBuffer: 16 * 1024 * 1024 });
  const validAudit = JSON.parse(validAuditRun.stdout);
  assert.equal(validAudit.issues.filter((issue) => issue.severity === 'error').length, 0);
  // The fixture diverges from the shared template, so the comparison must be
  // visible as a blocking finding. Its exact status depends on the template's
  // release state: 'blocked' before the running template is published,
  // 'conflict' once released authority verifies and content comparison runs.
  assert(
    ['blocked', 'conflict'].includes(validAudit.templateContent.status),
    `template comparison remains visible on a partial fixture (got ${validAudit.templateContent.status})`,
  );
  assert.equal(validAudit.templateIssues[0].severity, 'error', 'template comparison findings use their own channel');

  await fs.writeFile(minimalManifestPath, `${JSON.stringify({
    ...minimalManifest,
    selectedProfileLevel: 3,
    observedAdoptionLevel: 1,
    dormantModules: ['core-orchestration'],
  }, null, 2)}\n`);
  let inconsistentAuditError;
  try {
    await execFileAsync(process.execPath, [
      path.join(templateRoot, 'scripts', 'devrules.mjs'),
      'audit',
      '--repo', minimalRepo,
      '--strict',
      '--json',
    ], { maxBuffer: 16 * 1024 * 1024 });
  } catch (error) {
    inconsistentAuditError = error;
  }
  assert(inconsistentAuditError, 'inconsistent v3 manifest must fail strict local audit');
  const inconsistentAudit = JSON.parse(inconsistentAuditError.stdout);
  const inconsistentMessages = inconsistentAudit.issues.map((issue) => issue.message).join('\n');
  assert.match(inconsistentMessages, /selectedProfileLevel/);
  assert.match(inconsistentMessages, /maturityLevel/);
  assert.match(inconsistentMessages, /dormantModules/);

  console.log('governance v3 selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
