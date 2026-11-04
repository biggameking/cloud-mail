// Release safety controls for the template auto-updater: a Git-tracked
// withdrawal list read from the release repository's default branch, a
// device-local pin that caps automatic updates, and rollback to an already
// installed immutable release.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runGit } from './git-repository.mjs';
import { remoteIdentity } from './template-authority.mjs';
import { readTemplateAutoUpdateHistory } from './template-auto-update-history.mjs';
import { readRollbackState, prepareRollbackIncident, finishRollbackIncident, publishRollbackIncident, recordRollbackPublication } from './template-rollback-report.mjs';

export const RELEASE_WITHDRAWALS_PATH = 'registry/release-withdrawals.json';
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function env(options = {}) {
  return options.env || process.env;
}

export function validateReleaseWithdrawals(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['withdrawal list must be an object'];
  if (value.schemaVersion !== 1) errors.push('withdrawal list schemaVersion must be 1');
  if (!Array.isArray(value.withdrawals)) return [...errors, 'withdrawals must be an array'];
  const seen = new Set();
  value.withdrawals.forEach((entry, index) => {
    const at = `withdrawals[${index}]`;
    if (!VERSION.test(String(entry?.version || ''))) errors.push(`${at}.version must be a release version`);
    else if (seen.has(entry.version)) errors.push(`${at}.version ${entry.version} is listed twice`);
    seen.add(entry?.version);
    if (String(entry?.reason || '').trim().length < 12) errors.push(`${at}.reason must explain the withdrawal`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry?.withdrawnAt || ''))) errors.push(`${at}.withdrawnAt must be YYYY-MM-DD`);
  });
  return errors;
}

// The list is read from the release repository's default-branch tip, because a
// withdrawn release's own commit cannot list itself. A remote without the file
// withdraws nothing; a malformed list fails closed.
export async function readReleaseWithdrawals(repo, ref) {
  const shown = await runGit(repo, ['show', `${ref}:${RELEASE_WITHDRAWALS_PATH}`], { allowFailure: true, trimOutput: false });
  if (!shown.ok) return new Map();
  let parsed;
  try {
    parsed = JSON.parse(shown.stdout);
  } catch (error) {
    throw new Error(`release withdrawal list is not valid JSON: ${error.message}`);
  }
  const errors = validateReleaseWithdrawals(parsed);
  if (errors.length) throw new Error(`release withdrawal list is invalid: ${errors.join('; ')}`);
  return new Map(parsed.withdrawals.map((entry) => [entry.version, entry.reason.trim()]));
}

export function defaultTemplateReleasePinPath(options = {}) {
  return path.resolve(env(options).DEVRULES_TEMPLATE_AUTO_UPDATE_PIN
    || path.join(options.homeDir || os.homedir(), '.config', 'devrules', 'template-auto-update-pin.json'));
}

export async function readTemplateReleasePin(options = {}) {
  const pinPath = options.pinPath || defaultTemplateReleasePinPath(options);
  let text;
  try {
    text = await fs.readFile(pinPath, 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  const pin = JSON.parse(text);
  if (pin?.schemaVersion !== 1 || !VERSION.test(String(pin.version || ''))) {
    throw new Error(`template release pin ${pinPath} is invalid; repair or remove it with \`devrules template auto-update unpin --apply\``);
  }
  return { version: pin.version, reason: String(pin.reason || ''), pinnedAt: String(pin.pinnedAt || '') };
}

async function writePin(pinPath, pin) {
  await fs.mkdir(path.dirname(pinPath), { recursive: true });
  const temporary = `${pinPath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify({ schemaVersion: 1, ...pin }, null, 2)}\n`);
  await fs.rename(temporary, pinPath);
}

export async function setTemplateReleasePin(options = {}) {
  const pinPath = options.pinPath || defaultTemplateReleasePinPath(options);
  const version = String(options.version || '').replace(/^v/, '');
  if (!VERSION.test(version)) throw new Error('pin requires --version <release version>');
  const pin = { version, reason: String(options.reason || 'pinned by the device owner'), pinnedAt: (options.now || new Date()).toISOString() };
  if (options.apply === true) await writePin(pinPath, pin);
  return { kind: 'devrules-template-release-pin', status: options.apply === true ? 'pinned' : 'planned', pinPath, pin };
}

export async function clearTemplateReleasePin(options = {}) {
  const pinPath = options.pinPath || defaultTemplateReleasePinPath(options);
  const previous = await readTemplateReleasePin({ ...options, pinPath }).catch(() => null);
  if (options.apply === true) await fs.rm(pinPath, { force: true });
  return { kind: 'devrules-template-release-pin', status: options.apply === true ? 'unpinned' : 'planned', pinPath, previous };
}

// Prefer the actual pre-upgrade baseline, including skipped release numbers.
export function previousRollbackVersions(history, current, rejectedVersions = []) {
  const rejected = new Set(rejectedVersions);
  for (const record of history.records || []) {
    if (record.activation?.status === 'fail' && record.releases?.candidate?.version) rejected.add(record.releases.candidate.version);
  }
  const versions = [];
  const add = (entry) => {
    if (entry?.templateId === current.templateId && Number(entry.revision) < current.revision
      && VERSION.test(entry.version || '') && !rejected.has(entry.version) && !versions.includes(entry.version)) versions.push(entry.version);
  };
  for (const record of [...(history.records || [])].reverse()) {
    if (record.updateApplied && (record.releases?.installed || record.releases?.candidate)?.version === current.version) add(record.releases.current);
    if (record.activation?.status === 'pass') add(record.releases?.installed || record.releases?.current);
  }
  return versions;
}

export async function rollbackTemplateRelease(options = {}) {
  const runtime = await options.resolveRuntime();
  const current = await options.inspectRelease(runtime.templateRoot);
  const state = await readRollbackState(options);
  const history = await (options.readHistory || readTemplateAutoUpdateHistory)({ ...options, limit: Number.MAX_SAFE_INTEGER });
  const requested = String(options.to || '').replace(/^v/, '');
  if (requested && !VERSION.test(requested)) throw new Error('rollback --to must be a release version');
  if (!requested && history.status === 'invalid') return { kind: 'devrules-template-release-rollback', status: 'blocked', reason: history.reason };
  const releasesDirectory = options.resolveReleasesDirectory(runtime.templateRoot);
  const versions = requested ? [requested] : previousRollbackVersions(history, current.source, state.rejectedVersions);
  let target;
  const skipped = [];
  const withdrawals = options.withdrawals || await readReleaseWithdrawals(runtime.sourceRoot || runtime.templateRoot, `origin/${current.defaultBranch || 'main'}`);
  for (const version of versions) {
    if (withdrawals.has(version)) { skipped.push({ version, reason: 'release is withdrawn' }); continue; }
    try {
      const root = path.join(releasesDirectory, `v${version}`);
      const inspected = await options.inspectRelease(root);
      if (inspected.source.version !== version) throw new Error('installed release version differs from the selected version');
      if (inspected.source.templateId !== current.source.templateId) throw new Error('release belongs to a different template');
      if (remoteIdentity(inspected.source.declaredRemote) !== remoteIdentity(current.source.declaredRemote)) throw new Error('release belongs to a different source repository');
      if (inspected.source.revision > current.source.revision) throw new Error('rollback target is newer than the active release');
      if (inspected.source.revision === current.source.revision && version !== current.source.version) throw new Error('release reuses the active revision with a different version');
      target = { ...inspected, root }; break;
    } catch (error) {
      if (requested) throw new Error(`release v${version} is not installed or cannot be used: ${error.message}`);
      skipped.push({ version, reason: error.message });
    }
  }
  if (!target) return { kind: 'devrules-template-release-rollback', status: 'blocked', skipped,
    reason: 'No verified previous device baseline is available. Specify --to using an installed release; no adjacent version was guessed.' };
  const version = target.source.version;
  const plan = { kind: 'devrules-template-release-rollback',
    from: { version: current.source.version, revision: current.source.revision, commit: current.source.commit, root: runtime.templateRoot },
    to: { version, revision: target.source.revision, commit: target.source.commit, root: target.root },
    selection: { mode: requested ? 'explicit' : 'device-history', skipped,
      confidence: 'Previously used baseline without a recorded rejection; absence of a complaint is not proof of correctness.' } };
  const recoveryOptions = { ...options, runtimeConfigPath: runtime.configPath || options.runtimeConfigPath,
    pinPath: options.pinPath || defaultTemplateReleasePinPath(options), rollbackFromRoot: current.source.version === version && state.lastIncident?.to === version
    ? state.lastIncident.fromRoot || runtime.templateRoot : runtime.templateRoot };
  if (options.apply !== true) return { ...plan, status: 'planned',
    projects: options.convergeProjects ? await options.convergeProjects(runtime, target, recoveryOptions) : null };
  if (runtime.source !== 'config') return { ...plan, status: 'blocked', reason: 'rollback requires device-local runtime.json; environment/fallback roots cannot be switched atomically' };
  const prepared = await prepareRollbackIncident(plan, history, recoveryOptions);
  let result;
  try {
    // Pin before switching: a crash or partial recovery cannot immediately upgrade again.
    const pin = await setTemplateReleasePin({ ...options, version, apply: true,
      reason: `user rollback from v${current.source.version}; incident ${prepared.incident.incidentId}` });
    const activation = await options.activate(runtime, target.root, { ...recoveryOptions,
      rollbackBackupDirectory: prepared.directory });
    let projects;
    if (activation.runtime) {
      // A surface failure must not stop independent project recovery.
      if (options.convergeProjects) projects = await options.convergeProjects(runtime, target, {
        ...recoveryOptions, rollbackBackupDirectory: prepared.directory, apply: true });
    }
    const complete = activation.runtime && activation.deviceSurfaces && projects?.status === 'pass';
    result = { ...plan, status: !activation.runtime ? 'failed' : complete ? 'rolled-back' : 'rolled-back-partial',
      activation, projects, pin: pin.pin,
      ...(complete ? {} : { reason: [...(activation.errors || []), projects?.status !== 'pass' ? 'Project recovery is incomplete or not observed.' : ''].filter(Boolean).join('; ') }) };
  } catch (error) { result = { ...plan, status: 'failed', reason: error.message }; }
  let report;
  try {
    const body = await (options.finishIncident || finishRollbackIncident)(prepared, result, recoveryOptions);
    report = await publishRollbackIncident(prepared, body, current.manifest?.sourceRepository || current.source.declaredRemote, options);
    await recordRollbackPublication(prepared, report, options);
  } catch (error) {
    report = { status: 'pending', ...(report?.url ? { url: report.url } : {}), reportPath: prepared.reportPath,
      reason: 'Diagnostic persistence is incomplete; the recovery result remains valid.', error: error.message };
  }
  return { ...result, report };
}
