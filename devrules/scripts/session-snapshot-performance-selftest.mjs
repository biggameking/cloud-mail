#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'devrules.mjs');

function percentile(values, ratio) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * ratio) - 1];
}

const samples = [];
for (let index = 0; index < 10; index += 1) {
  const observedAt = new Date().toISOString();
  const loadAverageBefore = os.loadavg();
  const startedAt = performance.now();
  const child = spawnSync(process.execPath, [cli, 'session', 'snapshot', '--repo', root, '--json'], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  samples.push({
    wallMs: Math.round(performance.now() - startedAt),
    internalMs: result.durationMs,
    observedAt,
    loadAverageBefore,
    loadAverageAfter: os.loadavg(),
    checkDurationsMs: Object.fromEntries(result.checks.map(check => [check.id, check.durationMs])),
  });
}

const metrics = {
  sampleCount: samples.length,
  wallP95Ms: percentile(samples.map(({ wallMs }) => wallMs), 0.95),
  warmWallP95Ms: percentile(samples.slice(5).map(({ wallMs }) => wallMs), 0.95),
  internalP95Ms: percentile(samples.map(({ internalMs }) => internalMs), 0.95),
};
try {
  assert(metrics.wallP95Ms <= 1000, `session snapshot cold wall P95 exceeded 1000ms: ${JSON.stringify(metrics)}`);
  assert(metrics.warmWallP95Ms <= 300, `session snapshot warm wall P95 exceeded 300ms: ${JSON.stringify(metrics)}`);
  assert(metrics.internalP95Ms <= 500, `session snapshot internal P95 exceeded 500ms: ${JSON.stringify(metrics)}`);
} catch (error) {
  console.log(JSON.stringify({ status: 'fail', metrics, samples }, null, 2));
  throw error;
}

console.log(JSON.stringify({ status: 'pass', metrics, samples }, null, 2));
