#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkedPath, readBounded, sha256, encode, exactKeys, sameFile, rejectParentTraversal } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['__init__.py', 'runtime.py', 'plugin.yaml', 'skills/entry/SKILL.md'];
const OWNER = 'devrules/hermes-host';
const RECEIPT = 'installation.json';
const OWNED = [...FILES, 'binding.json'];

export function parseArgs(argv, env = process.env) {
  const args = { command: 'install', home: env.HERMES_HOME || path.join(os.homedir(), '.hermes'), apply: false, json: false };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('-')) args.command = rest.shift();
  const seen = new Set();
  while (rest.length) {
    const flag = rest.shift();
    if (seen.has(flag)) throw new Error('duplicate-installer-argument');
    seen.add(flag);
    if (flag === '--surface') {
      if (rest.shift() !== 'hermes') throw new Error('hermes-surface-required');
    } else if (flag === '--hermes-home') {
      const value = rest.shift();
      if (!value || value.startsWith('--')) throw new Error('hermes-home-required');
      args.home = value;
    } else if (flag === '--help' || flag === '-h') args.help = true;
    else if (flag === '--apply') args.apply = true;
    else if (flag === '--json') args.json = true;
    else throw new Error('unsupported-installer-argument');
  }
  if (!['install', 'audit', 'remove'].includes(args.command)) throw new Error('unsupported-installer-command');
  if (args.command === 'audit' && args.apply) throw new Error('audit-is-read-only');
  rejectParentTraversal(args.home);
  args.home = path.resolve(args.home);
  return args;
}

async function inspectInstalled(target) {
  await checkedPath(target, { missing: true });
  let identity;
  try { identity = await fs.lstat(target); } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const receiptBytes = await readBounded(path.join(target, RECEIPT));
  const receipt = JSON.parse(receiptBytes.toString('utf8'));
  exactKeys(receipt, ['schemaVersion', 'owner', 'files']);
  if (receipt.schemaVersion !== 1 || receipt.owner !== OWNER) throw new Error('unowned-installation');
  exactKeys(receipt.files, OWNED);
  for (const name of OWNED) {
    if (!/^[0-9a-f]{64}$/u.test(receipt.files[name])
      || sha256(await readBounded(path.join(target, name))) !== receipt.files[name]) {
      throw new Error('owned-file-drift');
    }
  }
  async function walk(directory, relative = '') {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    if (entries.length > 128) throw new Error('installation-over-budget');
    for (const entry of entries) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('symlink-path-rejected');
      if (entry.isDirectory()) {
        if (!['skills', 'skills/entry', '__pycache__'].includes(name)) {
          throw new Error('unowned-installation-content');
        }
        await checkedPath(full);
        await walk(full, name);
      } else if (!entry.isFile()
        || (!OWNED.includes(name) && name !== RECEIPT
          && !/^__pycache__\/(?:__init__|runtime)\.[a-zA-Z0-9.-]+\.pyc$/u.test(name))) {
        throw new Error('unowned-installation-content');
      }
    }
  }
  await walk(target);
  if (!sameFile(identity, await fs.lstat(target))) throw new Error('installation-changed-during-plan');
  return { receipt, fingerprint: sha256(receiptBytes), identity };
}

async function desiredPackage(templateRoot, packageRoot, nodePath) {
  await checkedPath(templateRoot);
  await checkedPath(nodePath, { kind: 'file' });
  await readBounded(path.join(templateRoot, 'always-readme.md'));
  const bridge = path.join(templateRoot, 'integrations/hermes-host/bridge.mjs');
  const paths = path.join(templateRoot, 'integrations/hermes-host/paths.mjs');
  const files = {};
  for (const name of FILES) files[name] = await readBounded(path.join(packageRoot, 'plugin', name));
  files['binding.json'] = Buffer.from(encode({
    schemaVersion: 1,
    templateRoot,
    nodePath,
    entryHashes: {
      'integrations/hermes-host/bridge.mjs': sha256(await readBounded(bridge)),
      'integrations/hermes-host/paths.mjs': sha256(await readBounded(paths)),
    },
  }));
  files[RECEIPT] = Buffer.from(encode({ schemaVersion: 1, owner: OWNER,
    files: Object.fromEntries(OWNED.map((name) => [name, sha256(files[name])])),
  }));
  return files;
}

export async function runInstall(args, options = {}) {
  if (!['install', 'audit', 'remove'].includes(args?.command)) throw new Error('unsupported-installer-command');
  if (typeof args.apply !== 'boolean') throw new Error('invalid-apply');
  if (args.command === 'audit' && args.apply) throw new Error('audit-is-read-only');
  const templateRoot = options.templateRoot || path.resolve(HERE, '../..');
  const packageRoot = options.packageRoot || HERE;
  const nodePath = await fs.realpath(options.nodePath || process.execPath);
  const home = await checkedPath(args.home, { missing: true });
  const target = path.join(home, 'plugins', 'devrules');
  const data = path.join(home, 'plugin-data', 'devrules', 'installations');
  await checkedPath(target, { missing: true });
  await checkedPath(data, { missing: true });
  const observed = await inspectInstalled(target);
  // Removal does not require the former source to still exist.
  const desired = args.command === 'remove' ? null : await desiredPackage(templateRoot, packageRoot, nodePath);
  const same = observed && desired && observed.fingerprint === sha256(desired[RECEIPT]);
  const change = args.command === 'remove' ? !!observed : !same;
  const base = {
    schemaVersion: 1, command: args.command, surface: 'hermes', home, target,
    applied: false, changed: change, installed: !!observed,
    enabled: 'not-observed', runtimeVerified: false,
    enable: { environment: { HERMES_HOME: home }, argv: ['hermes', 'plugins', 'enable', 'devrules', '--no-allow-tool-override'] },
    limitations: ['native-enable-is-separate', 'new-session-required', 'not-a-sandbox', 'no-completion-gate'],
  };
  if (args.command === 'audit') return { ...base, status: same ? 'pass' : 'fail' };
  if (!args.apply) return { ...base, status: 'dry-run' };
  if (!change) return { ...base, status: 'pass', applied: true };

  await fs.mkdir(data, { recursive: true, mode: 0o700 });
  await checkedPath(data);
  const lockPath = path.join(data, 'install.lock');
  // Never reap a lock by age or kill its owner. Interrupted installations keep
  // this small owner record and their staged/backup directories for recovery.
  const lock = await fs.open(lockPath, 'wx', 0o600);
  const token = crypto.randomUUID();
  const stage = path.join(data, `stage-${token}`);
  const backup = path.join(data, `previous-${token}`);
  let moved = false;
  let complete = false;
  let safeToUnlock = false;
  let publicationStarted = false;
  const lockIdentity = await lock.stat();
  const lockBytes = encode({ owner: OWNER, pid: process.pid, token, target, stage, backup });
  async function ownsLock() {
    try {
      return sameFile(lockIdentity, await fs.lstat(lockPath))
        && (await readBounded(lockPath)).equals(Buffer.from(lockBytes));
    } catch { return false; }
  }
  async function requireLock() {
    if (!await ownsLock()) throw new Error('installation-lock-lost');
  }
  async function revalidateTarget() {
    const fresh = await inspectInstalled(target);
    if (fresh?.fingerprint !== observed?.fingerprint
      || (fresh && !sameFile(fresh.identity, observed.identity))) {
      throw new Error('installation-changed-during-plan');
    }
  }
  try {
    await lock.writeFile(lockBytes);
    await lock.sync();
    await requireLock();
    await revalidateTarget();
    if (desired) {
      await fs.mkdir(stage, { mode: 0o700 });
      for (const [name, bytes] of Object.entries(desired)) {
        const file = path.join(stage, name);
        await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 });
      }
      await inspectInstalled(stage);
    }
    await checkedPath(target, { missing: true });
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await checkedPath(path.dirname(target));
    // Staging can be slow. Recheck live bytes, directory identity, source and
    // ownership after staging, not only when the plan was first made.
    await requireLock();
    if (desired) {
      const refreshed = await desiredPackage(templateRoot, packageRoot, nodePath);
      if (!refreshed[RECEIPT].equals(desired[RECEIPT])) throw new Error('installation-source-changed');
      await inspectInstalled(stage);
    }
    await revalidateTarget();
    if (observed) { await fs.rename(target, backup); moved = true; }
    if (desired) {
      await requireLock();
      publicationStarted = true;
      await (options.publish || fs.rename)(stage, target);
      await inspectInstalled(target);
    }
    await requireLock();
    complete = true;
    safeToUnlock = true;
    return { ...base, status: 'pass', applied: true, installed: !!desired,
      ...(moved ? { preservedInstallation: backup } : {}) };
  } catch (error) {
    // Never let an old installer recover or unlock another actor's operation.
    if (await ownsLock()) {
      let absent = false;
      try { await fs.lstat(target); } catch (e) { if (e.code === 'ENOENT') absent = true; }
      if (moved && absent) {
        const retained = await inspectInstalled(backup);
        if (retained?.fingerprint === observed?.fingerprint
          && sameFile(retained.identity, observed.identity)) {
          await requireLock();
          await fs.rename(backup, target);
          moved = false;
          safeToUnlock = true;
        }
      } else if (!moved && (!publicationStarted || (absent && !observed))) {
        safeToUnlock = true;
      }
    }
    throw error;
  } finally {
    await lock.close();
    // Unresolved publication keeps its recovery record, even on first install.
    // Old generations and staging are never recursively deleted here.
    if ((complete || safeToUnlock) && await ownsLock()) await fs.unlink(lockPath);
  }
}

export async function runHermesCli(argv, io = {}, options = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const stderr = io.stderr || ((text) => process.stderr.write(text));
  try {
    const args = parseArgs(argv, options.environment || process.env);
    if (args.help) {
      stdout('devrules hermes install|audit|remove [--hermes-home <canonical-profile-root>] [--apply] [--json]\nInstallation does not enable the plugin. Use the returned native enable instruction for the same profile.\n');
      return { exitCode: 0 };
    }
    const result = await runInstall(args, options);
    stdout(encode(result));
    return { exitCode: result.status === 'fail' ? 1 : 0, result };
  } catch (error) {
    const allowed = new Set(['unsupported-installer-command', 'invalid-apply', 'audit-is-read-only',
      'duplicate-installer-argument', 'unsupported-installer-argument', 'hermes-home-required',
      'hermes-surface-required', 'parent-traversal-rejected', 'symlink-path-rejected',
      'owned-file-drift', 'unowned-installation-content', 'unowned-installation',
      'installation-changed-during-plan', 'installation-source-changed', 'installation-lock-lost']);
    const reason = allowed.has(error.message) ? error.message
      : error.code === 'EEXIST' ? 'installation-busy' : 'installation-validation-failed';
    const result = { schemaVersion: 1, surface: 'hermes', status: 'fail', reason, runtimeVerified: false };
    if (argv.includes('--json')) stdout(encode(result));
    stderr(`Hermes adapter: ${reason}; inspect the exact profile and retained recovery record. No overwrite is authorized.\n`);
    return { exitCode: 1, result };
  }
}

export async function main(argv = process.argv.slice(2)) {
  return (await runHermesCli(argv)).exitCode;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
