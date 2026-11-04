import path from 'node:path';
import { sha256 } from './retrospective-privacy.mjs';
import { retrospectiveProjectIdentity, retrospectiveWorkspaceProjectIdentity } from './retrospective-project-context.mjs';
import { openSqliteReadOnly } from './retrospective-cursor-source.mjs';
import { readJsonSafe, stringsFromContent, sanitizedEvent, retainEvent, sessionCompletion, normalizedRole, normalizedTimestamp } from './retrospective-source-shared.mjs';

export async function parseOpenCodeUnit(unit, options) {
  const session = await readJsonSafe(unit.sessionFile);
  if (!session) throw new Error('malformed OpenCode session metadata');
  const sessionId = String(session.id || unit.unitRef);
  const parentSessionId = String(session.parentID || '');
  const projectPath = String(session.directory || '');
  const messageRoles = new Map();
  let firstAt = '';
  let lastAt = '';
  let model = '';
  let malformedCount = 0;
  let recordCount = 1;
  const schemaTypes = new Set([`session:${Object.keys(session).sort().join(',')}`]);
  for (const file of unit.messageFiles) {
    const message = await readJsonSafe(file);
    if (!message) {
      malformedCount += 1;
      continue;
    }
    recordCount += 1;
    const messageId = String(message.id || path.basename(file, '.json'));
    messageRoles.set(messageId, String(message.role || 'unknown'));
    const created = message?.time?.created ? new Date(message.time.created).toISOString() : '';
    const completed = message?.time?.completed ? new Date(message.time.completed).toISOString() : created;
    if (created && (!firstAt || created < firstAt)) firstAt = created;
    if (completed && (!lastAt || completed > lastAt)) lastAt = completed;
    model = String(message?.model?.modelID || message?.modelID || model);
    schemaTypes.add(`message:${Object.keys(message).sort().join(',')}`);
  }
  const events = [];
  for (let index = 0; index < unit.partFiles.length; index += 1) {
    const file = unit.partFiles[index];
    const part = await readJsonSafe(file);
    if (!part) {
      malformedCount += 1;
      continue;
    }
    recordCount += 1;
    schemaTypes.add(`part:${String(part.type || 'unknown')}:${Object.keys(part).sort().join(',')}`);
    const role = messageRoles.get(String(part.messageID || '')) || 'unknown';
    const texts = [];
    if (part.type === 'text' && typeof part.text === 'string') texts.push(part.text);
    if (part.type === 'tool' && typeof part?.state?.error === 'string') texts.push(part.state.error);
    for (const text of texts) {
      const timestamp = part?.time?.start ? new Date(part.time.start).toISOString() : '';
      const event = sanitizedEvent(sessionId, role, text, timestamp, index, options);
      retainEvent(events, event, options);
    }
  }
  const identity = await retrospectiveProjectIdentity(projectPath, options);
  const sessionStatus = String(session.status || session.state || '').toLowerCase();
  const terminalAt = session.completedAt
    || session.archivedAt
    || session.closedAt
    || session?.time?.completed
    || session?.time?.archived
    || session?.time?.closed
    || '';
  const terminalReason = terminalAt || ['completed', 'complete', 'archived', 'closed'].includes(sessionStatus)
    ? 'session-metadata-terminal'
    : '';
  return {
    sessionId,
    parentSessionId,
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model,
    events,
    recordCount,
    malformedCount,
    completion: sessionCompletion(unit, { terminalAt, terminalReason, lastAt }),
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}

export async function parseCursorUnit(unit, options) {
  const database = await openSqliteReadOnly(unit.dbPath);
  const prefix = `bubbleId:${unit.composerId}:`;
  const upper = `${prefix}\uffff`;
  let rows;
  try {
    rows = database.prepare(`
      SELECT key, value
      FROM cursorDiskKV
      WHERE key >= ? AND key < ? AND value IS NOT NULL
      ORDER BY key
    `).all(prefix, upper);
  } finally {
    database.close();
  }
  const events = [];
  let malformedCount = 0;
  let firstAt = normalizedTimestamp(unit.createdAt);
  let lastAt = normalizedTimestamp(unit.lastUpdatedAt);
  const schemaTypes = new Set();
  for (let index = 0; index < rows.length; index += 1) {
    let bubble;
    try {
      bubble = JSON.parse(String(rows[index].value));
    } catch {
      malformedCount += 1;
      continue;
    }
    const bubbleType = Number(bubble?.type);
    const role = bubbleType === 1
      ? 'user'
      : bubbleType === 2
        ? 'assistant'
        : normalizedRole(bubble?.role) || 'unknown';
    const timestamp = normalizedTimestamp(bubble?.createdAt || bubble?.timestamp);
    if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
    if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
    schemaTypes.add(`${bubbleType}:${Object.keys(bubble || {}).sort().join(',')}`);
    const texts = stringsFromContent(bubble?.text || bubble?.richText || '');
    for (const text of texts) {
      const event = sanitizedEvent(unit.composerId, role, text, timestamp, index, options);
      retainEvent(events, event, options);
    }
  }
  return {
    sessionId: unit.composerId,
    parentSessionId: unit.parentSessionId || '',
    sourceId: unit.sourceId,
    ...retrospectiveWorkspaceProjectIdentity(unit.sourceId, unit.workspaceId, options),
    firstAt,
    lastAt,
    model: '',
    events,
    recordCount: rows.length,
    malformedCount,
    completion: sessionCompletion(unit, { lastAt }),
    schemaFingerprint: `sha256:${sha256([...schemaTypes].sort().join('\n'))}`,
  };
}
