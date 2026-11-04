import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { hostCapabilityRegistry, resolveHostCapabilities, validateHostCapabilityRegistry,
  legacyWorkflowHostProfile } from '../../../hooks/host-capability-registry.mjs';
import { cliCommandMetadata, validateCliCommandRegistry } from '../../../scripts/devrules-lib/cli-command-registry.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('canonical host registry exposes only the Hermes guarantees actually implemented', async () => {
  assert.deepEqual(validateHostCapabilityRegistry(), []);
  const config = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json')));
  const registry = hostCapabilityRegistry();
  assert.deepEqual(Object.keys(registry.hosts).filter((id) => id !== 'generic').sort(), [...config.agentSurfaces.supported].sort());
  const profile = legacyWorkflowHostProfile('hermes');
  assert.ok(profile.capabilities.includes('context-injection'));
  assert.ok(profile.capabilities.includes('prompt-routing'));
  assert.ok(!profile.capabilities.includes('completion-gate'));
  assert.ok(!profile.capabilities.includes('skill-dispatch'));
  assert.equal(resolveHostCapabilities('hermes', ['routing.prompt@1']).status, 'pass');
  assert.equal(resolveHostCapabilities('hermes', ['routing.prompt@1'], { minimumEvidenceLevel: 'E3' }).status, 'degraded');
  for (const capability of ['completion.gate@1', 'goal.managed-run@1', 'watcher.mission-supervision@1', 'skills.dispatch@1']) {
    assert.equal(resolveHostCapabilities('hermes', [capability]).status, 'blocked');
  }
});

test('canonical CLI registry resolves Hermes without changing other command owners', () => {
  assert.deepEqual(validateCliCommandRegistry(), []);
  assert.equal(cliCommandMetadata('hermes').exportName, 'runHermesCli');
  assert.equal(cliCommandMetadata('watcher').loader, './devrules-lib/watcher-command.mjs');
  assert.equal(cliCommandMetadata('routing').authorityBoundary, 'repository-routing-catalog');
  assert.equal(cliCommandMetadata('skills').mode, 'legacy');
});

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hermes-registration-')));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  for (const file of ['scripts/devrules.mjs', 'scripts/global-devrules.mjs', 'scripts/devrules-lib/cli-command-registry.mjs']) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.copyFile(path.join(ROOT, file), path.join(root, file));
  }
  await fs.cp(path.join(ROOT, 'integrations/hermes-host'), path.join(root, 'integrations/hermes-host'), {
    recursive: true, filter: (name) => !name.includes('__pycache__') && !name.endsWith('tests'),
  });
  await fs.writeFile(path.join(root, 'always-readme.md'), '# Fixture authority\n');
  // The unrelated Cursor module is not exercised by these delegation fixtures.
  // Its real integration suite is an independent acceptance requirement.
  await fs.writeFile(path.join(root, 'scripts/devrules-lib/global-cursor-safeguard.mjs'), `
export const applyCursorSafeguardActions = async () => {};
export const auditCursorSafeguard = async () => [];
export const planCursorSafeguard = async () => {};
export const publicCursorSafeguardActions = (actions) => actions;
`);
  return root;
}

test('actual main CLI reaches install/audit/remove handler and respects dry-run', async (t) => {
  const root = await fixture(t), home = path.join(root, 'profile');
  const invoke = (...argv) => spawnSync(process.execPath, [path.join(root, 'scripts/devrules.mjs'), 'hermes', ...argv,
    '--hermes-home', home, '--json'], { encoding: 'utf8' });
  let result = invoke('install');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'dry-run');
  await assert.rejects(fs.lstat(home), { code: 'ENOENT' });
  assert.equal(invoke('install', '--apply').status, 0);
  assert.equal(JSON.parse(invoke('audit').stdout).status, 'pass');
  assert.equal(JSON.parse(invoke('remove', '--apply').stdout).installed, false);
});

test('global wrapper manages only an explicitly selected Hermes surface', async (t) => {
  const root = await fixture(t), home = path.join(root, 'profile');
  const { runGlobalDevrulesWrapper } = await import(pathToFileURL(path.join(root, 'scripts/global-devrules.mjs')));
  let output = '', calls = 0;
  const io = { stdout: (text) => { output += text; }, stderr: () => {} };
  const result = await runGlobalDevrulesWrapper(['install', '--surface', 'hermes', '--hermes-home', home, '--json'], io, {
    templateRoot: root, spawnSyncImpl() { throw new Error('must-not-touch-other-hosts'); },
  });
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(output).surface, 'hermes');
  await assert.rejects(fs.lstat(home), { code: 'ENOENT' });
  const options = { templateRoot: root, environment: { HERMES_HOME: home }, spawnSyncImpl(_executable, argv) {
    calls += 1;
    assert.ok(!argv.includes('hermes'));
    return { status: 0, stdout: JSON.stringify({ status: 'pass', command: 'install', actions: [], checks: [] }) };
  } };
  for (const surface of ['pi', 'codex', 'cursor', 'all']) {
    await runGlobalDevrulesWrapper(['install', '--surface', surface, '--json'], io, options);
  }
  assert.equal(calls, 4);
  await assert.rejects(fs.lstat(home), { code: 'ENOENT' });
});


test('existing host and CLI registries load without an optional Hermes package', async (t) => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'hermes-legacy-projection-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const file of ['hooks/host-capability-contract.mjs', 'hooks/host-capability-definitions.mjs',
    'hooks/host-capability-profiles.mjs', 'hooks/host-capability-registry.mjs',
    'scripts/devrules-lib/cli-command-registry.mjs']) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.copyFile(path.join(ROOT, file), path.join(root, file));
  }
  const hosts = await import(pathToFileURL(path.join(root, 'hooks/host-capability-registry.mjs')));
  const cli = await import(pathToFileURL(path.join(root, 'scripts/devrules-lib/cli-command-registry.mjs')));
  assert.ok(hosts.legacyWorkflowHostProfile('pi').capabilities.includes('skill-dispatch'));
  assert.ok(hosts.legacyWorkflowHostProfile('codex').capabilities.includes('completion-gate'));
  assert.equal(cli.cliCommandMetadata('routing').mode, 'direct-routing');
  await assert.rejects(fs.lstat(path.join(root, 'integrations')), { code: 'ENOENT' });
});
