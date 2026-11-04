#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveHostCapabilities } from '../hooks/host-capability-registry.mjs';
import { auditPi } from './devrules-lib/global-pi.mjs';
import {
  STUDIED_PI_CAPABILITY_IDS,
} from './devrules-lib/pi-studied-capabilities.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const studiedPackages = Object.freeze(Object.keys(STUDIED_PI_CAPABILITY_IDS));
const smokeScripts = Object.freeze([
  'pi-context-management-runtime-smoke.mjs',
  'pi-goal-runtime-smoke.mjs',
  'pi-side-inquiry-runtime-smoke.mjs',
  'pi-review-exchange-runtime-smoke.mjs',
  'pi-web-capability-runtime-smoke.mjs',
  'pi-declarative-orchestration-runtime-smoke.mjs',
]);
const requiredCommands = Object.freeze([
  'devrules-goal',
  'devrules-side',
  'devrules-review',
  'devrules-status',
]);
const forbiddenLegacyCommands = Object.freeze([
  'goal',
  'btw',
  'plannotator-plan-mode',
  'plannotator-review',
  'plannotator-annotate',
  'plannotator-last',
  'workflows',
  'workflows-trigger',
  'workflows-progress',
  'workflows-models',
  'ultracode',
  'effort',
]);

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(new Error(`${path.basename(command)} timed out after ${options.timeoutMs}ms\n${stderr}\n${stdout}`));
    }, options.timeoutMs || 180_000);
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr });
    });
    child.stdin.end(options.input || '');
  });
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function listFiles(root, relative = '') {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`clean Pi profile contains a symlink: ${child}`);
    if (entry.isDirectory()) files.push(...await listFiles(root, child));
    else if (entry.isFile()) files.push(child.split(path.sep).join('/'));
    else throw new Error(`clean Pi profile contains an unsupported resource: ${child}`);
  }
  return files;
}

async function assertNoStudiedPackages(piHome) {
  const settings = await readJson(path.join(piHome, 'settings.json'));
  const serializedSettings = JSON.stringify(settings);
  for (const packageName of studiedPackages) {
    assert.equal(
      serializedSettings.includes(packageName),
      false,
      `clean Pi settings unexpectedly reference ${packageName}`,
    );
  }

  const files = await listFiles(piHome);
  for (const packageFile of files.filter((file) => path.posix.basename(file) === 'package.json')) {
    const manifest = await readJson(path.join(piHome, ...packageFile.split('/'))).catch(() => null);
    assert.equal(
      studiedPackages.includes(manifest?.name),
      false,
      `clean Pi resource list unexpectedly contains ${manifest?.name} at ${packageFile}`,
    );
  }
  for (const packageName of studiedPackages) {
    const pathIdentity = packageName.split('/').map(encodeURIComponent).join('/');
    assert.equal(
      files.some((file) => file.split('/').map(encodeURIComponent).join('/').includes(pathIdentity)),
      false,
      `clean Pi resource path unexpectedly contains ${packageName}`,
    );
  }
}

async function assertManagedProfile(piHome, expectedDigest = null) {
  const checks = await auditPi(templateRoot, piHome);
  assert.deepEqual(
    checks.filter(({ ok }) => !ok),
    [],
    `managed Pi profile audit failed: ${JSON.stringify(checks)}`,
  );
  const marker = await readJson(path.join(piHome, 'extensions', 'devrules', '.devrules-managed.json'));
  assert.equal(marker.managedBy, 'devrules/pi-global-extension');
  assert.match(marker.sourceDigest, /^[a-f0-9]{64}$/);
  if (expectedDigest) assert.equal(marker.sourceDigest, expectedDigest, 'managed extension digest changed during smoke suite');
  await assertNoStudiedPackages(piHome);
  return marker;
}

async function commandInventory(piHome) {
  const extension = path.join(piHome, 'extensions', 'devrules', 'index.ts');
  const result = await run('pi', [
    '--mode', 'rpc', '--no-session', '--no-context-files', '--no-skills',
    '--no-extensions', '--extension', extension,
  ], {
    env: {
      ...process.env,
      PI_CODING_AGENT_DIR: piHome,
      PI_OFFLINE: '1',
      PI_TELEMETRY: '0',
    },
    input: `${JSON.stringify({ id: 'commands', type: 'get_commands' })}\n`,
  });
  assert.equal(result.code, 0, result.stderr || result.stdout);
  const records = result.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const response = records.find((record) => record.type === 'response' && record.id === 'commands');
  assert.equal(response?.success, true, result.stdout);
  const names = response.data.commands.map(({ name }) => name);
  assert.equal(new Set(names).size, names.length, `duplicate Pi command registration: ${JSON.stringify(names)}`);
  for (const name of requiredCommands) assert.ok(names.includes(name), `missing namespaced Pi command: ${name}`);
  for (const name of forbiddenLegacyCommands) assert.equal(names.includes(name), false, `legacy Pi command is still active: ${name}`);
  return names.sort();
}

function assertE3CapabilityClosure() {
  const requested = [...new Set(Object.values(STUDIED_PI_CAPABILITY_IDS).flat())];
  const receipt = resolveHostCapabilities('pi', requested, { minimumEvidenceLevel: 'E3' });
  assert.equal(receipt.status, 'pass', JSON.stringify(receipt));
  assert.equal(receipt.requestedCount, requested.length);
  assert.equal(receipt.unknown.length, 0);
  for (const capability of receipt.capabilities) {
    assert.equal(capability.mode, 'devrules-adapter', capability.capability.identity);
    assert.equal(capability.conformance.status, 'pass', capability.capability.identity);
    assert.equal(capability.conformance.level, 'E3', capability.capability.identity);
  }
  return receipt;
}

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-clean-profile-')));
const piHome = path.join(root, 'pi-home');

try {
  await fs.mkdir(piHome, { recursive: true, mode: 0o700 });
  const environment = {
    ...process.env,
    DEVRULES_TEMPLATE_ROOT: templateRoot,
    DEVRULES_PI_CLEAN_PROFILE_HOME: piHome,
    PI_CODING_AGENT_DIR: piHome,
    PI_OFFLINE: '1',
    PI_TELEMETRY: '0',
  };
  const install = await run(process.execPath, [
    path.join(templateRoot, 'scripts', 'global-devrules.mjs'),
    'install', '--surface', 'pi', '--pi-home', piHome, '--apply', '--json',
  ], { cwd: templateRoot, env: environment });
  assert.equal(install.code, 0, install.stderr || install.stdout);

  const marker = await assertManagedProfile(piHome);
  const initialCommands = await commandInventory(piHome);
  const capabilityReceipt = assertE3CapabilityClosure();

  const smokeResults = [];
  for (const script of smokeScripts) {
    const result = await run(process.execPath, [path.join(templateRoot, 'scripts', script)], {
      cwd: templateRoot,
      env: environment,
      timeoutMs: 240_000,
    });
    assert.equal(result.code, 0, `${script} failed\n${result.stderr}\n${result.stdout}`);
    assert.match(result.stdout, /runtime smoke: PASS/);
    await assertManagedProfile(piHome, marker.sourceDigest);
    smokeResults.push({ script, status: 'pass' });
  }

  const reloadedCommands = await commandInventory(piHome);
  assert.deepEqual(reloadedCommands, initialCommands, 'Pi command inventory changed after reload/session smoke suite');
  const finalMarker = await assertManagedProfile(piHome, marker.sourceDigest);
  assert.deepEqual(finalMarker.files, marker.files, 'managed Pi resource list changed during smoke suite');

  process.stdout.write(`${JSON.stringify({
    command: 'pi capabilities clean-profile smoke',
    status: 'pass',
    profile: 'isolated-temporary',
    studiedPackages: studiedPackages.map((packageName) => ({ packageName, installed: false })),
    capabilities: {
      requested: capabilityReceipt.requestedCount,
      evidenceLevel: capabilityReceipt.minimumEvidenceLevel,
      status: capabilityReceipt.status,
    },
    managedExtension: {
      sourceDigest: marker.sourceDigest,
      files: marker.files.length,
      duplicateCommands: 0,
    },
    smokes: smokeResults,
  })}\n`);
  process.stdout.write('Pi capabilities clean-profile smoke: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
