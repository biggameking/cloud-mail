import fs from 'node:fs/promises';
import path from 'node:path';

import { sha256, stableRef } from './retrospective-privacy.mjs';

async function lstat(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    return stat.isSymbolicLink() ? null : stat;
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

function displayPath(filePath, homeDir) {
  return filePath === homeDir || filePath.startsWith(`${homeDir}${path.sep}`)
    ? `~${filePath.slice(homeDir.length)}`
    : filePath;
}

export async function openSqliteReadOnly(filePath) {
  const { DatabaseSync } = await import('node:sqlite');
  return new DatabaseSync(filePath, { readOnly: true });
}

function sqliteTableColumns(database, table) {
  return new Set(database.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all().map((row) => row.name));
}

function cursorSchemaKind(database) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
  if (!tables.has('cursorDiskKV')) return '';
  const keyValueColumns = sqliteTableColumns(database, 'cursorDiskKV');
  if (!['key', 'value'].every((column) => keyValueColumns.has(column))) return '';
  if (!tables.has('composerHeaders')) return 'cursorDiskKV-only';
  const headerColumns = sqliteTableColumns(database, 'composerHeaders');
  return ['composerId', 'workspaceId', 'createdAt', 'lastUpdatedAt', 'isSubagent', 'value']
    .every((column) => headerColumns.has(column))
    ? 'composerHeaders'
    : 'cursorDiskKV-only';
}

function cursorText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('utf8');
  if (value instanceof ArrayBuffer) return Buffer.from(value).toString('utf8');
  return String(value);
}

function cursorJson(value) {
  try {
    return JSON.parse(cursorText(value));
  } catch {
    return null;
  }
}

function cursorParentSessionValue(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  return String(
    value?.subagentInfo?.parentComposerId
    || value?.glassMetaParentAgent?.composerId
    || '',
  );
}

function cursorParentSession(headerValue) {
  const value = cursorJson(headerValue);
  return cursorParentSessionValue(value);
}

function cursorComposerIdFromDataKey(key) {
  const value = String(key || '');
  return value.startsWith('composerData:') ? value.slice('composerData:'.length) : '';
}

function cursorString(value) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function cursorNumber(value) {
  const number = Number(value || 0);
  return Number.isFinite(number) ? number : 0;
}

function cursorMetadata(value) {
  const parsed = cursorJson(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const workspaceIdentifier = parsed.workspaceIdentifier;
  return {
    workspaceId: cursorString(parsed.workspaceId) || cursorString(workspaceIdentifier?.id),
    createdAt: cursorNumber(parsed.createdAt),
    lastUpdatedAt: cursorNumber(parsed.lastUpdatedAt || parsed.conversationCheckpointLastUpdatedAt),
    isArchived: Boolean(parsed.isArchived),
    isSubagent: Boolean(parsed.isSubagent || parsed.isSpecSubagent || parsed.subagentInfo),
    parentSessionId: cursorParentSessionValue(parsed),
  };
}

function emptyCursor(composerId) {
  return {
    composerId,
    workspaceId: '',
    createdAt: 0,
    lastUpdatedAt: 0,
    isArchived: false,
    isSubagent: false,
    parentSessionId: '',
    bubbleCount: 0,
    bubbleBytes: 0,
  };
}

function applyCursorMetadata(cursor, metadata) {
  if (!metadata) return cursor;
  for (const field of ['workspaceId', 'createdAt', 'lastUpdatedAt', 'isArchived', 'isSubagent', 'parentSessionId']) {
    if (metadata[field] !== undefined && metadata[field] !== '' && metadata[field] !== 0) cursor[field] = metadata[field];
  }
  return cursor;
}

function cursorLifecycleHint(cursor, observedAt) {
  if (cursor.isArchived) return { state: 'terminal', reason: 'archived-metadata' };
  const raw = Number(cursor.lastUpdatedAt || 0);
  const modifiedAt = raw > 0 && raw < 1e12 ? raw * 1000 : raw;
  const now = Date.parse(String(observedAt || ''));
  if (modifiedAt > 0 && Number.isFinite(now) && now - modifiedAt >= 7 * 24 * 60 * 60 * 1000) {
    return { state: 'terminal', reason: 'quiescent-after-7-days' };
  }
  return modifiedAt > 0
    ? { state: 'ongoing', reason: 'recent-source-activity' }
    : { state: 'unknown', reason: 'no-terminal-signal' };
}

export async function discoverCursorUnits(source, homeDir, observedAt = '') {
  const existingRoots = [];
  const inaccessibleRoots = [];
  const units = [];
  let unsupportedReason = '';
  for (const root of source.roots) {
    const stat = await lstat(root);
    if (!stat?.isFile()) continue;
    existingRoots.push(root);
    if (!(await readable(root))) {
      inaccessibleRoots.push(root);
      continue;
    }
    let database;
    try {
      database = await openSqliteReadOnly(root);
      const schemaKind = cursorSchemaKind(database);
      if (!schemaKind) {
        unsupportedReason = 'Cursor database does not expose a supported cursorDiskKV key/value schema';
        continue;
      }
      const headers = schemaKind === 'composerHeaders'
        ? (() => {
            const headerColumns = sqliteTableColumns(database, 'composerHeaders');
            const archivedColumn = headerColumns.has('isArchived') ? 'isArchived' : '0 AS isArchived';
            return database.prepare(`
              SELECT composerId, workspaceId, createdAt, lastUpdatedAt, ${archivedColumn}, isSubagent, value
              FROM composerHeaders
            `).all();
          })()
        : [];
      const bubbles = database.prepare(`
        SELECT
          substr(key, 10, instr(substr(key, 10), ':') - 1) AS composerId,
          count(*) AS bubbleCount,
          coalesce(sum(length(value)), 0) AS bubbleBytes
        FROM cursorDiskKV
        WHERE key LIKE 'bubbleId:%:%'
        GROUP BY composerId
        ORDER BY composerId
      `).all();
      const byComposer = new Map();
      for (const row of headers) {
        byComposer.set(String(row.composerId), {
          composerId: String(row.composerId),
          workspaceId: String(row.workspaceId || ''),
          createdAt: Number(row.createdAt || 0),
          lastUpdatedAt: Number(row.lastUpdatedAt || 0),
          isArchived: Boolean(row.isArchived),
          isSubagent: Boolean(row.isSubagent),
          parentSessionId: cursorParentSession(row.value),
          bubbleCount: 0,
          bubbleBytes: 0,
        });
      }
      for (const row of bubbles) {
        const composerId = String(row.composerId || '');
        if (!composerId) continue;
        const current = byComposer.get(composerId) || emptyCursor(composerId);
        current.bubbleCount = Number(row.bubbleCount || 0);
        current.bubbleBytes = Number(row.bubbleBytes || 0);
        byComposer.set(composerId, current);
      }
      if (schemaKind === 'cursorDiskKV-only' && byComposer.size) {
        const composerIds = new Set(byComposer.keys());
        const metadataRows = database.prepare(`
          SELECT key, value
          FROM cursorDiskKV
          WHERE key LIKE 'composerData:%' AND value IS NOT NULL
        `).all();
        for (const row of metadataRows) {
          const composerId = cursorComposerIdFromDataKey(row.key);
          if (!composerIds.has(composerId)) continue;
          applyCursorMetadata(byComposer.get(composerId), cursorMetadata(row.value));
        }
      }
      const schemaIdentity = database.prepare('PRAGMA user_version').get()?.user_version || 0;
      for (const cursor of byComposer.values()) {
        units.push({
          sourceId: source.id,
          adapter: source.adapter,
          unitRef: stableRef('unit', `${source.id}:${root}:${cursor.composerId}`),
          files: [root],
          dbPath: root,
          ...cursor,
          recordFingerprint: sha256(JSON.stringify({
            schemaIdentity,
            composerId: cursor.composerId,
            workspaceId: cursor.workspaceId,
            createdAt: cursor.createdAt,
            lastUpdatedAt: cursor.lastUpdatedAt,
            isArchived: cursor.isArchived,
            parentSessionId: cursor.parentSessionId,
            bubbleCount: cursor.bubbleCount,
            bubbleBytes: cursor.bubbleBytes,
          })),
          lifecycleHint: cursorLifecycleHint(cursor, observedAt),
          display: `${displayPath(root, homeDir)}#${stableRef('conversation', cursor.composerId)}`,
        });
      }
    } catch (error) {
      unsupportedReason = `Cursor SQLite adapter unavailable: ${error.message}`;
    } finally {
      database?.close();
    }
  }
  return { existingRoots, inaccessibleRoots, units, unsupportedReason };
}
