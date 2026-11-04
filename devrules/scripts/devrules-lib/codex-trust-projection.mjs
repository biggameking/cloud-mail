import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { atomicWriteFile, withFileLock } from './safe-files.mjs';

const execFileAsync = promisify(execFile);
const STATE_FILE = 'codex-trust-last-optimization.json';

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

async function pathKind(target) {
  try {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink()) return 'symlink';
    if (stat.isDirectory()) return 'directory';
    if (stat.isFile()) return 'file';
    return 'other';
  } catch (error) {
    if (error?.code === 'ENOENT') return 'missing';
    throw error;
  }
}

function parseTomlString(literal) {
  try {
    return JSON.parse(literal);
  } catch {
    throw new Error(`Unsupported projects trust path literal: ${literal}`);
  }
}

export function parseCodexProjectBlocks(text) {
  const sections = [];
  const headerPattern = /^[ \t]*\[([^\]\r\n]+)\][ \t]*(?:#.*)?$/gm;
  for (const match of text.matchAll(headerPattern)) {
    sections.push({ inner: match[1], start: match.index, headerEnd: match.index + match[0].length });
  }
  return sections.flatMap((section, index) => {
    const projectMatch = section.inner.match(/^projects\.("(?:\\.|[^"\\])*")$/);
    if (!projectMatch) return [];
    const end = sections[index + 1]?.start ?? text.length;
    const block = text.slice(section.start, end);
    const trustMatch = block.match(/^[ \t]*trust_level[ \t]*=[ \t]*("(?:\\.|[^"\\])*")[ \t]*(?:#.*)?$/m);
    return [{
      path: parseTomlString(projectMatch[1]),
      trustLevel: trustMatch ? parseTomlString(trustMatch[1]) : '',
      start: section.start,
      end,
      block,
    }];
  });
}

async function projectFacts(projectPath, codexHome) {
  const kind = await pathKind(projectPath);
  let directoryKind = kind;
  if (kind === 'symlink') {
    const followed = await fs.stat(projectPath).catch(() => null);
    if (followed?.isDirectory()) directoryKind = 'symlink-directory';
  }
  if (!['directory', 'symlink-directory'].includes(directoryKind)) {
    return { exists: kind !== 'missing', kind, exactGitRoot: false, hasProjectControlPlane: false };
  }
  const gitKind = await pathKind(path.join(projectPath, '.git'));
  const configKind = await pathKind(path.join(projectPath, '.codex', 'config.toml'));
  const hooksKind = await pathKind(path.join(projectPath, '.codex', 'hooks.json'));
  const projectCodexHome = path.resolve(projectPath, '.codex');
  const isGlobalCodexHome = projectCodexHome === path.resolve(codexHome);
  return {
    exists: true,
    kind: directoryKind,
    exactGitRoot: ['directory', 'file'].includes(gitKind),
    hasProjectControlPlane: !isGlobalCodexHome && (configKind === 'file' || hooksKind === 'file'),
  };
}

function decisionFor(block, facts) {
  if (block.trustLevel !== 'trusted') return { retain: true, reason: 'explicit-nontrusted-policy' };
  if (facts.exactGitRoot) return { retain: true, reason: 'exact-git-root' };
  if (facts.hasProjectControlPlane) return { retain: true, reason: 'explicit-project-control-plane' };
  if (!facts.exists) return { retain: false, reason: 'missing-path' };
  return { retain: false, reason: 'nonproject-or-container-path' };
}

export async function auditCodexTrustProjection({ codexHome }) {
  const configPath = path.join(path.resolve(codexHome), 'config.toml');
  const kind = await pathKind(configPath);
  if (kind !== 'file') throw new Error(`Codex config must be a regular file: ${configPath} (${kind})`);
  const text = await fs.readFile(configPath, 'utf8');
  const blocks = parseCodexProjectBlocks(text);
  const entries = [];
  for (const block of blocks) {
    const facts = await projectFacts(block.path, codexHome);
    const decision = decisionFor(block, facts);
    entries.push({
      path: block.path,
      trustLevel: block.trustLevel,
      ...facts,
      ...decision,
    });
  }
  const removable = entries.filter(({ retain }) => !retain);
  return {
    schemaVersion: 1,
    status: removable.length > 0 ? 'needs-optimization' : 'minimal',
    configPath,
    configDigest: sha256(text),
    trustSemantics: 'exact-path-no-parent-inheritance',
    summary: {
      total: entries.length,
      retained: entries.length - removable.length,
      removable: removable.length,
      exactGitRoots: entries.filter(({ exactGitRoot }) => exactGitRoot).length,
      projectControlPlanes: entries.filter(({ hasProjectControlPlane }) => hasProjectControlPlane).length,
      missingPaths: entries.filter(({ reason }) => reason === 'missing-path').length,
      nonprojectOrContainerPaths: entries.filter(({ reason }) => reason === 'nonproject-or-container-path').length,
    },
    entries,
  };
}

function removeBlocks(text, removablePaths) {
  const removable = new Set(removablePaths);
  const blocks = parseCodexProjectBlocks(text).filter((block) => removable.has(block.path) && block.trustLevel === 'trusted');
  let next = text;
  for (const block of [...blocks].sort((left, right) => right.start - left.start)) {
    next = `${next.slice(0, block.start)}${next.slice(block.end)}`;
  }
  return { next: next.endsWith('\n') ? next : `${next}\n`, removedBlocks: blocks };
}

async function validateCodexConfig(codexHome, candidateText = null) {
  const validationCwd = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-config-'));
  const validationHome = candidateText === null
    ? codexHome
    : await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-codex-home-'));
  try {
    if (candidateText !== null) {
      await fs.writeFile(path.join(validationHome, 'config.toml'), candidateText, { encoding: 'utf8', mode: 0o600 });
      const agentsPath = path.join(codexHome, 'agents');
      if (['directory', 'symlink'].includes(await pathKind(agentsPath))) {
        await fs.symlink(agentsPath, path.join(validationHome, 'agents'), 'dir');
      }
    }
    let stdout = '';
    try {
      ({ stdout } = await execFileAsync('codex', ['--strict-config', '-C', validationCwd, 'doctor', '--json'], {
        env: { ...process.env, CODEX_HOME: validationHome },
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      }));
    } catch (error) {
      stdout = String(error?.stdout || '');
    }
    let report;
    try {
      report = JSON.parse(stdout);
    } catch {
      throw new Error('Codex strict-config validation did not return a readable doctor report');
    }
    if (report?.checks?.['config.load']?.status !== 'ok') {
      throw new Error(`Codex strict-config validation failed: ${report?.checks?.['config.load']?.summary || 'config.load was not ok'}`);
    }
  } finally {
    await fs.rm(validationCwd, { recursive: true, force: true });
    if (candidateText !== null) await fs.rm(validationHome, { recursive: true, force: true });
  }
}

export async function optimizeCodexTrustProjection({
  codexHome,
  stateRoot,
  apply = false,
  validate = true,
  validateConfig = validateCodexConfig,
}) {
  const resolvedHome = path.resolve(codexHome);
  const resolvedStateRoot = path.resolve(stateRoot);
  const audit = await auditCodexTrustProjection({ codexHome: resolvedHome });
  const removablePaths = audit.entries.filter(({ retain }) => !retain).map(({ path: projectPath }) => projectPath);
  const original = await fs.readFile(audit.configPath, 'utf8');
  const { next, removedBlocks } = removeBlocks(original, removablePaths);
  const statePath = path.join(resolvedStateRoot, STATE_FILE);
  const result = {
    schemaVersion: 1,
    status: removedBlocks.length === 0 ? 'unchanged' : apply ? 'optimized' : 'dry-run',
    applied: apply,
    configPath: audit.configPath,
    statePath,
    beforeDigest: sha256(original),
    afterDigest: sha256(next),
    removed: removedBlocks.map(({ path: projectPath, trustLevel }) => ({ path: projectPath, trustLevel })),
    retained: audit.entries.filter(({ retain }) => retain).map(({ path: projectPath, reason }) => ({ path: projectPath, reason })),
    summary: { before: audit.summary.total, after: audit.summary.total - removedBlocks.length, removed: removedBlocks.length },
  };
  if (!apply || removedBlocks.length === 0) return result;

  return withFileLock(path.join(resolvedStateRoot, 'codex-trust.lock'), async () => {
    const current = await fs.readFile(audit.configPath, 'utf8');
    if (sha256(current) !== result.beforeDigest) throw new Error('Codex config changed after audit; rerun trust optimization');
    if (validate) await validateConfig(resolvedHome, next);
    const recovery = {
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      configPath: audit.configPath,
      beforeDigest: result.beforeDigest,
      afterDigest: result.afterDigest,
      removedBlocks: removedBlocks.map(({ path: projectPath, block }) => ({ path: projectPath, block })),
    };
    await atomicWriteFile(statePath, `${JSON.stringify(recovery, null, 2)}\n`, { mode: 0o600 });
    await atomicWriteFile(audit.configPath, next);
    if (validate) {
      try {
        await validateConfig(resolvedHome);
      } catch (error) {
        await atomicWriteFile(audit.configPath, original);
        await validateConfig(resolvedHome).catch(() => {});
        throw new Error(`Codex trust optimization failed post-write validation and was rolled back: ${error.message}`);
      }
    }
    return result;
  });
}

export async function restoreCodexTrustProjection({
  codexHome,
  stateRoot,
  apply = false,
  validate = true,
  validateConfig = validateCodexConfig,
}) {
  const resolvedHome = path.resolve(codexHome);
  const resolvedStateRoot = path.resolve(stateRoot);
  const configPath = path.join(resolvedHome, 'config.toml');
  const statePath = path.join(resolvedStateRoot, STATE_FILE);
  const stateKind = await pathKind(statePath);
  if (stateKind !== 'file') throw new Error(`Codex trust recovery state is unavailable: ${statePath}`);
  const recovery = JSON.parse(await fs.readFile(statePath, 'utf8'));
  if (recovery?.schemaVersion !== 1 || !Array.isArray(recovery.removedBlocks)) {
    throw new Error(`Unsupported Codex trust recovery state: ${statePath}`);
  }
  const current = await fs.readFile(configPath, 'utf8');
  if (sha256(current) !== recovery.afterDigest) {
    throw new Error('Codex config changed after trust optimization; refusing an ambiguous automatic restore');
  }
  const existingPaths = new Set(parseCodexProjectBlocks(current).map(({ path: projectPath }) => projectPath));
  const duplicates = recovery.removedBlocks.filter(({ path: projectPath }) => existingPaths.has(projectPath));
  if (duplicates.length > 0) throw new Error(`Cannot restore duplicate project trust paths: ${duplicates.map(({ path: projectPath }) => projectPath).join(', ')}`);
  const restored = `${current.trimEnd()}\n\n${recovery.removedBlocks.map(({ block }) => block.trim()).join('\n\n')}\n`;
  const result = {
    schemaVersion: 1,
    status: apply ? 'restored' : 'dry-run',
    applied: apply,
    configPath,
    statePath,
    restored: recovery.removedBlocks.map(({ path: projectPath }) => projectPath),
    beforeDigest: sha256(current),
    afterDigest: sha256(restored),
  };
  if (!apply) return result;
  await withFileLock(path.join(resolvedStateRoot, 'codex-trust.lock'), async () => {
    const lockedCurrent = await fs.readFile(configPath, 'utf8');
    if (sha256(lockedCurrent) !== recovery.afterDigest) {
      throw new Error('Codex config changed before trust restore acquired its lock; rerun restore');
    }
    if (validate) await validateConfig(resolvedHome, restored);
    await atomicWriteFile(configPath, restored);
    if (validate) {
      try {
        await validateConfig(resolvedHome);
      } catch (error) {
        await atomicWriteFile(configPath, lockedCurrent);
        await validateConfig(resolvedHome).catch(() => {});
        throw new Error(`Codex trust restore failed post-write validation and was rolled back: ${error.message}`);
      }
    }
    await atomicWriteFile(statePath, `${JSON.stringify({ ...recovery, restoredAt: new Date().toISOString(), restoredDigest: result.afterDigest }, null, 2)}\n`, { mode: 0o600 });
  });
  return result;
}
