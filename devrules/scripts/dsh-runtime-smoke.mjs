#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = '0.1.0-rc.6';
const PACKAGE = `@deepseek-ai/dsh@${VERSION}`;

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${command} exited ${code}: ${stderr || stdout}`)));
  });
}

async function webBoot(environment) {
  return new Promise((resolve, reject) => {
    const child = spawn('npx', ['-y', PACKAGE, '--profile', 'web', '--host', '127.0.0.1', '--port', '0'], {
      cwd: ROOT, env: environment, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timeout = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`DSH web readiness timeout: ${output}`)); }, 30_000);
    const observe = (chunk) => {
      output += chunk;
      if (!/dsh web: http:\/\/127\.0\.0\.1:\d+/.test(output)) return;
      clearTimeout(timeout);
      child.kill('SIGTERM');
      resolve(output);
    };
    child.stdout.on('data', observe);
    child.stderr.on('data', observe);
    child.on('error', (error) => { clearTimeout(timeout); reject(error); });
    child.on('close', (code, signal) => {
      if (!/dsh web: http:\/\/127\.0\.0\.1:\d+/.test(output)) {
        clearTimeout(timeout);
        reject(new Error(`DSH web exited before readiness (${code ?? signal}): ${output}`));
      }
    });
  });
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-dsh-runtime-smoke.'));
const dshHome = path.join(temp, 'home');
const dshCommand = path.join(temp, 'dsh-wrapper.mjs');
const environment = {
  ...process.env,
  DSH_HOME: dshHome,
  DEVRULES_CLI: 'devrules',
  DEEPSEEK_API_KEY: 'keyless-smoke-no-model-call',
};

try {
  await fs.writeFile(dshCommand, `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
const result = spawnSync('npx', ['-y', ${JSON.stringify(PACKAGE)}, ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
`, { mode: 0o755 });
  for (const profile of ['web', 'headless']) {
    await run('npx', ['-y', PACKAGE, '--profile', profile, '--dump-config'], { env: environment });
  }
  await run(process.execPath, [path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'dsh', '--dsh-home', dshHome, '--apply', '--json'], {
    env: { ...environment, DEVRULES_TEMPLATE_ROOT: ROOT },
  });
  const compatibility = JSON.parse((await run(process.execPath, [
    path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'compatibility', '--surface', 'dsh',
    '--dsh-home', dshHome, '--dsh-command', dshCommand, '--json',
  ], { env: { ...environment, DEVRULES_TEMPLATE_ROOT: ROOT } })).stdout);
  assert.equal(compatibility.status, 'pass');
  assert.equal(compatibility.compatibility.status, 'verified');

  const activated = JSON.parse((await run(process.execPath, [
    path.join(ROOT, 'scripts', 'global-devrules.mjs'), 'install', '--surface', 'dsh',
    '--dsh-home', dshHome, '--dsh-command', dshCommand, '--activate', '--apply', '--json',
  ], { env: { ...environment, DEVRULES_TEMPLATE_ROOT: ROOT } })).stdout);
  assert.equal(activated.status, 'pass');
  assert.equal(activated.activation.compatibility.status, 'verified');
  for (const profile of ['web', 'headless']) {
    const dump = await run('npx', ['-y', PACKAGE, '--profile', profile, '--dump-config'], { env: environment });
    assert.match(dump.stdout, /id: devrules-adapter\n  name: '@devrules\/dsh-bundle'/);
  }
  assert.match((await run('npx', ['-y', PACKAGE, '--profile', 'headless', '--help'], { env: environment })).stdout, /Answer one task/);
  const web = await webBoot(environment);
  process.stdout.write(`${JSON.stringify({
    status: 'pass', version: VERSION, compatibility: compatibility.compatibility.status,
    profiles: ['web', 'headless'], webReady: web.trim(),
  }, null, 2)}\n`);
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
