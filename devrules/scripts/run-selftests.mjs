#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runSelftests } from './devrules-lib/selftest-runner.mjs';

const DEVRULES_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const options = {
    root: DEVRULES_ROOT,
    json: false,
    list: false,
    failFast: false,
    checkProcessCapacity: false,
    scope: 'auto',
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--root') options.root = path.resolve(argv[++index]);
    else if (token === '--match') options.match = argv[++index];
    else if (token === '--timeout-ms') options.timeoutMs = Number(argv[++index]);
    else if (token === '--concurrency') options.concurrency = Number(argv[++index]);
    else if (token === '--suite') options.suite = argv[++index];
    else if (token === '--changed') options.changedFiles = argv[++index].split(',').map((item) => item.trim()).filter(Boolean);
    else if (token === '--seed') options.seed = argv[++index];
    else if (token === '--list') options.list = true;
    else if (token === '--fail-fast') options.failFast = true;
    else if (token === '--check-process-capacity') options.checkProcessCapacity = true;
    else if (token === '--scope') options.scope = argv[++index];
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function usage() {
  return `run-selftests.mjs

Usage:
  node scripts/run-selftests.mjs [--root <devrules-source>] [--match <substring>] [--suite fast|full] [--scope auto|source|project] [--changed <path,...>] [--concurrency <n>] [--seed <replay-seed>] [--timeout-ms <ms>] [--fail-fast] [--check-process-capacity] [--json]
  node scripts/run-selftests.mjs --list [--match <substring>] [--json]

Discovers scripts/**/*-selftest.mjs, scripts/**/selftest.mjs and additional
integration entries declared in selftest-catalog.mjs, then runs selected tests
with resource-aware bounded parallelism in a fresh seeded order. In auto mode,
an installed project manifest selects the project scope: source-only tests and
tests whose source-only fixtures are absent are reported as skipped before any
child process starts. Use --scope source for the authoritative template suite.
Exclusive
resource keys remain serialized. Every child receives DEVRULES_TEST_SEED; use
--seed to replay the exact order and per-test seed. A selection containing a
lane that reserves more than one slot measures process capacity by itself and
announces the decision on stderr; an ordinary hermetic run starts no
capacity-diagnostic subprocess. Either way one observation covers the batch.
The implicit admission blocks on measured pressure and inspection failures.
Only a host permission denial of process inventory (EPERM/EACCES) degrades
loudly and runs without a reservation. Use
--check-process-capacity to keep the fail-closed reading, after pressure or
EAGAIN evidence. Each POSIX
child has an independently owned process group that is finalized after every
exit path. Empty filters or suites fail with selection.status=not-verified;
unchanged or unrelated documentation inputs report not-required. Unresolved
executable changes use all discovered tests (subject to --match/--suite).
The command is read-only except for temporary artifacts owned by
individual selftests.`;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(usage());
  process.exit(0);
}
const result = await runSelftests({
  ...options,
  // Announce the decision before anything executes, on stderr so it survives
  // --json (which necessarily suppresses the per-test progress stream, and was
  // why a long fallback run previously looked like a hang). A gate that is armed
  // by default is only acceptable if it says so.
  onDecision: options.list
    ? undefined
    : ({ selection, admission, blocked }) => {
      process.stderr.write(`Selection: ${selection.reason} (${selection.selected} test(s), status=${selection.status})\n`);
      if (admission.mode === 'not-requested') return;
      const label = admission.mode === 'explicit' ? 'explicit' : 'heavy-lane default';
      process.stderr.write(`Admission (${label}, ${admission.policy}): heavy-lanes=${admission.heavyLaneCount}, checked=${admission.checked}, startAllowed=${admission.startAllowed}${blocked ? ' -> BLOCKED' : ''}\n`);
      if (admission.degraded) process.stderr.write(`Admission degraded: ${admission.reason}\n`);
    },
  onResult: options.json || options.list
    ? undefined
    : (test, index, total) => console.log(`[${index}/${total}] ${test.status.toUpperCase()} ${test.file} (${test.durationMs}ms)`),
});
if (options.json) {
  console.log(JSON.stringify(result, null, 2));
} else if (options.list) {
  for (const test of result.tests) console.log(test.file);
  console.log(`Selected: ${result.summary.selected}`);
} else {
  console.log(`Selftests: ${result.status.toUpperCase()} (${result.summary.passed}/${result.summary.executed} passed, ${result.summary.durationMs}ms)`);
  if (result.status === 'blocked') {
    console.error(`Process-slot admission blocked: ${result.processCapacity?.reason || 'capacity unavailable'}`);
  }
  for (const test of result.tests.filter((item) => item.status === 'fail')) {
    console.error(`\n--- ${test.file} ---\n${test.output}`);
  }
}
if (result.selection?.status === 'not-verified' && !options.json) {
  console.error('No tests selected: check --match/--suite and the test inventory; verification did not run.');
}
if (result.status === 'blocked') process.exitCode = 75;
else if (result.status !== 'pass') process.exitCode = 1;
