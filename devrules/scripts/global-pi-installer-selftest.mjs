#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const templateRoot = path.resolve(scriptDir, '..');
const installer = path.join(scriptDir, 'global-devrules.mjs');

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [installer, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      const result = { code, stdout, stderr };
      if (code === 0) resolve(result);
      else reject(Object.assign(new Error(`installer exited ${code}`), result));
    });
  });
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-installer-'));
  const piHome = path.join(tempRoot, 'pi-home');
  const environment = { ...process.env, DEVRULES_TEMPLATE_ROOT: templateRoot };
  const common = ['--surface', 'pi', '--pi-home', piHome, '--json'];
  try {
    await fs.mkdir(piHome, { recursive: true });
    const agentsSentinel = '# Existing Pi guidance\n\nKeep Pi user guidance.\n';
    const settingsSentinel = `${JSON.stringify({ theme: 'dark', defaultProjectTrust: 'ask' }, null, 2)}\n`;
    await fs.writeFile(path.join(piHome, 'AGENTS.md'), agentsSentinel, 'utf8');
    await fs.writeFile(path.join(piHome, 'settings.json'), settingsSentinel, 'utf8');

    const dryRun = JSON.parse((await run(['install', ...common], environment)).stdout);
    assert.equal(dryRun.status, 'dry-run');
    assert.equal(await fs.readFile(path.join(piHome, 'AGENTS.md'), 'utf8'), agentsSentinel);
    assert.equal(await fs.readFile(path.join(piHome, 'settings.json'), 'utf8'), settingsSentinel);

    const applied = JSON.parse((await run(['install', ...common, '--apply'], environment)).stdout);
    assert.equal(applied.status, 'pass');
    const installedAgents = await fs.readFile(path.join(piHome, 'AGENTS.md'), 'utf8');
    assert.match(installedAgents, /Keep Pi user guidance\./);
    assert.match(installedAgents, /thin host adapter/);
    assert.match(installedAgents, /devrules routing query/);
    assert.match(installedAgents, /A no-match result stays silent/);
    assert.match(installedAgents, /Project Trust is not a sandbox/);
    const installedSettings = JSON.parse(await fs.readFile(path.join(piHome, 'settings.json'), 'utf8'));
    assert.equal(installedSettings.theme, 'dark');
    assert.equal(installedSettings.defaultProjectTrust, 'ask');
    assert.ok(installedSettings.skills.some((entry) => entry.startsWith('!') && entry.endsWith('/.agents/skills/**')));
    const extensionRoot = path.join(piHome, 'extensions', 'devrules');
    const extensionPath = path.join(extensionRoot, 'index.ts');
    assert.equal(
      normalizeNewlines(await fs.readFile(extensionPath, 'utf8')),
      normalizeNewlines(await fs.readFile(path.join(templateRoot, 'hooks', 'pi-global-extension-index.ts'), 'utf8')),
    );
    assert.equal(
      normalizeNewlines(await fs.readFile(path.join(extensionRoot, 'pi-global-routing-extension.ts'), 'utf8')),
      normalizeNewlines(await fs.readFile(path.join(templateRoot, 'hooks', 'pi-global-routing-extension.ts'), 'utf8')),
    );
    assert.equal(
      normalizeNewlines(await fs.readFile(path.join(extensionRoot, 'goal', 'state-machine.mjs'), 'utf8')),
      normalizeNewlines(await fs.readFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'goal', 'state-machine.mjs'), 'utf8')),
    );
    assert.equal(
      normalizeNewlines(await fs.readFile(path.join(extensionRoot, 'side-inquiry', 'contract.mjs'), 'utf8')),
      normalizeNewlines(await fs.readFile(path.join(templateRoot, 'scripts', 'devrules-lib', 'side-inquiry', 'contract.mjs'), 'utf8')),
    );
    const marker = JSON.parse(await fs.readFile(path.join(extensionRoot, '.devrules-managed.json'), 'utf8'));
    assert.equal(marker.managedBy, 'devrules/pi-global-extension');
    const sourceIdentity = JSON.parse(await fs.readFile(path.join(templateRoot, 'template.json'), 'utf8'));
    assert.equal(marker.sourceVersion, sourceIdentity.version);
    assert.equal(marker.sourceRevision, sourceIdentity.revision);
    assert.match(marker.sourceDigest, /^[a-f0-9]{64}$/);

    const listProjectedFiles = async (dir, prefix = '') => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const files = [];
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.isDirectory()) files.push(...await listProjectedFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`));
        else files.push(`${prefix}${entry.name}`);
      }
      return files;
    };
    const importPattern = /(?:import|export)[^'";]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    for (const projected of await listProjectedFiles(extensionRoot)) {
      if (!/\.(?:mjs|ts)$/.test(projected)) continue;
      const text = await fs.readFile(path.join(extensionRoot, projected), 'utf8');
      const base = path.posix.dirname(projected);
      for (const match of text.matchAll(importPattern)) {
        const specifier = match[1] || match[2] || match[3];
        if (!specifier || !specifier.startsWith('.')) continue;
        const resolved = path.posix.normalize(path.posix.join(base, specifier));
        const candidates = [resolved, `${resolved}.mjs`, `${resolved}.ts`, `${resolved}/index.mjs`, `${resolved}/index.ts`];
        assert.ok(
          await Promise.any(candidates.map(async (candidate) => {
            await fs.access(path.join(extensionRoot, candidate));
            return true;
          })).then(() => true, () => false),
          `projected Pi extension file ${projected} imports missing module ${specifier}; declare the resource closure in its modules/<id>/module.json manifest`,
        );
      }
    }

    const idempotent = JSON.parse((await run(['install', ...common, '--apply'], environment)).stdout);
    assert.deepEqual(idempotent.actions, []);
    const audit = JSON.parse((await run(['audit', ...common], environment)).stdout);
    assert.equal(audit.status, 'pass');
    const sourceDigestCheck = audit.checks.find((check) => check.name === 'pi-extension-source-digest');
    assert.equal(sourceDigestCheck?.ok, true);
    assert.match(sourceDigestCheck.detail, /configured source v\d+\.\d+\.\d+ revision \d+/);
    assert.match(sourceDigestCheck.detail, /installed marker v\d+\.\d+\.\d+ revision \d+/);
    assert.match(sourceDigestCheck.detail, /observed installed bytes digest [a-f0-9]{64}/);
    assert.match(sourceDigestCheck.detail, /does not prove Git commit or release inclusion/);

    const markerPath = path.join(extensionRoot, '.devrules-managed.json');
    const legacyMarker = { ...marker };
    delete legacyMarker.sourceVersion;
    delete legacyMarker.sourceRevision;
    await fs.writeFile(markerPath, `${JSON.stringify(legacyMarker, null, 2)}\n`, 'utf8');
    let legacyMarkerFailure;
    try {
      await run(['audit', ...common], environment);
    } catch (error) {
      legacyMarkerFailure = error;
    }
    assert.ok(legacyMarkerFailure, 'an older marker without source version provenance must be reported as stale');
    const legacyDetail = JSON.parse(legacyMarkerFailure.stdout).checks
      .find((check) => check.name === 'pi-extension-source-digest')?.detail || '';
    assert.match(legacyDetail, /installed marker version\/revision not recorded/);
    assert.match(legacyDetail, /observed installed bytes digest [a-f0-9]{64}/);
    const upgradedMarker = JSON.parse((await run(['install', ...common, '--apply'], environment)).stdout);
    assert.ok(upgradedMarker.actions.some((action) => action.path === extensionRoot && action.kind === 'replace-directory'));

    await fs.writeFile(extensionPath, '// stale Pi extension\n', 'utf8');
    let driftFailure;
    try {
      await run(['audit', ...common], environment);
    } catch (error) {
      driftFailure = error;
    }
    assert.ok(driftFailure, 'Pi extension drift must fail audit');
    assert.equal(
      JSON.parse(driftFailure.stdout).checks.find((check) => check.name === 'pi-routing-extension')?.ok,
      false,
    );
    assert.equal(
      JSON.parse(driftFailure.stdout).checks.find((check) => check.name === 'pi-extension-source-digest')?.ok,
      false,
    );
    const driftDetail = JSON.parse(driftFailure.stdout).checks
      .find((check) => check.name === 'pi-extension-source-digest')?.detail || '';
    assert.match(driftDetail, /declared digest [a-f0-9]{64}/);
    assert.match(driftDetail, /observed installed bytes digest [a-f0-9]{64}/);
    assert.notEqual(
      driftDetail.match(/configured source v[\d.]+ revision \d+ digest ([a-f0-9]{64})/)?.[1],
      driftDetail.match(/observed installed bytes digest ([a-f0-9]{64})/)?.[1],
      'audit must show when marker provenance claims expected bytes but installed files differ',
    );
    const repaired = JSON.parse((await run(['install', ...common, '--apply'], environment)).stdout);
    assert.ok(repaired.actions.some((action) => action.path === extensionRoot && action.kind === 'replace-directory'));

    const incompleteHome = path.join(tempRoot, 'incomplete-pi-home');
    await fs.mkdir(incompleteHome, { recursive: true });
    const incompleteAgents = '# User text\n\n<!-- DEVRULES:PI-GLOBAL-ENTRY-START -->\n';
    await fs.writeFile(path.join(incompleteHome, 'AGENTS.md'), incompleteAgents, 'utf8');
    let incompleteFailure;
    try {
      await run(['install', '--surface', 'pi', '--pi-home', incompleteHome, '--apply', '--json'], environment);
    } catch (error) {
      incompleteFailure = error;
    }
    assert.ok(incompleteFailure, 'an incomplete Pi managed block must stop installation');
    assert.match(incompleteFailure.stderr, /incomplete devrules managed block/);
    assert.equal(await fs.readFile(path.join(incompleteHome, 'AGENTS.md'), 'utf8'), incompleteAgents);

    const unownedHome = path.join(tempRoot, 'unowned-pi-home');
    const unownedExtension = path.join(unownedHome, 'extensions', 'devrules', 'custom.ts');
    await fs.mkdir(path.dirname(unownedExtension), { recursive: true });
    await fs.writeFile(unownedExtension, '// user-owned extension\n', 'utf8');
    let unownedFailure;
    try {
      await run(['install', '--surface', 'pi', '--pi-home', unownedHome, '--apply', '--json'], environment);
    } catch (error) {
      unownedFailure = error;
    }
    assert.ok(unownedFailure, 'an unowned Pi extension directory must not be replaced');
    assert.match(unownedFailure.stderr, /Refusing to replace unowned Pi extension directory/);
    assert.equal(await fs.readFile(unownedExtension, 'utf8'), '// user-owned extension\n');

    process.stdout.write('global Pi installer selftest: PASS\n');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`global Pi installer selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
