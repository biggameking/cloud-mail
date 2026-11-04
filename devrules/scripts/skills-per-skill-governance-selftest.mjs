#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildAuthoritySnapshot } from './devrules-lib/skills-consistency.mjs';
import {
  buildSkillsManifestAudit,
  commandSkillsManifestSeal,
} from './devrules-lib/skills-manifest.mjs';
import { buildSkillRoute } from './devrules-lib/skills-router.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-per-skill-governance-'));
const claudeHome = path.join(root, '.claude');
const authorityRoot = path.join(claudeHome, 'skills');
// On Windows the resolver prefers USERPROFILE over HOME; isolate both so the
// fixture authority cannot accidentally inspect the real user Skill library.
const env = { ...process.env, HOME: root, USERPROFILE: root, CLAUDE_HOME: claudeHome };

async function writeSkill(skillId, description) {
  const skillRoot = path.join(authorityRoot, skillId);
  await fs.mkdir(skillRoot, { recursive: true });
  await fs.writeFile(path.join(skillRoot, 'SKILL.md'), `---\nname: ${skillId}\ndescription: ${description}\n---\n\n# ${skillId}\n`);
  await fs.writeFile(path.join(skillRoot, 'support.txt'), `${skillId} sealed support\n`);
}

const scopedEnv = { ...env, USERPROFILE: root };

try {
  await writeSkill('healthy-skill', 'Use healthy-skill for an exact healthy routing request.');
  await writeSkill('second-drift', 'Use second-drift for an exact request.');
  await writeSkill('drifted-skill', 'Use drifted-skill for an exact drifted routing request.');
  const snapshot = await buildAuthoritySnapshot({ env: scopedEnv });
  const manifest = {
    schemaVersion: 1,
    sourceId: 'skills-selftest',
    revision: 1,
    catalogDigest: snapshot.catalogDigest,
    skills: snapshot.skills.map((skill) => ({
      ...skill,
      provenance: { kind: 'local', locator: '', ref: '' },
      trust: { status: 'trusted', reason: 'selftest fixture', reviewedAt: new Date().toISOString(), reviewedBy: 'selftest' },
    })),
  };
  await fs.mkdir(path.join(authorityRoot, '.devrules'), { recursive: true });
  await fs.writeFile(path.join(authorityRoot, '.devrules', 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.writeFile(path.join(authorityRoot, 'healthy-skill', 'support.txt'), 'selected change after seal\n');
  await fs.writeFile(path.join(authorityRoot, 'second-drift', 'support.txt'), 'unselected drift\n');
  await fs.writeFile(path.join(authorityRoot, 'drifted-skill', 'support.txt'), 'unselected change after seal\n');

  let sealOutput;
  const scopedSeal = await commandSkillsManifestSeal({
    env: scopedEnv,
    skill: 'healthy-skill',
    apply: true,
    deviceId: 'selftest',
  }, {
    output(result) { sealOutput = result; },
  });
  assert.equal(sealOutput, scopedSeal);
  assert.equal(scopedSeal.mode, 'applied');
  assert.deepEqual(scopedSeal.selection, { skillId: 'healthy-skill' });
  assert.equal(scopedSeal.remainingDrift, true);
  assert.equal(scopedSeal.observation, null);
  assert.equal(scopedSeal.manifest.revision, 2);
  assert.equal(scopedSeal.manifest.skills.find(({ skillId }) => skillId === 'healthy-skill').trust.status, 'review');
  assert.equal(scopedSeal.manifest.skills.find(({ skillId }) => skillId === 'drifted-skill').trust.status, 'trusted');
  await assert.rejects(fs.access(path.join(authorityRoot, '.devrules', 'observations', 'selftest.json')));
  const driftedAudit = await buildSkillsManifestAudit({ env: scopedEnv });
  assert.equal(driftedAudit.status, 'fail');
  assert(driftedAudit.issues.some(({ kind }) => kind === 'manifest-drift'));

  await assert.rejects(
    commandSkillsManifestSeal({ env: scopedEnv, skill: 'missing-skill', apply: true, deviceId: 'selftest' }, { output() {} }),
    /Skill is not present in the authority catalog/,
  );

  const result = await buildSkillRoute('use healthy-skill now', {
    env: scopedEnv,
    statePath: path.join(root, 'missing-profile-state.json'),
  });
  assert.equal(result.status, 'ready');
  assert.equal(result.governanceMode, 'sealed-activation-catalog');
  assert(result.recommendations.some(({ skillId }) => skillId === 'healthy-skill'), JSON.stringify(result));
  assert.deepEqual(result.unavailable, [], 'unselected dormant closure checks are deferred');
  const driftedRoute = await buildSkillRoute('use drifted-skill now', {
    env: scopedEnv, statePath: path.join(root, 'missing-profile-state.json'),
  });
  assert.equal(driftedRoute.status, 'degraded');
  assert(driftedRoute.unavailable.some(({ skillId, reason }) => skillId === 'drifted-skill' && reason === 'sealed-content-drift'));
  assert(!driftedRoute.recommendations.some(({ skillId }) => skillId === 'drifted-skill'));
  const replacements = await buildSkillRoute('use drifted-skill and second-drift now', {
    env: scopedEnv, statePath: path.join(root, 'missing-profile-state.json'), limit: 1,
  });
  assert.equal(replacements.count, 0, 'replacement candidates must also pass full-closure validation');
  assert.equal(replacements.unavailable.length, 2);
  assert.equal(replacements.activationPolicies.explicitOnly, 1);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('skills per-skill governance selftest: PASS');
