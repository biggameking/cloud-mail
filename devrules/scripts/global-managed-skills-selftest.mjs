#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditGlobalManagedSkills,
  planGlobalManagedSkills,
  readEnabledGlobalSkills,
} from './devrules-lib/global-managed-skills.mjs';

async function write(target, content) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, content, 'utf8');
}

async function writeJson(target, value) {
  await write(target, `${JSON.stringify(value, null, 2)}\n`);
}

async function apply(actions) {
  for (const action of actions) await write(action.path, action.content);
}

function manifest(skills) {
  return { schemaVersion: 1, skills };
}

function digestText(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function skill(id, enabledSince, surfaces, extra = {}) {
  return {
    id,
    defaultEnabled: true,
    enabledSince,
    surfaces,
    files: ['SKILL.md'],
    ...extra,
  };
}

function skillModule(skillValue, index) {
  const moduleId = index === 0 || !/^duplicate$/.test(skillValue.id)
    ? skillValue.id
    : `duplicate-owner-${index}`;
  return {
    schemaVersion: 1,
    id: moduleId,
    revision: 1,
    archetypes: ['skill'],
    owner: `templates/global-skills/${skillValue.id}`,
    summary: `Managed test Skill ${skillValue.id}`,
    provides: { capabilities: [] },
    requires: { modules: [], capabilities: [], optionalCapabilities: ['skills.dispatch@1'] },
    resources: [{
      id: 'skill-assets', kind: 'skill', mode: 'set',
      source: `templates/global-skills/${skillValue.id}`, files: skillValue.files,
    }],
    projections: Object.fromEntries(skillValue.surfaces.map((surface) => [surface, {
      strategy: 'resource', channel: 'managed-skill', distribution: 'default', capabilities: [],
      requiredEvents: [], requiresModules: [], requiresCapabilities: [],
      resources: [{ resource: 'skill-assets', target: skillValue.id }], limitations: [],
    }])),
    activation: { mode: 'on-demand', routes: [], commands: [], capabilities: [] },
    policy: {
      effects: ['local-read'], credentials: 'none', credentialRefs: [], dataEgress: 'none',
      globalMutation: 'installer-only', background: 'forbidden',
    },
    conformance: {
      minimumEvidenceLevel: 'E2', fixtures: ['test:scripts/global-managed-skills-selftest.mjs'],
    },
    interfaces: {
      skill: {
        id: skillValue.id,
        resource: 'skill-assets',
        defaultEnabled: skillValue.defaultEnabled,
        enabledSince: skillValue.enabledSince,
        surfaces: skillValue.surfaces,
        files: skillValue.files,
        ...(skillValue.legacyFileDigests ? { legacyFileDigests: skillValue.legacyFileDigests } : {}),
      },
    },
    compatibility: { aliases: [], conflicts: [], supersedes: [] },
    origin: {
      kind: 'devrules-native', source: `devrules:${moduleId}`, sourceRevision: 'revision:1',
      reviewedAt: '2026-08-20', evidenceRefs: ['test:scripts/global-managed-skills-selftest.mjs'],
    },
  };
}

async function writeSkillAuthority(skills, templateDelegatedSkillIds = []) {
  await fs.rm(path.join(templateRoot, 'modules'), { recursive: true, force: true });
  for (const [index, value] of skills.entries()) {
    const module = skillModule(value, index);
    await writeJson(path.join(templateRoot, 'modules', module.id, 'module.json'), module);
  }
  await writeJson(manifestPath, manifest([...skills].sort((left, right) => left.id.localeCompare(right.id))));
  await writeJson(path.join(templateRoot, 'registry', 'skills-bundle-authority.json'), {
    templateDelegatedSkillIds,
  });
}

function relativePortable(from, to) {
  return path.relative(from, to).split(path.sep).join('/');
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-managed-skills-'));
const templateRoot = path.join(tempRoot, 'template');
const codexHome = path.join(tempRoot, 'codex-home');
const cursorHome = path.join(tempRoot, 'cursor-home');
const manifestPath = path.join(templateRoot, 'templates', 'global-skills', 'manifest.json');

try {
  await writeJson(path.join(templateRoot, 'template.json'), { version: '1.5.0' });
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
  ]);
  await write(path.join(templateRoot, 'templates', 'global-skills', 'default-alpha', 'SKILL.md'), '# alpha\n');
  await write(path.join(templateRoot, 'templates', 'global-skills', 'future-beta', 'SKILL.md'), '# beta\n');
  await write(path.join(templateRoot, 'templates', 'global-skills', 'disabled-gamma', 'SKILL.md'), '# gamma\n');

  assert.deepEqual(
    (await readEnabledGlobalSkills(templateRoot, 'codex')).map((entry) => entry.id),
    ['default-alpha'],
    'only default-enabled skills whose threshold is met should activate',
  );
  assert.deepEqual(
    (await readEnabledGlobalSkills(templateRoot, 'cursor')).map((entry) => entry.id),
    ['default-alpha'],
    'surface targeting must be declarative',
  );
  assert.deepEqual(
    await readEnabledGlobalSkills(templateRoot, 'claude-code'),
    [],
    'an unsupported target for a valid surface should produce no skill actions',
  );

  const bundleDelegated = skill('bundle-delta', '1.0.0', ['codex'], { defaultEnabled: true });
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
    bundleDelegated,
  ], ['bundle-delta']);
  await write(path.join(templateRoot, 'templates', 'global-skills', 'bundle-delta', 'SKILL.md'), '# template copy\n');
  await assert.rejects(
    readEnabledGlobalSkills(templateRoot, 'codex'),
    /Bundle-delegated managed skill bundle-delta must set defaultEnabled=false/,
    'a bundle-owned Skill must never also activate through the template installer',
  );

  bundleDelegated.defaultEnabled = false;
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
    bundleDelegated,
  ], ['bundle-delta']);
  const delegatedHome = path.join(tempRoot, 'bundle-delegated-home');
  const delegatedProjection = path.join(delegatedHome, 'skills', 'bundle-delta', 'SKILL.md');
  await write(delegatedProjection, '# authoritative bundle projection\n');
  const delegatedActions = [];
  await planGlobalManagedSkills(templateRoot, delegatedHome, 'codex', delegatedActions);
  assert.equal(
    delegatedActions.some((action) => action.path.startsWith(path.dirname(delegatedProjection))),
    false,
    'the template installer must not claim or update a bundle-owned projection',
  );
  assert.equal(await fs.readFile(delegatedProjection, 'utf8'), '# authoritative bundle projection\n');
  await fs.rm(path.join(templateRoot, 'templates', 'global-skills', 'bundle-delta'), { recursive: true, force: true });
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
  ]);

  const initialActions = [];
  await planGlobalManagedSkills(templateRoot, codexHome, 'codex', initialActions);
  assert.deepEqual(
    initialActions.map((action) => relativePortable(codexHome, action.path)),
    [
      'skills/default-alpha/SKILL.md',
      'skills/default-alpha/.devrules-managed.json',
    ],
    'the installer must enumerate the manifest rather than a hard-coded skill id',
  );
  await apply(initialActions);
  assert.equal((await auditGlobalManagedSkills(templateRoot, codexHome, 'codex')).every((check) => check.ok), true);

  const relocatedHome = path.join(tempRoot, 'relocated-home');
  const relocatedSkills = path.join(tempRoot, 'relocated-skills');
  await fs.mkdir(relocatedHome, { recursive: true });
  await fs.mkdir(relocatedSkills, { recursive: true });
  await fs.symlink(
    relocatedSkills,
    path.join(relocatedHome, 'skills'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  const resolvedRelocatedSkills = await fs.realpath(relocatedSkills);
  const relocatedActions = [];
  await planGlobalManagedSkills(templateRoot, relocatedHome, 'codex', relocatedActions);
  assert.deepEqual(
    relocatedActions.map((action) => relativePortable(resolvedRelocatedSkills, action.path)),
    [
      'default-alpha/SKILL.md',
      'default-alpha/.devrules-managed.json',
    ],
    'a relocated skills root must write through its resolved directory rather than the link path',
  );
  await apply(relocatedActions);
  assert.equal((await auditGlobalManagedSkills(templateRoot, relocatedHome, 'codex')).every((check) => check.ok), true);

  const nestedLinkHome = path.join(tempRoot, 'nested-link-home');
  await fs.mkdir(path.join(nestedLinkHome, 'skills'), { recursive: true });
  await fs.symlink(
    relocatedSkills,
    path.join(nestedLinkHome, 'skills', 'default-alpha'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await assert.rejects(
    planGlobalManagedSkills(templateRoot, nestedLinkHome, 'codex', []),
    /Refusing to manage skill through a symbolic link/,
    'nested skill links must remain blocked even when root relocation is supported',
  );

  const alphaMarkerPath = path.join(codexHome, 'skills', 'default-alpha', '.devrules-managed.json');
  const alphaMarker = JSON.parse(await fs.readFile(alphaMarkerPath, 'utf8'));
  delete alphaMarker.enabledSince;
  await writeJson(alphaMarkerPath, alphaMarker);
  const legacyMarkerUpgrade = [];
  await planGlobalManagedSkills(templateRoot, codexHome, 'codex', legacyMarkerUpgrade);
  assert.deepEqual(
    legacyMarkerUpgrade.map((action) => relativePortable(codexHome, action.path)),
    ['skills/default-alpha/.devrules-managed.json'],
    'a valid marker from the prior schema must upgrade in place without being treated as foreign',
  );
  await apply(legacyMarkerUpgrade);

  const repeated = [];
  await planGlobalManagedSkills(templateRoot, codexHome, 'codex', repeated);
  assert.deepEqual(repeated, [], 'manifest-driven installation must be idempotent');

  await writeJson(path.join(templateRoot, 'template.json'), { version: '2.0.0' });
  const upgraded = [];
  await planGlobalManagedSkills(templateRoot, codexHome, 'codex', upgraded);
  assert.deepEqual(
    upgraded.map((action) => relativePortable(codexHome, action.path)),
    [
      'skills/future-beta/SKILL.md',
      'skills/future-beta/.devrules-managed.json',
    ],
    'crossing enabledSince must automatically install the newly eligible skill',
  );

  const legacyRunHome = path.join(tempRoot, 'legacy-run-home');
  const legacyRunSkill = '# legacy run-game-production\n';
  const legacyRunRoute = '{"schemaVersion":1,"positive":["legacy queue"]}\n';
  const currentRunSkill = '# governed run-game-production v3\n';
  const currentRunRoute = '{"schemaVersion":1,"positive":["player-visible convergence"]}\n';
  const runSkill = skill('run-game-production', '1.0.0', ['codex', 'claude-code'], {
    files: ['SKILL.md', 'route-hints.json'],
    legacyFileDigests: {
      'SKILL.md': [digestText(legacyRunSkill)],
      'route-hints.json': [digestText(legacyRunRoute)],
    },
  });
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
    runSkill,
  ]);
  await write(path.join(templateRoot, 'templates', 'global-skills', 'run-game-production', 'SKILL.md'), currentRunSkill);
  await write(path.join(templateRoot, 'templates', 'global-skills', 'run-game-production', 'route-hints.json'), currentRunRoute);
  await write(path.join(legacyRunHome, 'skills', 'run-game-production', 'SKILL.md'), legacyRunSkill);
  await write(path.join(legacyRunHome, 'skills', 'run-game-production', 'route-hints.json'), legacyRunRoute);
  const legacyAdoption = [];
  await planGlobalManagedSkills(templateRoot, legacyRunHome, 'codex', legacyAdoption);
  assert.deepEqual(
    legacyAdoption.map((action) => relativePortable(legacyRunHome, action.path)),
    [
      'skills/default-alpha/SKILL.md',
      'skills/default-alpha/.devrules-managed.json',
      'skills/future-beta/SKILL.md',
      'skills/future-beta/.devrules-managed.json',
      'skills/run-game-production/SKILL.md',
      'skills/run-game-production/route-hints.json',
      'skills/run-game-production/.devrules-managed.json',
    ],
    'approved old run-game-production digests must converge to the governed v3 package',
  );
  await apply(legacyAdoption);
  assert.equal(
    await fs.readFile(path.join(legacyRunHome, 'skills', 'run-game-production', 'SKILL.md'), 'utf8'),
    currentRunSkill,
  );
  assert.equal((await auditGlobalManagedSkills(templateRoot, legacyRunHome, 'codex')).every((check) => check.ok), true);
  await fs.rm(path.join(templateRoot, 'templates', 'global-skills', 'run-game-production'), { recursive: true, force: true });
  await writeSkillAuthority([
    skill('default-alpha', '1.2.0', ['codex', 'cursor']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
  ]);

  const conflictHome = path.join(tempRoot, 'conflict-home');
  await write(path.join(conflictHome, 'skills', 'default-alpha', 'SKILL.md'), '# user content\n');
  await assert.rejects(
    planGlobalManagedSkills(templateRoot, conflictHome, 'codex', []),
    /Unmanaged skill conflicts with devrules asset/,
  );
  assert.equal(
    await fs.readFile(path.join(conflictHome, 'skills', 'default-alpha', 'SKILL.md'), 'utf8'),
    '# user content\n',
    'planning a conflict must not overwrite user content',
  );

  await writeSkillAuthority([
    skill('unsafe-path', '1.0.0', ['codex'], { files: ['../outside.md'] }),
  ]);
  await assert.rejects(
    readEnabledGlobalSkills(templateRoot, 'codex'),
    /invalid item|safe relative path/,
  );

  await write(path.join(templateRoot, 'templates', 'global-skills', 'duplicate', 'SKILL.md'), '# duplicate\n');
  await writeSkillAuthority([
    skill('duplicate', '1.0.0', ['codex']),
    skill('duplicate', '1.0.0', ['codex']),
  ]);
  await assert.rejects(
    readEnabledGlobalSkills(templateRoot, 'codex'),
    /multiple module owners/,
  );
  await fs.rm(path.join(templateRoot, 'templates', 'global-skills', 'duplicate'), { recursive: true, force: true });

  await writeSkillAuthority([
    skill('default-alpha', '1.0.0', ['codex']),
  ]);
  await assert.rejects(
    readEnabledGlobalSkills(templateRoot, 'codex'),
    /asset directories differ: undeclared=disabled-gamma,future-beta/,
    'an asset directory without a declaration must fail closed',
  );

  await writeSkillAuthority([
    skill('default-alpha', '1.0.0', ['codex']),
    skill('future-beta', '2.0.0', ['codex']),
    skill('disabled-gamma', '1.0.0', ['codex'], { defaultEnabled: false }),
    skill('missing-delta', '3.0.0', ['codex']),
  ]);
  await assert.rejects(
    readEnabledGlobalSkills(templateRoot, 'codex'),
    /missing-delta|is missing/,
    'a declaration without an asset directory must fail closed',
  );

  process.stdout.write('global managed skills selftest: PASS\n');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
