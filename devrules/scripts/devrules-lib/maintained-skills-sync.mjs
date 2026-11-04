import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const POLICY_RELATIVE_PATH = path.join('registry', 'skills-bundle-authority.json');
const MODULE_RELATIVE_PATH = path.join('scripts', 'devrules-lib', 'skills-bundle-authority.mjs');
const CONSISTENCY_MODULE_RELATIVE_PATH = path.join('scripts', 'devrules-lib', 'skills-consistency.mjs');

async function regularFile(filePath) {
  const stat = await fs.lstat(filePath).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  return Boolean(stat?.isFile() && !stat.isSymbolicLink());
}

function blocked(reason, additions = {}) {
  return {
    schemaVersion: 1,
    command: 'skills bundle sync',
    status: 'blocked',
    mode: 'blocked',
    actions: [],
    reason,
    ...additions,
  };
}

async function refreshDeviceObservation(root, options) {
  // A project-root sync must not rewrite the same device observation once per
  // project. The device-level pass below records the global authority catalog
  // exactly once; project projections are still checked independently.
  if (options.projectRoot) return { status: 'skipped', reason: 'project projection sync does not rewrite the device-wide observation' };
  const modulePath = path.join(root, CONSISTENCY_MODULE_RELATIVE_PATH);
  if (!(await regularFile(modulePath))) {
    return { status: 'skipped', reason: 'the active release has no Skill observation implementation' };
  }
  try {
    const implementation = await import(pathToFileURL(modulePath).href);
    if (typeof implementation.commandSkillsObserve !== 'function') {
      return { status: 'blocked', reason: 'Skill observation implementation does not export commandSkillsObserve' };
    }
    let output;
    const result = await implementation.commandSkillsObserve({
      env: options.env,
      homeDir: options.homeDir,
      apply: options.apply !== false,
    }, {
      output: (value) => { output = value; },
    });
    return { status: 'pass', ...(output || result || {}) };
  } catch (error) {
    return { status: 'blocked', reason: `device Skill observation failed closed: ${error.message}` };
  }
}

/**
 * Run the maintained Skill bundle sync from the release currently being
 * activated. Loading the implementation from templateRoot is important: a
 * device must use the newly activated release's authority policy and sync
 * safety rules, not the updater process's previous source tree.
 */
export async function syncMaintainedSkillsBundle(templateRoot, options = {}) {
  if (options.syncMaintainedSkillsBundle) {
    return options.syncMaintainedSkillsBundle({ templateRoot, ...options });
  }

  const root = path.resolve(templateRoot);
  const policyPath = path.join(root, POLICY_RELATIVE_PATH);
  const modulePath = path.join(root, MODULE_RELATIVE_PATH);
  const policyPresent = await regularFile(policyPath);
  const modulePresent = await regularFile(modulePath);
  if (!policyPresent && !modulePresent) {
    return {
      schemaVersion: 1,
      command: 'skills bundle sync',
      status: 'skipped',
      mode: 'skipped',
      actions: [],
      reason: 'the active release does not declare maintained Skill authority',
    };
  }
  if (!modulePresent) return blocked('the active release declares maintained Skill authority but lacks its sync implementation');

  let implementation;
  try {
    implementation = await import(pathToFileURL(modulePath).href);
  } catch (error) {
    return blocked(`maintained Skill sync implementation could not be loaded: ${error.message}`);
  }
  if (typeof implementation.commandSkillsBundleSync !== 'function') {
    return blocked('maintained Skill sync implementation does not export commandSkillsBundleSync');
  }

  let output;
  try {
    const result = await implementation.commandSkillsBundleSync({
      env: options.env,
      homeDir: options.homeDir,
      policyPath: options.skillsBundlePolicyPath,
      bundleRepo: options.skillsBundleRepo,
      statePath: options.skillsBundleStatePath,
      projectRoot: options.projectRoot,
      fetch: options.fetchMaintainedSkills !== false,
      apply: options.apply !== false,
    }, {
      output: (value) => { output = value; },
    });
    const effective = output || result;
    if (!effective || effective.mode === 'blocked' || effective.status === 'fail') {
      return {
        ...(effective || {}),
        schemaVersion: 1,
        command: 'skills bundle sync',
        status: 'blocked',
        mode: 'blocked',
        actions: effective?.actions || [],
        reason: effective?.reason || 'maintained Skill authority or projection sync was blocked',
      };
    }
    // commandSkillsBundleSync performs a final local verification after the
    // write path, without a second remote fetch. A successful apply/current
    // result is therefore healthy even if that final snapshot is marked
    // "remote-unchecked"; the fetch-and-fast-forward gate already ran before
    // any projection write.
    const observation = await refreshDeviceObservation(root, options);
    return {
      ...effective,
      schemaVersion: 1,
      command: 'skills bundle sync',
      status: observation.status === 'blocked' ? 'blocked' : 'pass',
      mode: effective.mode || 'current',
      actions: effective.actions || [],
      observation,
    };
  } catch (error) {
    return blocked(`maintained Skill sync failed closed: ${error.message}`);
  }
}
