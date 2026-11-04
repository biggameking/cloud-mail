import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeRel } from './fs-actions.mjs';
import { inspectGitRepository, parseGitHubRemote } from './git-repository.mjs';
import {
  normalizeDefaultProjectionSurfaces,
  safeRelative,
  skillIdIsValid,
  validateBundleManifest,
} from './skills-bundle-manifest.mjs';
import { normalizeUpstreamVerification } from './skills-bundle-verification.mjs';

const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_POLICY_PATH = path.join(MODULE_ROOT, 'registry', 'skills-bundle-authority.json');

export function homeDirectory(options = {}) {
  const env = options.env || process.env;
  return path.resolve(env.USERPROFILE || env.HOME || os.homedir());
}

function policyPath(options = {}) {
  const env = options.env || process.env;
  return path.resolve(
    options.policyPath
      || env.DEVRULES_SKILLS_BUNDLE_POLICY
      || DEFAULT_POLICY_PATH,
  );
}

export function defaultBundlePath(policy, options = {}) {
  const env = options.env || process.env;
  const configured = options.bundleRepo
    || options['bundle-repo']
    || env.DEVRULES_SKILLS_BUNDLE_REPO;
  if (configured) return path.resolve(String(configured).replace(/^~(?=\/|\\|$)/, homeDirectory(options)));
  const relative = safeRelative(policy.defaultSourceRelative, 'defaultSourceRelative');
  return path.join(homeDirectory(options), ...relative.split('/'));
}

function validateAuthorityPolicy(value, filePath) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('skills bundle authority policy must be an object');
  if (value.schemaVersion !== 1) throw new Error('skills bundle authority policy schemaVersion must be 1');
  if (!skillIdIsValid(value.bundleId)) throw new Error('skills bundle authority policy bundleId is invalid');
  if (!/^[^/]+\/[^/]+$/.test(String(value.repository || ''))) throw new Error('skills bundle authority policy repository must be owner/name');
  if (value.visibility !== 'private') throw new Error('skills bundle authority policy visibility must be private');
  if (value.enforcement !== 'required') throw new Error('skills bundle authority policy enforcement must be required');
  if (!/^github:[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(String(value.accountRef || ''))) throw new Error('skills bundle authority policy accountRef must identify a GitHub account');
  safeRelative(value.defaultSourceRelative, 'defaultSourceRelative');
  if (value.manifestPath !== 'skills-manifest.json') throw new Error('skills bundle authority policy manifestPath must be skills-manifest.json');
  const defaultProjectionSurfaces = normalizeDefaultProjectionSurfaces(value.defaultProjectionSurfaces);
  const upstreamVerification = normalizeUpstreamVerification(value.upstreamVerification);
  return { ...value, defaultProjectionSurfaces, upstreamVerification, path: normalizeRel(filePath) };
}

export async function readSkillsBundleAuthorityPolicy(options = {}) {
  const filePath = policyPath(options);
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    return validateAuthorityPolicy(parsed, filePath);
  } catch (error) {
    throw new Error(`Cannot read skills bundle authority policy ${filePath}: ${error.message}`);
  }
}

export async function readBundleManifest(repo, policy) {
  const filePath = path.join(repo, policy.manifestPath);
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    return validateBundleManifest(parsed, policy, filePath);
  } catch (error) {
    throw new Error(`Cannot read skills bundle manifest ${filePath}: ${error.message}`);
  }
}

// This is deliberately a small, read-only index lookup.  Existing local
// authority commands use it as a guard so a maintained Skill cannot be
// silently reintroduced as a device-local authority before the full bundle
// status check runs.
export async function readMaintainedSkillsBundle(options = {}) {
  const policy = await readSkillsBundleAuthorityPolicy(options);
  const repo = defaultBundlePath(policy, options);
  if (!(await existing(repo))) return { policy, repo, manifest: null, ids: new Set() };
  try {
    const manifest = await readBundleManifest(repo, policy);
    return { policy, repo, manifest, ids: new Set(manifest.skills.map((skill) => skill.id)) };
  } catch (error) {
    throw new Error(`Cannot enforce skills bundle authority guard: ${error.message}`);
  }
}

// Profile routing may recognize maintained Skills without rewriting their
// projections, but only when the local bundle manifest is itself backed by a
// clean Git clone on the declared remote and exact upstream commit. A raw
// manifest copied in by an external sync mechanism is never enough.
export async function readVerifiedMaintainedSkillsBundle(options = {}) {
  const maintained = await readMaintainedSkillsBundle(options);
  if (!maintained.manifest) return { ...maintained, verified: true, git: null };
  const git = await inspectGitRepository(maintained.repo, { fetch: false });
  const remote = git.remote ? parseGitHubRemote(git.remote) : null;
  const expected = String(maintained.policy.repository || '').toLowerCase();
  const actual = String(remote?.nameWithOwner || '').toLowerCase();
  if (
    !git.remoteTopologyValid
    || !actual
    || actual !== expected
    || git.dirty
    || git.ahead !== 0
    || git.behind !== 0
    || !git.head
    || git.head !== git.upstreamSha
  ) {
    throw new Error('Maintained Skill profile routing requires a clean bundle clone equal to its declared upstream repository');
  }
  return { ...maintained, verified: true, git };
}

export async function existing(target) {
  return fs.lstat(target).then(() => true).catch(() => false);
}

export async function inspectBootstrapTarget(target) {
  const stat = await fs.lstat(target).catch((error) => {
    if (error?.code === 'ENOENT') return null;
    throw error;
  });
  if (!stat) return { state: 'missing', path: target };
  if (stat.isSymbolicLink()) {
    return { state: 'occupied', path: target, reason: 'bundle authority target is a symbolic link' };
  }
  if (!stat.isDirectory()) {
    return { state: 'occupied', path: target, reason: 'bundle authority target is not a directory' };
  }
  const entries = await fs.readdir(target, { withFileTypes: true });
  if (!entries.length) return { state: 'empty', path: target };
  return { state: 'occupied', path: target, reason: 'bundle authority target is not empty' };
}
