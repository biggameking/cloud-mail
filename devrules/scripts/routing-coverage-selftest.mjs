#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildRoutingCoverage } from './routing-coverage.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const coverage = buildRoutingCoverage(root);
assert.equal(coverage.schemaVersion, 1);
assert.equal(coverage.advisory, true, 'coverage output must stay an advisory review signal');

const registry = JSON.parse(await fs.readFile(path.join(root, 'hooks', 'hooks.json'), 'utf8'));
assert.equal(
  coverage.totalNodes,
  registry.hooks.length,
  'coverage must enumerate exactly the compiled catalog nodes',
);
assert.deepEqual(
  coverage.unknownExpectations,
  [],
  'every corpus expectation must reference a known catalog node',
);
assert.equal(
  coverage.coveredNodes + coverage.uncoveredNodes.length,
  coverage.totalNodes,
  'covered and uncovered partitions must reconcile',
);

const byId = new Map(coverage.nodes.map((entry) => [entry.id, entry]));
const paymentEntry = byId.get('web-payment-integration');
assert(paymentEntry && paymentEntry.selected >= 1, 'benchmark corpus must keep positive payment coverage');
const governanceEntry = byId.get('developer-service-configuration-governance');
assert(
  governanceEntry && (governanceEntry.selected >= 1 || governanceEntry.dependency >= 1),
  'shared prerequisites must surface through dependency coverage',
);
for (const entry of coverage.uncoveredNodes) {
  assert(byId.has(entry.id), `uncovered node ${entry.id} must exist in the catalog`);
}
assert.deepEqual(coverage.promptCoverageGaps, [], 'every prompt-driven route must have corpus evidence');
assert.deepEqual(
  coverage.nonPromptDrivenNodes.map(({ id }) => id).sort(),
  ['code-health-change', 'post-task-feedback', 'session-start'],
  'event/path-driven routes must be classified separately from prompt coverage gaps',
);

const cli = spawnSync(process.execPath, [
  path.join(root, 'scripts', 'routing-coverage.mjs'),
  '--root', root,
  '--json',
], { encoding: 'utf8' });
assert.equal(cli.status, 0, cli.stderr);
const cliCoverage = JSON.parse(cli.stdout);
assert.equal(cliCoverage.totalNodes, coverage.totalNodes);
assert.equal(cliCoverage.coveredNodes, coverage.coveredNodes);

console.log(`routing coverage selftest: PASS (${coverage.coveredNodes}/${coverage.totalNodes} covered; ${coverage.uncoveredNodes.length} advisory review candidates)`);
