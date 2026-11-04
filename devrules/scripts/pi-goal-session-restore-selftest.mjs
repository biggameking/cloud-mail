#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { goalExtensionHarness as harness, lastGoalEvent, stageGoalExtension, templateRoot } from './pi-goal-test-harness.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-pi-goal-restore-'));
try {
  await stageGoalExtension(root);
  const extension = await import(`${pathToFileURL(path.join(root, 'goal-extension.ts')).href}?v=${Date.now()}`);
  const base = harness();
  base.git.snapshots = ['', ''];
  extension.default(base.pi);
  await base.emit('session_start', { type: 'session_start', reason: 'new' });
  await base.tools.get('create_goal').execute('restore-create', {
    objective: 'Offline changes invalidate restored evidence', acceptance_criteria: ['It remains current'],
  }, new AbortController().signal, () => {}, base.ctx);
  await base.emit('tool_result', {
    type: 'tool_result', toolCallId: 'restore-proof', toolName: 'read', input: {}, isError: false,
    content: [{ type: 'text', text: 'verification PASS' }], details: undefined,
  });
  const proof = lastGoalEvent(base.entries, 'proof_observed').receipt.id;
  await base.tools.get('record_goal_checkpoint').execute('restore-cp', {
    phase: 'P1', summary: 'verified before shutdown',
    acceptance_evidence: [{ criterion_id: 'criterion-1', receipt_id: proof, summary: 'ok', verifier: 'read' }],
    attempt: { key: 'restore-v1', outcome: 'progress' },
  }, new AbortController().signal, () => {}, base.ctx);

  const observation = base.entries.find((entry) => entry.customType === 'devrules.goal-workspace.v1')?.data;
  assert.match(observation.scopeHash, /^[a-f0-9]{64}$/);
  assert.match(observation.fingerprint, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(observation).includes(templateRoot), 'workspace observations persist no path or file content');

  const unchanged = harness();
  unchanged.entries.push(...structuredClone(base.entries));
  extension.default(unchanged.pi);
  await unchanged.emit('session_start', { type: 'session_start', reason: 'resume' });
  assert.equal(lastGoalEvent(unchanged.entries, 'evidence_stale'), undefined, 'unchanged restore keeps current evidence');

  const changed = harness();
  changed.entries.push(...structuredClone(base.entries));
  changed.git.snapshots = ['1 .M N... 100644 100644 100644 aaaaaaa aaaaaaa src/offline.ts\0'];
  extension.default(changed.pi);
  await changed.emit('session_start', { type: 'session_start', reason: 'resume' });
  assert.match(lastGoalEvent(changed.entries, 'evidence_stale').reason, /while Pi was not observing/);
  await changed.commands.get('goal').handler('', changed.ctx);
  assert.match(changed.notifications.at(-1).message, /Evidence 0\/1/, 'offline content changes stale restored evidence');
  process.stdout.write('Pi Goal session restore selftest: PASS\n');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
