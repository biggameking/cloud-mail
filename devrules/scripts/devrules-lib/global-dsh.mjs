import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { replaceManagedDirectory } from './managed-directory-install.mjs';
import { DSH_BUNDLE_NAME, probeDshCompatibility } from './dsh-compatibility.mjs';

export const DSH_MANAGED_BY = 'devrules/deepseek-harness-surface';
export const DSH_BUNDLE_PATH = path.join('.devrules', 'dsh-bundle');
export const DSH_PRESET_PATH = path.join('.agent-presets', 'devrules-standard');
const MARKER = '.devrules-managed.json';
const execFileAsync = promisify(execFile);
const PROFILES = ['web', 'headless'];

async function readText(filePath) {
  try { return await fs.readFile(filePath, 'utf8'); } catch (error) {
    if (error?.code === 'ENOENT') return '';
    throw error;
  }
}

async function pathExists(target) {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

export async function shouldManageDshSurface(surface, dshHome) {
  return surface === 'dsh' || (surface === 'all' && await pathExists(dshHome));
}

async function collect(root, relative = '') {
  const current = path.join(root, relative);
  let entries;
  try { entries = await fs.readdir(current, { withFileTypes: true }); } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const child = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...await collect(root, child));
    else if (entry.isFile()) files.push(child.split(path.sep).join('/'));
    else throw new Error(`DSH managed source contains unsupported entry: ${path.join(root, child)}`);
  }
  return files;
}

async function sourceTree(root) {
  const names = (await collect(root)).filter((name) => name !== MARKER);
  const files = [];
  const hash = crypto.createHash('sha256');
  for (const relativePath of names) {
    const content = await fs.readFile(path.join(root, relativePath), 'utf8');
    hash.update(`${relativePath}\0${content.length}\0${content}`);
    files.push({ relativePath, content });
  }
  const sourceDigest = `sha256:${hash.digest('hex')}`;
  const marker = { schemaVersion: 1, managedBy: DSH_MANAGED_BY, sourceDigest, files: names };
  files.push({ relativePath: MARKER, content: `${JSON.stringify(marker, null, 2)}\n` });
  return { files, sourceDigest, marker };
}

async function installedState(root, expected) {
  const markerText = await readText(path.join(root, MARKER));
  if (!markerText) return { exists: false, owned: false, current: false, reason: 'missing' };
  let marker;
  try { marker = JSON.parse(markerText); } catch { return { exists: true, owned: false, current: false, reason: 'invalid marker' }; }
  const owned = marker.managedBy === DSH_MANAGED_BY;
  if (!owned) return { exists: true, owned: false, current: false, reason: 'not owned by devrules' };
  const actual = await collect(root);
  const expectedNames = expected.files.map(({ relativePath }) => relativePath).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expectedNames)) return { exists: true, owned, current: false, reason: 'file set drifted' };
  for (const file of expected.files) {
    if (await readText(path.join(root, file.relativePath)) !== file.content) return { exists: true, owned, current: false, reason: `${file.relativePath} drifted` };
  }
  return { exists: true, owned, current: true, reason: 'managed tree matches source digest' };
}

export async function expectedDshSurface(templateRoot) {
  const integrationRoot = path.join(templateRoot, 'integrations', 'deepseek-harness');
  const compatibility = JSON.parse(await fs.readFile(path.join(integrationRoot, 'compatibility.json'), 'utf8'));
  const presetContent = await fs.readFile(path.join(integrationRoot, 'presets', 'devrules-standard', 'agent.cordis.yml'), 'utf8');
  const presetDigest = crypto.createHash('sha256').update(presetContent).digest('hex');
  if (presetDigest !== compatibility.preset.managedSha256) {
    throw new Error(`Managed DSH preset digest is unknown: ${presetDigest}; expected ${compatibility.preset.managedSha256}`);
  }
  const bundle = await sourceTree(path.join(integrationRoot, 'package'));
  const preset = await sourceTree(path.join(integrationRoot, 'presets', 'devrules-standard'));
  return { bundle, preset };
}

export async function auditDsh(templateRoot, dshHome) {
  const expected = await expectedDshSurface(templateRoot);
  const bundleRoot = path.join(dshHome, DSH_BUNDLE_PATH);
  const presetRoot = path.join(dshHome, DSH_PRESET_PATH);
  const [bundle, preset] = await Promise.all([
    installedState(bundleRoot, expected.bundle),
    installedState(presetRoot, expected.preset),
  ]);
  const activation = await dshActivationState(dshHome);
  return [
    { name: 'dsh-bundle-managed-current', ok: bundle.current, detail: `${bundleRoot}: ${bundle.reason}` },
    { name: 'dsh-preset-managed-current', ok: preset.current, detail: `${presetRoot}: ${preset.reason}` },
    { name: 'dsh-user-state-unowned', ok: true, detail: 'credentials, sessions, activation and leases are outside managed paths' },
    { name: 'dsh-profile-activation-consistent', ok: activation.active.length === 0 || activation.active.length === PROFILES.length, detail: activation.active.length ? `active profiles: ${activation.active.join(', ')}` : 'staged; device-local activation not enabled' },
  ];
}

export async function planInstallDsh(templateRoot, dshHome, actions) {
  const expected = await expectedDshSurface(templateRoot);
  for (const [relativePath, tree] of [[DSH_BUNDLE_PATH, expected.bundle], [DSH_PRESET_PATH, expected.preset]]) {
    const target = path.join(dshHome, relativePath);
    const state = await installedState(target, tree);
    if (state.exists && !state.owned) throw new Error(`Refusing to replace unowned DSH path: ${target}`);
    if (!state.current) actions.push({ kind: 'replace-directory', path: target, files: tree.files });
  }
}

export async function uninstallDsh(dshHome) {
  const activation = await dshActivationState(dshHome);
  if (activation.active.length) {
    throw new Error(`Refusing to remove an active DSH surface; deactivate profiles first: ${activation.active.join(', ')}`);
  }
  const removed = [];
  for (const relativePath of [DSH_BUNDLE_PATH, DSH_PRESET_PATH]) {
    const target = path.join(dshHome, relativePath);
    const marker = await readText(path.join(target, MARKER));
    if (!marker) continue;
    let parsed;
    try { parsed = JSON.parse(marker); } catch { throw new Error(`Refusing to remove DSH path with invalid ownership marker: ${target}`); }
    if (parsed.managedBy !== DSH_MANAGED_BY) throw new Error(`Refusing to remove unowned DSH path: ${target}`);
    await fs.rm(target, { recursive: true, force: true });
    removed.push(target);
  }
  return removed;
}

export async function dshActivationState(dshHome) {
  const active = [];
  for (const profile of PROFILES) {
    const packagePath = path.join(dshHome, 'profiles', profile, 'package.json');
    const text = await readText(packagePath);
    if (!text) continue;
    let value;
    try { value = JSON.parse(text); } catch { throw new Error(`DSH profile package is not valid JSON: ${packagePath}`); }
    const dependency = value.dependencies?.[DSH_BUNDLE_NAME];
    const bundles = value.dsh?.profile?.bundles;
    if (dependency || (Array.isArray(bundles) && bundles.includes(DSH_BUNDLE_NAME))) {
      if (!dependency || !Array.isArray(bundles) || !bundles.includes(DSH_BUNDLE_NAME)) {
        throw new Error(`DSH profile has partial devrules activation: ${packagePath}`);
      }
      active.push(profile);
    }
  }
  return { active, profiles: PROFILES };
}

export async function activateDsh(templateRoot, dshHome, command = 'dsh') {
  const compatibility = await probeDshCompatibility(templateRoot, dshHome, command);
  if (!compatibility.admitted) {
    throw new Error(`DSH compatibility is ${compatibility.status}: ${compatibility.reason}. Activation rejected.`);
  }
  const bundlePath = path.join(dshHome, DSH_BUNDLE_PATH);
  for (const profile of PROFILES) {
    await execFileAsync(command, ['plugin', '--profile', profile, 'add', bundlePath], {
      encoding: 'utf8', timeout: 120_000, env: { ...process.env, DSH_HOME: dshHome }, maxBuffer: 8 * 1024 * 1024,
    });
  }
  const state = await dshActivationState(dshHome);
  if (state.active.length !== PROFILES.length) throw new Error('DSH activation did not converge every managed profile');
  return { version: compatibility.version, compatibility, ...state };
}

export async function deactivateDsh(dshHome, command = 'dsh') {
  const state = await dshActivationState(dshHome);
  for (const profile of state.active) {
    await execFileAsync(command, ['plugin', '--profile', profile, 'remove', DSH_BUNDLE_NAME], {
      encoding: 'utf8', timeout: 120_000, env: { ...process.env, DSH_HOME: dshHome }, maxBuffer: 8 * 1024 * 1024,
    });
  }
  const finalState = await dshActivationState(dshHome);
  if (finalState.active.length) throw new Error(`DSH deactivation incomplete: ${finalState.active.join(', ')}`);
  return finalState;
}

export { replaceManagedDirectory };
