import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  applyExternalCapabilityMutation,
  planExternalCapabilityMutation,
  readExternalCapabilityAuthority,
} from './external-capability-adoption-store.mjs';
import {
  STUDIED_PI_PACKAGES,
  comparePiCapabilitiesForRepo,
  piCapabilityComparisonDigest,
} from './pi-capability-cutover.mjs';
import {
  devrulesRoot,
  globalSettingsSnapshot,
  packageEntries,
  packageSource,
  parseSource,
  pathExists,
  projectSettingsSnapshot,
} from './pi-plugin-source-contract.mjs';
import { assertNoKnownSecrets } from './retrospective-privacy.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const SMOKE_SCRIPTS = Object.freeze({
  '@narumitw/pi-goal': 'pi-goal-runtime-smoke.mjs',
  '@narumitw/pi-btw': 'pi-side-inquiry-runtime-smoke.mjs',
  '@plannotator/pi-extension': 'pi-review-exchange-runtime-smoke.mjs',
  'pi-web-access': 'pi-web-capability-runtime-smoke.mjs',
  '@quintinshaw/pi-dynamic-workflows': 'pi-declarative-orchestration-runtime-smoke.mjs',
});

function digest(value) { return piCapabilityComparisonDigest(value); }

function settingsDigest(value) { return digest(value ?? null); }

function packageNameFromSource(value) {
  const source = String(packageSource(value) || '').replace(/^npm:/, '');
  const separator = source.startsWith('@')
    ? (source.lastIndexOf('@') > source.indexOf('/') ? source.lastIndexOf('@') : -1)
    : source.lastIndexOf('@');
  return separator > 0 ? source.slice(0, separator) : source;
}

function packageIndex(values, packageName) {
  return values.findIndex((entry) => packageNameFromSource(entry) === packageName);
}

function sameJson(left, right) { return JSON.stringify(left) === JSON.stringify(right); }

function transactionId(input) {
  return `pi-cutover-${digest(input).slice('sha256:'.length, 'sha256:'.length + 24)}`;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    let bytes = 0;
    const maxBytes = options.maxBytes || 2 * 1024 * 1024;
    const collect = (target) => (chunk) => {
      bytes += chunk.length;
      if (bytes <= maxBytes) target.push(chunk);
      else child.kill('SIGTERM');
    };
    child.stdout.on('data', collect(stdout));
    child.stderr.on('data', collect(stderr));
    child.once('error', reject);
    if (options.input) child.stdin.end(options.input);
    else child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGTERM'), options.timeoutMs || 180_000);
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      resolve({
        code,
        signal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        overflow: bytes > maxBytes,
      });
    });
  });
}

async function lstatOrNull(target) {
  return fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
}

async function ensurePrivateDirectory(directory) {
  const absolute = path.resolve(directory);
  let ancestor = absolute;
  while (ancestor !== path.dirname(ancestor)) {
    const stat = await lstatOrNull(ancestor);
    if (stat?.isSymbolicLink()) throw new Error(`cutover state path traverses a symlink: ${ancestor}`);
    if (ancestor === absolute && stat && !stat.isDirectory()) throw new Error('cutover state root is not a directory');
    ancestor = path.dirname(ancestor);
  }
  await fs.mkdir(absolute, { recursive: true, mode: 0o700 });
  const final = await fs.lstat(absolute);
  if (final.isSymbolicLink() || !final.isDirectory()) throw new Error('cutover state root is unsafe');
  if (process.platform !== 'win32') await fs.chmod(absolute, 0o700);
}

function privatePaths(projectRef, transaction, options = {}) {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const dataRoot = path.resolve(options.dataRoot || path.join(homeDir, '.local', 'share', 'devrules', 'pi-capability-cutovers'));
  if (dataRoot === homeDir || dataRoot === path.parse(dataRoot).root) throw new Error('unsafe cutover data root');
  const projectRoot = path.join(dataRoot, projectRef);
  return {
    dataRoot,
    projectRoot,
    record: path.join(projectRoot, `${transaction}.json`),
    lock: path.join(projectRoot, '.cutover.lock'),
  };
}

async function writePrivateRecord(paths, record) {
  await ensurePrivateDirectory(paths.dataRoot);
  await ensurePrivateDirectory(paths.projectRoot);
  const existing = await lstatOrNull(paths.record);
  if (existing?.isSymbolicLink() || (existing && !existing.isFile())) throw new Error('cutover transaction record is unsafe');
  const value = { ...structuredClone(record) };
  delete value.integrityDigest;
  value.integrityDigest = digest(value);
  await atomicWriteFile(paths.record, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  return value;
}

async function defaultRunPi(args, context) {
  const result = await run('pi', args, { cwd: context.repo, timeoutMs: 120_000 });
  if (result.code !== 0 || result.overflow) throw new Error(`Pi package command failed (${result.code ?? result.signal ?? 'overflow'})`);
  return { status: 'pass', outputDigest: digest({ stdout: result.stdout, stderr: result.stderr }) };
}

async function defaultReloadReadback(context) {
  const input = `${JSON.stringify({ id: 'devrules-cutover-commands', type: 'get_commands' })}\n`;
  const result = await run('pi', [
    '--mode', 'rpc', '--no-session', '--no-context-files', '--no-skills', '--no-approve',
  ], { cwd: context.repo, input, timeoutMs: 60_000 });
  if (result.code !== 0 || result.overflow) throw new Error(`Pi reload readback failed (${result.code ?? result.signal ?? 'overflow'})`);
  const records = result.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const response = records.find(({ type, id }) => type === 'response' && id === 'devrules-cutover-commands');
  if (!response?.success || !Array.isArray(response.data?.commands)) throw new Error('Pi reload returned no command inventory');
  const commands = response.data.commands.map(({ name }) => name).sort();
  const required = context.packageName === '@narumitw/pi-goal' ? 'devrules-goal'
    : context.packageName === '@narumitw/pi-btw' ? 'devrules-side'
      : context.packageName === '@plannotator/pi-extension' ? 'devrules-review'
        : 'devrules-status';
  if (!commands.includes(required)) throw new Error(`Pi reload is missing ${required}`);
  const conflicting = context.packageName === '@narumitw/pi-goal' ? 'goal'
    : context.packageName === '@narumitw/pi-btw' ? 'btw'
      : null;
  if (conflicting && commands.includes(conflicting)) throw new Error(`Pi reload retained legacy command owner ${conflicting}`);
  return { status: 'pass', commandInventoryDigest: digest(commands), requiredCommand: required };
}

async function defaultRunSmoke(context) {
  const script = path.join(devrulesRoot(context.repo), 'scripts', SMOKE_SCRIPTS[context.packageName]);
  const result = await run(process.execPath, [script], {
    cwd: devrulesRoot(context.repo),
    timeoutMs: 240_000,
    env: { ...process.env, DEVRULES_TEMPLATE_ROOT: devrulesRoot(context.repo) },
  });
  if (result.code !== 0 || result.overflow || !/PASS/.test(result.stdout)) {
    throw new Error(`representative clean-profile smoke failed (${result.code ?? result.signal ?? 'overflow'})`);
  }
  return {
    status: 'pass',
    script: `scripts/${SMOKE_SCRIPTS[context.packageName]}`,
    outputDigest: digest({ stdout: result.stdout, stderr: result.stderr }),
  };
}

async function currentSnapshots(repo, dependencies) {
  const [project, global] = await Promise.all([
    projectSettingsSnapshot(repo),
    globalSettingsSnapshot(dependencies),
  ]);
  if (project.error) throw new Error(`project settings are invalid: ${project.error}`);
  if (global.error) throw new Error(`global settings are invalid: ${global.error}`);
  return { project, global };
}

function supersededRecord(record, owner, now) {
  const next = structuredClone(record);
  next.lifecycle.state = 'superseded';
  next.lifecycle.updatedAt = now;
  next.lifecycle.retiredAt = now;
  next.lifecycle.supersededBy = owner;
  next.observation.structuralStatus = 'retired';
  next.observation.lastObservedAt = now;
  next.evolution.existingOwner = owner;
  next.evolution.disposition = 'retire-supersede';
  return next;
}

export async function planPiCapabilityCutover(options, dependencies = {}) {
  const packageName = String(options.packageName || '');
  const definition = STUDIED_PI_PACKAGES[packageName];
  if (!definition) throw new Error(`cutover requires one studied --package (${Object.keys(STUDIED_PI_PACKAGES).join(', ')})`);
  const comparison = dependencies.comparison || await comparePiCapabilitiesForRepo({
    repo: options.repo,
    packageNames: [packageName],
  }, dependencies);
  const receipt = comparison.receipt || comparison;
  const repo = comparison.repo || path.resolve(options.repo);
  const row = receipt.packages.find((item) => item.packageName === packageName);
  if (!row) throw new Error('comparison receipt does not contain the selected package');
  const snapshots = await currentSnapshots(repo, dependencies);
  const beforePackages = packageEntries(snapshots.project.value);
  const index = packageIndex(beforePackages, packageName);
  const afterPackages = index < 0 ? beforePackages : beforePackages.filter((_, itemIndex) => itemIndex !== index);
  const removedEntry = index < 0 ? null : beforePackages[index];
  const blockers = [...row.cutover.blockers];
  if (removedEntry !== null && assertNoKnownSecrets(JSON.stringify(removedEntry)).length) {
    blockers.push('package-entry-not-safe-for-private-rollback-backup');
  }
  if (row.cutover.status !== 'ready') blockers.push(`comparison-cutover-status-${row.cutover.status}`);
  if (index < 0) blockers.push('project-package-not-installed');
  const identity = {
    projectRef: receipt.projectRef,
    packageName,
    comparisonDigest: receipt.digest,
    projectSettingsDigest: settingsDigest(snapshots.project.value),
    projectPackagesDigest: settingsDigest(beforePackages),
    globalSettingsDigest: settingsDigest(snapshots.global.value),
  };
  const id = transactionId(identity);
  const plan = {
    schemaVersion: 1,
    recordType: 'devrules-pi-capability-cutover-plan',
    command: 'capability adoption cutover',
    status: blockers.length ? 'blocked' : 'planned',
    apply: false,
    transactionId: id,
    projectRef: receipt.projectRef,
    packageName,
    comparisonDigest: receipt.digest,
    cutoverOrder: definition.cutoverOrder,
    settings: {
      beforeDigest: settingsDigest(snapshots.project.value),
      beforePackagesDigest: settingsDigest(beforePackages),
      afterPackagesDigest: settingsDigest(afterPackages),
      globalBeforeDigest: settingsDigest(snapshots.global.value),
      removedIndex: index,
      removedEntryDigest: removedEntry === null ? null : digest(removedEntry),
    },
    rollback: { source: row.cutover.rollbackSource, privateBackupRequired: true },
    verification: {
      reloadReadback: true,
      packageResourceAbsent: true,
      globalSettingsUnchanged: true,
      representativeSmoke: `scripts/${SMOKE_SCRIPTS[packageName]}`,
      adoptionFinalState: 'superseded',
    },
    blockers: [...new Set(blockers)],
    authority: {
      projectPackageMutationOnly: true,
      globalMutationProhibited: true,
      readinessDoesNotAuthorizeApply: true,
    },
  };
  plan.planDigest = digest(plan);
  return { plan, comparison, snapshots, removedEntry, afterPackages, repo };
}

async function verifyRemoved(planState, dependencies) {
  const { plan, snapshots, afterPackages } = planState;
  const current = await currentSnapshots(planState.repo, dependencies);
  const expectedSettings = { ...snapshots.project.value, packages: afterPackages };
  if (!sameJson(current.project.value, expectedSettings)) throw new Error('project settings removal readback mismatch');
  if (settingsDigest(current.global.value) !== plan.settings.globalBeforeDigest) throw new Error('global Pi settings changed during project cutover');
  const parsed = parseSource(plan.rollback.source, planState.repo);
  if (parsed.type !== 'local' && await pathExists(parsed.expectedPath)) throw new Error('removed package path still exists');
  return current;
}

async function restorePackage(planState, dependencies) {
  const { plan, removedEntry } = planState;
  const runPi = dependencies.runPi || defaultRunPi;
  await runPi(['install', plan.rollback.source, '-l', '--approve'], { repo: planState.repo, operation: 'rollback' });
  const current = await projectSettingsSnapshot(planState.repo);
  if (current.error) throw new Error('project settings invalid after rollback install');
  const values = packageEntries(current.value);
  const currentIndex = packageIndex(values, plan.packageName);
  if (currentIndex < 0) throw new Error('rollback install did not restore the package');
  const without = values.filter((_, index) => index !== currentIndex);
  const currentNonPackages = { ...current.value };
  const originalNonPackages = { ...planState.snapshots.project.value };
  delete currentNonPackages.packages;
  delete originalNonPackages.packages;
  if (!sameJson(currentNonPackages, originalNonPackages)) {
    throw new Error('rollback refused because non-package project settings changed');
  }
  const restored = [...without];
  restored.splice(plan.settings.removedIndex, 0, removedEntry);
  const nextSettings = { ...current.value, packages: restored };
  await atomicWriteFile(current.path, `${JSON.stringify(nextSettings, null, 2)}\n`);
  const readback = await projectSettingsSnapshot(planState.repo);
  if (!sameJson(readback.value, planState.snapshots.project.value)) throw new Error('rollback did not restore exact project settings');
  const global = await globalSettingsSnapshot(dependencies);
  if (global.error || settingsDigest(global.value) !== plan.settings.globalBeforeDigest) throw new Error('global settings changed during rollback');
  return { status: 'restored', settingsDigest: settingsDigest(readback.value) };
}

export async function executePiCapabilityCutover(options, dependencies = {}) {
  const planState = await planPiCapabilityCutover(options, dependencies);
  if (!options.apply) return { ...planState.plan, applied: false };
  if (planState.plan.status !== 'planned') throw new Error(`cutover is blocked: ${planState.plan.blockers.join(', ')}`);
  if (!options.expectedComparisonDigest || options.expectedComparisonDigest !== planState.plan.comparisonDigest) {
    throw new Error('cutover apply requires the exact current --expected-comparison-digest');
  }
  const privateState = privatePaths(planState.plan.projectRef, planState.plan.transactionId, dependencies);
  await ensurePrivateDirectory(privateState.dataRoot);
  await ensurePrivateDirectory(privateState.projectRoot);
  return withFileLock(privateState.lock, async () => {
    const now = dependencies.now?.() || new Date().toISOString();
    let removalStarted = false;
    let record = await writePrivateRecord(privateState, {
      schemaVersion: 1,
      recordType: 'devrules-pi-capability-cutover-transaction',
      transactionId: planState.plan.transactionId,
      projectRef: planState.plan.projectRef,
      packageName: planState.plan.packageName,
      comparisonDigest: planState.plan.comparisonDigest,
      planDigest: planState.plan.planDigest,
      status: 'backed-up',
      startedAt: now,
      completedAt: null,
      backup: {
        removedEntry: planState.removedEntry,
        removedIndex: planState.plan.settings.removedIndex,
        beforeSettingsDigest: planState.plan.settings.beforeDigest,
        beforePackagesDigest: planState.plan.settings.beforePackagesDigest,
        globalSettingsDigest: planState.plan.settings.globalBeforeDigest,
        rollbackSource: planState.plan.rollback.source,
      },
      receipts: {},
      errorCode: null,
    });
    try {
      const runPi = dependencies.runPi || defaultRunPi;
      removalStarted = true;
      const remove = await runPi(['remove', planState.plan.rollback.source, '-l', '--approve'], {
        repo: planState.repo, operation: 'remove',
      });
      record.status = 'removed';
      record.receipts.remove = remove;
      record = await writePrivateRecord(privateState, record);
      await verifyRemoved(planState, { ...dependencies, repo: planState.repo });
      const reload = await (dependencies.reloadReadback || defaultReloadReadback)({
        repo: planState.repo, packageName: planState.plan.packageName,
      });
      record.status = 'reloaded';
      record.receipts.reload = reload;
      record = await writePrivateRecord(privateState, record);
      const smoke = await (dependencies.runSmoke || defaultRunSmoke)({
        repo: planState.repo,
        packageName: planState.plan.packageName,
        comparisonDigest: planState.plan.comparisonDigest,
      });
      if (smoke?.status !== 'pass') throw new Error('representative smoke did not return pass');
      record.status = 'smoke-passed';
      record.receipts.smoke = smoke;
      record = await writePrivateRecord(privateState, record);

      const authority = await readExternalCapabilityAuthority(planState.repo);
      if (authority.authority !== 'external-capability-adoptions') throw new Error('generic adoption authority disappeared during cutover');
      const prior = authority.generic.value.adoptions.find(({ source }) => source.identity === `npm:${planState.plan.packageName}`);
      if (!prior) throw new Error('cutover adoption record disappeared');
      const completedAt = dependencies.now?.() || new Date().toISOString();
      const mutation = await planExternalCapabilityMutation(planState.repo, {
        operation: 'upsert',
        record: supersededRecord(prior, STUDIED_PI_PACKAGES[planState.plan.packageName].owner, completedAt),
        now: completedAt,
      });
      const adoption = await applyExternalCapabilityMutation(mutation);
      if (!adoption.applied && adoption.status !== 'noop') throw new Error('superseded adoption readback failed');
      record.status = 'succeeded';
      record.completedAt = completedAt;
      record.receipts.adoption = {
        status: adoption.status,
        registryDigest: adoption.registryDigest || adoption.registry?.digest || null,
        lifecycle: adoption.record?.lifecycle?.state || 'superseded',
      };
      let terminalRecordWarning = null;
      try { record = await writePrivateRecord(privateState, record); } catch {
        terminalRecordWarning = 'private-terminal-record-write-failed-after-committed-adoption';
      }
      return {
        ...planState.plan,
        status: 'succeeded',
        applied: true,
        privateTransactionRef: `${planState.plan.projectRef}/${planState.plan.transactionId}`,
        readback: {
          packageAbsent: true,
          globalSettingsUnchanged: true,
          reload,
          smoke,
          adoptionState: 'superseded',
        },
        transactionIntegrityDigest: record.integrityDigest,
        warnings: terminalRecordWarning ? [terminalRecordWarning] : [],
      };
    } catch (error) {
      let rollback = { status: removalStarted ? 'failed' : 'not-required' };
      if (removalStarted) {
        try { rollback = await restorePackage(planState, dependencies); } catch (rollbackError) {
          rollback = { status: 'failed', errorCode: 'rollback-failed' };
          record.errorCode = 'cutover-failed-rollback-failed';
          record.receipts.rollback = rollback;
          record.status = 'rollback-failed';
          record.completedAt = dependencies.now?.() || new Date().toISOString();
          await writePrivateRecord(privateState, record);
          throw new Error(`cutover failed and rollback failed; recover ${privateState.record}`);
        }
      }
      record.errorCode = 'cutover-verification-failed';
      record.receipts.rollback = rollback;
      record.status = removalStarted ? 'rolled-back' : 'failed-before-removal';
      record.completedAt = dependencies.now?.() || new Date().toISOString();
      await writePrivateRecord(privateState, record);
      throw new Error(`cutover verification failed and ${rollback.status === 'restored' ? 'the pinned package was restored' : 'no removal occurred'}: ${error.message}`);
    }
  });
}
