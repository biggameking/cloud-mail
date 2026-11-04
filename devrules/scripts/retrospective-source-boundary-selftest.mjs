#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseJsonl, parseRetrospectiveUnit } from './devrules-lib/retrospective-sources.mjs';

import { processRetrospectiveUnit, RETROSPECTIVE_PIPELINE_SCHEMA } from './devrules-lib/retrospective-run-state.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-source-boundary-'));
try {
  const file = path.join(root, 'events.jsonl');
  const failure = new Error('event consumer failed');
  await fs.writeFile(file, '{"value":1}\n{"value":2}\n');
  let calls = 0;
  await assert.rejects(parseJsonl(file, async () => { calls += 1; throw failure; }), (error) => error === failure);
  assert.equal(calls, 1, 'consumer failure must stop the stream and cannot acknowledge a later cursor');

  const outer = JSON.stringify({ timestamp: '2026-09-20T00:00:00Z', type: 'response_item', payload: { text: 'outer record' } });
  const inserted = JSON.stringify({ timestamp: '2026-09-20T00:00:01Z', type: 'event_msg', payload: { text: 'inserted record' } });
  const split = outer.indexOf('record');
  await fs.writeFile(file, `${outer.slice(0, split)}${inserted}\n${outer.slice(split)}\n`);
  calls = 0;
  await assert.rejects(parseJsonl(file, () => { calls += 1; if (calls === 2) throw failure; }), (error) => error === failure);
  assert.equal(calls, 2, 'interleaved recovery must also propagate consumer failure');
  const replay = [];
  const recovered = await parseJsonl(file, (record) => replay.push(record));
  assert.deepEqual(replay, [JSON.parse(outer), JSON.parse(inserted)]);
  assert.equal(recovered.malformedCount, 0);
  assert.equal(recovered.recordCount, 2);

  await fs.writeFile(file, '{bad}\n{"value":3}\n{"partial":');
  const valid = [];
  const damaged = await parseJsonl(file, (record) => valid.push(record));
  assert.deepEqual(valid, [{ value: 3 }]);
  assert.equal(damaged.malformedCount, 2);
  assert.equal(damaged.checkpointOffset, Buffer.byteLength('{bad}\n{"value":3}\n'));

  for (const adapter of ['codex-jsonl', 'claude-jsonl', 'factory-jsonl']) {
    for (const timestamps of [
      ['2026-09-20T00:00:00Z', '2026-09-20T00:00:00.500Z'],
      ['2026-09-20T08:00:00.500+08:00', '2026-09-20T00:00:00Z'],
    ]) {
      const records = timestamps.map((timestamp) => adapter === 'codex-jsonl'
        ? { type: 'event_msg', timestamp, payload: { type: 'user_message', message: 'fixture' } }
        : { type: 'message', timestamp, message: { role: 'user', content: 'fixture' } });
      const target = path.join(root, `${adapter}.jsonl`);
      await fs.writeFile(target, records.map(JSON.stringify).join('\n') + '\n');
      const unit = { unitRef: 'fixture', sourceId: 'fixture', adapter, files: [target] };
      const options = { homeDir: root, includeProjectLabels: false };
      const session = await parseRetrospectiveUnit(unit, options);
      assert.equal(session.firstAt, '2026-09-20T00:00:00.000Z', adapter);
      assert.equal(session.lastAt, '2026-09-20T00:00:00.500Z', adapter);
      assert.equal(session.events.length, 2);
      assert.equal(session.malformedCount, 0);
      const now = '2026-09-20T02:00:00.000Z';
      const initial = await processRetrospectiveUnit(unit, {}, options, now);
      const prior = {
        units: { fixture: { ...initial.unitState, pipelineSchemaVersion: 15 } },
        sessions: { fixture: { ...initial.session, firstAt: timestamps[1], lastAt: timestamps[0] } },
        conversationLedger: { fixture: initial.ledgerEntry },
      };
      const repaired = await processRetrospectiveUnit(unit, prior, options, now);
      assert.equal(repaired.status, 'analyzed', 'legacy affected snapshots must be reparsed even when source bytes did not change');
      assert.equal(repaired.unitState.pipelineSchemaVersion, RETROSPECTIVE_PIPELINE_SCHEMA);
      assert.equal(repaired.session.firstAt, session.firstAt);
      assert.equal(repaired.session.lastAt, session.lastAt);
      await assert.rejects(parseRetrospectiveUnit(unit, { ...options, onEvent: () => { throw failure; } }), (error) => error === failure);
    }
  }
  const piPath = path.join(root, 'pi.jsonl');
  await fs.writeFile(piPath, JSON.stringify({ type: 'session', id: 'pi-fixture' }) + '\n');
  const piUnit = { unitRef: 'pi-fixture', sourceId: 'pi-agent', adapter: 'pi-jsonl', files: [piPath] };
  const initial = await processRetrospectiveUnit(piUnit, {}, { homeDir: root }, '2026-09-20T02:00:00Z');
  const prior = { units: { 'pi-fixture': { ...initial.unitState, pipelineSchemaVersion: 15 } },
    sessions: { 'pi-fixture': initial.session }, conversationLedger: { 'pi-fixture': initial.ledgerEntry } };
  const unchanged = await processRetrospectiveUnit(piUnit, prior, {}, '2026-09-20T03:00:00Z');
  assert.equal(unchanged.status, 'unchanged');
  assert.equal(unchanged.unitState.pipelineSchemaVersion, 15, 'unaffected cached evidence retains its representation identity');
  prior.sessions['pi-fixture'] = { ...initial.session, malformedCount: 1 };
  const recoveredCache = await processRetrospectiveUnit(piUnit, prior, {}, '2026-09-20T03:00:00Z');
  assert.equal(recoveredCache.status, 'analyzed', 'legacy malformed JSONL may contain swallowed callback failures');
  assert.equal(recoveredCache.session.malformedCount, 0);

} finally {
  await fs.rm(root, { recursive: true, force: true });
}
console.log('Retrospective source boundary selftest: PASS');
