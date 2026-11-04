#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs, runPiPluginCli } from './devrules-lib/pi-plugin-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function shellWords(line) {
  const words = [];
  const matcher = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const match of line.matchAll(matcher)) words.push(match[1] ?? match[2] ?? match[3]);
  return words;
}

function materializeExample(line, repo) {
  return line
    .replaceAll('<repo>', repo)
    .replaceAll('<new-pinned-source>', 'npm:example-plugin@2.0.0')
    .replaceAll('<source>', 'npm:example-plugin@1.0.0')
    .replaceAll('<keywords>', 'web access');
}

async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function main() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-plugin-parity-'));
  try {
    const workflow = await fs.readFile(path.join(root, 'workflows', 'pi-plugin-management.md'), 'utf8');
    const examples = workflow
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('devrules pi-plugin '));
    assert.ok(examples.length >= 7, 'workflow must exercise every canonical Pi plugin operation');
    for (const example of examples) {
      const words = shellWords(materializeExample(example, temp));
      assert.deepEqual(words.slice(0, 2), ['devrules', 'pi-plugin']);
      assert.doesNotThrow(() => parseArgs(words.slice(2)), `parser rejected workflow example: ${example}`);
      assert.ok(!example.includes('--add') && !example.includes('--remove '), `new workflow examples must use canonical --source: ${example}`);
    }

    const hook = await fs.readFile(path.join(root, 'hooks', 'pi-plugin-extension.ts'), 'utf8');
    assert.match(hook, /enum: \['search', 'list', 'plan', 'install', 'remove', 'update', 'audit'\]/);
    assert.match(hook, /operation: \{ type: 'string', enum: \['install', 'remove', 'update'\]/);
    assert.match(hook, /args\.push\('--operation', payload\.operation\)/);
    assert.match(hook, /capabilities: \{ type: 'array'/);
    assert.match(hook, /for \(const capability of payload\.capabilities \|\| \[\]\) args\.push\('--capability', capability\)/);
    assert.match(hook, /if \(payload\.reason\) args\.push\('--reason', payload\.reason\)/);

    const routing = JSON.parse(await fs.readFile(path.join(root, 'routing', 'domains', 'core-engineering.json'), 'utf8'));
    const route = routing.nodes.find((entry) => entry.id === 'pi-plugin-management');
    assert.ok(route);
    assert.ok(route.run.some((line) => line.includes('plan --repo <repo> --operation install --source <source>')));
    assert.ok(route.run.some((line) => line.includes('--capability <id@version> --reason <why>')));
    assert.ok(route.run.some((line) => line.includes('fail-closed user/project scope boundary')));
    assert.ok(route.run.every((line) => !line.includes('update --repo <repo> --apply')));

    // E2 host parity: use the installed Pi binary against isolated project and
    // agent directories. The local package avoids network and no user/global
    // settings are read or written.
    const repo = path.join(temp, 'repo');
    const isolatedAgent = path.join(temp, 'agent');
    const plugin = path.join(temp, 'plugin');
    await fs.mkdir(repo, { recursive: true });
    await writeJson(path.join(plugin, 'package.json'), {
      name: 'pi-plugin-contract-fixture',
      version: '1.0.0',
      license: 'MIT',
      pi: { extensions: ['./index.ts'] },
    });
    await fs.writeFile(path.join(plugin, 'index.ts'), 'export default function fixture() {}\n', 'utf8');
    const dependencies = {
      agentDir: isolatedAgent,
      env: {
        PI_CODING_AGENT_DIR: isolatedAgent,
        PI_OFFLINE: '1',
        PI_TELEMETRY: '0',
      },
    };
    let stderr = '';
    const installed = await runPiPluginCli(
      [
        'install', '--repo', repo, '--source', plugin,
        '--capability', 'routing.prompt@1', '--reason', 'Isolated Pi host parity fixture.',
        '--apply', '--json',
      ],
      { stdout: () => {}, stderr: (value) => { stderr += value; } },
      dependencies,
    );
    assert.equal(installed.exitCode, 0, stderr);
    assert.equal(installed.result.status, 'applied');
    assert.equal(installed.result.readback.settingsMatch, true);
    assert.equal(installed.result.readback.packageStateMatches, true);
    assert.equal(installed.result.readback.adoptionMatch, true);
    const afterInstall = JSON.parse(await fs.readFile(path.join(repo, '.pi', 'settings.json'), 'utf8'));
    assert.deepEqual(afterInstall.packages, installed.result.settings.delta.after);
    const adoptionPath = path.join(repo, 'devrules', 'memory', 'external-capability-adoptions.json');
    let adoption = JSON.parse(await fs.readFile(adoptionPath, 'utf8'));
    assert.equal(adoption.adoptions[0].lifecycle.state, 'installed');

    stderr = '';
    const removed = await runPiPluginCli(
      ['remove', '--repo', repo, '--source', plugin, '--apply', '--json'],
      { stdout: () => {}, stderr: (value) => { stderr += value; } },
      dependencies,
    );
    assert.equal(removed.exitCode, 0, stderr);
    assert.equal(removed.result.status, 'applied');
    assert.equal(removed.result.readback.settingsMatch, true);
    assert.equal(removed.result.readback.packageStateMatches, true);
    assert.equal(removed.result.readback.adoptionMatch, true);
    const afterRemove = JSON.parse(await fs.readFile(path.join(repo, '.pi', 'settings.json'), 'utf8'));
    assert.deepEqual(afterRemove.packages, []);
    adoption = JSON.parse(await fs.readFile(adoptionPath, 'utf8'));
    assert.equal(adoption.adoptions[0].lifecycle.state, 'retired');

    const isolatedGlobalSettings = path.join(isolatedAgent, 'settings.json');
    await assert.rejects(fs.access(isolatedGlobalSettings), /ENOENT/);
    process.stdout.write('pi plugin contract parity selftest: PASS\n');
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`pi plugin contract parity selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
