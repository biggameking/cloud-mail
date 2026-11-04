#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { test } from 'node:test';
import { fixture, legacyFixture } from './watcher-test-support.mjs';
async function scenario(t) { const f = await fixture(); t.after(f.dispose); return f; }


test('criteria-free legacy interrupted work can reconcile while paused before contract binding', async (t) => {
  for (const oldState of ['claimed', 'waiting']) {
    const f = await scenario(t); const legacy = legacyFixture(); const old = legacy.missions[0];
    old.status = 'active'; old.criteria = []; old.workItems[0].status = oldState;
    old.workItems[0].waitUntil = oldState === 'waiting' ? '2026-09-23T00:00:00Z' : '';
    await fs.writeFile(f.stateFile, JSON.stringify(legacy));
    await f.call('migrate');
    await assert.rejects(f.call('resume', { mission: 'legacy' }), /criteria/);
    await f.call('reconcile', { mission: 'legacy', item: 'work' }, f.services);
    assert.equal((await f.call('status', { mission: 'legacy' })).mission.status, 'paused');
    await f.call('configure', { mission: 'legacy', criteria: ['New verified contract'] });
    await f.call('bind', { mission: 'legacy', item: 'work', criterionIds: ['c1'] });
    await f.call('resume', { mission: 'legacy' });
    const next = await f.call('tick', { mission: 'legacy' });
    if (oldState === 'waiting') assert.equal(next.dispatch, undefined, 'migration may not erase the prior wait deadline');
    else assert.equal(next.dispatch.item.id, 'work');
  }
});
