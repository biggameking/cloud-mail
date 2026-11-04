#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createCipheriv, createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  extractAntigravityConversationKey,
} from './devrules-lib/retrospective-antigravity-source.mjs';
import {
  discoverRetrospectiveSources,
} from './devrules-lib/retrospective-source-discovery.mjs';
import {
  parseJsonl,
  parseRetrospectiveUnit,
  recoverInterleavedJsonRecords,
} from './devrules-lib/retrospective-sources.mjs';
import { processRetrospectiveUnit } from './devrules-lib/retrospective-run-state.mjs';

function varint(value) {
  let remaining = BigInt(value);
  const bytes = [];
  do {
    let byte = Number(remaining & 0x7fn);
    remaining >>= 7n;
    if (remaining > 0n) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0n);
  return Buffer.from(bytes);
}

function varintField(field, value) {
  return Buffer.concat([varint(BigInt(field) << 3n), varint(value)]);
}

function bytesField(field, value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  return Buffer.concat([varint((BigInt(field) << 3n) | 2n), varint(buffer.length), buffer]);
}

function message(...fields) {
  return Buffer.concat(fields);
}

function timestampMetadata(seconds) {
  return bytesField(1, message(varintField(1, seconds), varintField(2, 0)));
}

function userStep(text, seconds) {
  return message(
    varintField(1, 14),
    varintField(4, 3),
    bytesField(5, timestampMetadata(seconds)),
    bytesField(19, bytesField(2, text)),
  );
}

function assistantStep(text, seconds) {
  return message(
    varintField(1, 15),
    varintField(4, 3),
    bytesField(5, timestampMetadata(seconds)),
    bytesField(20, bytesField(8, text)),
  );
}

function trajectory(sessionId, projectPath, steps) {
  return message(
    bytesField(1, sessionId),
    ...steps.map((step) => bytesField(2, step)),
    bytesField(7, message(bytesField(3, sessionId), bytesField(7, `file://${projectPath}`))),
  );
}

function encryptTrajectory(plaintext, key) {
  const nonce = Buffer.alloc(12, 7);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([nonce, encrypted, cipher.getAuthTag()]);
}

async function sqliteFixture(filePath, sessionId, projectPath, steps) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(filePath);
  try {
    database.exec(`
      CREATE TABLE trajectory_meta (
        trajectory_id TEXT PRIMARY KEY,
        cascade_id TEXT,
        trajectory_type INTEGER,
        source INTEGER
      );
      CREATE TABLE trajectory_metadata_blob (id TEXT PRIMARY KEY, data BLOB);
      CREATE TABLE steps (
        idx INTEGER PRIMARY KEY,
        step_type INTEGER,
        status INTEGER,
        has_subtrajectory NUMERIC,
        metadata BLOB,
        error_details BLOB,
        permissions BLOB,
        task_details BLOB,
        render_info BLOB,
        step_payload BLOB,
        step_format INTEGER
      );
    `);
    database.prepare('INSERT INTO trajectory_meta VALUES (?, ?, ?, ?)')
      .run(sessionId, sessionId, 4, 1);
    database.prepare('INSERT INTO trajectory_metadata_blob VALUES (?, ?)')
      .run('main', message(bytesField(3, sessionId), bytesField(7, `file://${projectPath}`)));
    const insert = database.prepare(`
      INSERT INTO steps (
        idx, step_type, status, has_subtrajectory, metadata, error_details,
        permissions, task_details, render_info, step_payload, step_format
      ) VALUES (?, ?, ?, 0, NULL, NULL, NULL, NULL, NULL, ?, 0)
    `);
    insert.run(0, 14, 3, steps[0]);
    insert.run(1, 15, 3, steps[1]);
  } finally {
    database.close();
  }
}

async function cursorFixture(filePath, { legacy = false, rows = [] } = {}) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(filePath);
  try {
    database.exec('CREATE TABLE cursorDiskKV (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB);');
    if (legacy) {
      database.exec(`
        CREATE TABLE composerHeaders (
          composerId TEXT PRIMARY KEY,
          workspaceId TEXT,
          createdAt INTEGER,
          lastUpdatedAt INTEGER,
          isArchived INTEGER,
          isSubagent INTEGER,
          value TEXT
        );
      `);
      database.prepare(`
        INSERT INTO composerHeaders (
          composerId, workspaceId, createdAt, lastUpdatedAt, isArchived, isSubagent, value
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        'cursor-legacy',
        'workspace-legacy',
        Date.parse('2026-08-01T00:00:00.000Z'),
        Date.parse('2026-08-01T00:01:00.000Z'),
        1,
        0,
        JSON.stringify({ composerId: 'cursor-legacy' }),
      );
    }
    const insert = database.prepare('INSERT INTO cursorDiskKV (key, value) VALUES (?, ?)');
    for (const row of rows) insert.run(row.key, row.value);
  } finally {
    database.close();
  }
}

async function cursorBadSchemaFixture(filePath) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(filePath);
  try {
    database.exec('CREATE TABLE cursorDiskKV (payload TEXT);');
  } finally {
    database.close();
  }
}

async function main() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-retrospective-source-recovery-'));
  try {
    const homeDir = path.join(tempRoot, 'home');
    const projectPath = path.join(homeDir, 'Projects', 'fixture');
    const conversationRoot = path.join(homeDir, '.gemini', 'antigravity', 'conversations');
    await fs.mkdir(projectPath, { recursive: true });

    const cursorKvPath = path.join(tempRoot, 'cursor-kv-only', 'state.vscdb');
    const cursorEmptyPath = path.join(tempRoot, 'cursor-empty', 'state.vscdb');
    const cursorBadPath = path.join(tempRoot, 'cursor-bad', 'state.vscdb');
    const cursorLegacyPath = path.join(tempRoot, 'cursor-legacy', 'state.vscdb');
    await cursorFixture(cursorKvPath, {
      rows: [
        {
          key: 'composerData:cursor-kv',
          value: JSON.stringify({
            composerId: 'cursor-kv',
            workspaceIdentifier: { id: 'workspace-kv' },
            createdAt: Date.parse('2026-08-01T00:00:00.000Z'),
            conversationCheckpointLastUpdatedAt: Date.parse('2026-08-01T00:01:00.000Z'),
            subagentInfo: { parentComposerId: 'cursor-parent' },
          }),
        },
        {
          key: 'composerData:cursor-orphan',
          value: '{ corrupted composer metadata',
        },
        {
          key: 'bubbleId:cursor-kv:one',
          value: JSON.stringify({
            type: 1,
            createdAt: '2026-08-01T00:00:10.000Z',
            text: 'Synthetic user event',
          }),
        },
        {
          key: 'bubbleId:cursor-kv:two',
          value: '{ corrupted bubble payload',
        },
        {
          key: 'bubbleId:cursor-orphan:one',
          value: JSON.stringify({
            type: 2,
            createdAt: '2026-08-02T00:00:10.000Z',
            text: 'Synthetic orphan event',
          }),
        },
      ],
    });
    await cursorFixture(cursorEmptyPath);
    await cursorBadSchemaFixture(cursorBadPath);
    await cursorFixture(cursorLegacyPath, {
      legacy: true,
      rows: [{
        key: 'bubbleId:cursor-legacy:one',
        value: JSON.stringify({
          type: 2,
          createdAt: '2026-08-01T00:01:10.000Z',
          text: 'Synthetic legacy event',
        }),
      }],
    });
    const cursorSources = await discoverRetrospectiveSources({
      homeDir,
      descriptors: [
        { id: 'cursor-kv', adapter: 'cursor-sqlite', roots: [cursorKvPath] },
        { id: 'cursor-empty', adapter: 'cursor-sqlite', roots: [cursorEmptyPath] },
        { id: 'cursor-bad', adapter: 'cursor-sqlite', roots: [cursorBadPath] },
        { id: 'cursor-legacy', adapter: 'cursor-sqlite', roots: [cursorLegacyPath] },
      ],
      now: '2026-08-10T00:00:00.000Z',
    });
    const cursorKvSource = cursorSources.find((source) => source.id === 'cursor-kv');
    assert.equal(cursorKvSource.status, 'ready');
    assert.equal(cursorKvSource.discoveredUnitCount, 2, 'cursorDiskKV-only discovery must derive composers from bubble keys');
    const cursorKvUnit = cursorKvSource.units.find((unit) => unit.composerId === 'cursor-kv');
    assert.equal(cursorKvUnit.workspaceId, 'workspace-kv');
    assert.equal(cursorKvUnit.createdAt, Date.parse('2026-08-01T00:00:00.000Z'));
    assert.equal(cursorKvUnit.lastUpdatedAt, Date.parse('2026-08-01T00:01:00.000Z'));
    assert.equal(cursorKvUnit.parentSessionId, 'cursor-parent');
    assert.equal(cursorKvUnit.isSubagent, true);
    assert.equal(cursorKvUnit.bubbleCount, 2);
    assert(cursorKvUnit.bubbleBytes > 0);
    const parsedCursorKv = await parseRetrospectiveUnit(cursorKvUnit, { homeDir, maxEvidenceChars: 600 });
    assert.equal(parsedCursorKv.recordCount, 2);
    assert.equal(parsedCursorKv.malformedCount, 1, 'corrupt bubble values must remain bounded to the affected record');
    assert.deepEqual(parsedCursorKv.events.map((event) => event.role), ['user']);
    const cursorOrphan = cursorKvSource.units.find((unit) => unit.composerId === 'cursor-orphan');
    assert.equal(cursorOrphan.workspaceId, '');
    assert.equal(cursorOrphan.createdAt, 0);
    assert.equal(cursorOrphan.bubbleCount, 1);
    assert.equal(cursorSources.find((source) => source.id === 'cursor-empty').status, 'ready');
    assert.equal(cursorSources.find((source) => source.id === 'cursor-empty').discoveredUnitCount, 0);
    const cursorBadSource = cursorSources.find((source) => source.id === 'cursor-bad');
    assert.equal(cursorBadSource.status, 'unsupported-schema');
    assert.match(cursorBadSource.reason, /cursorDiskKV/);
    const cursorLegacySource = cursorSources.find((source) => source.id === 'cursor-legacy');
    assert.equal(cursorLegacySource.status, 'ready', 'composerHeaders schema must remain supported');
    assert.equal(cursorLegacySource.discoveredUnitCount, 1);

    const outer = JSON.stringify({
      timestamp: '2026-08-01T00:00:00.000Z',
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ text: 'outer record remains complete' }] },
    });
    const inserted = JSON.stringify({
      timestamp: '2026-08-01T00:00:01.000Z',
      type: 'session_meta',
      payload: { id: 'interleaved-session', cwd: projectPath },
    });
    const splitAt = outer.indexOf('record remains') + 'record'.length;
    assert(splitAt > 0);
    const firstPhysicalLine = `${outer.slice(0, splitAt)}${inserted}`;
    const secondPhysicalLine = outer.slice(splitAt);
    const recovered = recoverInterleavedJsonRecords(firstPhysicalLine, secondPhysicalLine);
    assert.equal(recovered?.length, 2);
    assert.equal(recovered[0].payload.content[0].text, 'outer record remains complete');
    assert.equal(recovered[1].payload.id, 'interleaved-session');

    const jsonlPath = path.join(tempRoot, 'interleaved.jsonl');
    await fs.writeFile(jsonlPath, `${firstPhysicalLine}\n${secondPhysicalLine}\n`);
    const records = [];
    const parsedJsonl = await parseJsonl(jsonlPath, async (record) => records.push(record));
    assert.equal(parsedJsonl.recordCount, 2);
    assert.equal(parsedJsonl.malformedCount, 0);
    assert.equal(records.length, 2);

    const fixtureKey = Buffer.alloc(32, 0x61);
    const fixtureDigest = createHash('sha256').update(fixtureKey).digest('hex');
    const languageServerPath = path.join(tempRoot, 'language_server');
    await fs.writeFile(languageServerPath, Buffer.concat([
      Buffer.from('fixture-prefix', 'ascii'),
      fixtureKey,
      Buffer.from('set up implicit trajectory saver', 'ascii'),
      Buffer.from('fixture-suffix', 'ascii'),
    ]));
    const extractedKey = await extractAntigravityConversationKey({
      candidatePaths: [languageServerPath],
      keyDigest: fixtureDigest,
    });
    assert.deepEqual(extractedKey, fixtureKey);

    const steps = [
      userStep('请完整复盘这段历史。', 1_775_000_000),
      assistantStep('The historical review completed.', 1_775_000_060),
    ];
    const sqlitePath = path.join(conversationRoot, 'sqlite-session.db');
    const legacyPath = path.join(conversationRoot, 'legacy-session.pb');
    await sqliteFixture(sqlitePath, 'sqlite-session', projectPath, steps);
    await fs.writeFile(
      legacyPath,
      encryptTrajectory(trajectory('legacy-session', projectPath, steps), fixtureKey),
    );
    const derivedIndex = path.join(homeDir, 'Library', 'Application Support', 'Antigravity', 'state.vscdb');
    await fs.mkdir(path.dirname(derivedIndex), { recursive: true });
    await fs.writeFile(derivedIndex, 'derived-index-fixture');

    const descriptors = [
      {
        id: 'antigravity',
        adapter: 'antigravity-sqlite',
        roots: [conversationRoot],
        extensions: ['.db'],
        quiescentAfterDays: 7,
      },
      {
        id: 'antigravity-legacy',
        adapter: 'antigravity-encrypted-protobuf',
        roots: [conversationRoot],
        extensions: ['.pb'],
        quiescentAfterDays: 7,
        decryptionKey: fixtureKey,
      },
      {
        id: 'antigravity-index',
        adapter: 'opaque-sqlite',
        roots: [derivedIndex],
        coverageDisposition: 'excluded-by-policy',
        unsupportedReason: 'fixture derived index',
      },
    ];
    const sources = await discoverRetrospectiveSources({
      homeDir,
      descriptors,
      now: '2026-08-29T00:00:00.000Z',
    });
    assert.equal(sources.find((source) => source.id === 'antigravity').status, 'ready');
    assert.equal(sources.find((source) => source.id === 'antigravity').discoveredUnitCount, 1);
    assert.equal(sources.find((source) => source.id === 'antigravity-legacy').status, 'ready');
    assert.equal(sources.find((source) => source.id === 'antigravity-legacy').discoveredUnitCount, 1);
    assert.equal(sources.find((source) => source.id === 'antigravity-index').status, 'excluded-by-policy');

    const parserOptions = { homeDir, maxEvidenceChars: 600, includeProjectLabels: true };
    const sqliteSession = await parseRetrospectiveUnit(
      sources.find((source) => source.id === 'antigravity').units[0],
      parserOptions,
    );
    const legacySession = await parseRetrospectiveUnit(
      sources.find((source) => source.id === 'antigravity-legacy').units[0],
      parserOptions,
    );
    for (const session of [sqliteSession, legacySession]) {
      assert.equal(session.recordCount, 2);
      assert.equal(session.malformedCount, 0);
      assert.equal(session.events.length, 2);
      assert.equal(session.events[0].role, 'user');
      assert.equal(session.events[1].role, 'assistant');
      assert.equal(session.projectIdentityKind, 'directory');
    }

    const piPath = path.join(tempRoot, 'pi-actions.jsonl');
    const piRecords = [
      { type: 'session', id: 'pi-actions' },
      { type: 'message', message: { role: 'assistant', timestamp: '2026-09-01T00:00:00Z', content: [
        { type: 'text', text: 'Before action' },
        { type: 'thinking', thinking: 'Private reasoning excluded' },
        { type: 'toolCall', id: 'call-1', name: 'exec', arguments: { command: 'inspect project', password: 'tiny', nested: { token: 'private-value' } } },
        { type: 'text', text: 'After action' },
      ] } },
      { type: 'message', message: { role: 'toolResult', toolCallId: 'call-1', toolName: 'exec', content: [{ type: 'text', text: 'exit code 0' }] } },
    ];
    await fs.writeFile(piPath, piRecords.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const piUnit = { unitRef: 'unit-pi-actions', sourceId: 'pi-agent', adapter: 'pi-jsonl', files: [piPath] };
    const pi = await parseRetrospectiveUnit(piUnit, { maxEvidenceChars: 2000 });
    assert.deepEqual(pi.events.map((e) => e.role), ['assistant', 'tool-call', 'assistant', 'tool-output']);
    assert.match(pi.events[1].text, /exec.*inspect project/);
    assert.equal(pi.events[1].toolCallRef, pi.events[3].toolCallRef);
    assert.doesNotMatch(JSON.stringify(pi.events), /tiny|private-value|Private reasoning/);
    assert.equal(new Set(pi.events.map((e) => e.evidenceRef)).size, 4);
    const appended = { type: 'message', message: { role: 'assistant', content: [
      { type: 'toolCall', id: 'call-2', name: 'read', arguments: { path: 'README.md' } },
    ] } };
    await fs.appendFile(piPath, JSON.stringify(appended) + '\n');
    const tail = await parseRetrospectiveUnit(piUnit, { startOffset: pi.checkpointOffset, startRecordIndex: pi.recordCount, previousSession: pi, maxEvidenceChars: 2000 });
    const full = await parseRetrospectiveUnit(piUnit, { maxEvidenceChars: 2000 });
    assert.deepEqual([...pi.events, ...tail.events], full.events, 'Pi append and full parse must preserve the same ordered evidence');
    const now = '2026-09-08T00:00:00Z';
    const initial = await processRetrospectiveUnit(piUnit, {}, {}, now);
    const previous = { units: { [piUnit.unitRef]: { ...initial.unitState, pipelineSchemaVersion: 14 } },
      sessions: { [piUnit.unitRef]: initial.session }, conversationLedger: { [piUnit.unitRef]: initial.ledgerEntry } };
    assert.equal((await processRetrospectiveUnit(piUnit, previous, {}, now)).status, 'analyzed', 'Pi revision 14 must recover omitted calls');
    const unaffected = await processRetrospectiveUnit({ ...piUnit, adapter: 'generic-agent-json' }, previous, {}, now);
    assert.equal(unaffected.status, 'unchanged', 'unaffected revision-14 adapters must not reread their source');
    const childPath = path.join(tempRoot, 'archived-child.jsonl');
    const childRecords = [
      { type: 'session_meta', payload: { id: 'child-session', cwd: tempRoot,
        source: { subagent: { thread_spawn: { parent_thread_id: 'parent-session' } } } } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Inherited parent request.' } },
      { type: 'event_msg', payload: { type: 'agent_message', message: 'Message Type: NEW_TASK Task name: /root/research Sender: /root Payload:' } },
    ];
    await fs.writeFile(childPath, childRecords.map((record) => JSON.stringify(record)).join('\n') + '\n');
    const childUnit = { unitRef: 'unit-child-delegation', sourceId: 'codex', adapter: 'codex-jsonl', files: [childPath] };
    const childInitial = await processRetrospectiveUnit(childUnit, {}, {}, now);
    assert.equal(childInitial.session.delegationHeaderObserved, true);
    assert.equal(childInitial.session.delegatedIntentAvailable, false);
    const legacyChildSession = { ...childInitial.session };
    delete legacyChildSession.delegationHeaderObserved;
    delete legacyChildSession.delegatedIntentAvailable;
    const childPrevious = { units: { [childUnit.unitRef]: childInitial.unitState },
      sessions: { [childUnit.unitRef]: legacyChildSession },
      conversationLedger: { [childUnit.unitRef]: childInitial.ledgerEntry } };
    const childReplay = await processRetrospectiveUnit(childUnit, childPrevious, {}, now);
    assert.equal(childReplay.status, 'analyzed', 'legacy child metadata must be recovered without a source byte change');
    assert.equal(childReplay.session.delegatedIntentAvailable, false);
    console.log('retrospective source recovery self-test: PASS');
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
