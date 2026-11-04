import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import {
  emptyExternalCapabilityRegistry,
  sealExternalCapabilityRegistry,
  validateExternalCapabilityRegistry,
} from './external-capability-adoption-contract.mjs';
import { convertLegacyPiManifest } from './external-capability-legacy-pi.mjs';
import { stableRef } from './retrospective-privacy.mjs';
import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const execFileAsync = promisify(execFile);

export const EXTERNAL_CAPABILITY_ADOPTION_RELATIVE_PATH = path.join('memory', 'external-capability-adoptions.json');
export const LEGACY_PI_PLUGIN_MANIFEST_RELATIVE_PATH = path.join('memory', 'pi-plugin-manifest.json');
export const LEGACY_PI_PLUGIN_ARCHIVE_RELATIVE_PATH = path.join('memory', 'archive', 'pi-plugin-manifest.compat.v1.json');

function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(String(value)).digest('hex')}`;
}

async function snapshot(filePath) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    try {
      return { path: filePath, exists: true, text, value: JSON.parse(text), error: null, contentDigest: digest(text) };
    } catch (error) {
      return { path: filePath, exists: true, text, value: null, error: error.message, contentDigest: digest(text) };
    }
  } catch (error) {
    if (error?.code === 'ENOENT') return { path: filePath, exists: false, text: '', value: null, error: null, contentDigest: null };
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

export async function canonicalAdoptionRepo(repo) {
  const target = path.resolve(String(repo || ''));
  if (!repo) throw new Error('external capability adoption requires --repo <dir>');
  try {
    return await fs.realpath(target);
  } catch (error) {
    throw new Error(`repository path is unavailable: ${target} (${error.message})`);
  }
}

async function resolveDevrulesRoot(repo) {
  return (await pathExists(path.join(repo, 'always-readme.md'))) ? repo : path.join(repo, 'devrules');
}

async function gitRemote(repo) {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repo, 'config', '--get', 'remote.origin.url'], {
      encoding: 'utf8',
      timeout: 5_000,
      windowsHide: true,
    });
    return String(stdout || '').trim().replace(/\.git$/i, '').toLowerCase();
  } catch {
    return '';
  }
}

export async function adoptionProjectRef(repo) {
  const canonical = await canonicalAdoptionRepo(repo);
  const remote = await gitRemote(canonical);
  return stableRef('project', remote || canonical);
}

export async function adoptionPaths(repo) {
  const canonical = await canonicalAdoptionRepo(repo);
  const root = await resolveDevrulesRoot(canonical);
  return {
    repo: canonical,
    devrulesRoot: root,
    generic: path.join(root, EXTERNAL_CAPABILITY_ADOPTION_RELATIVE_PATH),
    legacy: path.join(root, LEGACY_PI_PLUGIN_MANIFEST_RELATIVE_PATH),
    legacyArchive: path.join(root, LEGACY_PI_PLUGIN_ARCHIVE_RELATIVE_PATH),
    lock: path.join(root, 'memory', '.external-capability-adoptions.lock'),
  };
}

export async function readExternalCapabilityAuthority(repo) {
  const paths = await adoptionPaths(repo);
  const [generic, legacy, legacyArchive] = await Promise.all([
    snapshot(paths.generic),
    snapshot(paths.legacy),
    snapshot(paths.legacyArchive),
  ]);
  const dual = generic.exists && legacy.exists;
  const authority = dual
    ? 'dual-invalid'
    : generic.exists
      ? 'external-capability-adoptions'
      : legacy.exists
        ? 'pi-plugin-manifest-compat'
        : 'none';
  return { paths, authority, generic, legacy, legacyArchive };
}

export async function migrateLegacyPiManifest(authority, {
  now = new Date().toISOString(),
  mappings = [],
} = {}) {
  if (!Array.isArray(mappings)) {
    return { status: 'blocked', blockers: [{ code: 'legacy-mappings-invalid', message: 'Migration mappings must be an array.' }] };
  }
  if (authority.authority === 'dual-invalid') {
    return { status: 'blocked', blockers: [{ code: 'dual-adoption-authority', message: 'Generic and legacy adoption authorities coexist.' }] };
  }
  if (authority.generic.error) {
    return { status: 'blocked', blockers: [{ code: 'generic-registry-invalid-json', message: authority.generic.error }] };
  }
  if (authority.authority === 'external-capability-adoptions') {
    if (mappings.length) {
      return { status: 'blocked', blockers: [{ code: 'unused-legacy-mapping', message: 'The generic authority is already active; legacy mappings are not applicable.' }] };
    }
    const issues = validateExternalCapabilityRegistry(authority.generic.value);
    return issues.length
      ? { status: 'blocked', blockers: issues.map((message) => ({ code: 'generic-registry-invalid', message })) }
      : { status: 'noop', registry: authority.generic.value, blockers: [] };
  }
  const projectRef = await adoptionProjectRef(authority.paths.repo);
  if (authority.authority === 'none') {
    if (mappings.length) {
      return { status: 'blocked', blockers: [{ code: 'unused-legacy-mapping', message: 'No legacy Pi manifest exists for the supplied mappings.' }] };
    }
    return { status: 'planned', registry: emptyExternalCapabilityRegistry(projectRef, now), blockers: [], migration: null };
  }
  if (authority.legacy.error) {
    return { status: 'blocked', blockers: [{ code: 'legacy-manifest-invalid', message: authority.legacy.error }] };
  }
  const converted = convertLegacyPiManifest(authority.legacy.value, { projectRef, now, mappings });
  if (converted.blockers.length) return { status: 'blocked', blockers: converted.blockers };
  return {
    status: 'planned',
    registry: converted.registry,
    blockers: [],
    migration: {
      from: authority.legacy.path,
      to: authority.generic.path,
      archive: authority.legacyArchive.path,
      sourceDigest: authority.legacy.contentDigest,
    },
  };
}

function preserveReviewedEvidence(next, current) {
  if (!current) return next;
  const cases = new Map((current.observation?.reviewedCases || []).map((item) => [item.caseId, item]));
  for (const item of next.observation?.reviewedCases || []) cases.set(item.caseId, item);
  return {
    ...next,
    observation: {
      ...next.observation,
      aggregate: next.observation?.aggregate || current.observation?.aggregate || null,
      reviewedCases: [...cases.values()].sort((left, right) => left.caseId.localeCompare(right.caseId)),
      failures: [...new Set([...(current.observation?.failures || []), ...next.observation.failures])],
      limitations: [...new Set([...(current.observation?.limitations || []), ...next.observation.limitations])],
      lastObservedAt: next.observation?.lastObservedAt || current.observation?.lastObservedAt || null,
    },
    evolution: {
      ...next.evolution,
      candidateId: current.evolution?.candidateId || next.evolution.candidateId,
      promotionRef: current.evolution?.promotionRef || next.evolution.promotionRef,
      monitoringRefs: [...new Set([...(current.evolution?.monitoringRefs || []), ...next.evolution.monitoringRefs])],
    },
  };
}

export async function planExternalCapabilityMutation(repo, {
  operation,
  record = null,
  adoptionId = '',
  now = new Date().toISOString(),
  migrationMappings = [],
} = {}) {
  const authority = await readExternalCapabilityAuthority(repo);
  const base = await migrateLegacyPiManifest(authority, { now, mappings: migrationMappings });
  if (base.status === 'blocked') {
    return { status: 'blocked', operation, repo: authority.paths.repo, authority: authority.authority, blockers: base.blockers };
  }
  const before = base.registry;
  let after = structuredClone(before);
  let delta = 'none';
  let selectedId = adoptionId;
  if (operation === 'upsert') {
    if (!record) throw new Error('upsert mutation requires an adoption record');
    selectedId = record.id;
    const index = after.adoptions.findIndex((item) => item.id === record.id);
    const merged = preserveReviewedEvidence(record, index >= 0 ? after.adoptions[index] : null);
    if (index >= 0) after.adoptions[index] = merged;
    else after.adoptions.push(merged);
    delta = index >= 0 ? 'replace' : 'add';
  } else if (operation === 'retire') {
    const index = after.adoptions.findIndex((item) => item.id === adoptionId);
    if (index >= 0) {
      after.adoptions[index] = {
        ...after.adoptions[index],
        lifecycle: {
          ...after.adoptions[index].lifecycle,
          state: 'retired',
          updatedAt: now,
          retiredAt: now,
        },
        observation: {
          ...after.adoptions[index].observation,
          structuralStatus: 'retired',
          lastObservedAt: now,
        },
      };
      delta = 'retire';
    }
  } else if (operation !== 'migrate') {
    throw new Error(`unsupported adoption mutation: ${operation}`);
  }
  const migrationNeeded = authority.authority === 'pi-plugin-manifest-compat';
  if (delta !== 'none' || migrationNeeded) after.updatedAt = now;
  after.adoptions.sort((left, right) => left.id.localeCompare(right.id));
  after = sealExternalCapabilityRegistry(after);
  const issues = validateExternalCapabilityRegistry(after);
  const semanticNoop = before.digest === after.digest && !migrationNeeded;
  return {
    schemaVersion: 1,
    command: 'capability adoption mutation-plan',
    status: issues.length ? 'blocked' : semanticNoop ? 'noop' : 'planned',
    operation,
    repo: authority.paths.repo,
    authorityBefore: authority.authority,
    authorityAfter: 'external-capability-adoptions',
    authorityPath: authority.paths.generic,
    migration: base.migration || null,
    expectedAuthorityDigest: authority.generic.exists ? authority.generic.contentDigest : authority.legacy.contentDigest,
    beforeDigest: before.digest,
    afterDigest: after.digest,
    recordDelta: { kind: delta, adoptionId: selectedId || null },
    expectedRegistry: after,
    blockers: issues.map((message) => ({ code: 'adoption-registry-invalid', message })),
  };
}

function sameAuthorityDigest(authority, plan) {
  if (plan.authorityBefore === 'external-capability-adoptions') return authority.generic.contentDigest === plan.expectedAuthorityDigest;
  if (plan.authorityBefore === 'pi-plugin-manifest-compat') return authority.legacy.contentDigest === plan.expectedAuthorityDigest;
  return authority.authority === 'none' && plan.expectedAuthorityDigest === null;
}

async function writeMigratedAuthority(authority, plan) {
  if (await pathExists(authority.paths.legacyArchive)) {
    throw new Error(`legacy Pi manifest archive already exists: ${authority.paths.legacyArchive}`);
  }
  await fs.mkdir(path.dirname(authority.paths.legacyArchive), { recursive: true });
  await fs.rename(authority.paths.legacy, authority.paths.legacyArchive);
  try {
    await atomicWriteFile(authority.paths.generic, `${JSON.stringify(plan.expectedRegistry, null, 2)}\n`);
  } catch (error) {
    await fs.rename(authority.paths.legacyArchive, authority.paths.legacy).catch(() => {});
    throw error;
  }
}

export async function applyExternalCapabilityMutation(plan) {
  if (plan.status === 'blocked') throw new Error(plan.blockers.map(({ message }) => message).join(' '));
  if (!['planned', 'noop'].includes(plan.status)) throw new Error('invalid adoption mutation plan status');
  const paths = await adoptionPaths(plan.repo);
  return withFileLock(paths.lock, async () => {
    const authority = await readExternalCapabilityAuthority(plan.repo);
    if (plan.status === 'noop') {
      return { applied: false, status: 'noop', authority: authority.authority, registry: authority.generic.value || plan.expectedRegistry };
    }
    if (authority.authority !== plan.authorityBefore || !sameAuthorityDigest(authority, plan)) {
      throw new Error('external capability adoption authority changed after planning; re-plan before apply');
    }
    if (plan.migration) await writeMigratedAuthority(authority, plan);
    else await atomicWriteFile(paths.generic, `${JSON.stringify(plan.expectedRegistry, null, 2)}\n`);
    const readback = await readExternalCapabilityAuthority(plan.repo);
    if (readback.authority !== 'external-capability-adoptions' || readback.legacy.exists) {
      throw new Error('adoption mutation readback found missing or dual authority');
    }
    const issues = validateExternalCapabilityRegistry(readback.generic.value);
    if (issues.length || readback.generic.value.digest !== plan.afterDigest) {
      throw new Error(`adoption mutation readback mismatch: ${issues[0] || 'digest differs'}`);
    }
    return {
      applied: true,
      status: 'applied',
      authority: readback.authority,
      authorityPath: readback.generic.path,
      registryDigest: readback.generic.value.digest,
      record: plan.recordDelta.adoptionId
        ? readback.generic.value.adoptions.find(({ id }) => id === plan.recordDelta.adoptionId) || null
        : null,
      migration: plan.migration ? { archivedLegacyPath: readback.legacyArchive.path, dualAuthority: false } : null,
    };
  });
}
