import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolveProjectDirectoryContract } from './project-directory-contract.mjs';

export const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
export const digest = (value) => hash(JSON.stringify(value));
export const runtime = 'devrules/runtime/project-adaptation';
const privateName = /(?:^|\/)(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx)|credentials(?:\..*)?|secrets(?:\..*)?)$/i;
export function relative(value) {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.includes('\0') || /[\r\n]/.test(value)
      || path.isAbsolute(value) || /^[A-Za-z]:/.test(value) || value.split('/').some(p => !p || p === '.' || p === '..')
      || value.split('/').includes('.git') || value === runtime || value.startsWith(runtime + '/') || privateName.test(value)) {
    throw new Error('unsafe or protected adaptation path');
  }
  return value;
}
export async function safePath(repo, rel) {
  relative(rel);
  let current = repo;
  for (const part of rel.split('/')) {
    current = path.join(current, part);
    const stat = await fs.lstat(current).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (stat?.isSymbolicLink()) throw new Error(`symlink boundary: ${rel}`);
    if (stat?.isDirectory() && await fs.lstat(path.join(current, '.git')).catch(e => { if (e.code !== 'ENOENT') throw e; return null; })) {
      throw new Error(`nested repository boundary: ${rel}`);
    }
  }
  return current;
}
export function git(repo, args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}
export async function identity(repo) {
  const root = await fs.realpath(repo);
  if (await fs.realpath(git(root, ['rev-parse', '--show-toplevel']).trim()) !== root) throw new Error('exact repository root required');
  return { root, head: git(root, ['rev-parse', 'HEAD']).trim() };
}
export async function fileState(repo, rel) {
  const full = await safePath(repo, rel);
  const stat = await fs.lstat(full).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw new Error(`regular non-hardlinked file required: ${rel}`);
  if (stat.size > 4 * 1024 * 1024) throw new Error(`file exceeds adaptation content limit: ${rel}`);
  const bytes = await fs.readFile(full);
  return { hash: hash(bytes), mode: stat.mode & 0o777, size: bytes.length };
}
function role(rel, contract) {
  if (/(?:^|\/)(?:AGENTS|CLAUDE)\.md$/.test(rel) || rel.startsWith('.cursor/rules/')) return 'agent-entry';
  if (/(?:^|\/)(?:memory|memories)\//.test(rel)) return 'memory';
  if (/(?:^|\/)(?:progress|roadmap|plan|tasks?|todo)(?:[.-]|\/)/i.test(rel)) return 'progress';
  if (rel.startsWith('devrules/')) return 'governance';
  const matches = Object.entries(contract.roots).flatMap(([category, entry]) => entry.active.filter(root => rel.startsWith(root + '/')).map(root => ({ category, root })));
  matches.sort((a,b) => b.root.length-a.root.length);
  if (matches.length) return matches[0].category;
  if (contract.rootFiles.includes(rel)) return 'root-contract';
  return 'unmapped';
}

export async function inventoryProject(repo, options = {}) {
  const repository = await identity(repo);
  const contract = await resolveProjectDirectoryContract(repository.root, { profile: options.profile });
  const names = [...new Set(git(repo, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean))].sort();
  if (names.length > 50000) throw new Error('inventory exceeds 50000 paths; inspect a bounded project boundary');
  const files = [], omissions = [];
  for (const rel of names) {
    if (rel === runtime || rel.startsWith(runtime + '/')) continue;
    try {
      const state = await fileState(repo, rel);
      if (!state) { omissions.push({ path: rel, reason: 'tracked-file-missing' }); continue; }
      files.push({ path: rel, ...state, role: role(rel, contract) });
    } catch (error) { omissions.push({ path: rel, reason: error.message }); }
  }
  const groups = {};
  for (const file of files) (groups[file.role] ||= []).push(file.path);
  const surfaces = {
    entry: { owner: 'workflows/devrules-initialize.md', paths: groups['agent-entry'] || [] },
    memory: { owner: 'memory/project-profile.md', paths: groups.memory || [] },
    progress: { owner: 'templates/devrules/project-truth.md', paths: groups.progress || [] },
    context: { owner: 'workflows/devrules-initialize.md', paths: files.filter(f => /(?:^|\/)README\.md$/.test(f.path)).map(f=>f.path) },
  };
  const profileFile = files.find(f=>f.path==='devrules/config.json');
  const config = profileFile ? JSON.parse(await fs.readFile(path.join(repo,profileFile.path),'utf8')) : {};
  const manifestFile = files.find(f=>f.path==='devrules/manifest.json');
  const manifest = manifestFile ? JSON.parse(await fs.readFile(path.join(repo,manifestFile.path),'utf8')) : {};
  const capabilityFit = [
    { owner:'workflows/devrules-initialize.md', disposition:'reuse-selected-adoption-profile', reason:'Preserve existing profile and enabled surfaces; missing files alone never justify enabling all features.' },
    { owner:'workflows/project-directory-contracts.md', disposition:'applicable', reason:'Inventory and migrate one reviewed ownership boundary.' },
    { owner:'workflows/ui-execution-contract.md', disposition: ['web-typescript','apple-swift','flutter','react-native','tauri','wechat-miniprogram'].includes(contract.profile)?'candidate':'not-selected', reason:'Activate for actual UI work after reading project architecture; adaptation does not redesign UI.' },
    { owner:'workflows/ios-xcode-verification.md', disposition:contract.profile==='apple-swift'?'candidate':'not-selected', reason:'Native project build/settings references require Xcode evidence when changed.' },
  ];
  return { schemaVersion: 1, repository, contract, files, groups, surfaces, omissions, capabilityFit,
    selectedConfiguration: {
      adoptionProfile: ['minimal','standard','full'].includes(manifest.adoptionProfile)?manifest.adoptionProfile:null,
      initializationDefault: ['minimal','standard','full'].includes(config.initialization?.defaultAdoptionProfile)?config.initialization.defaultAdoptionProfile:null,
      memoryEnabled:typeof config.memory?.enabled==='boolean'?config.memory.enabled:null,
      hooksEnabled:typeof config.hooks?.enabled==='boolean'?config.hooks.enabled:null,
      classification:'Use existing project authority; no product tier inferred from adoption level or inventory size.',
    },
    coverage: 'Git tracked and non-ignored untracked regular files; ignored files and adaptation runtime excluded. Content over 4 MiB, secrets, links and nested repositories are explicit omissions.',
    baselineDigest: digest({ repository, files, omissions }),
    adoption: files.some(f=>f.path === 'devrules/always-readme.md') ? 'instance-present-eligibility-unverified' : 'not-adopted',
    semanticReview: 'Roles are placement observations, not proof of module responsibilities. Inspect unmapped files, dependencies and existing authoritative documents before planning.',
  };
}
