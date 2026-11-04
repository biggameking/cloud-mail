import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { extractAntigravityConversationKey } from './retrospective-antigravity-source.mjs';
import { discoverCursorUnits } from './retrospective-cursor-source.mjs';
import { stableRef } from './retrospective-privacy.mjs';

async function lstat(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    return stat.isSymbolicLink() ? null : stat;
  } catch {
    return null;
  }
}

async function sourceRootStat(root) {
  try {
    const linkStat = await fs.lstat(root);
    if (!linkStat.isSymbolicLink()) return linkStat;
    // A declared Codex source root may itself be a Windows junction.
    const targetStat = await fs.stat(root);
    return targetStat.isDirectory() ? targetStat : null;
  } catch {
    return null;
  }
}

async function readable(filePath) {
  try {
    await fs.access(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function walkFiles(root, predicate, output = []) {
  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch {
    return output;
  }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) await walkFiles(full, predicate, output);
    else if (entry.isFile() && predicate(full)) output.push(full);
  }
  return output;
}

function displayPath(filePath, homeDir) {
  return filePath === homeDir || filePath.startsWith(`${homeDir}${path.sep}`)
    ? `~${filePath.slice(homeDir.length)}`
    : filePath;
}

function descriptor(id, adapter, roots, extra = {}) {
  return { id, adapter, roots, ...extra };
}

function sourceLifecycleHint(source, root, modifiedAt, now) {
  if (path.basename(root) === 'archived_sessions') return { state: 'terminal', reason: 'archived-store' };
  const quiescentAfterDays = Number(source.quiescentAfterDays || 0);
  const observedAt = Date.parse(String(now || ''));
  if (quiescentAfterDays > 0 && Number.isFinite(observedAt) && Number.isFinite(modifiedAt)) {
    const ageMs = observedAt - modifiedAt;
    if (ageMs >= quiescentAfterDays * 24 * 60 * 60 * 1000) {
      return { state: 'terminal', reason: `quiescent-after-${quiescentAfterDays}-days` };
    }
    return { state: 'ongoing', reason: 'recent-source-activity' };
  }
  return source.id === 'codex'
    ? { state: 'ongoing', reason: 'active-store-no-terminal-marker' }
    : { state: 'unknown', reason: 'no-terminal-signal' };
}

export function defaultRetrospectiveSourceDescriptors(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const antigravityConversationRoots = [
    path.join(homeDir, '.gemini', 'antigravity', 'conversations'),
    path.join(homeDir, '.gemini', 'antigravity-ide', 'conversations'),
  ];
  return [
    descriptor('codex', 'codex-jsonl', [
      path.join(homeDir, '.codex', 'sessions'),
      path.join(homeDir, '.codex', 'archived_sessions'),
    ], { extensions: ['.jsonl'], quiescentAfterDays: 7 }),
    descriptor('claude-code', 'claude-jsonl', [path.join(homeDir, '.claude', 'projects')], {
      extensions: ['.jsonl'], quiescentAfterDays: 7,
    }),
    descriptor('factory-droid', 'factory-jsonl', [path.join(homeDir, '.factory', 'sessions')], {
      extensions: ['.jsonl'], quiescentAfterDays: 7,
    }),
    descriptor('opencode', 'opencode-storage', [path.join(homeDir, '.local', 'share', 'opencode', 'storage')]),
    descriptor('cursor', 'cursor-sqlite', [
      path.join(homeDir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
      path.join(homeDir, 'AppData', 'Roaming', 'Cursor', 'User', 'globalStorage', 'state.vscdb'),
    ]),
    descriptor('cursor-search-index', 'opaque-sqlite', [
      path.join(homeDir, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'conversation-search.db'),
      path.join(homeDir, 'AppData', 'Roaming', 'Cursor', 'User', 'globalStorage', 'conversation-search.db'),
    ], {
      coverageDisposition: 'excluded-by-policy',
      unsupportedReason: 'search index is a derived lookup surface; Cursor conversations are read from state.vscdb',
    }),
    descriptor('windsurf', 'opaque-sqlite', [
      path.join(homeDir, 'Library', 'Application Support', 'Windsurf', 'User', 'globalStorage', 'conversation-search.db'),
      path.join(homeDir, 'Library', 'Application Support', 'Windsurf', 'User', 'globalStorage', 'state.vscdb'),
      path.join(homeDir, 'AppData', 'Roaming', 'Windsurf', 'User', 'globalStorage', 'conversation-search.db'),
      path.join(homeDir, 'AppData', 'Roaming', 'Windsurf', 'User', 'globalStorage', 'state.vscdb'),
    ]),
    descriptor('antigravity', 'antigravity-sqlite', antigravityConversationRoots, {
      extensions: ['.db'], quiescentAfterDays: 7,
    }),
    descriptor('antigravity-legacy', 'antigravity-encrypted-protobuf', antigravityConversationRoots, {
      extensions: ['.pb'], quiescentAfterDays: 7,
    }),
    descriptor('antigravity-index', 'opaque-sqlite', [
      path.join(homeDir, 'Library', 'Application Support', 'Antigravity', 'User', 'globalStorage', 'state.vscdb'),
      path.join(homeDir, 'Library', 'Application Support', 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb'),
      path.join(homeDir, 'AppData', 'Roaming', 'Antigravity', 'User', 'globalStorage', 'state.vscdb'),
      path.join(homeDir, 'AppData', 'Roaming', 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb'),
    ], {
      coverageDisposition: 'excluded-by-policy',
      unsupportedReason: 'global state is a derived conversation index; Antigravity conversations are read from per-conversation .db/.pb stores',
    }),
    descriptor('gemini-cli', 'gemini-json', [path.join(homeDir, '.gemini', 'tmp')], {
      extensions: ['.json', '.jsonl'], quiescentAfterDays: 7,
    }),
    descriptor('pi-agent', 'pi-jsonl', [
      path.join(homeDir, '.pi', 'agent', 'sessions'),
      path.join(homeDir, '.pi', 'sessions'),
    ], { extensions: ['.json', '.jsonl'], quiescentAfterDays: 7 }),
  ];
}

async function discoverOrdinaryUnits(source, homeDir) {
  const files = [];
  const existingRoots = [];
  const inaccessibleRoots = [];
  for (const root of source.roots) {
    const stat = await sourceRootStat(root);
    if (!stat) continue;
    existingRoots.push(root);
    if (!(await readable(root))) {
      inaccessibleRoots.push(root);
      continue;
    }
    if (stat.isFile()) files.push({ file: root, root });
    else if (stat.isDirectory()) {
      const extensions = source.extensions || [];
      const discovered = await walkFiles(root, (file) => extensions.some((extension) => file.endsWith(extension)));
      files.push(...discovered.map((file) => ({ file, root })));
    }
  }
  return {
    existingRoots,
    inaccessibleRoots,
    units: await Promise.all(files.sort((left, right) => left.file.localeCompare(right.file)).map(async ({ file, root }) => {
      const stat = await lstat(file);
      return {
        sourceId: source.id,
        adapter: source.adapter,
        unitRef: stableRef('unit', `${source.id}:${file}`),
        files: [file],
        display: displayPath(file, homeDir),
        lifecycleHint: sourceLifecycleHint(source, root, stat?.mtimeMs, source.observedAt),
      };
    })),
  };
}

async function readJsonSafe(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function filesInDirectory(directory) {
  let entries = [];
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isFile() && !entry.isSymbolicLink() && entry.name.endsWith('.json'))
    .map((entry) => path.join(directory, entry.name))
    .sort();
}

async function discoverOpenCodeUnits(source, homeDir) {
  const storageRoot = source.roots[0];
  const stat = await lstat(storageRoot);
  if (!stat) return { existingRoots: [], inaccessibleRoots: [], units: [] };
  if (!(await readable(storageRoot))) return { existingRoots: [storageRoot], inaccessibleRoots: [storageRoot], units: [] };
  const sessionFiles = await walkFiles(path.join(storageRoot, 'session'), (file) => file.endsWith('.json'));
  const units = [];
  for (const sessionFile of sessionFiles.sort()) {
    const session = await readJsonSafe(sessionFile);
    const sessionId = String(session?.id || path.basename(sessionFile, '.json'));
    const messageFiles = await filesInDirectory(path.join(storageRoot, 'message', sessionId));
    const partFiles = [];
    for (const messageFile of messageFiles) {
      const message = await readJsonSafe(messageFile);
      const messageId = String(message?.id || path.basename(messageFile, '.json'));
      partFiles.push(...await filesInDirectory(path.join(storageRoot, 'part', messageId)));
    }
    units.push({
      sourceId: source.id,
      adapter: source.adapter,
      unitRef: stableRef('unit', `${source.id}:${sessionFile}`),
      files: [sessionFile, ...messageFiles, ...partFiles],
      sessionFile,
      messageFiles,
      partFiles,
      storageRoot,
      display: displayPath(sessionFile, homeDir),
    });
  }
  return { existingRoots: [storageRoot], inaccessibleRoots: [], units };
}

async function discoverOpaqueDirectoryUnits(source, homeDir) {
  return discoverOrdinaryUnits({ ...source, extensions: ['.db', '.sqlite', '.vscdb', '.pb'] }, homeDir);
}

async function discoverAntigravityLegacyUnits(source, homeDir) {
  const discovery = await discoverOrdinaryUnits(source, homeDir);
  if (discovery.units.length === 0 || discovery.inaccessibleRoots.length > 0) return discovery;
  const key = Buffer.isBuffer(source.decryptionKey)
    ? source.decryptionKey
    : await extractAntigravityConversationKey({
        homeDir,
        env: source.env,
        platform: source.platform,
        candidatePaths: source.languageServerCandidates,
      });
  if (!key) {
    return {
      ...discovery,
      unsupportedReason: 'encrypted Antigravity conversations were found, but no supported installed Language Server exposed the verified format key',
    };
  }
  return {
    ...discovery,
    units: discovery.units.map((unit) => ({ ...unit, decryptionKey: key })),
  };
}

export async function discoverRetrospectiveSources(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const descriptors = options.descriptors || defaultRetrospectiveSourceDescriptors({ homeDir });
  const sources = [];
  for (const source of descriptors) {
    const observedSource = { ...source, observedAt: options.now || new Date().toISOString() };
    let discovery;
    if (source.adapter === 'opencode-storage') discovery = await discoverOpenCodeUnits(observedSource, homeDir);
    else if (source.adapter === 'cursor-sqlite') discovery = await discoverCursorUnits(observedSource, homeDir, observedSource.observedAt);
    else if (source.adapter === 'antigravity-encrypted-protobuf') {
      discovery = await discoverAntigravityLegacyUnits(observedSource, homeDir);
    }
    else if (source.adapter === 'opaque-sqlite-directory') discovery = await discoverOpaqueDirectoryUnits(observedSource, homeDir);
    else discovery = await discoverOrdinaryUnits(observedSource, homeDir);
    const unsupported = source.adapter.startsWith('opaque-sqlite');
    const status = discovery.inaccessibleRoots.length
      ? 'inaccessible'
      : source.coverageDisposition === 'excluded-by-policy' && discovery.existingRoots.length
        ? 'excluded-by-policy'
      : discovery.unsupportedReason
        ? 'unsupported-schema'
        : unsupported && discovery.units.length
          ? 'unsupported-schema'
          : discovery.existingRoots.length ? 'ready' : 'missing';
    sources.push({
      id: source.id,
      adapter: source.adapter,
      status,
      roots: source.roots.map((root) => displayPath(root, homeDir)),
      existingRootCount: discovery.existingRoots.length,
      inaccessibleRootCount: discovery.inaccessibleRoots.length,
      discoveredUnitCount: discovery.units.length,
      backingFileCount: new Set(discovery.units.flatMap((unit) => unit.files)).size,
      reason: discovery.unsupportedReason || source.unsupportedReason || '',
      units: discovery.units,
    });
  }
  return sources;
}
