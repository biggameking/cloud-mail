#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { ensureMemory } from './devrules-lib/instance-bootstrap.mjs';
import { auditProjectTruth, runProjectTruthCommand } from './devrules-lib/project-truth.mjs';

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-truth-freshness-'));
try {
  await ensureMemory(repo, [], [], [], [], true, []);
  const input = path.join(repo, 'truth.json');
  const common = {
    authority: 'repository',
    verification: 'observed',
    state: 'active',
    freshness: 'durable',
    source: 'governed fixture',
    lastConfirmed: '2026-08-16',
    consequence: 'The harness must use the indexed current decision.',
    relations: [],
  };
  await fs.writeFile(input, JSON.stringify({ entries: [
    {
      ...common,
      id: 'PT-301', title: 'Earlier decision', kind: 'decision', claim: 'Use the earlier lane.',
      scope: 'execution lane', state: 'superseded', lastValidatedAt: '2026-08-15T00:00:00.000Z', supersedes: [],
    },
    {
      ...common,
      id: 'PT-302', title: 'Current decision', kind: 'decision', claim: 'Use the current lane.',
      scope: 'execution lane', lastValidatedAt: '2026-08-16T00:00:00.000Z', supersedes: ['PT-301'],
    },
    {
      ...common,
      id: 'PT-303', title: 'Live provider fact', kind: 'observed-fact', claim: 'The provider is reachable.',
      scope: 'provider availability', freshness: 'verify-before-use', resolver: 'provider-health',
    },
  ] }), 'utf8');
  await runProjectTruthCommand('reconcile', { repo, input, apply: true });

  const stale = await auditProjectTruth(repo, {
    now: '2026-08-16T12:00:00.000Z',
    resolvers: { 'provider-health': async () => ({ observedAt: '2026-08-16T00:00:00.000Z', sourceRef: 'health:provider', freshnessMaxAgeHours: 1 }) },
  });
  assert(stale.issues.some((issue) => issue.includes('active volatile fact is stale')));
  assert.deepEqual(stale.activeDecisionIndex.map(({ id }) => id), ['PT-302']);

  const fresh = await auditProjectTruth(repo, {
    now: '2026-08-16T00:30:00.000Z',
    resolvers: { 'provider-health': async () => ({ observedAt: '2026-08-16T00:00:00.000Z', sourceRef: 'health:provider', freshnessMaxAgeHours: 1 }) },
  });
  assert.equal(fresh.issues.length, 0);
  assert.equal(fresh.freshness[0].state, 'current');
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('project truth freshness selftest: PASS');
