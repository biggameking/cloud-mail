#!/usr/bin/env node
import assert from 'node:assert/strict';
import { testOrphanCleanupOnAgentsRedirect } from './skills-profile-redirect-tests.mjs';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  DEFAULT_SKILL_PROFILE_MIGRATIONS,
  DEFAULT_SKILL_PROFILE_SEEDS,
} from './devrules-lib/skills-profile-defaults.mjs';
import { normalizeRel } from './devrules-lib/fs-actions.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

const defaultCoreProfile = DEFAULT_SKILL_PROFILE_SEEDS.find(({ name }) => name === 'core');
assert(defaultCoreProfile?.skills.includes('article-internalizer'));
const defaultGameProfile = DEFAULT_SKILL_PROFILE_SEEDS.find(({ name }) => name === 'game-production');
assert.deepEqual(defaultGameProfile?.skills, [
  'develop-game',
  'integrate-game-production-tools',
  'plan-game-production',
  'run-game-production',
  'visual-style-reconstruction',
]);
const defaultUiReproductionProfile = DEFAULT_SKILL_PROFILE_SEEDS.find(({ name }) => name === 'ui-reproduction');
assert.deepEqual(defaultUiReproductionProfile?.skills, ['ui-visual-quality', 'visual-style-reconstruction']);
const defaultFrontendProfile = DEFAULT_SKILL_PROFILE_SEEDS.find(({ name }) => name === 'frontend');
assert(defaultFrontendProfile?.skills.includes('visual-style-reconstruction'));
const defaultMediaProfile = DEFAULT_SKILL_PROFILE_SEEDS.find(({ name }) => name === 'media');
assert(defaultMediaProfile?.skills.includes('visual-style-reconstruction'));
assert.deepEqual(DEFAULT_SKILL_PROFILE_MIGRATIONS, [{
  id: '5.39.0-visual-style-reconstruction',
  skills: ['visual-style-reconstruction'],
  profiles: ['frontend', 'game-production', 'media', 'ui-reproduction'],
}]);

async function runJson(args, env) {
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

async function testSkillsProfiles(tempRoot) {
  const fixtureHome = path.join(tempRoot, 'profile-home');
  const authorityRoot = path.join(fixtureHome, '.claude', 'skills');
  const agentsAlpha = path.join(fixtureHome, '.agents', 'skills', 'alpha-skill');
  await write(
    path.join(agentsAlpha, 'SKILL.md'),
    '---\nname: alpha-skill\ndescription: Alpha workflow.\n---\n',
  );
  await fs.mkdir(authorityRoot, { recursive: true });
  await fs.symlink(agentsAlpha, path.join(authorityRoot, 'alpha-skill'));
  await write(
    path.join(authorityRoot, 'beta-skill', 'SKILL.md'),
    '---\nname: beta-skill\ndescription: Beta workflow.\n---\n',
  );
  await write(
    path.join(authorityRoot, 'beta-skill', 'route-hints.json'),
    `${JSON.stringify({ schemaVersion: 1, positive: ['Beta workflow'] }, null, 2)}\n`,
  );
  await write(
    path.join(authorityRoot, 'vendor-pack', 'SKILL.md'),
    '---\nname: vendor-pack\ndescription: Canonical skill whose surface path is also a nested-skill container.\n---\n',
  );
  const codexAlpha = path.join(fixtureHome, '.codex', 'skills', 'alpha-skill');
  await write(
    path.join(codexAlpha, 'SKILL.md'),
    '---\nname: alpha-skill\ndescription: Legacy Codex alpha.\n---\n',
  );
  const cursorGamma = path.join(fixtureHome, '.cursor', 'skills', 'gamma-skill');
  await write(
    path.join(cursorGamma, 'SKILL.md'),
    '---\nname: gamma-skill\ndescription: Importable Gamma workflow.\n---\n',
  );
  await write(
    path.join(authorityRoot, 'collision-skill', 'SKILL.md'),
    '---\nname: differently-declared-skill\ndescription: Occupies the import target.\n---\n',
  );
  await write(
    path.join(fixtureHome, '.cursor', 'skills', 'collision-source', 'SKILL.md'),
    '---\nname: collision-skill\ndescription: Colliding import source.\n---\n',
  );
  const nestedBeta = path.join(fixtureHome, '.agents', 'skills', 'vendor-pack', 'skills', 'beta-skill');
  await write(
    path.join(nestedBeta, 'SKILL.md'),
    '---\nname: beta-skill\ndescription: Nested legacy Beta workflow.\n---\n',
  );
  const differentlyDeclaredSurface = path.join(
    fixtureHome,
    '.agents',
    'skills',
    'differently-declared-skill',
  );
  await write(
    path.join(differentlyDeclaredSurface, 'SKILL.md'),
    '---\nname: differently-declared-skill\ndescription: Legacy differently declared workflow.\n---\n',
  );
  const claudeSettings = path.join(fixtureHome, '.claude', 'settings.json');
  await write(claudeSettings, `${JSON.stringify({
    theme: 'dark',
    skillOverrides: { 'beta-skill': 'user-invocable-only', unrelated: 'name-only' },
  }, null, 2)}\n`);
  const grokConfig = path.join(fixtureHome, '.grok', 'config.toml');
  const originalGrok = '[cli]\ninstaller = "internal"\n';
  await write(grokConfig, originalGrok);
  const env = {
    ...process.env,
    HOME: fixtureHome,
    USERPROFILE: fixtureHome,
    DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
    DEVRULES_DEVICE_ID: 'profile-device',
    DEVRULES_SKILLS_PROFILE_STATE: path.join(tempRoot, 'profile-state.json'),
    DEVRULES_SKILLS_PROFILE_BACKUP_ROOT: path.join(tempRoot, 'profile-backups'),
    DEVRULES_SKILLS_AUTHORITY_BACKUP_ROOT: path.join(tempRoot, 'authority-backups'),
    DEVRULES_SKILLS_TRANSACTION_ROOT: path.join(tempRoot, 'profile-transactions'),
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
  };

  const materializePlan = await runJson(['skills', 'authority', 'materialize', '--json'], env);
  assert.equal(materializePlan.mode, 'dry-run');
  assert.equal(materializePlan.count, 1);
  assert.equal((await fs.lstat(path.join(authorityRoot, 'alpha-skill'))).isSymbolicLink(), true);
  const materialized = await runJson(['skills', 'authority', 'materialize', '--apply', '--json'], env);
  assert.equal(materialized.mode, 'applied');
  assert.equal(materialized.count, 1);
  assert.equal((await fs.lstat(path.join(authorityRoot, 'alpha-skill'))).isDirectory(), true);
  assert.equal((await fs.lstat(agentsAlpha)).isDirectory(), true);
  const materializeRecovery = await runJson([
    'skills', 'authority', 'materialize-recover',
    '--transaction', materialized.transactionId,
    '--apply',
    '--json',
  ], env);
  assert.equal(materializeRecovery.mode, 'applied');
  assert.equal((await fs.lstat(path.join(authorityRoot, 'alpha-skill'))).isSymbolicLink(), true);
  const rematerialized = await runJson(['skills', 'authority', 'materialize', '--apply', '--json'], env);
  assert.equal(rematerialized.mode, 'applied');
  assert.equal((await fs.lstat(path.join(authorityRoot, 'alpha-skill'))).isDirectory(), true);

  const importPlan = await runJson(['skills', 'authority', 'import', '--all', '--json'], env);
  assert.equal(importPlan.mode, 'dry-run');
  assert.ok(importPlan.imports.some((item) => item.skillId === 'gamma-skill'));
  assert.ok(importPlan.blocked.some((item) => item.skillId === 'collision-skill' && /occupied/.test(item.reason)));
  const imported = await runJson(['skills', 'authority', 'import', '--all', '--apply', '--json'], env);
  assert.equal(imported.mode, 'applied');
  assert.equal((await fs.lstat(path.join(authorityRoot, 'gamma-skill'))).isDirectory(), true);
  const importRecovery = await runJson([
    'skills', 'authority', 'import-recover',
    '--transaction', imported.transactionId,
    '--apply',
    '--json',
  ], env);
  assert.equal(importRecovery.mode, 'applied');
  await assert.rejects(fs.access(path.join(authorityRoot, 'gamma-skill')));
  const collisionImport = await runJson([
    'skills', 'authority', 'import',
    '--skill', 'collision-skill',
    '--surface', 'cursor',
    '--target-name', 'collision-skill-authority',
    '--apply',
    '--json',
  ], env);
  assert.equal(collisionImport.mode, 'applied');
  assert.equal((await fs.lstat(path.join(authorityRoot, 'collision-skill-authority'))).isDirectory(), true);
  await runJson([
    'skills', 'authority', 'import-recover',
    '--transaction', collisionImport.transactionId,
    '--apply',
    '--json',
  ], env);

  await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
  const sealedManifestPath = path.join(authorityRoot, '.devrules', 'manifest.json');
  const sealedManifest = JSON.parse(await fs.readFile(sealedManifestPath, 'utf8'));
  sealedManifest.skills.find(({ skillId }) => skillId === 'vendor-pack').skillMdDigest = '';
  await fs.writeFile(sealedManifestPath, `${JSON.stringify(sealedManifest, null, 2)}\n`, 'utf8');
  const profile = await runJson([
    'skills', 'profile', 'define',
    '--name', 'focus',
    '--skills', 'alpha-skill',
    '--description', 'Alpha only',
    '--apply',
    '--json',
  ], env);
  assert.equal(profile.profile.name, 'focus');
  await runJson([
    'skills', 'profile', 'define',
    '--name', 'cold-focus',
    '--skills', 'beta-skill',
    '--description', 'Cold Beta specialist',
    '--apply',
    '--json',
  ], env);
  const coldIndex = await runJson(['skills', 'dispatch', 'index', '--json'], env);
  assert.equal(coldIndex.activeSkillCount, 0);
  const coldRoute = await runJson(['skills', 'route', '--query', 'Beta specialist', '--json'], env);
  assert.equal(coldRoute.routingEngine, 'skills-dispatch-v1');
  assert.ok(coldRoute.recommendations.some(({ skillId }) => skillId === 'beta-skill'));
  const unrelatedRoute = await runJson(['skills', 'route', '--query', '深度审阅 devrules 自主性', '--json'], env);
  assert.equal(unrelatedRoute.count, 0);
  const activationDryRun = await runJson([
    'skills', 'profile', 'activate',
    '--profiles', 'focus',
    '--json',
  ], env);
  assert.equal(activationDryRun.mode, 'dry-run');
  await assert.rejects(fs.access(env.DEVRULES_SKILLS_PROFILE_STATE));
  assert.equal((await fs.lstat(codexAlpha)).isDirectory(), true);

  const activation = await runJson([
    'skills', 'profile', 'activate',
    '--profiles', 'focus',
    '--apply',
    '--json',
  ], env);
  assert.equal(activation.mode, 'applied');
  assert.deepEqual(activation.activeSkills, ['alpha-skill']);
  const dispatchIndex = await runJson(['skills', 'dispatch', 'index', '--json'], env);
  assert.equal(dispatchIndex.status, 'ready');
  assert.equal(dispatchIndex.activeSkillCount, 1);
  assert.equal(dispatchIndex.coldSkillCount, 1);
  assert.equal(dispatchIndex.unavailable.length, 0);
  assert.equal(dispatchIndex.skills.find(({ skillId }) => skillId === 'vendor-pack').activationPolicy, 'explicit-only');
  assert.equal(dispatchIndex.skills.find(({ skillId }) => skillId === 'vendor-pack').verification, 'sealed-closure');
  assert.match(dispatchIndex.skills.find(({ skillId }) => skillId === 'vendor-pack').skillMdDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(dispatchIndex.skills.find(({ skillId }) => skillId === 'vendor-pack').sealedSkillMdDigest, null);
  assert.equal(dispatchIndex.skills.find(({ skillId }) => skillId === 'alpha-skill').hintsSource, 'none');
  assert.equal(dispatchIndex.skills.find(({ skillId }) => skillId === 'beta-skill').activation, 'cold');
  assert.deepEqual(dispatchIndex.hintsSources, { sidecar: 1, frontmatter: 0, builtin: 0, none: 1 });
  assert.equal(
    dispatchIndex.skills.find(({ skillId }) => skillId === 'alpha-skill').instructionPath,
    normalizeRel(path.join(authorityRoot, 'alpha-skill', 'SKILL.md')),
  );
  const dispatchRoute = await runJson([
    'skills', 'dispatch', 'route', '--query', 'run alpha-skill now', '--json',
  ], env);
  assert.equal(dispatchRoute.status, 'selected');
  assert.equal(dispatchRoute.selected[0].skillId, 'alpha-skill');
  const unifiedColdRoute = await runJson([
    'skills', 'route', '--query', 'Beta workflow', '--json',
  ], env);
  assert.equal(unifiedColdRoute.routingEngine, 'skills-dispatch-v1');
  assert.equal(unifiedColdRoute.recommendations[0].skillId, 'beta-skill');
  assert.equal(unifiedColdRoute.recommendations[0].activation, 'cold');
  const dispatchResolve = await runJson([
    'skills', 'dispatch', 'resolve', '--skill', 'alpha-skill', '--json',
  ], env);
  assert.equal(dispatchResolve.status, 'ready');
  assert.equal(dispatchResolve.activation, 'hot');
  assert.equal(dispatchResolve.instructionPath, normalizeRel(path.join(authorityRoot, 'alpha-skill', 'SKILL.md')));
  const legacyMetadataResolve = await runJson([
    'skills', 'dispatch', 'resolve', '--skill', 'vendor-pack', '--json',
  ], env);
  assert.equal(legacyMetadataResolve.activationPolicy, 'explicit-only');
  assert.match(legacyMetadataResolve.skillMdDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(legacyMetadataResolve.sealedSkillMdDigest, null);
  assert.equal(legacyMetadataResolve.metadataVerification, 'sealed-closure');
  const activeSkillMd = path.join(authorityRoot, 'alpha-skill', 'SKILL.md');
  const activeSkillBody = await fs.readFile(activeSkillMd, 'utf8');
  await fs.writeFile(activeSkillMd, `${activeSkillBody}\nActive closure drift.\n`, 'utf8');
  await assert.rejects(
    runJson(['skills', 'dispatch', 'index', '--json'], env),
    /Active skill content changed since the sealed manifest: alpha-skill/,
  );
  await fs.writeFile(activeSkillMd, activeSkillBody, 'utf8');
  const inactiveSkillMd = path.join(authorityRoot, 'beta-skill', 'SKILL.md');
  const inactiveSkillBody = await fs.readFile(inactiveSkillMd, 'utf8');
  await fs.writeFile(inactiveSkillMd, `${inactiveSkillBody}\nInactive closure drift.\n`, 'utf8');
  const driftTolerantIndex = await runJson(['skills', 'dispatch', 'index', '--json'], env);
  assert.equal(driftTolerantIndex.governanceMode, 'sealed-activation-catalog');
  assert.equal(driftTolerantIndex.activeSkillCount, 1);
  await assert.rejects(
    runJson(['skills', 'dispatch', 'resolve', '--skill', 'beta-skill', '--json'], env),
    /Skill content changed since the sealed manifest: beta-skill/,
  );
  await fs.writeFile(inactiveSkillMd, inactiveSkillBody, 'utf8');
  assert.equal((await fs.lstat(agentsAlpha)).isSymbolicLink(), true);
  assert.equal((await fs.lstat(codexAlpha)).isSymbolicLink(), true);
  assert.equal(await fs.realpath(codexAlpha), await fs.realpath(path.join(authorityRoot, 'alpha-skill')));
  await assert.rejects(fs.access(nestedBeta));
  await assert.rejects(fs.access(path.join(fixtureHome, '.agents', 'skills', 'vendor-pack')));
  await assert.rejects(fs.access(differentlyDeclaredSurface));
  assert.equal(
    await fs.lstat(path.join(fixtureHome, '.cursor', 'skills', 'alpha-skill')).then((stat) => stat.isSymbolicLink()),
    true,
  );
  const activeSettings = JSON.parse(await fs.readFile(claudeSettings, 'utf8'));
  assert.equal(activeSettings.theme, 'dark');
  assert.equal(activeSettings.skillOverrides['beta-skill'], 'user-invocable-only');
  assert.equal(activeSettings.skillOverrides.unrelated, 'name-only');
  assert.match(await fs.readFile(grokConfig, 'utf8'), /disabled = \[[^\n]*"beta-skill"/);
  const activeState = JSON.parse(await fs.readFile(env.DEVRULES_SKILLS_PROFILE_STATE, 'utf8'));
  assert.ok(
    Object.values(activeState.originalBackups).every((backup) => (
      path.resolve(backup).startsWith(path.resolve(env.DEVRULES_SKILLS_PROFILE_BACKUP_ROOT))
      && !backup.includes('.devrules-backups')
    )),
  );
  await assert.rejects(fs.access(path.join(fixtureHome, '.agents', 'skills', '.devrules-backups')));
  const status = await runJson(['skills', 'profile', 'status', '--json'], env);
  assert.equal(status.status, 'active');
  assert.deepEqual(status.activeProfiles, ['focus']);
  assert.equal(status.projection.status, 'current');
  const profileAudit = await runJson(['skills', 'profile', 'audit', '--json'], env);
  assert.equal(profileAudit.status, 'active');
  assert.equal(profileAudit.projection.issueCount, 0);

  await fs.unlink(agentsAlpha);
  const driftedStatus = await runJson(['skills', 'profile', 'status', '--json'], env);
  assert.equal(driftedStatus.status, 'drifted');
  assert.ok(driftedStatus.projection.issueCount > 0);
  let driftedAuditFailure;
  try {
    await runJson(['skills', 'profile', 'audit', '--json'], env);
  } catch (error) {
    driftedAuditFailure = error;
  }
  assert.ok(driftedAuditFailure, 'profile audit must fail when a managed projection is missing');
  const driftedAudit = JSON.parse(driftedAuditFailure.stdout);
  assert.equal(driftedAudit.status, 'drifted');
  assert.ok(driftedAudit.issues.some((issue) => issue.code === 'PROFILE_TARGET_MISSING' && issue.path === normalizeRel(agentsAlpha)));
  assert.match(driftedAudit.remediation, /skills profile reconcile/);

  const routeWhileDrifted = await runJson(['skills', 'route', '--query', 'Alpha workflow', '--json'], env);
  assert.equal(routeWhileDrifted.source, 'active-device-profile', 'projection drift must not widen routing to the full authority');
  assert.deepEqual(routeWhileDrifted.profiles, ['focus']);
  const reconcilePlan = await runJson(['skills', 'profile', 'reconcile', '--json'], env);
  assert.equal(reconcilePlan.mode, 'dry-run');
  assert.ok(reconcilePlan.actions.some((action) => action.action === 'create-link' && action.path === normalizeRel(agentsAlpha)));
  const reconciled = await runJson(['skills', 'profile', 'reconcile', '--apply', '--json'], env);
  assert.equal(reconciled.mode, 'applied');
  assert.equal((await fs.lstat(agentsAlpha)).isSymbolicLink(), true);
  const reconciledAudit = await runJson(['skills', 'profile', 'audit', '--json'], env);
  assert.equal(reconciledAudit.status, 'active');
  assert.equal(reconciledAudit.projection.issueCount, 0);
  const routed = await runJson(['skills', 'route', '--query', 'Alpha workflow', '--json'], env);
  assert.equal(routed.source, 'active-device-profile');
  assert.equal(routed.recommendations[0].skillId, 'alpha-skill');
  assert.equal(routed.recommendations[0].invocation, '$alpha-skill');
  const resolved = await runJson([
    'skills', 'resolve',
    '--skill', 'alpha-skill',
    '--include-body',
    '--json',
  ], env);
  assert.match(resolved.body, /Alpha workflow/);
  const coldResolved = await runJson(['skills', 'resolve', '--skill', 'beta-skill', '--json'], env);
  assert.equal(coldResolved.skillId, 'beta-skill');
  const project = path.join(tempRoot, 'project');
  await write(path.join(project, 'devrules', 'config.json'), `${JSON.stringify({
    schemaVersion: 1,
    skills: { profiles: ['focus'], required: [], optional: [] },
  }, null, 2)}\n`);
  const projectRoute = await runJson([
    'skills', 'route',
    '--query', 'Alpha workflow',
    '--repo', project,
    '--json',
  ], env);
  assert.equal(projectRoute.source, 'project-config');
  assert.deepEqual(projectRoute.profiles, ['focus']);
  const { auditProjectSkillRequirements } = await import('./devrules-lib/skills-router.mjs');
  const requirementAudit = await auditProjectSkillRequirements(
    { profiles: ['focus'], required: [], optional: [] },
    { env, statePath: env.DEVRULES_SKILLS_PROFILE_STATE },
  );
  assert.deepEqual(requirementAudit.issues, []);
  assert.ok(requirementAudit.recommendations.some((item) => /trust review: alpha-skill/.test(item.message)));

  const deactivationDryRun = await runJson(['skills', 'profile', 'deactivate', '--json'], env);
  assert.equal(deactivationDryRun.mode, 'dry-run');
  assert.equal((await fs.lstat(agentsAlpha)).isSymbolicLink(), true);
  const deactivation = await runJson(['skills', 'profile', 'deactivate', '--apply', '--json'], env);
  assert.equal(deactivation.mode, 'applied');
  assert.equal((await fs.lstat(agentsAlpha)).isDirectory(), true);
  assert.equal((await fs.lstat(codexAlpha)).isDirectory(), true);
  assert.equal((await fs.lstat(nestedBeta)).isDirectory(), true);
  assert.equal((await fs.lstat(path.join(fixtureHome, '.agents', 'skills', 'vendor-pack'))).isDirectory(), true);
  assert.equal((await fs.lstat(differentlyDeclaredSurface)).isDirectory(), true);
  assert.match(await fs.readFile(path.join(codexAlpha, 'SKILL.md'), 'utf8'), /Legacy Codex alpha/);
  const restoredSettings = JSON.parse(await fs.readFile(claudeSettings, 'utf8'));
  assert.equal(restoredSettings.skillOverrides['beta-skill'], 'user-invocable-only');
  assert.equal(restoredSettings.skillOverrides.unrelated, 'name-only');
  assert.equal(await fs.readFile(grokConfig, 'utf8'), originalGrok);
  await assert.rejects(fs.access(env.DEVRULES_SKILLS_PROFILE_STATE));

  const legacyBackupFile = path.join(
    fixtureHome,
    '.agents',
    'skills',
    '.devrules-backups',
    'legacy-transaction',
    'original.txt',
  );
  await write(legacyBackupFile, 'legacy backup\n');
  const relocationPlan = await runJson(['skills', 'profile', 'relocate-backups', '--json'], env);
  assert.equal(relocationPlan.mode, 'dry-run');
  assert.equal(relocationPlan.count, 1);
  const relocation = await runJson(['skills', 'profile', 'relocate-backups', '--apply', '--json'], env);
  assert.equal(relocation.mode, 'applied');
  await assert.rejects(fs.access(path.join(fixtureHome, '.agents', 'skills', '.devrules-backups')));
  assert.equal(
    await fs.readFile(
      path.join(relocation.destinationRoot, 'agents', 'legacy-transaction', 'original.txt'),
      'utf8',
    ),
    'legacy backup\n',
  );
  const relocationRecovery = await runJson([
    'skills', 'profile', 'relocate-backups-recover',
    '--transaction', relocation.transactionId,
    '--apply',
    '--json',
  ], env);
  assert.equal(relocationRecovery.mode, 'applied');

  const legacyAuthorityBackup = path.join(authorityRoot, '.devrules', 'backups', 'old', 'SKILL.md');
  const legacyClaudeBackup = path.join(authorityRoot, '.claude', 'backups', 'optimizer', 'SKILL.md');
  await write(legacyAuthorityBackup, 'legacy authority backup\n');
  await write(legacyClaudeBackup, 'legacy optimizer backup\n');
  const referencedJournal = path.join(env.DEVRULES_SKILLS_TRANSACTION_ROOT, 'referenced-backup.json');
  await write(referencedJournal, `${JSON.stringify({ backup: legacyAuthorityBackup }, null, 2)}\n`);
  const authorityRelocation = await runJson([
    'skills', 'authority', 'relocate-backups', '--apply', '--json',
  ], env);
  assert.equal(authorityRelocation.mode, 'applied');
  assert.equal(authorityRelocation.count, 2);
  await assert.rejects(fs.access(path.join(authorityRoot, '.devrules', 'backups')));
  await assert.rejects(fs.access(path.join(authorityRoot, '.claude', 'backups')));
  const rewrittenJournal = JSON.parse(await fs.readFile(referencedJournal, 'utf8'));
  assert.ok(rewrittenJournal.backup.startsWith(authorityRelocation.destinationRoot));
  assert.equal(await fs.readFile(rewrittenJournal.backup, 'utf8'), 'legacy authority backup\n');
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-profile-selftest-'));
  try {
    await testSkillsProfiles(tempRoot);
    await testOrphanCleanupOnAgentsRedirect(tempRoot, { runJson, write, TEMPLATE_ROOT });
    process.stdout.write('skills profile selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`skills profile selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
