#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { residentPaths } from './devrules-lib/resident/contract.mjs';
import {
  addEscalation,
  closeEscalation,
  loadEscalations,
  markEscalationsNotified,
  openEscalations,
} from './devrules-lib/resident/escalations.mjs';
import { normalizeAgents, saveAgents } from './devrules-lib/resident/agents.mjs';
import { notifyPendingEscalations } from './devrules-lib/resident/supervisor.mjs';
import { renderBrief } from './devrules-lib/resident/brief.mjs';

const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'resident-escalations-selftest-')));
const paths = residentPaths({ homeDir: path.join(root, 'home'), dataRoot: path.join(root, 'data'), configRoot: path.join(root, 'config') });
await fs.mkdir(paths.configRoot, { recursive: true });
const FIXED_NOW = new Date('2026-09-29T12:00:00.000Z');

// -- create, dedupe, close, reopen -------------------------------------------
const first = await addEscalation(paths, { title: '是否发布 v5.83.0', detail: '需要你确认真实设备验收', source: 'devrules', now: FIXED_NOW });
assert.equal(first.created, true);
assert.match(first.entry.id, /^esc-[a-f0-9]{12}$/);
assert.equal(first.entry.status, 'open');
assert.equal(first.entry.notifiedAt, '');

const duplicate = await addEscalation(paths, { title: '是否发布 v5.83.0', detail: 'different detail', source: 'devrules', now: FIXED_NOW });
assert.equal(duplicate.created, false, 'an open escalation with the same title and source never duplicates');
assert.equal(duplicate.entry.id, first.entry.id);

const second = await addEscalation(paths, { title: '确认 Telegram 目标', source: 'resident', now: FIXED_NOW });
assert.equal(second.created, true);
let loaded = await loadEscalations(paths, { now: FIXED_NOW });
assert.equal(openEscalations(loaded.record).length, 2);

const closed = await closeEscalation(paths, first.entry.id, { status: 'resolved', note: '已发布', now: FIXED_NOW });
assert.equal(closed.closed, true);
loaded = await loadEscalations(paths, { now: FIXED_NOW });
assert.equal(openEscalations(loaded.record).length, 1);
assert.equal(loaded.record.escalations.find((entry) => entry.id === first.entry.id).resolution, '已发布');

const reopened = await addEscalation(paths, { title: '是否发布 v5.83.0', source: 'devrules', now: FIXED_NOW });
assert.equal(reopened.created, true, 'a closed escalation may be raised again as a new item');
assert.notEqual(reopened.entry.id, first.entry.id);

const repeatedClose = await closeEscalation(paths, first.entry.id, { now: FIXED_NOW });
assert.equal(repeatedClose.closed, false);
assert.equal(repeatedClose.reason, 'already-resolved');

// -- ask-once notification ----------------------------------------------------
const recorder = path.join(root, 'recorder.mjs');
const recorded = path.join(root, 'recorded.json');
await fs.writeFile(recorder, `#!/usr/bin/env node
import fs from 'node:fs';
let input = '';
process.stdin.on('data', (c) => { input += c; });
process.stdin.on('end', () => { fs.writeFileSync(${JSON.stringify(recorded)}, JSON.stringify({ input, argv: process.argv.slice(2) })); });
`);
await fs.chmod(recorder, 0o755);
await saveAgents(paths, normalizeAgents({
  agents: { fake: { kind: 'command', command: recorder } },
  notify: { enabled: true, agent: 'fake' },
}));

const notified = await notifyPendingEscalations({ paths, now: FIXED_NOW });
assert.equal(notified.status, 'ok', JSON.stringify(notified));
const message = JSON.parse(await fs.readFile(recorded, 'utf8')).input;
assert.match(message, /需要你决定/);
assert.match(message, /确认 Telegram 目标/);
loaded = await loadEscalations(paths, { now: FIXED_NOW });
const openAfterNotify = openEscalations(loaded.record);
assert.ok(openAfterNotify.length > 0 && openAfterNotify.every((entry) => entry.notifiedAt), 'each delivered item is marked once');
const again = await notifyPendingEscalations({ paths, now: FIXED_NOW });
assert.equal(again, null, 'a delivered escalation is never notified twice');

// -- the brief carries open escalations ---------------------------------------
const brief = renderBrief({
  now: FIXED_NOW,
  status: null,
  plan: null,
  portfolio: null,
  escalations: openEscalations(loaded.record),
});
assert.match(brief, /待你决策（ask-once）/);
assert.match(brief, /确认 Telegram 目标/);

// -- a new item becomes notifiable again --------------------------------------
await addEscalation(paths, { title: '第三个问题', source: 'cli', now: FIXED_NOW });
const third = await notifyPendingEscalations({ paths, now: FIXED_NOW });
assert.equal(third.status, 'ok');
assert.match(JSON.parse(await fs.readFile(recorded, 'utf8')).input, /第三个问题/);

// -- redundant marking is idempotent ------------------------------------------
assert.equal(await markEscalationsNotified(paths, [openAfterNotify[0].id], FIXED_NOW), 0);

// -- a corrupt file degrades without throwing ---------------------------------
await fs.writeFile(paths.escalationsPath, '{not-json\n');
const corrupt = await loadEscalations(paths, { now: FIXED_NOW });
assert.equal(corrupt.valid, false);
assert.equal(openEscalations(corrupt.record).length, 0);
const stillWorks = await addEscalation(paths, { title: '损坏后可恢复', source: 'cli', now: FIXED_NOW });
assert.equal(stillWorks.created, true);
assert.equal((await loadEscalations(paths, { now: FIXED_NOW })).valid, true);

await fs.rm(root, { recursive: true, force: true });
console.log('resident-operator-escalations-selftest: pass');
