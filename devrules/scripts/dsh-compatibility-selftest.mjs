#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { probeDshCompatibility } from './devrules-lib/dsh-compatibility.mjs';
import { dshActivationState, planInstallDsh } from './devrules-lib/global-dsh.mjs';
import { replaceManagedDirectory } from './devrules-lib/managed-directory-install.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function fakeDsh(root, name, version, mode = 'compatible') {
  const scriptPath = path.join(root, `${name}.mjs`);
  const command = process.platform === 'win32' ? path.join(root, `${name}.cmd`) : scriptPath;
  const source = `#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
const args = process.argv.slice(2);
const home = process.env.DSH_HOME;
const bundleName = '@devrules/dsh-bundle';
if (args[0] === '--version') {
  process.stdout.write(${JSON.stringify(version)} + '\\n');
} else if (args[0] === 'plugin') {
  const profile = args[args.indexOf('--profile') + 1];
  const operation = args[args.indexOf('--profile') + 2];
  if (${JSON.stringify(mode)} === 'plugin-failure') throw new Error('plugin seam unavailable');
  const manifestPath = path.join(home, 'profiles', profile, 'package.json');
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  let manifest = { name: 'fake-profile', private: true, dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } } };
  try { manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')); } catch {}
  if (operation === 'add') {
    manifest.dependencies[bundleName] = 'link:' + args.at(-1);
    if (!manifest.dsh.profile.bundles.includes(bundleName)) manifest.dsh.profile.bundles.push(bundleName);
  } else if (operation === 'remove') {
    delete manifest.dependencies[bundleName];
    manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter((value) => value !== bundleName);
  } else throw new Error('unsupported plugin operation');
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
} else if (args.includes('--dump-config')) {
  process.stdout.write(${JSON.stringify(mode === 'missing-marker' ? 'id: base\n' : "id: devrules-adapter\n  name: '@devrules/dsh-bundle'\n")});
} else {
  throw new Error('unsupported fake DSH invocation: ' + args.join(' '));
}
`;
  await fs.writeFile(scriptPath, source, { mode: 0o755 });
  if (process.platform === 'win32') {
    const nodePath = process.execPath.replaceAll('"', '""');
    await fs.writeFile(command, `@echo off\r\n"${nodePath}" "%~dp0${name}.mjs" %*\r\n`, 'utf8');
  }
  return command;
}

async function main() {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-compatibility.'));
  const dshHome = path.join(sandbox, 'device', '.dsh');
  try {
    const actions = [];
    await planInstallDsh(ROOT, dshHome, actions);
    for (const action of actions) await replaceManagedDirectory(action);

    const serviceCompositionProbe = async () => {};
    const verifiedCommand = await fakeDsh(sandbox, 'verified-dsh', '0.1.0-rc.6');
    const verified = await probeDshCompatibility(ROOT, dshHome, verifiedCommand, { serviceCompositionProbe });
    assert.equal(verified.status, 'verified');
    assert.equal(verified.admitted, true);

    const futureCommand = await fakeDsh(sandbox, 'future-dsh', '9.4.2');
    const compatible = await probeDshCompatibility(ROOT, dshHome, futureCommand, { serviceCompositionProbe });
    assert.equal(compatible.status, 'compatible');
    assert.equal(compatible.admitted, true);
    assert.match(compatible.reason, /unlisted version passed/);

    const markerFailure = await fakeDsh(sandbox, 'marker-failure-dsh', '0.1.0-rc.7', 'missing-marker');
    const incompatible = await probeDshCompatibility(ROOT, dshHome, markerFailure, { serviceCompositionProbe });
    assert.equal(incompatible.status, 'incompatible');
    assert.equal(incompatible.admitted, false);

    const serviceFailure = await probeDshCompatibility(ROOT, dshHome, futureCommand, {
      serviceCompositionProbe: async () => { throw new Error('Goal service contract changed'); },
    });
    assert.equal(serviceFailure.status, 'incompatible');
    assert.match(serviceFailure.capabilities.at(-1).detail, /Goal service contract changed/);

    const unknown = await probeDshCompatibility(ROOT, dshHome, path.join(sandbox, 'missing-dsh'));
    assert.equal(unknown.status, 'unknown');
    assert.equal(unknown.admitted, false);
    assert.deepEqual((await dshActivationState(dshHome)).active, []);

    process.stdout.write(`${JSON.stringify({
      status: 'pass', classifications: ['verified', 'compatible', 'incompatible', 'unknown'],
      userProfileMutation: false,
    }, null, 2)}\n`);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
}

await main();
