import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeRel } from './devrules-lib/fs-actions.mjs';

export async function testOrphanCleanupOnAgentsRedirect(tempRoot, { runJson, write, TEMPLATE_ROOT }) {
  const fixtureHome = path.join(tempRoot, 'orphan-home');
  const authorityRoot = path.join(fixtureHome, '.claude', 'skills');
  const agentsAlpha = path.join(fixtureHome, '.agents', 'skills', 'alpha-skill');
  await write(path.join(authorityRoot, 'alpha-skill', 'SKILL.md'), '---\nname: alpha-skill\ndescription: Orphan cleanup fixture.\n---\n# alpha\n');
  const env = {
    ...process.env,
    HOME: fixtureHome,
    USERPROFILE: fixtureHome,
    DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
    DEVRULES_DEVICE_ID: 'orphan-device',
    DEVRULES_SKILLS_PROFILE_STATE: path.join(tempRoot, 'orphan-state.json'),
    DEVRULES_SKILLS_PROFILE_BACKUP_ROOT: path.join(tempRoot, 'orphan-backups'),
    DEVRULES_SKILLS_AUTHORITY_BACKUP_ROOT: path.join(tempRoot, 'orphan-authority-backups'),
    DEVRULES_SKILLS_TRANSACTION_ROOT: path.join(tempRoot, 'orphan-transactions'),
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
  };
  await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
  await runJson(['skills', 'profile', 'define', '--name', 'orphan', '--skills', 'alpha-skill', '--apply', '--json'], env);
  await runJson(['skills', 'profile', 'activate', '--profiles', 'orphan', '--apply', '--json'], env);
  // The agents surface now owns a managed symlink at the default root.
  assert.equal((await fs.lstat(agentsAlpha)).isSymbolicLink(), true);

  // Redirect the agents surface to a devrules-owned root, as when another tool
  // claims the historical ~/.agents/skills path.
  const redirectedAgentsRoot = path.join(tempRoot, 'orphan-redirected-agents');
  const redirectedEnv = { ...env, DEVRULES_SKILLS_AGENTS_ROOT: redirectedAgentsRoot };
  await runJson(['skills', 'profile', 'activate', '--profiles', 'orphan', '--apply', '--json'], redirectedEnv);
  const state = JSON.parse(await fs.readFile(env.DEVRULES_SKILLS_PROFILE_STATE, 'utf8'));
  const oldAgentsTargets = Object.keys(state.managedTargets || {}).filter((target) => target.includes('.agents/skills'));
  assert.deepEqual(oldAgentsTargets, [], 'managed targets from the previous agents root must be dropped');
  assert.ok(
    Object.keys(state.managedTargets || {}).some((target) => target.startsWith(`${normalizeRel(redirectedAgentsRoot)}/`)),
    'the redirected agents root must own the new managed targets',
  );
  const audit = await runJson(['skills', 'profile', 'audit', '--json'], redirectedEnv);
  assert.equal(audit.status, 'active', 'redirecting the agents root must restore a clean audit');

  // The same coexistence must work without an explicit env: when the default
  // ~/.agents/skills path is itself a symlink owned by another tool, the
  // surface root resolves to a devrules-owned path automatically.
  const symlinkedAgentsRoot = path.join(tempRoot, 'foreign-agents');
  await fs.mkdir(path.join(symlinkedAgentsRoot, 'occupied'), { recursive: true });
  const foreignLink = path.join(fixtureHome, '.agents', 'skills');
  await fs.rm(foreignLink, { recursive: true, force: true });
  await fs.symlink(symlinkedAgentsRoot, foreignLink);
  const autoEnv = { ...env };
  delete autoEnv.DEVRULES_SKILLS_AGENTS_ROOT;
  const { agentsSurfaceRoot } = await import('./devrules-lib/skills-inventory.mjs');
  assert.equal(
    agentsSurfaceRoot(fixtureHome, autoEnv, authorityRoot),
    path.join(fixtureHome, '.config', 'devrules', 'surfaces', 'agents'),
    'a foreign symlink at the default agents root must auto-fallback to the devrules-owned root',
  );
  await runJson(['skills', 'profile', 'activate', '--profiles', 'orphan', '--apply', '--json'], autoEnv);
  const autoAudit = await runJson(['skills', 'profile', 'audit', '--json'], autoEnv);
  assert.equal(autoAudit.status, 'active', 'auto-fallback must keep the profile audit clean without an explicit env');
}

