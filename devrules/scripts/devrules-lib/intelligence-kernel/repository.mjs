import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fingerprintGitWorktree } from '../git-worktree-fingerprint.mjs';

import { DOMAIN_CONTRACTS, ROUTING_CONTRACTS } from '../../../hooks/host-capability-definitions.mjs';
import { HOST_ADAPTER_EVENTS, hostCapabilityRegistry } from '../../../hooks/host-capability-registry.mjs';
import { assertModuleManifest } from '../modules/contract.mjs';
import { intelligenceDigest } from './contract-core.mjs';

const CAPABILITY_IDENTITIES = new Set([
  ...Object.keys(ROUTING_CONTRACTS),
  ...Object.keys(DOMAIN_CONTRACTS),
].map((id) => `${id}@1`));
const COMMIT_PATTERN = /^[a-f0-9]{40,64}$/;
const EXPLICIT_COMMIT_PATTERN = /^[a-f0-9]{7,64}$/;

export class IntelligenceRepositoryError extends Error {
  constructor(code, target, detail = '') {
    super(`Intelligence repository scan failed (${code}) at ${target}${detail ? `: ${detail}` : ''}`);
    this.name = 'IntelligenceRepositoryError';
    this.code = code;
    this.target = target;
  }
}

function fail(code, target, detail = '') {
  throw new IntelligenceRepositoryError(code, target, detail);
}

function slash(value) {
  return String(value).split(path.sep).join('/');
}

function safeRelativePath(relativePath, label) {
  const normalized = slash(relativePath);
  if (
    !normalized
    || normalized.startsWith('/')
    || normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    fail('unsafe-path', label || normalized || '<empty>');
  }
  return normalized;
}

async function lstat(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (
    !relative.startsWith(`..${path.sep}`)
    && relative !== '..'
    && !path.isAbsolute(relative)
  );
}

async function realDirectory(target, label) {
  const state = await lstat(target);
  if (!state?.isDirectory() || state.isSymbolicLink()) fail('real-directory-required', label);
  return fs.realpath(target);
}

async function walkSafePath(root, relativePath, { required = true, symlinkCode = 'symlink-traversal' } = {}) {
  const normalized = safeRelativePath(relativePath, relativePath);
  let current = root;
  for (const segment of normalized.split('/')) {
    current = path.join(current, segment);
    const state = await lstat(current);
    if (!state) {
      if (!required) return null;
      fail('missing-path', normalized);
    }
    if (state.isSymbolicLink()) fail(symlinkCode, normalized);
  }
  const resolved = await fs.realpath(current);
  if (!inside(root, resolved)) fail('outside-root', normalized);
  return { normalized, resolved };
}

async function safeText(root, relativePath, { required = true, maxBytes = 2_000_000 } = {}) {
  const walked = await walkSafePath(root, relativePath, { required });
  if (!walked) return null;
  const state = await fs.stat(walked.resolved);
  if (!state.isFile()) fail('regular-file-required', walked.normalized);
  if (state.size > maxBytes) fail('file-too-large', walked.normalized);
  const bytes = await fs.readFile(walked.resolved);
  if (bytes.includes(0)) fail('text-file-required', walked.normalized);
  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    fail('utf8-required', walked.normalized);
  }
  return {
    path: walked.normalized,
    content,
    size: bytes.length,
    digest: intelligenceDigest({ path: walked.normalized, content }),
  };
}

async function safeOwnerExists(root, relativePath) {
  const walked = await walkSafePath(root, relativePath, {
    required: false,
    symlinkCode: 'owner-symlink-traversal',
  });
  return Boolean(walked);
}

function manifestFact(manifest) {
  assertModuleManifest(manifest, {
    capabilityIds: CAPABILITY_IDENTITIES,
    hostIds: new Set(Object.keys(hostCapabilityRegistry().hosts)),
    hostEvents: new Set(HOST_ADAPTER_EVENTS),
  });
  return {
    id: manifest.id,
    revision: manifest.revision,
    owner: manifest.owner,
    summary: manifest.summary,
    archetypes: [...manifest.archetypes],
    capabilities: [...manifest.provides.capabilities],
    requiresModules: [...manifest.requires.modules],
    requiresCapabilities: [...manifest.requires.capabilities],
    optionalCapabilities: [...manifest.requires.optionalCapabilities],
    activationMode: manifest.activation.mode,
    activationRoutes: [...manifest.activation.routes],
    activationCommands: [...manifest.activation.commands],
    discoveryTerms: [...(manifest.discovery?.terms || [])],
  };
}

async function discoverRoot(inputRoot) {
  const requested = path.resolve(String(inputRoot || process.cwd()));
  const requestedReal = await realDirectory(requested, requested);
  const candidates = [requestedReal, path.join(requestedReal, 'devrules')];
  for (const candidate of candidates) {
    const modules = await lstat(path.join(candidate, 'modules'));
    if (modules?.isDirectory() && !modules.isSymbolicLink()) return fs.realpath(candidate);
  }
  fail('authority-root-unavailable', requested);
}

async function readAuthorityDirectory(root, name, extension) {
  const target = path.join(root, name);
  const state = await lstat(target);
  if (!state) return { name, files: [], missing: true, digest: intelligenceDigest([]) };
  if (!state.isDirectory() || state.isSymbolicLink()) fail('authority-directory', name);
  const entries = await fs.readdir(target, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink()) fail('authority-symlink', `${name}/${entry.name}`);
    if (!entry.isFile() || !entry.name.endsWith(extension)) continue;
    const file = await safeText(root, `${name}/${entry.name}`);
    const description = file.content.match(/^description:\s*(.+)$/m)?.[1]?.trim() || '';
    files.push({ path: file.path, digest: file.digest, size: file.size, description });
  }
  return { name, files, missing: false, digest: intelligenceDigest(files) };
}

function readGit(root, args) {
  return spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', root, ...args], {
    encoding: 'utf8', timeout: 5000, maxBuffer: 256 * 1024, windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
  });
}

function readCommitIdentity(root, explicitCommit, authorityPaths) {
  if (explicitCommit && !EXPLICIT_COMMIT_PATTERN.test(String(explicitCommit))) fail('commit-format', 'commitSha');
  const head = readGit(root, ['rev-parse', '--verify', 'HEAD^{commit}']);
  const observed = String(head.stdout || '').trim().toLowerCase();
  if (head.status !== 0 || !COMMIT_PATTERN.test(observed)) {
    return { commitSha: 'unavailable', commitVerified: false, authorityWorktreeStatus: 'unavailable' };
  }
  if (explicitCommit) {
    const resolved = readGit(root, ['rev-parse', '--verify', `${explicitCommit}^{commit}`]);
    if (resolved.status !== 0 || String(resolved.stdout || '').trim().toLowerCase() !== observed) {
      fail('commit-mismatch', 'commitSha', 'expected commit does not resolve to observed HEAD');
    }
  }
  const status = readGit(root, ['status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules', '--', ...authorityPaths]);
  return { commitSha: observed, commitVerified: true,
    authorityWorktreeStatus: status.status !== 0 ? 'unavailable' : String(status.stdout || '').trim() ? 'dirty' : 'clean' };
}

export async function inspectDevRulesRepository(inputRoot, options = {}) {
  const root = await discoverRoot(inputRoot);
  const initialHead = readGit(root, ['rev-parse', '--verify', 'HEAD']);
  const initialContent = initialHead.status === 0 ? await fingerprintGitWorktree(root) : null;
  const modulesRoot = await realDirectory(path.join(root, 'modules'), 'modules');
  const entries = await fs.readdir(modulesRoot, { withFileTypes: true });
  const modules = [];
  const capabilityOwners = new Map();
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (entry.isSymbolicLink()) fail('module-symlink', `modules/${entry.name}`);
    if (!entry.isDirectory()) continue;
    const manifestPath = `modules/${entry.name}/module.json`;
    const file = await safeText(root, manifestPath);
    let manifest;
    try {
      manifest = JSON.parse(file.content);
    } catch {
      fail('manifest-json', manifestPath);
    }
    if (manifest.id !== entry.name) fail('module-id-mismatch', manifestPath);
    let fact;
    try {
      fact = manifestFact(manifest);
    } catch (error) {
      fail('module-contract', manifestPath, error instanceof Error ? error.message : String(error));
    }
    const ownerExists = await safeOwnerExists(root, fact.owner);
    const module = {
      ...fact,
      manifestPath,
      manifestDigest: file.digest,
      ownerExists,
    };
    modules.push(module);
    for (const capability of fact.capabilities) {
      const owners = capabilityOwners.get(capability) || [];
      owners.push({ moduleId: fact.id, owner: fact.owner, manifestPath });
      capabilityOwners.set(capability, owners);
    }
  }
  if (!modules.length) fail('empty-module-authority', 'modules');

  const duplicateCapabilities = [...capabilityOwners.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([capability, owners]) => ({ capability, owners }))
    .sort((left, right) => left.capability.localeCompare(right.capability));
  const rules = await readAuthorityDirectory(root, 'rules', '.md');
  const workflows = await readAuthorityDirectory(root, 'workflows', '.md');
  const systemMap = await safeText(root, 'system-map.md', { required: false });
  const alwaysReadme = await safeText(root, 'always-readme.md', { required: false });
  const identity = readCommitIdentity(root, options.commitSha, ['modules', 'rules', 'workflows', 'system-map.md', 'always-readme.md', ...modules.map(({owner})=>owner)]);
  let workingTreeDigest;
  if (identity.commitVerified) workingTreeDigest = await fingerprintGitWorktree(root);
  if (initialContent !== (workingTreeDigest || null)) fail('source-changed-during-assessment', 'repository');
  const semanticModules = modules.map(({ ownerExists, ...module }) => module);
  const authority = {
    moduleDigest: intelligenceDigest(semanticModules),
    ruleDigest: rules.digest,
    workflowDigest: workflows.digest,
    systemMapDigest: systemMap?.digest || null,
    alwaysReadmeDigest: alwaysReadme?.digest || null,
  };
  return {
    root,
    repository: options.repository || path.basename(root),
    ...identity,
    ...(workingTreeDigest ? { workingTreeDigest } : {}),
    modules,
    capabilityOwners,
    duplicateCapabilities,
    rules,
    workflows,
    authority,
    authorityDigest: intelligenceDigest(authority),
  };
}
