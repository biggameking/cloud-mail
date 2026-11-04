#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { builtinRouteHints } from '../hooks/skill-dispatch.mjs';

const execFileAsync = promisify(execFile);
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_ROOT = path.resolve(SCRIPT_DIR, '..');
const CLI = path.join(SCRIPT_DIR, 'devrules.mjs');

const BUILTIN = builtinRouteHints();
const MIGRATABLE = Object.keys(BUILTIN).filter((skillId) => ['code-reviewer', 'agent-reach', 'frontend-design'].includes(skillId));
assert.equal(MIGRATABLE.length, 3, 'fixture skills must exist in the builtin route table');

async function runJson(args, env) {
  const { stdout } = await execFileAsync(process.execPath, [CLI, ...args], {
    encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
  });
  return JSON.parse(stdout);
}

async function write(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-route-migrate-'));
  try {
    const fixtureHome = path.join(tempRoot, 'migrate-home');
    const authorityRoot = path.join(fixtureHome, '.claude', 'skills');
    const env = {
      ...process.env,
      HOME: fixtureHome,
      USERPROFILE: fixtureHome,
      DEVRULES_CODEX_PLUGIN_SKILLS_ROOTS: '',
      DEVRULES_DEVICE_ID: 'migrate-device',
      DEVRULES_SKILLS_PROFILE_STATE: path.join(tempRoot, 'profile-state.json'),
      DEVRULES_SKILLS_PROFILE_BACKUP_ROOT: path.join(tempRoot, 'profile-backups'),
      DEVRULES_SKILLS_AUTHORITY_BACKUP_ROOT: path.join(tempRoot, 'authority-backups'),
      DEVRULES_SKILLS_TRANSACTION_ROOT: path.join(tempRoot, 'profile-transactions'),
      DEVRULES_TEMPLATE_ROOT: TEMPLATE_ROOT,
    };
    for (const skillId of MIGRATABLE) {
      const directory = skillId === 'frontend-design' ? 'jax-frontend-design' : skillId;
      await write(
        path.join(authorityRoot, directory, 'SKILL.md'),
        `---\nname: ${skillId}\ndescription: Fixture skill for ${skillId}.\n---\n# ${skillId}\n\nBody text.\n`,
      );
    }

    await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
    const profile = await runJson(['skills', 'profile', 'define', '--name', 'migrate-focus', '--skills', MIGRATABLE.join(','), '--apply', '--json'], env);
    assert.equal(profile.mode, 'applied', 'profile define failed');
    await runJson(['skills', 'profile', 'activate', '--profiles', 'migrate-focus', '--apply', '--json'], env);

    // Before migration: index reports builtin hints.
    const before = await runJson(['skills', 'dispatch', 'index', '--json'], env);
    const beforeById = Object.fromEntries((before.skills || []).map((skill) => [skill.skillId, skill]));
    assert.equal(beforeById['code-reviewer']?.hintsSource, 'builtin');

    // Dry-run writes nothing.
    const dry = await runJson(['skills', 'route', 'migrate', '--json'], env);
    assert.equal(dry.status, 'dry-run');
    assert.deepEqual(dry.migrated.sort(), MIGRATABLE.sort());
    const stillClean = await fs.readFile(path.join(authorityRoot, 'code-reviewer', 'SKILL.md'), 'utf8');
    assert.ok(!stillClean.includes('route-positive:'), 'dry-run must not write');

    // Apply writes the hints and remains idempotent.
    const applied = await runJson(['skills', 'route', 'migrate', '--apply', '--json'], env);
    assert.equal(applied.status, 'ok');
    assert.deepEqual(applied.migrated.sort(), MIGRATABLE.sort());
    const migratedMd = await fs.readFile(path.join(authorityRoot, 'code-reviewer', 'SKILL.md'), 'utf8');
    assert.doesNotMatch(migratedMd, /route-positive:/, 'standard SKILL frontmatter must remain free of routing extensions');
    const migratedHints = JSON.parse(await fs.readFile(path.join(authorityRoot, 'code-reviewer', 'route-hints.json'), 'utf8'));
    assert.ok(Array.isArray(migratedHints.positive));
    assert.ok(migratedMd.indexOf('---') === 0, 'frontmatter must stay at the top');
    assert.ok(
      JSON.parse(await fs.readFile(path.join(authorityRoot, 'jax-frontend-design', 'route-hints.json'), 'utf8')).positive.length > 0,
      'migration must follow the sealed manifest relativePath instead of assuming the directory equals skillId',
    );

    const idempotent = await runJson(['skills', 'route', 'migrate', '--apply', '--json'], env);
    assert.equal(idempotent.status, 'ok');
    assert.deepEqual(idempotent.migrated, [], 'second run must skip already-migrated skills');
    assert.deepEqual(idempotent.skipped.sort(), MIGRATABLE.sort());

    // Re-seal after content change, then the index must report the governed sidecar.
    await runJson(['skills', 'manifest', 'seal', '--apply', '--json'], env);
    const after = await runJson(['skills', 'dispatch', 'index', '--json'], env);
    const afterById = Object.fromEntries((after.skills || []).map((skill) => [skill.skillId, skill]));
    assert.equal(afterById['code-reviewer']?.hintsSource, 'sidecar');
    assert.ok(Array.isArray(afterById['code-reviewer']?.route?.positive), 'index must carry the frontmatter route arrays');

    // Golden equivalence: routing via the migrated index equals routing via the
    // builtin table for the same fixture (engine-level comparison).
    const { routeSkillDispatch } = await import('../hooks/skill-dispatch.mjs');
    const goldenIndex = {
      schemaVersion: 1, status: 'ready', catalogDigest: 'sha256:c', profileDigest: 'sha256:p', activeProfiles: ['migrate-focus'],
      skills: (after.skills || []).map((skill) => ({
        skillId: skill.skillId, name: skill.name, description: skill.description,
        instructionPath: skill.instructionPath, trust: skill.trust, activation: skill.activation, profiles: skill.profiles,
        route: skill.route || undefined,
      })),
    };
    const builtinIndex = { ...goldenIndex, skills: goldenIndex.skills.map(({ route, ...skill }) => skill) };
    for (const query of ['review the code diff before merge', '审查这次代码变更', '搜索一下 Pi 官方文档']) {
      const viaFrontmatter = routeSkillDispatch(goldenIndex, query);
      assert.ok(viaFrontmatter, `migrated index must still route: ${query}`);
      const viaBuiltin = routeSkillDispatch(builtinIndex, query);
      const normalize = (receipt) => ({
        status: receipt?.status || 'no-match',
        selected: (receipt?.selected || []).map(({ hintsSource, ...skill }) => skill),
      });
      assert.deepEqual(normalize(viaFrontmatter), normalize(viaBuiltin), `migration changed routing semantics: ${query}`);
    }

    // A dangling destination is occupied; following it would write outside the
    // authority even though stat() reports ENOENT.
    const skillRoot = path.join(authorityRoot, 'code-reviewer');
    const hintsPath = path.join(skillRoot, 'route-hints.json');
    const hintsBefore = await fs.readFile(hintsPath);
    const outsideHints = path.join(tempRoot, 'unowned-route-hints.json');
    await fs.unlink(hintsPath);
    await fs.symlink(outsideHints, hintsPath);
    const dangling = await runJson(['skills', 'route', 'migrate', '--apply', '--json'], env);
    assert.equal(dangling.status, 'partial', 'migration must refuse a dangling destination link');
    assert.ok(dangling.errors.some((error) => /route-hints.*regular file/.test(error)));
    await assert.rejects(fs.stat(outsideHints), { code: 'ENOENT' });
    assert.equal(await fs.readlink(hintsPath), outsideHints);
    await fs.unlink(hintsPath);
    await fs.writeFile(hintsPath, hintsBefore);

    // Manifest membership never grants writes to an outward directory link.
    const parkedRoot = path.join(tempRoot, 'unowned-skill');
    await fs.rename(skillRoot, parkedRoot);
    await fs.symlink(parkedRoot, skillRoot);
    await fs.unlink(path.join(parkedRoot, 'route-hints.json'));
    const escaped = await runJson(['skills', 'route', 'migrate', '--apply', '--json'], env);
    assert.equal(escaped.status, 'partial');
    assert.ok(escaped.errors.some((error) => /escapes.*authority/.test(error)));
    await assert.rejects(fs.stat(path.join(parkedRoot, 'route-hints.json')), { code: 'ENOENT' });
    await fs.unlink(skillRoot);
    await fs.rename(parkedRoot, skillRoot);
    await fs.writeFile(hintsPath, hintsBefore);

    const invalidHome = path.join(tempRoot, 'invalid-route-home');
    await write(
      path.join(invalidHome, '.claude', 'skills', 'invalid-route', 'SKILL.md'),
      '---\nname: invalid-route\ndescription: Invalid route fixture.\nroute-positive: |\n  ([unclosed\n---\n# invalid\n',
    );
    await assert.rejects(
      runJson(['skills', 'manifest', 'seal', '--apply', '--json'], {
        ...env,
        HOME: invalidHome,
        USERPROFILE: invalidHome,
        DEVRULES_SKILLS_PROFILE_STATE: path.join(tempRoot, 'invalid-profile-state.json'),
      }),
      /Cannot seal an authority catalog with scan issues: route\.positive does not compile/,
      'manifest sealing must reject malformed route patterns before they become governed content',
    );

    process.stdout.write('Skills route migrate selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`Skills route migrate selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
