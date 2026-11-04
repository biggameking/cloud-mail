#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  auditProjectTruth, initialProjectTruthContent, normalizeProjectTruthEntry,
  parseProjectTruthLedger, renderProjectTruthLedger, runProjectTruthCommand,
  validateProjectTruthEntry,
} from './devrules-lib/project-truth-core.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-boundaries-'));
const target = path.join(root, 'devrules/memory/project-truth.md');
const input = path.join(root, 'input.json');
const now = '2026-08-16T00:30:00.000Z';
const base = normalizeProjectTruthEntry({
  id: 'PT-101', title: 'Fixture observation', kind: 'observed-fact',
  claim: 'Fixture provider is reachable.', authority: 'repository', verification: 'observed',
  scope: 'fixture provider', state: 'active', freshness: 'verify-before-use',
  source: 'synthetic fixture', sourceRef: 'fixture:provider',
  observedAt: '2026-08-16T00:00:00.000Z', freshnessMaxAgeHours: 1,
  lastConfirmed: '2026-08-16', consequence: 'Require current evidence.',
});
const empty = initialProjectTruthContent({ date: '2026-08-16' });
const content = (entries) => empty.replace(renderProjectTruthLedger([]), renderProjectTruthLedger(entries));
const decision = (changes = {}) => ({
  ...base, kind: 'decision', freshness: 'durable',
  lastValidatedAt: base.observedAt, ...changes,
});
const failures = [];
async function check(name, fn) {
  try { await fn(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}
async function reconcile(entries) {
  await fs.writeFile(input, JSON.stringify({ entries }));
  return runProjectTruthCommand('reconcile', { repo: root, input, apply: true });
}
async function rejectedUnchanged(entries, pattern) {
  const before = await fs.readFile(target, 'utf8');
  await assert.rejects(reconcile(entries), pattern);
  assert.equal(await fs.readFile(target, 'utf8'), before, 'rejection must preserve original bytes');
}
try {
  await fs.mkdir(path.dirname(target), { recursive: true });
  for (const [name, changes, options] of [
    ['future observation', { observedAt: '2026-08-17T00:00:00.000Z' }, { now }],
    ['invalid audit clock', {}, { now: 'not-a-date' }],
    ['noncanonical calendar date', { observedAt: '2026-02-30T00:00:00.000Z' }, { now }],
    ...['fail', 'error', 'unknown', 'stale'].map((status) => [
      `resolver ${status}`, { resolver: 'fixture' },
      { now, resolvers: { fixture: async () => ({ ...base, status }) } },
    ]),
    ...[null, {}, { observedAt: base.observedAt }, { ...base, freshnessMaxAgeHours: 0 },
      { ...base, freshnessMaxAgeHours: true }, { ...base, sourceRef: [] }].map((receipt, index) => [
      `incomplete resolver ${index}`, { resolver: 'fixture' },
      { now, resolvers: { fixture: async () => receipt } },
    ]),
    ['resolver exception', { resolver: 'fixture' }, { now, resolvers: { fixture: async () => { throw new Error('fixture failure'); } } }],
  ]) {
    await check(name, async () => {
      await fs.writeFile(target, content([{ ...base, ...changes }]));
      const audited = await auditProjectTruth(root, options);
      assert.equal(audited.freshness[0].state, 'stale');
      assert(audited.issues.some((issue) => issue.includes('stale')));
    });
  }
  await check('fresh numeric string and TTL boundary', async () => {
    await fs.writeFile(target, content([base]));
    for (const at of [now, '2026-08-16T01:00:00.000Z']) {
      const audited = await auditProjectTruth(root, { now: at });
      assert.equal(audited.freshness[0].state, 'current');
      assert.deepEqual(audited.issues, []);
    }
    assert.equal(validateProjectTruthEntry({ ...base, freshnessMaxAgeHours: '1' }).issues.length, 0);
    for (const ttl of [true, [1], 0, -1]) {
      assert(validateProjectTruthEntry({ ...base, freshnessMaxAgeHours: ttl }).issues.length > 0);
    }
  });
  const decisionCases = [
    ['unknown target', [decision({ supersedes: ['PT-999'] })], /unknown superseded/],
    ['self supersedes', [decision({ supersedes: ['PT-101'] })], /itself/],
    ['cycle', [decision({ supersedes: ['PT-102'] }), decision({ id: 'PT-102', claim: 'Other choice.', scope: 'other', supersedes: ['PT-101'] })], /cycle/],
    ['duplicate active scope', [decision(), decision({ id: 'PT-102', claim: 'Other choice.' })], /duplicate active decision scope/],
    ['supersedes non-decision', [base, decision({ id: 'PT-102', claim: 'Other choice.', supersedes: ['PT-101'] })], /non-decision/],
    ['non-decision supersedes', [{ ...base, supersedes: ['PT-102'] }], /only decision/],
    ['unknown relation', [{ ...base, relations: ['PT-999'] }], /unknown relation/],
  ];
  for (const [name, entries, pattern] of decisionCases) {
    await check(name, async () => {
      await fs.writeFile(target, empty);
      await rejectedUnchanged(entries, pattern);
    });
  }
  await check('audit cycle and valid decision succession', async () => {
    const cyclic = decisionCases.find(([name]) => name === 'cycle')[1];
    await fs.writeFile(target, content(cyclic));
    assert((await auditProjectTruth(root)).issues.some((issue) => issue.includes('cycle')));
    await fs.writeFile(target, empty);
    await reconcile([decision(), decision({ id: 'PT-102', claim: 'Other choice.', supersedes: ['PT-101'] })]);
    const audited = await auditProjectTruth(root);
    assert.deepEqual(audited.issues, []);
    assert.deepEqual(audited.activeDecisionIndex.map(({ id }) => id), ['PT-102']);
  });
  const ledger = renderProjectTruthLedger([base]);
  const malformed = [
    renderProjectTruthLedger([]).replace('_No reconciled truth claims yet._', 'Unrecognized owner content'),
    `${ledger}\n${ledger}`,
    ledger.replace('### PT-101', 'Unparsed prefix\n### PT-101'),
    ledger.replace('- Claim:', '- Unknown field: keep me\n- Claim:'),
    ledger.replace('- Claim:', '- Claim: original claim\n- Claim:'),
    ledger.replace('- Claim:', 'Owner content inside entry\n- Claim:'),
    renderProjectTruthLedger([base, { ...base, claim: 'Same ID with distinct owner content.' }]),
  ];
  for (const [index, bad] of malformed.entries()) {
    await check(`lossless parser ${index}`, async () => {
      assert(parseProjectTruthLedger(bad).issues.length > 0);
      await fs.writeFile(target, empty.replace(renderProjectTruthLedger([]), bad));
      await rejectedUnchanged([base], /invalid project truth/);
    });
  }
  await check('stale fact can be explicitly repaired', async () => {
    await fs.writeFile(target, content([base]));
    await reconcile([{ ...base, state: 'stale' }]);
    assert.deepEqual((await auditProjectTruth(root)).issues, []);
  });
  await check('acyclic converging decisions and long history', async () => {
    const entries = Array.from({ length: 1500 }, (_, index) => decision({
      id: `PT-${1000 + index}`, claim: `Fixture decision ${index}.`,
      supersedes: index === 0 ? [] : [`PT-${999 + index}`],
    }));
    entries[1499].supersedes.push('PT-1000');
    await fs.writeFile(target, empty);
    await reconcile(entries);
    const audited = await auditProjectTruth(root);
    assert.deepEqual(audited.issues, []);
    assert.deepEqual(audited.activeDecisionIndex.map(({ id }) => id), ['PT-2499']);
  });
  await check('resolver-only entries remain declarable', async () => {
    await fs.writeFile(target, empty);
    await reconcile([{ ...base, resolver: 'fixture', observedAt: '', sourceRef: '', freshnessMaxAgeHours: null }]);
    const audited = await auditProjectTruth(root, {
      now, resolvers: { fixture: async () => ({ status: 'pass', ...base }) },
    });
    assert.deepEqual(audited.issues, []);
  });
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log('project truth boundary selftest: PASS');
