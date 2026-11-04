#!/usr/bin/env node
// routing-generative-probe-selftest.mjs
//
// Regression gate for the combinatorial generative probe.
// Asserts both eligible-prompt recall and nearby-negative specificity so a
// route cannot improve its score by widening until it fires everywhere.

import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runProbe } from './routing-generative-probe.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const results = runProbe(root);

// Per-node floors remain explicit because the matrices have different lexical
// breadth. Generated positives are all inside the route's declared boundary.
const NODE_FLOORS = {
  'ui-design-standards': 0.90,
  'macos-credential-prompts': 0.90,
  'git-multi-device-sync': 0.80,
  'ios-live-preview-ui-iteration': 0.90,
  'idle-resource-maintenance': 0.70,
  'web-payment-integration': 0.90,
  'short-story-docx-output': 0.90,
};

let totalMatched = 0;
let totalPrompts = 0;

for (const r of results) {
  assert.ok(!r.error, `probe error for ${r.nodeId}: ${r.error}`);
  totalMatched += r.matched;
  totalPrompts += r.totalPrompts;

  const floor = NODE_FLOORS[r.nodeId] ?? 0.10;
  const rate = r.eligibleRecall;
  assert.ok(
    rate >= floor,
    `${r.nodeId} match rate ${(rate * 100).toFixed(0)}% fell below floor ${(floor * 100).toFixed(0)}% (${r.matched}/${r.totalPrompts}); ` +
      `this means a signal edit narrowed the pattern vocabulary. ` +
      `Sample misses: ${r.missed.slice(0, 3).map((m) => `"${m.prompt}"`).join(', ')}`,
  );
  assert.equal(
    r.negativeSpecificity,
    1,
    `${r.nodeId} falsely activated for nearby out-of-scope prompts: ` +
      r.negativeFailures.map((item) => `"${item.prompt}"`).join(', '),
  );
}

const totalRate = totalMatched / totalPrompts;
assert.ok(totalRate >= 0.90, `eligible recall ${(totalRate * 100).toFixed(0)}% fell below 90% floor`);

console.log(
  `routing generative probe selftest: PASS (${totalMatched}/${totalPrompts} = ${(totalRate * 100).toFixed(1)}% eligible recall; all nearby negatives rejected across ${results.length} nodes)`,
);
