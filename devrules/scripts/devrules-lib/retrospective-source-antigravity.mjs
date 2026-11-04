import fs from 'node:fs/promises';
import { antigravityProtoBuffer, antigravityProtoBuffers, antigravityProtoVarint, decryptAntigravityTrajectory, parseAntigravityProto } from './retrospective-antigravity-source.mjs';
import { sha256 } from './retrospective-privacy.mjs';
import { openSqliteReadOnly } from './retrospective-cursor-source.mjs';
import { sanitizedEvent, retainEvent, sessionCompletion, parsedProjectIdentity } from './retrospective-source-shared.mjs';

function antigravityText(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return '';
  const text = buffer.toString('utf8');
  return text.includes('\ufffd') ? '' : text;
}

function antigravityWorkspacePath(metadataBuffer) {
  if (!Buffer.isBuffer(metadataBuffer) || metadataBuffer.length === 0) return '';
  const metadata = parseAntigravityProto(metadataBuffer);
  const uri = antigravityText(antigravityProtoBuffer(metadata, 7));
  if (!uri.startsWith('file://')) return '';
  try {
    const parsed = new URL(uri);
    let pathname = decodeURIComponent(parsed.pathname || '');
    if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
    return parsed.host && parsed.host !== 'localhost' ? `//${parsed.host}${pathname}` : pathname;
  } catch {
    return '';
  }
}

function antigravityTimestamp(stepFields) {
  const metadataBuffer = antigravityProtoBuffer(stepFields, 5);
  if (!metadataBuffer) return '';
  const metadata = parseAntigravityProto(metadataBuffer);
  const timestampBuffer = antigravityProtoBuffer(metadata, 1);
  if (!timestampBuffer) return '';
  const timestamp = parseAntigravityProto(timestampBuffer);
  const seconds = antigravityProtoVarint(timestamp, 1);
  const nanos = antigravityProtoVarint(timestamp, 2) || 0n;
  if (seconds === null || seconds < 0n || nanos < 0n || nanos > 999_999_999n) return '';
  const milliseconds = Number(seconds * 1000n + nanos / 1_000_000n);
  if (!Number.isSafeInteger(milliseconds)) return '';
  const value = new Date(milliseconds);
  return Number.isNaN(value.getTime()) ? '' : value.toISOString();
}

function antigravityMessage(stepFields) {
  const userBuffer = antigravityProtoBuffer(stepFields, 19);
  if (userBuffer) {
    const user = parseAntigravityProto(userBuffer);
    const direct = antigravityText(antigravityProtoBuffer(user, 2));
    const nested = antigravityProtoBuffer(user, 3);
    const fallback = nested
      ? antigravityText(antigravityProtoBuffer(parseAntigravityProto(nested), 1))
      : '';
    return { role: 'user', text: direct || fallback };
  }
  const assistantBuffer = antigravityProtoBuffer(stepFields, 20);
  if (assistantBuffer) {
    const assistant = parseAntigravityProto(assistantBuffer);
    const modified = antigravityText(antigravityProtoBuffer(assistant, 8));
    const response = antigravityText(antigravityProtoBuffer(assistant, 1));
    const thinking = antigravityText(antigravityProtoBuffer(assistant, 3));
    return { role: 'assistant', text: modified.trim() ? modified : response.trim() ? response : thinking };
  }
  const systemBuffer = antigravityProtoBuffer(stepFields, 114);
  if (systemBuffer) {
    const system = parseAntigravityProto(systemBuffer);
    return { role: 'system', text: antigravityText(antigravityProtoBuffer(system, 1)) };
  }
  return { role: '', text: '' };
}

function likelyReadableAntigravityText(buffer) {
  const text = antigravityText(buffer);
  if (!text.trim() || text.length > 20_000) return '';
  const characters = [...text];
  const printable = characters.filter((character) => {
    const code = character.codePointAt(0);
    return code === 9 || code === 10 || code === 13 || code >= 32;
  }).length;
  return printable / Math.max(1, characters.length) >= 0.95 ? text : '';
}

function collectAntigravityErrorText(buffer, output = [], depth = 0) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || depth > 4 || output.length >= 8) return output;
  const direct = likelyReadableAntigravityText(buffer);
  if (direct) {
    output.push(direct);
    return output;
  }
  let fields;
  try {
    fields = parseAntigravityProto(buffer, { maxFields: 10_000 });
  } catch {
    return output;
  }
  for (const field of fields) {
    if (field.wire !== 2) continue;
    collectAntigravityErrorText(field.value, output, depth + 1);
    if (output.length >= 8) break;
  }
  return output;
}

function parseAntigravitySteps(stepRows, sessionId, options) {
  const events = [];
  const schemaTypes = new Set();
  let firstAt = '';
  let lastAt = '';
  for (let index = 0; index < stepRows.length; index += 1) {
    const row = stepRows[index];
    const stepFields = parseAntigravityProto(row.payload);
    const embeddedType = antigravityProtoVarint(stepFields, 1);
    const embeddedStatus = antigravityProtoVarint(stepFields, 4);
    if (row.type !== undefined && embeddedType !== null && BigInt(row.type) !== embeddedType) {
      throw new Error('Antigravity step type disagrees with its protobuf payload');
    }
    if (row.status !== undefined && embeddedStatus !== null && BigInt(row.status) !== embeddedStatus) {
      throw new Error('Antigravity step status disagrees with its protobuf payload');
    }
    const stepType = Number(embeddedType ?? BigInt(row.type || 0));
    const status = Number(embeddedStatus ?? BigInt(row.status || 0));
    schemaTypes.add(`${stepType}:${stepFields.map((field) => `${field.field}/${field.wire}`).join(',')}`);
    const timestamp = antigravityTimestamp(stepFields);
    if (timestamp && (!firstAt || timestamp < firstAt)) firstAt = timestamp;
    if (timestamp && (!lastAt || timestamp > lastAt)) lastAt = timestamp;
    const message = antigravityMessage(stepFields);
    if (message.role && message.text) {
      const event = sanitizedEvent(sessionId, message.role, message.text, timestamp, index, options);
      retainEvent(events, event, options);
    }
    if (status === 7) {
      const errorBuffers = [
        row.errorDetails,
        antigravityProtoBuffer(stepFields, 31),
      ].filter(Buffer.isBuffer);
      const errors = [];
      for (const errorBuffer of errorBuffers) collectAntigravityErrorText(errorBuffer, errors);
      for (let errorIndex = 0; errorIndex < errors.length; errorIndex += 1) {
        const event = sanitizedEvent(
          sessionId,
          'tool-output',
          errors[errorIndex],
          timestamp,
          `${index}:error:${errorIndex}`,
          options,
        );
        retainEvent(events, event, options);
      }
    }
  }
  return { events, firstAt, lastAt, schemaTypes };
}

function sqliteColumns(database, table) {
  return new Set(database.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all().map((row) => row.name));
}

function assertAntigravitySqliteSchema(database) {
  const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name));
  for (const table of ['trajectory_meta', 'trajectory_metadata_blob', 'steps']) {
    if (!tables.has(table)) throw new Error(`Antigravity SQLite conversation is missing ${table}`);
  }
  const meta = sqliteColumns(database, 'trajectory_meta');
  const metadata = sqliteColumns(database, 'trajectory_metadata_blob');
  const steps = sqliteColumns(database, 'steps');
  if (!['trajectory_id', 'cascade_id'].every((column) => meta.has(column))) {
    throw new Error('Antigravity trajectory_meta schema is unsupported');
  }
  if (!['id', 'data'].every((column) => metadata.has(column))) {
    throw new Error('Antigravity trajectory_metadata_blob schema is unsupported');
  }
  if (!['idx', 'step_type', 'status', 'error_details', 'step_payload'].every((column) => steps.has(column))) {
    throw new Error('Antigravity steps schema is unsupported');
  }
}

export async function parseAntigravitySqliteUnit(unit, options) {
  const database = await openSqliteReadOnly(unit.files[0]);
  let metaRow;
  let metadataRow;
  let rows;
  try {
    assertAntigravitySqliteSchema(database);
    metaRow = database.prepare(`
      SELECT trajectory_id, cascade_id
      FROM trajectory_meta
      ORDER BY rowid
      LIMIT 1
    `).get();
    metadataRow = database.prepare(`
      SELECT data
      FROM trajectory_metadata_blob
      ORDER BY CASE WHEN id = 'main' THEN 0 ELSE 1 END, id
      LIMIT 1
    `).get();
    rows = database.prepare(`
      SELECT step_type, status, error_details, step_payload
      FROM steps
      ORDER BY idx
    `).all().map((row) => ({
      type: Number(row.step_type || 0),
      status: Number(row.status || 0),
      errorDetails: row.error_details ? Buffer.from(row.error_details) : null,
      payload: Buffer.from(row.step_payload || []),
    }));
  } finally {
    database.close();
  }
  const sessionId = String(metaRow?.cascade_id || metaRow?.trajectory_id || unit.unitRef);
  const parsed = parseAntigravitySteps(rows, sessionId, options);
  const stat = await fs.stat(unit.files[0]);
  const firstAt = parsed.firstAt || new Date(stat.birthtimeMs || stat.mtimeMs).toISOString();
  const lastAt = parsed.lastAt || new Date(stat.mtimeMs).toISOString();
  const projectPath = antigravityWorkspacePath(metadataRow?.data ? Buffer.from(metadataRow.data) : null);
  const identity = await parsedProjectIdentity(projectPath, options);
  return {
    sessionId,
    parentSessionId: '',
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model: '',
    events: parsed.events,
    recordCount: rows.length,
    malformedCount: 0,
    completion: sessionCompletion(unit, { lastAt }),
    parsedBytes: stat.size,
    schemaFingerprint: `sha256:${sha256([...parsed.schemaTypes].sort().join('\n'))}`,
  };
}

export async function parseAntigravityLegacyUnit(unit, options) {
  const encrypted = await fs.readFile(unit.files[0]);
  const trajectory = decryptAntigravityTrajectory(encrypted, unit.decryptionKey);
  const trajectoryFields = parseAntigravityProto(trajectory);
  const sessionId = antigravityText(antigravityProtoBuffer(trajectoryFields, 1)) || unit.unitRef;
  const stepBuffers = antigravityProtoBuffers(trajectoryFields, 2);
  const parsed = parseAntigravitySteps(stepBuffers.map((payload) => ({ payload })), sessionId, options);
  const stat = await fs.stat(unit.files[0]);
  const firstAt = parsed.firstAt || new Date(stat.birthtimeMs || stat.mtimeMs).toISOString();
  const lastAt = parsed.lastAt || new Date(stat.mtimeMs).toISOString();
  const projectPath = antigravityWorkspacePath(antigravityProtoBuffer(trajectoryFields, 7));
  const identity = await parsedProjectIdentity(projectPath, options);
  const trajectorySchema = trajectoryFields.map((field) => `${field.field}/${field.wire}`).join(',');
  return {
    sessionId,
    parentSessionId: '',
    sourceId: unit.sourceId,
    ...identity,
    firstAt,
    lastAt,
    model: '',
    events: parsed.events,
    recordCount: stepBuffers.length,
    malformedCount: 0,
    completion: sessionCompletion(unit, { lastAt }),
    parsedBytes: encrypted.length,
    schemaFingerprint: `sha256:${sha256(`${trajectorySchema}\n${[...parsed.schemaTypes].sort().join('\n')}`)}`,
  };
}
