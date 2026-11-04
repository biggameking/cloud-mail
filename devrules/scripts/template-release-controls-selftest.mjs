#!/usr/bin/env node
// Release safety net (audit G18): a withdrawn release is never selected, a
// device pin caps automatic updates, an active withdrawn release is reported,
// and rollback activates an installed release and pins it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { prepareTemplateReleaseUpdate, removePreparedTemplateRelease } from './devrules-lib/template-auto-update-release.mjs';
import {
  RELEASE_WITHDRAWALS_PATH,
  clearTemplateReleasePin,
  readTemplateReleasePin,
  rollbackTemplateRelease,
  setTemplateReleasePin,
  validateReleaseWithdrawals,
} from './devrules-lib/template-release-controls.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tracked = JSON.parse(await fs.readFile(path.join(repoRoot, RELEASE_WITHDRAWALS_PATH), 'utf8'));
assert.deepEqual(validateReleaseWithdrawals(tracked), [], 'the tracked withdrawal list must stay valid');
assert.ok(validateReleaseWithdrawals({ schemaVersion: 1, withdrawals: [{ version: '1.0.0', reason: 'bad', withdrawnAt: '2026-09-27' }] }).length > 0);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-release-controls-'));
const source = path.join(root, 'source');
const remote = pathToFileURL(path.join(root, 'remote.git')).href;
const runtime = path.join(root, 'releases', 'v3.3.0');
const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], {
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
}).trim();
let prepared;
async function publish(version, revision) {
  await fs.writeFile(path.join(source, 'template.json'), JSON.stringify({
    schemaVersion: 1, templateId: 'selftest/release-controls', version, revision,
    sourceRepository: remote, gitHosting: { defaultBranch: 'main' },
  }));
  await fs.writeFile(path.join(source, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-09-27\n`);
  await fs.writeFile(path.join(source, 'always-readme.md'), `# ${version}\n`);
  await fs.writeFile(path.join(source, 'scripts', 'devrules.mjs'), `const VERSION = '${version}';\n`);
  git(source, 'add', '.');
  git(source, 'commit', '-q', '-m', `release ${version}`);
  git(source, 'tag', '-a', `v${version}`, '-m', version);
  git(source, 'push', '-q', 'origin', 'main', `v${version}`);
}
async function withdraw(entries) {
  await fs.mkdir(path.join(source, 'registry'), { recursive: true });
  await fs.writeFile(path.join(source, RELEASE_WITHDRAWALS_PATH), typeof entries === 'string'
    ? entries : `${JSON.stringify({ schemaVersion: 1, withdrawals: entries }, null, 2)}\n`);
  git(source, 'add', '.');
  git(source, 'commit', '-q', '-m', 'update withdrawals');
  git(source, 'push', '-q', 'origin', 'main');
}
async function prepare(extra = {}) {
  await removePreparedTemplateRelease(prepared);
  prepared = await prepareTemplateReleaseUpdate({ templateRoot: runtime, sourceRoot: source, temporaryDirectory: root, apply: false, ...extra });
  return prepared;
}
const entry = (version) => ({ version, reason: `release ${version} broke activation on Windows`, withdrawnAt: '2026-09-27' });

try {
  git(root, 'init', '-q', '--bare', '--initial-branch=main', path.join(root, 'remote.git'));
  git(root, 'init', '-q', '--initial-branch=main', source);
  git(source, 'config', 'user.name', 'Release controls fixture');
  git(source, 'config', 'user.email', 'controls@example.invalid');
  git(source, 'remote', 'add', 'origin', remote);
  await fs.mkdir(path.join(source, 'scripts'));
  await fs.mkdir(path.dirname(runtime), { recursive: true });
  await publish('3.3.0', 35);
  git(root, 'clone', '-q', remote, runtime);
  await publish('3.4.0', 36);
  await publish('3.5.0', 37);

  assert.equal((await prepare()).candidate.source.version, '3.5.0', 'without a list the newest release is selected');

  await withdraw([entry('3.5.0')]);
  await prepare();
  assert.equal(prepared.candidate.source.version, '3.4.0', 'a withdrawn release is skipped');
  assert.deepEqual(prepared.withdrawn.map(({ version }) => version), ['3.5.0']);
  assert.deepEqual(prepared.rejected, [], 'a withdrawal is not a verification failure');

  await prepare({ pinnedVersion: '3.3.0' });
  assert.equal(prepared.candidate, null, 'the pin caps automatic updates');
  assert.deepEqual(prepared.abovePin.map(({ version }) => version), ['3.4.0']);
  assert.equal((await prepare({ pinnedVersion: '3.4.0' })).candidate.source.version, '3.4.0');

  await withdraw([entry('3.5.0'), entry('3.3.0')]);
  await prepare({ pinnedVersion: '3.3.0' });
  assert.deepEqual(prepared.currentWithdrawn, { version: '3.3.0', reason: entry('3.3.0').reason });

  await withdraw('{"schemaVersion": 1, "withdrawals": [{"version": "3.4.0"}]}\n');
  await assert.rejects(prepare(), /withdrawal list is invalid/, 'a malformed list fails closed');

  // Device pin.
  const pinPath = path.join(root, 'pin.json');
  assert.equal(await readTemplateReleasePin({ pinPath }), null);
  assert.equal((await setTemplateReleasePin({ pinPath, version: 'v3.4.0' })).status, 'planned');
  assert.equal(await readTemplateReleasePin({ pinPath }), null, 'a dry-run pin writes nothing');
  await setTemplateReleasePin({ pinPath, version: '3.4.0', reason: 'hold for review', apply: true });
  assert.equal((await readTemplateReleasePin({ pinPath })).version, '3.4.0');
  await clearTemplateReleasePin({ pinPath, apply: true });
  assert.equal(await readTemplateReleasePin({ pinPath }), null);

  // Rollback activates an installed release and pins it.
  const installed = new Map([['v3.5.0', 37], ['v3.4.0', 36]]);
  const activations = [];
  const rollbackOptions = (extra) => ({
    pinPath, homeDir: root, report: false, withdrawals: new Map(),
    convergeProjects: async () => ({ status: 'pass', appliedCount: 0, deferredCount: 0 }),
    resolveRuntime: async () => ({ source: 'config', templateRoot: path.join(root, 'releases', 'v3.5.0') }),
    resolveReleasesDirectory: () => path.join(root, 'releases'),
    inspectRelease: async (releaseRoot) => {
      const name = path.basename(releaseRoot);
      if (!installed.has(name)) throw new Error('missing');
      return { source: { templateId: 'selftest/release-controls', version: name.slice(1), revision: installed.get(name) } };
    },
    activate: async (_runtime, targetRoot) => {
      activations.push(path.basename(targetRoot));
      return { attempted: true, runtime: true, deviceSurfaces: true, errors: [] };
    },
    ...extra,
  });
  const planned = await rollbackTemplateRelease(rollbackOptions({ to: '3.4.0' }));
  assert.equal(planned.status, 'planned');
  assert.deepEqual(activations, [], 'a dry-run rollback switches nothing');
  const rolled = await rollbackTemplateRelease(rollbackOptions({ to: '3.4.0', apply: true }));
  assert.equal(rolled.status, 'rolled-back');
  assert.deepEqual(activations, ['v3.4.0']);
  assert.equal((await readTemplateReleasePin({ pinPath })).version, '3.4.0', 'rollback pins the target');
  await assert.rejects(rollbackTemplateRelease(rollbackOptions({ to: '3.2.0', apply: true })), /not installed/);
  const blocked = await rollbackTemplateRelease(rollbackOptions({
    to: '3.4.0', apply: true,
    resolveRuntime: async () => ({ source: 'fallback', templateRoot: path.join(root, 'releases', 'v3.5.0') }),
  }));
  assert.equal(blocked.status, 'blocked', 'only a device-local runtime.json can be switched');

  console.log('template-release-controls-selftest: ok');
} finally {
  await removePreparedTemplateRelease(prepared);
  await fs.rm(root, { recursive: true, force: true });
}
