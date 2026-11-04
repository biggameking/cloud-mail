#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditPlugins,
  buildPlan,
  parseArgs,
  parseSource,
  runPiPluginCli,
} from './devrules-lib/pi-plugin-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function writePackage(repo, name, manifest) {
  const target = path.join(repo, '.pi', 'npm', 'node_modules', ...name.split('/'));
  await writeJson(path.join(target, 'package.json'), { name, version: '1.0.0', ...manifest });
  return target;
}

function codes(result) {
  return new Set(result.findings.map((finding) => finding.code));
}

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-plugin-'));
  try {
    // Canonical argument contract plus deprecated compatibility aliases.
    let parsed = parseArgs(['search', '--query', 'web search', '--json']);
    assert.equal(parsed.action, 'search');
    assert.equal(parsed.query, 'web search');
    assert.equal(parsed.json, true);

    parsed = parseArgs(['plan', '--repo', temp, '--operation', 'install', '--source', 'npm:pi-web-access@0.24.0']);
    assert.equal(parsed.action, 'plan');
    assert.equal(parsed.operation, 'install');
    assert.equal(parsed.sourceOption, '--source');
    assert.deepEqual(parsed.deprecatedOptions, []);

    parsed = parseArgs(['plan', '--repo', temp, '--add', 'npm:pi-web-access@0.24.0']);
    assert.equal(parsed.operation, 'install');
    assert.deepEqual(parsed.deprecatedOptions, ['--add']);

    parsed = parseArgs(['remove', '--repo', temp, '--remove', 'npm:pi-web-access@0.24.0', '--apply']);
    assert.equal(parsed.operation, 'remove');
    assert.deepEqual(parsed.deprecatedOptions, ['--remove']);
    assert.equal(parsed.apply, true);

    parsed = parseArgs(['--help']);
    assert.equal(parsed.action, 'help');
    assert.throws(() => parseArgs(['bogus']), /unknown pi-plugin action/);
    assert.throws(() => parseArgs(['plan', '--operation', 'explode']), /unknown pi-plugin operation/);
    assert.throws(
      () => parseArgs(['install', '--source', 'npm:a@1.0.0', '--add', 'npm:b@1.0.0']),
      /conflicting source options/,
    );

    const scoped = parseSource('npm:@scope/example@1.2.3', temp);
    assert.equal(scoped.identity, 'npm:@scope/example');
    assert.equal(scoped.pinned, true);
    assert.equal(parseSource('npm:example@latest', temp).pinned, false);
    assert.equal(parseSource('git:github.com/acme/tool#0123456789012345678901234567890123456789', temp).immutableRef, true);

    // Real audit fixtures: direct install, missing package/resource, unmanaged
    // project resource, global leakage, and unpinned source.
    const repo = path.join(temp, 'audit-repo');
    const agent = path.join(temp, 'agent');
    await writeJson(path.join(repo, '.pi', 'settings.json'), {
      packages: [
        'npm:direct-plugin@1.0.0',
        'npm:missing-resource@1.0.0',
        'npm:leaky@1.0.0',
        'npm:unpinned-plugin',
      ],
    });
    await writeJson(path.join(agent, 'settings.json'), { packages: ['npm:leaky@1.0.0'] });
    await writePackage(repo, 'missing-resource', { pi: { skills: ['./skill'] } });
    await writePackage(repo, 'leaky', { pi: { extensions: ['./index.ts'] } });
    await writePackage(repo, 'unpinned-plugin', { pi: { extensions: ['./index.ts'] } });
    await writeJson(path.join(repo, 'devrules', 'memory', 'pi-plugin-manifest.json'), {
      schemaVersion: 1,
      entries: [
        { source: 'npm:missing-resource@1.0.0', resources: ['extensions'] },
        { source: 'npm:leaky@1.0.0', resources: ['extensions'] },
      ],
    });
    await fs.mkdir(path.join(repo, '.pi', 'extensions'), { recursive: true });
    await fs.writeFile(path.join(repo, '.pi', 'extensions', 'extra.ts'), 'export default function noop() {}\n', 'utf8');

    const audit = await auditPlugins({ repo }, { agentDir: agent });
    const auditCodes = codes(audit);
    assert.equal(audit.status, 'fail');
    for (const code of ['unmanaged-observed', 'missing-package', 'missing-resource', 'extraneous-resource', 'global-leakage', 'unpinned-source']) {
      assert.ok(auditCodes.has(code), `audit fixture must emit ${code}`);
    }
    assert.equal(audit.extraneous[0].disposition, 'unmanaged-observed; never auto-remove');

    // Plan includes exact settings delta and the mandatory provenance/security review fields.
    const planRepo = path.join(temp, 'plan-repo');
    await writeJson(path.join(planRepo, '.pi', 'settings.json'), { packages: ['npm:existing@1.0.0'] });
    const registryFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        name: 'reviewed-plugin',
        version: '2.3.4',
        license: 'MIT',
        repository: { url: 'https://example.test/reviewed-plugin.git' },
        _npmUser: { name: 'publisher' },
        dist: { integrity: 'sha512-fixture' },
        pi: { extensions: ['./index.ts'] },
      }),
    });
    const installPlan = await buildPlan(
      {
        repo: planRepo,
        operation: 'install',
        source: 'npm:reviewed-plugin@2.3.4',
        capabilities: ['routing.prompt@1'],
        expectedUseCases: ['project prompt routing'],
        reason: 'Reviewed project routing gap.',
        deprecatedOptions: [],
      },
      { agentDir: agent, fetch: registryFetch },
    );
    assert.equal(installPlan.status, 'planned');
    assert.equal(installPlan.settings.delta.kind, 'add');
    assert.deepEqual(installPlan.settings.delta.after, ['npm:existing@1.0.0', 'npm:reviewed-plugin@2.3.4']);
    assert.equal(installPlan.review.integrity, 'sha512-fixture');
    assert.equal(installPlan.review.license, 'MIT');
    assert.deepEqual(installPlan.review.resources.extensions, ['./index.ts']);
    assert.equal(installPlan.review.permissions.process, 'full-system-access');
    assert.equal(installPlan.adoptionRecord.delta.kind, 'add');
    assert.equal(installPlan.adoptionRecord.record.capabilities[0].id, 'routing.prompt');
    assert.deepEqual(installPlan.hostCommands[0], ['pi', 'install', 'npm:reviewed-plugin@2.3.4', '-l', '--approve']);

    const unpinnedPlan = await buildPlan(
      {
        repo: planRepo,
        operation: 'install',
        source: 'npm:reviewed-plugin',
        capabilities: ['routing.prompt@1'],
        expectedUseCases: [],
        reason: 'Reviewed project routing gap.',
        deprecatedOptions: [],
      },
      { agentDir: agent, fetch: registryFetch },
    );
    assert.equal(unpinnedPlan.status, 'blocked');
    assert.equal(unpinnedPlan.review.blockers[0].code, 'unpinned-remote-source');
    assert.deepEqual(unpinnedPlan.hostCommands, []);

    const updatePlan = await buildPlan(
      { repo: planRepo, operation: 'update', source: '', deprecatedOptions: [] },
      { agentDir: agent },
    );
    assert.equal(updatePlan.status, 'blocked');
    assert.equal(updatePlan.blockers[0].code, 'pi-update-crosses-scopes');
    assert.deepEqual(updatePlan.hostCommands, []);

    // A reviewed pinned install replacement is the project-safe update lane.
    // Both versions must update and read back the same generic adoption record.
    const updateRepo = path.join(temp, 'update-repo');
    await writeJson(path.join(updateRepo, '.pi', 'settings.json'), { packages: [] });
    await writePackage(updateRepo, 'reviewed-plugin', { license: 'MIT', pi: { extensions: ['./index.ts'] } });
    const updateCalls = [];
    const updateHost = async (args) => {
      updateCalls.push(args);
      await writeJson(path.join(updateRepo, '.pi', 'settings.json'), { packages: [args[1]] });
      return '';
    };
    const versionFetch = async (url) => {
      const version = /2\.4\.0/.test(String(url)) ? '2.4.0' : '2.3.4';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          name: 'reviewed-plugin',
          version,
          license: 'MIT',
          repository: { url: 'https://example.test/reviewed-plugin.git' },
          dist: { integrity: `sha512-${version}` },
          pi: { extensions: ['./index.ts'] },
        }),
      };
    };
    for (const version of ['2.3.4', '2.4.0']) {
      const result = await runPiPluginCli(
        [
          'install', '--repo', updateRepo, '--source', `npm:reviewed-plugin@${version}`,
          '--capability', 'routing.prompt@1', '--reason', 'Reviewed project routing gap.',
          '--apply', '--json',
        ],
        { stdout: () => {}, stderr: (value) => { throw new Error(value); } },
        { agentDir: agent, fetch: versionFetch, runPi: updateHost },
      );
      assert.equal(result.exitCode, 0);
      assert.equal(result.result.readback.settingsMatch, true);
      assert.equal(result.result.readback.adoptionMatch, true);
    }
    const updatedRegistry = JSON.parse(await fs.readFile(
      path.join(updateRepo, 'devrules', 'memory', 'external-capability-adoptions.json'),
      'utf8',
    ));
    assert.equal(updatedRegistry.adoptions.length, 1);
    assert.equal(updatedRegistry.adoptions[0].source.version, '2.4.0');
    assert.equal(updatedRegistry.adoptions[0].source.integrity, 'sha512-2.4.0');
    assert.equal(updateCalls.length, 2);

    // Apply and readback use the same plan. A host double simulates Pi while
    // preserving the exact project settings mutation contract.
    const applyRepo = path.join(temp, 'apply-repo');
    const localPlugin = path.join(temp, 'local-plugin');
    await fs.mkdir(applyRepo, { recursive: true });
    await writeJson(path.join(localPlugin, 'package.json'), {
      name: 'local-plugin',
      version: '1.0.0',
      license: 'MIT',
      pi: { extensions: ['./index.ts'] },
    });
    await fs.writeFile(path.join(localPlugin, 'index.ts'), 'export default function localPlugin() {}\n', 'utf8');
    const expectedSettingsSource = parseSource(localPlugin, applyRepo).settingsSource;
    const calls = [];
    const hostDouble = async (args) => {
      calls.push(args);
      if (args[0] === 'install') {
        await writeJson(path.join(applyRepo, '.pi', 'settings.json'), { packages: [expectedSettingsSource] });
      } else if (args[0] === 'remove') {
        await writeJson(path.join(applyRepo, '.pi', 'settings.json'), { packages: [] });
      }
      return '';
    };
    let output = '';
    const install = await runPiPluginCli(
      [
        'install', '--repo', applyRepo, '--source', localPlugin,
        '--capability', 'routing.prompt@1', '--reason', 'Local parity fixture.',
        '--apply', '--json',
      ],
      { stdout: (value) => { output += value; }, stderr: (value) => { throw new Error(value); } },
      { agentDir: agent, runPi: hostDouble },
    );
    assert.equal(install.exitCode, 0);
    assert.equal(install.result.status, 'applied');
    assert.equal(install.result.readback.settingsMatch, true);
    assert.equal(install.result.readback.packageStateMatches, true);
    assert.equal(install.result.readback.adoptionMatch, true);
    assert.equal(install.result.readback.adoption.record.lifecycle.state, 'installed');
    assert.deepEqual(install.result.settings.delta.after, JSON.parse(output).readback.packages);
    const adoptionPath = path.join(applyRepo, 'devrules', 'memory', 'external-capability-adoptions.json');
    let adoptionRegistry = JSON.parse(await fs.readFile(adoptionPath, 'utf8'));
    assert.equal(adoptionRegistry.adoptions.length, 1);
    assert.equal(adoptionRegistry.adoptions[0].capabilities[0].id, 'routing.prompt');

    const remove = await runPiPluginCli(
      ['remove', '--repo', applyRepo, '--source', localPlugin, '--apply', '--json'],
      { stdout: () => {}, stderr: (value) => { throw new Error(value); } },
      { agentDir: agent, runPi: hostDouble },
    );
    assert.equal(remove.exitCode, 0);
    assert.equal(remove.result.status, 'applied');
    assert.equal(remove.result.readback.settingsMatch, true);
    assert.equal(remove.result.readback.packageStateMatches, true);
    assert.equal(remove.result.readback.adoptionMatch, true);
    adoptionRegistry = JSON.parse(await fs.readFile(adoptionPath, 'utf8'));
    assert.equal(adoptionRegistry.adoptions[0].lifecycle.state, 'retired');
    assert.equal(adoptionRegistry.adoptions[0].observation.structuralStatus, 'retired');
    assert.equal(calls.length, 2);

    // The CLI registration stays consistent with the command registry.
    const { cliCommandMetadata, validateCliCommandRegistry } = await import('./devrules-lib/cli-command-registry.mjs');
    assert.deepEqual(validateCliCommandRegistry(), []);
    const entry = cliCommandMetadata('pi-plugin');
    assert.ok(entry, 'pi-plugin command must be registered');
    assert.equal(entry.exportName, 'runPiPluginCli');
    await fs.access(path.resolve(root, 'scripts', entry.loader));

    process.stdout.write('pi plugin command selftest: PASS\n');
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`pi plugin command selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
