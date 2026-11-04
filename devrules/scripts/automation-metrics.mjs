#!/usr/bin/env node
// Compute the automation north-star baseline from a devrules runtime root.
// Read-only: never writes to the runtime root.
//
// Usage:
//   node scripts/automation-metrics.mjs [--runtime-root <dir>] [--json]
import path from 'node:path';
import os from 'node:os';
import { computeAutomationMetrics, AUTOMATION_METRICS_CONTRACT_VERSION } from './devrules-lib/automation-metrics.mjs';

function parseArgs(argv) {
  const args = { runtimeRoot: null, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--runtime-root') {
      args.runtimeRoot = argv[index + 1];
      index += 1;
    } else if (arg === '--json') {
      args.json = true;
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    }
  }
  return args;
}

function renderText(result) {
  const lines = [];
  lines.push(`automation metrics baseline (contract v${AUTOMATION_METRICS_CONTRACT_VERSION})`);
  lines.push(`runtime root: ${result.runtimeRoot}`);
  lines.push(`computed at:  ${result.computedAt}`);
  lines.push('');
  for (const metric of result.metrics) {
    if (metric.status === 'measured') {
      const rendered = typeof metric.value === 'object'
        ? JSON.stringify(metric.value)
        : `${metric.value} ${metric.unit || ''}`.trim();
      lines.push(`[measured]   ${metric.id}`);
      lines.push(`             ${rendered}`);
    } else if (metric.status === 'stale') {
      const freshness = metric.inputFreshness || {};
      lines.push(`[stale]      ${metric.id}`);
      lines.push(`             ${metric.value} ${metric.unit || ''} from old work: newest receipt ${freshness.newestCompletedAt || 'none'} (${freshness.ageDays ?? 'n/a'} days; bound ${freshness.boundDays} days)`);
    } else {
      lines.push(`[${metric.status}] ${metric.id}`);
      lines.push(`             ${metric.reason}`);
    }
  }
  lines.push('');
  lines.push('unmeasurable north-stars (contract gaps):');
  for (const gap of result.unmeasurableNorthStars) {
    lines.push(`- ${gap.id}: ${gap.reason}`);
  }
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: node scripts/automation-metrics.mjs [--runtime-root <dir>] [--json]');
    return;
  }
  const runtimeRoot = args.runtimeRoot
    ? path.resolve(args.runtimeRoot)
    : path.join(os.homedir(), '.local', 'share', 'devrules');
  const result = computeAutomationMetrics({ runtimeRoot });
  console.log(args.json ? JSON.stringify(result, null, 2) : renderText(result));
}

main();
