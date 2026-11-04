import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function testSkillsInventory(tempRoot, { runJson, write, TEMPLATE_ROOT }) {
  const fixtureHome = path.join(tempRoot, 'inventory-home');
  const authorityRoot = path.join(fixtureHome, '.claude', 'skills');
  const canonicalSkill = path.join(authorityRoot, 'shared-skill');
  await write(
    path.join(canonicalSkill, 'SKILL.md'),
    [
      '---',
      'name: shared-skill',
      'description: >',
      '  Diagnose shared agent workflows',
      '  without loading every skill body.',
      '---',
      '# Shared Skill',
      '',
    ].join('\n'),
  );
  await write(path.join(canonicalSkill, 'references', 'guide.md'), 'canonical guide\n');
  const syncConflictPath = path.join(canonicalSkill, 'references', 'guide-NSConflict-fixture.md');
  await write(syncConflictPath, 'cloud sync conflict copy\n');
  const nutstoreConflictPath = path.join(
    canonicalSkill,
    'references',
    'guide-冲突-测试设备_Win11.md',
  );
  await write(nutstoreConflictPath, 'nutstore conflict copy with distinct content\n');
  await fs.mkdir(path.join(fixtureHome, '.agents', 'skills'), { recursive: true });
  await fs.symlink(canonicalSkill, path.join(fixtureHome, '.agents', 'skills', 'shared-skill'));
  await write(
    path.join(fixtureHome, '.cursor', 'skills', 'shared-skill', 'SKILL.md'),
    [
      '---',
      'name: shared-skill',
      'description: Divergent Cursor copy.',
      '---',
      '# Divergent',
      '',
    ].join('\n'),
  );
  await fs.mkdir(path.join(fixtureHome, '.gemini', 'skills'), { recursive: true });
  await fs.symlink(
    path.join(fixtureHome, 'missing-skill'),
    path.join(fixtureHome, '.gemini', 'skills', 'broken-skill'),
  );

  const env = {
    ...process.env,
    HOME: fixtureHome,
    USERPROFILE: fixtureHome,
    DEVRULES_DEVICE_ID: 'fixture-device',
    DEVRULES_SKILLS_TRANSACTION_ROOT: path.join(tempRoot, 'skill-transactions'),
    DEVRULES_CODEX_DATA_SKILLS: path.join(tempRoot, 'inventory-codex-data-skills'),
    DEVRULES_PROJECT_ROOT: path.join(tempRoot, 'inventory-project'),
    DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
    DEVRULES_SKILLS_BUNDLE_REPO: '',
  };
  const location = await runJson(['skills', 'location', 'show', '--json'], env);
  assert.equal(location.authorityRoot, authorityRoot.split(path.sep).join('/'));
  assert.equal(location.source, 'default-claude-home');
  assert.equal(location.exists, true);
  assert.equal(location.realPath, (await fs.realpath(authorityRoot)).split(path.sep).join('/'));

  const audit = await runJson(['skills', 'audit', '--json'], env);
  assert.equal(audit.status, 'fail');
  assert.equal(audit.authorityRoot, authorityRoot.split(path.sep).join('/'));
  assert.equal(audit.summary.uniqueSkills, 1);
  assert.equal(audit.summary.definitions, 3);
  assert.equal(audit.summary.conflicts, 1);
  assert.equal(audit.summary.brokenLinks, 1);
  assert.equal(audit.summary.syncConflictArtifacts, 2);
  assert.equal(audit.summary.globalDefinitions, 1);
  assert.equal(audit.summary.nonGlobalDefinitions, 2);
  assert.ok(audit.issues.some((issue) => issue.kind === 'sync-conflict-artifact'));
  assert.ok(audit.roots.some((root) => root.surface === 'cursor' && root.exists));
  assert.ok(audit.roots.some((root) => root.surface === 'gemini' && root.exists));
  const authority = audit.definitions.find((definition) => definition.authority && definition.name === 'shared-skill');
  const alias = audit.definitions.find((definition) => definition.surface === 'agents' && definition.name === 'shared-skill');
  assert.equal(authority.description, 'Diagnose shared agent workflows without loading every skill body.');
  assert.equal(authority.scope, 'global');
  assert.equal(authority.digest, alias.digest);
  assert.equal(alias.scope, 'non-global');
  assert.equal(authority.realPath, alias.realPath);
  assert.equal(alias.sourceKind, 'symlink');
  assert.match(authority.digest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(audit.conflicts[0].selectedPath, canonicalSkill.split(path.sep).join('/'));

  const list = await runJson(['skills', 'list', '--json'], env);
  assert.equal(list.totalSkills, 1);
  const sharedSkill = list.skills.find((skill) => skill.name === 'shared-skill');
  assert.equal(sharedSkill.path, canonicalSkill.split(path.sep).join('/'));
  assert.equal(sharedSkill.description, authority.description);
  assert.equal(sharedSkill.scope, 'mixed');
  assert.deepEqual(sharedSkill.scopes, ['global', 'non-global']);
  assert.ok(sharedSkill.sources.some((source) => source.surface === 'agents' && source.scope === 'non-global'));
  assert.ok(sharedSkill.health.issues.includes('divergent definitions across discovery roots'));

  const quarantinePlan = await runJson(['skills', 'conflicts', 'quarantine', '--json'], env);
  assert.equal(quarantinePlan.mode, 'dry-run');
  assert.equal(quarantinePlan.count, 2);
  const quarantined = await runJson(['skills', 'conflicts', 'quarantine', '--apply', '--json'], env);
  assert.equal(quarantined.mode, 'applied');
  await assert.rejects(fs.access(syncConflictPath));
  const remediatedAudit = await runJson(['skills', 'audit', '--json'], env);
  assert.equal(remediatedAudit.summary.syncConflictArtifacts, 0);
  const recoveredConflict = await runJson([
    'skills', 'conflicts', 'recover',
    '--transaction', quarantined.transactionId,
    '--apply',
    '--json',
  ], env);
  assert.equal(recoveredConflict.mode, 'applied');
  assert.equal(await fs.readFile(syncConflictPath, 'utf8'), 'cloud sync conflict copy\n');
  assert.equal(
    await fs.readFile(nutstoreConflictPath, 'utf8'),
    'nutstore conflict copy with distinct content\n',
    'recovery must preserve distinct Nutstore conflict content exactly',
  );
  const requarantined = await runJson(['skills', 'conflicts', 'quarantine', '--apply', '--json'], env);
  assert.equal(requarantined.mode, 'applied');
  const initialConsistency = await runJson(['skills', 'consistency', '--json'], env);
  assert.equal(initialConsistency.status, 'fail');
  assert.ok(initialConsistency.issues.some((issue) => issue.kind === 'bundle-missing'));
  assert.equal(initialConsistency.summary.currentDeviceObserved, false);
  assert.equal(initialConsistency.skillCount, 1);
  const observationPath = path.join(
    authorityRoot,
    '.devrules',
    'observations',
    'fixture-device.json',
  );
  const dryRunObservation = await runJson(['skills', 'observe', '--json'], env);
  assert.equal(dryRunObservation.mode, 'dry-run');
  await assert.rejects(fs.access(observationPath));

  const appliedObservation = await runJson(['skills', 'observe', '--apply', '--json'], env);
  assert.equal(appliedObservation.mode, 'applied');
  assert.equal(appliedObservation.observation.catalogDigest, initialConsistency.catalogDigest);
  const observedConsistency = await runJson(['skills', 'consistency', '--json'], env);
  assert.equal(observedConsistency.status, 'fail');
  assert.equal(observedConsistency.catalogDigest, initialConsistency.catalogDigest);
  assert.equal(observedConsistency.summary.currentDeviceObserved, true);

  const peerPath = path.join(authorityRoot, '.devrules', 'observations', 'peer-device.json');
  await write(peerPath, `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'peer-device',
    observedAt: new Date().toISOString(),
    catalogDigest: observedConsistency.catalogDigest,
    skillCount: observedConsistency.skillCount,
  }, null, 2)}\n`);
  const peerConsistency = await runJson(['skills', 'consistency', '--json'], env);
  assert.equal(peerConsistency.status, 'fail');
  assert.equal(peerConsistency.summary.current, 2);

  await write(peerPath, `${JSON.stringify({
    schemaVersion: 1,
    deviceId: 'peer-device',
    observedAt: new Date().toISOString(),
    catalogDigest: `sha256:${'0'.repeat(64)}`,
    skillCount: observedConsistency.skillCount,
  }, null, 2)}\n`);
  const divergentConsistency = await runJson(['skills', 'consistency', '--json'], env);
  assert.equal(divergentConsistency.status, 'fail');
  assert.equal(divergentConsistency.summary.divergent, 1);
  assert.deepEqual(divergentConsistency.summary.blockingPeerDrift, []);
  const requiredDivergentConsistency = await runJson([
    'skills', 'consistency', '--required-devices', 'peer-device', '--json',
  ], env);
  assert.equal(requiredDivergentConsistency.status, 'fail');
  assert.deepEqual(requiredDivergentConsistency.summary.blockingPeerDrift, [{
    deviceId: 'peer-device', state: 'divergent',
  }]);

  const missingManifest = await runJson(['skills', 'manifest', 'status', '--json'], env);
  assert.equal(missingManifest.status, 'fail');
  assert.ok(missingManifest.issues.some((issue) => issue.kind === 'manifest-missing'));
  const manifestPath = path.join(authorityRoot, '.devrules', 'manifest.json');
  const dryRunSeal = await runJson(['skills', 'manifest', 'seal', '--json'], env);
  assert.equal(dryRunSeal.mode, 'dry-run');
  assert.equal(dryRunSeal.manifest.revision, 1);
  await assert.rejects(fs.access(manifestPath));

  const appliedSeal = await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
  assert.equal(appliedSeal.mode, 'applied');
  assert.equal(appliedSeal.manifest.revision, 1);
  assert.equal(appliedSeal.manifest.skills[0].trust.status, 'review');
  assert.equal(appliedSeal.observation.catalogDigest, appliedSeal.manifest.catalogDigest);
  assert.equal(
    JSON.parse(await fs.readFile(observationPath, 'utf8')).catalogDigest,
    appliedSeal.manifest.catalogDigest,
  );
  const sealedStatus = await runJson(['skills', 'manifest', 'status', '--json'], env);
  assert.equal(sealedStatus.status, 'warn');
  assert.equal(sealedStatus.summary.review, 1);

  const trustResult = await runJson([
    'skills', 'trust', 'set',
    '--skill', 'shared-skill',
    '--status', 'trusted',
    '--reason', 'fixture reviewed',
    '--apply',
    '--json',
  ], env);
  assert.equal(trustResult.status, 'trusted');
  assert.equal(trustResult.revision, 2);
  const provenanceResult = await runJson([
    'skills', 'provenance', 'set',
    '--skill', 'shared-skill',
    '--kind', 'git',
    '--locator', 'https://example.com/skills.git',
    '--ref', 'v1.0.0',
    '--apply',
    '--json',
  ], env);
  assert.equal(provenanceResult.provenance.kind, 'git');
  assert.equal(provenanceResult.revision, 3);
  const trustedStatus = await runJson(['skills', 'manifest', 'status', '--json'], env);
  assert.equal(trustedStatus.status, 'pass');
  assert.equal(trustedStatus.summary.trusted, 1);

  await write(path.join(canonicalSkill, 'references', 'guide.md'), 'changed guide\n');
  const driftedStatus = await runJson(['skills', 'manifest', 'status', '--json'], env);
  assert.equal(driftedStatus.status, 'fail');
  assert.ok(driftedStatus.issues.some((issue) => issue.kind === 'manifest-drift'));
  const dormantRoute = await runJson([
    'skills', 'route', '--query', 'read this article', '--json',
  ], env);
  assert.equal(dormantRoute.count, 0, 'an inactive cold Skill must not auto-activate');
  const driftIsolatedRoute = await runJson([
    'skills', 'route', '--query', 'use $shared-skill to read this article', '--json',
  ], env);
  assert.equal(driftIsolatedRoute.status, 'degraded');
  assert.deepEqual(driftIsolatedRoute.unavailable, [{
    skillId: 'shared-skill', activation: 'cold', profiles: [], reason: 'sealed-content-drift',
  }]);
  assert.equal(driftIsolatedRoute.count, 0);
  const resealed = await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
  assert.equal(resealed.manifest.revision, 4);
  assert.equal(resealed.manifest.skills[0].trust.status, 'review');
  assert.equal(resealed.manifest.skills[0].provenance.kind, 'git');
  assert.equal(resealed.observation.catalogDigest, resealed.manifest.catalogDigest);
  assert.equal(
    JSON.parse(await fs.readFile(observationPath, 'utf8')).catalogDigest,
    resealed.manifest.catalogDigest,
  );

  const codexSkill = path.join(fixtureHome, '.codex', 'skills', 'shared-skill');
  await write(
    path.join(codexSkill, 'SKILL.md'),
    '---\nname: shared-skill\ndescription: Legacy Codex copy.\n---\n',
  );
  const migrationPlan = await runJson([
    'skills', 'migrate', 'plan',
    '--skill', 'shared-skill',
    '--surface', 'codex',
    '--json',
  ], env);
  assert.equal(migrationPlan.current, false);
  assert.equal(migrationPlan.target, codexSkill.split(path.sep).join('/'));
  assert.ok(migrationPlan.actions.some((action) => action.action === 'backup'));
  const migrationDryRun = await runJson([
    'skills', 'migrate', 'apply',
    '--skill', 'shared-skill',
    '--surface', 'codex',
    '--json',
  ], env);
  assert.equal(migrationDryRun.mode, 'dry-run');
  assert.equal((await fs.lstat(codexSkill)).isDirectory(), true);

  const migration = await runJson([
    'skills', 'migrate', 'apply',
    '--skill', 'shared-skill',
    '--surface', 'codex',
    '--apply',
    '--json',
  ], env);
  assert.equal(migration.mode, 'applied');
  assert.equal((await fs.lstat(codexSkill)).isSymbolicLink(), true);
  assert.equal(await fs.realpath(codexSkill), await fs.realpath(canonicalSkill));
  assert.equal((await fs.stat(migration.backup)).isDirectory(), true);

  const recoveryDryRun = await runJson([
    'skills', 'migrate', 'recover',
    '--transaction', migration.transactionId,
    '--json',
  ], env);
  assert.equal(recoveryDryRun.mode, 'dry-run');
  const recovery = await runJson([
    'skills', 'migrate', 'recover',
    '--transaction', migration.transactionId,
    '--apply',
    '--json',
  ], env);
  assert.equal(recovery.mode, 'applied');
  assert.equal((await fs.lstat(codexSkill)).isDirectory(), true);
  assert.match(await fs.readFile(path.join(codexSkill, 'SKILL.md'), 'utf8'), /Legacy Codex copy/);

  const overriddenRoot = path.join(tempRoot, 'explicit-authority');
  await write(
    path.join(overriddenRoot, 'explicit-skill', 'SKILL.md'),
    '---\nname: explicit-skill\ndescription: Explicit authority.\n---\n',
  );
  const overriddenLocation = await runJson(['skills', 'location', 'show', '--json'], {
    ...env,
    DEVRULES_SKILLS_ROOT: overriddenRoot,
  });
  assert.equal(overriddenLocation.authorityRoot, overriddenRoot.split(path.sep).join('/'));
  assert.equal(overriddenLocation.source, 'environment');
}

