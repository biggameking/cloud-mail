#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildSkillsManifestAudit,
  commandSkillsManifestSeal,
  commandSkillsProvenanceSet,
  commandSkillsTrustSet,
  reconcileMaintainedSkillsManifest,
} from './devrules-lib/skills-manifest.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-manifest-boundary-'));
const authorityRoot = path.join(root, 'skills');
const target = path.join(authorityRoot, '.devrules', 'manifest.json');
const options = {
  env: { ...process.env, HOME: root, USERPROFILE: root, DEVRULES_SKILLS_ROOT: authorityRoot, DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '' },
  deviceId: 'manifest-boundary-test',
  apply: true,
};
const context = { output() {} };
const mutations = [
  ['tree digest', (m) => { m.skills[0].digest = `sha256:${'0'.repeat(64)}`; }],
  ['entry digest', (m) => { m.skills[0].skillMdDigest = `sha256:${'0'.repeat(64)}`; }],
  ['name', (m) => { m.skills[0].name = 'other-name'; }],
  ['path', (m) => { m.skills[0].relativePath = 'other-path'; }],
  ['file count', (m) => { m.skills[0].fileCount += 1; }],
  ['source kind', (m) => { m.skills[0].sourceKind = 'symlink'; }],
  ['deleted entry', (m) => { m.skills = []; }],
  ['added entry', (m) => { m.skills.push({ ...m.skills[0], skillId: 'other', relativePath: 'other' }); }],
];
try {
  await fs.mkdir(path.join(authorityRoot, 'example'), { recursive: true });
  await fs.writeFile(path.join(authorityRoot, 'example', 'SKILL.md'), '---\nname: example\ndescription: Test manifest integrity boundaries.\n---\n\n# Example\n');
  await fs.mkdir(path.join(authorityRoot, 'neighbor'), { recursive: true });
  await fs.writeFile(path.join(authorityRoot, 'neighbor', 'SKILL.md'), '---\nname: neighbor\ndescription: Preserve an unselected legacy closure.\n---\n\n# Neighbor\n');
  await commandSkillsManifestSeal(options, context);
  await commandSkillsProvenanceSet({ ...options, skill: 'example', kind: 'local' }, context);
  await commandSkillsTrustSet({ ...options, skill: 'example', status: 'trusted', reason: 'reviewed fixture' }, context);
  await commandSkillsProvenanceSet({ ...options, skill: 'neighbor', kind: 'local' }, context);
  await commandSkillsTrustSet({ ...options, skill: 'neighbor', status: 'trusted', reason: 'reviewed neighbor' }, context);
  const original = await fs.readFile(target, 'utf8');
  const observationPath = path.join(authorityRoot, '.devrules', 'observations', `${options.deviceId}.json`);
  const originalObservation = await fs.readFile(observationPath, 'utf8');
  assert.equal((await buildSkillsManifestAudit(options)).status, 'pass');

  for (const [label, mutate] of mutations) {
    for (const legacy of [false, true]) {
      const candidate = JSON.parse(original);
      if (legacy) delete candidate.skills[0].sourceKind;
      mutate(candidate);
      const bytes = `${JSON.stringify(candidate)}\n`;
      await fs.writeFile(target, bytes);
      const audit = await buildSkillsManifestAudit(options);
      assert.equal(audit.status, 'fail', `${label}: corrupt catalog must not pass`);
      assert.ok(audit.issues.some(({ kind }) => kind === 'manifest-drift'));
      for (const apply of [false, true]) {
        await assert.rejects(commandSkillsManifestSeal({ ...options, apply }, context), /Sealed Skill manifest/);
        await assert.rejects(commandSkillsManifestSeal({ ...options, apply, skill: 'example' }, context), /Sealed Skill manifest/);
        await assert.rejects(commandSkillsTrustSet({ ...options, apply, skill: 'example', status: 'trusted', reason: 'fixture' }, context), /content drift/);
        await assert.rejects(commandSkillsProvenanceSet({ ...options, apply, skill: 'example', kind: 'local' }, context), /content drift/);
        const reconciled = await reconcileMaintainedSkillsManifest({
          ...options, apply, managedSkillIds: ['example'],
          provenanceLocator: 'https://github.com/fixture/skills.git', provenanceRef: '1'.repeat(40),
        });
        assert.equal(reconciled.status, 'blocked');
        assert.equal(await fs.readFile(target, 'utf8'), bytes, `${label}: refusal must preserve manifest`);
        assert.equal(await fs.readFile(observationPath, 'utf8'), originalObservation, `${label}: refusal must preserve observation`);
      }
    }
  }
  for (const legacy of [false, true]) {
    const candidate = JSON.parse(original);
    if (legacy) delete candidate.skills[0].sourceKind;
    await fs.writeFile(target, `${JSON.stringify(candidate)}\n`);
    assert.equal((await buildSkillsManifestAudit(options)).status, 'pass', 'proven legacy topology stays compatible');
    assert.equal((await commandSkillsManifestSeal(options, context)).mode, 'current');
    assert.equal((await commandSkillsManifestSeal({ ...options, skill: 'example' }, context)).mode, 'current');
  }
  const examplePath = path.join(authorityRoot, 'example', 'SKILL.md');
  const exampleBytes = await fs.readFile(examplePath, 'utf8');
  for (const absentDigest of ['', undefined]) {
    const candidate = JSON.parse(original);
    candidate.skills.find(({ skillId }) => skillId === 'neighbor').skillMdDigest = absentDigest;
    await fs.writeFile(target, `${JSON.stringify(candidate)}\n`);
    assert.equal((await buildSkillsManifestAudit(options)).status, 'pass', 'unchanged whole closure proves missing legacy metadata');
    assert.equal((await commandSkillsManifestSeal(options, context)).mode, 'current');
    await fs.appendFile(examplePath, '\nScoped update.\n');
    const scoped = await commandSkillsManifestSeal({ ...options, skill: 'example' }, context);
    assert.equal(scoped.mode, 'applied');
    const neighbor = scoped.manifest.skills.find(({ skillId }) => skillId === 'neighbor');
    assert.equal(neighbor.trust.status, 'trusted', 'unselected trust remains intact');
    assert.equal(neighbor.skillMdDigest, JSON.parse(original).skills.find(({ skillId }) => skillId === 'neighbor').skillMdDigest);
    assert.equal((await buildSkillsManifestAudit(options)).issues.length, 0);
    await fs.writeFile(examplePath, exampleBytes);
  }
  // A changed whole closure cannot supply an old entry digest by inference.
  const legacy = JSON.parse(original);
  delete legacy.skills[0].skillMdDigest;
  const legacyBytes = `${JSON.stringify(legacy)}\n`;
  await fs.writeFile(target, legacyBytes);
  await fs.appendFile(examplePath, '\nUnproven legacy metadata.\n');
  await assert.rejects(commandSkillsManifestSeal(options, context), /Sealed Skill manifest/);
  assert.equal(await fs.readFile(target, 'utf8'), legacyBytes);
  await fs.writeFile(target, original);
  await fs.writeFile(examplePath, exampleBytes);
  // Changed source bytes are ordinary content drift, not corrupt sealed metadata.
  await fs.appendFile(path.join(authorityRoot, 'example', 'SKILL.md'), '\nReviewed source changes.\n');
  const resealed = await commandSkillsManifestSeal(options, context);
  assert.equal(resealed.mode, 'applied');
  assert.equal(resealed.manifest.skills[0].trust.status, 'review');
  assert.equal((await buildSkillsManifestAudit(options)).issues.length, 0);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('skills manifest boundary selftest: PASS (16 corrupt catalogs, 5 command paths, dry-run/apply, proven legacy metadata, scoped and full content drift)');
