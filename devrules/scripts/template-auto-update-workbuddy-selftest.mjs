#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { refreshSurfaces } from './devrules-lib/template-auto-update-refresh.mjs';
import { WORKBUDDY_HOOK_FILES } from './devrules-lib/global-workbuddy-hooks.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-workbuddy-refresh-'));
try {
  const templateRoot = path.join(root, 'release');
  const homeDir = path.join(root, 'home');
  const workbuddyHome = path.join(root, 'workbuddy-custom');
  const calls = path.join(root, 'calls.jsonl');
  await fs.mkdir(path.join(templateRoot, 'scripts'), { recursive: true });
  // Exercise the real child-process refresh path without using actual Agent homes.
  await fs.writeFile(path.join(templateRoot, 'scripts', 'global-devrules.mjs'), `
    import fs from 'node:fs';
    fs.appendFileSync(process.env.DEVRULES_REFRESH_TEST_CALLS,
      JSON.stringify({ args: process.argv.slice(2), templateRoot: process.env.DEVRULES_TEMPLATE_ROOT }) + '\\n');
    console.log(JSON.stringify({ status: 'pass', actions: [] }));
  `);
  const options = {
    homeDir,
    env: { ...process.env, WORKBUDDY_CONFIG_DIR: workbuddyHome, DEVRULES_REFRESH_TEST_CALLS: calls },
    skipMaintainedSkills: true,
    refreshMaintenanceAgent: async () => ({ status: 'skipped' }),
    refreshAutoUpdateAgent: async () => ({ status: 'skipped' }),
    refreshRetrospectiveAgent: async () => ({ status: 'skipped' }),
  };
  const runtime = { configPath: path.join(root, 'runtime.json') };
  await fs.mkdir(workbuddyHome, { recursive: true });
  const absent = await refreshSurfaces(templateRoot, runtime, options);
  assert.equal(absent.globalAssets.workbuddy.status, 'skipped');
  let observed = (await fs.readFile(calls, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(observed.length, 1, 'a WorkBuddy home alone must not trigger installation');

  const marker = path.join(workbuddyHome, 'hooks', WORKBUDDY_HOOK_FILES.routing);
  await fs.mkdir(path.dirname(marker), { recursive: true });
  await fs.writeFile(marker, '// previously installed devrules hook\n');
  const installed = await refreshSurfaces(templateRoot, runtime, options);
  assert.equal(installed.globalAssets.workbuddy.status, 'pass');
  observed = (await fs.readFile(calls, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(observed.at(-1).args,
    ['install', '--surface', 'workbuddy', '--workbuddy-home', workbuddyHome, '--apply', '--json']);
  assert.equal(observed.at(-1).templateRoot, templateRoot);

  await fs.unlink(marker);
  await fs.symlink(calls, marker);
  await assert.rejects(refreshSurfaces(templateRoot, runtime, options), /marker is not a regular file/);
  console.log('template auto-update WorkBuddy refresh selftest: PASS');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
