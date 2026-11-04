#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import { validateBehaviorEvalSuite } from './devrules-lib/context-evaluation/behavior-contract.mjs';

function parseArgs(argv) {
  const options = { suite: '', runRoot: '', json: false };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--suite') options.suite = values.shift() || '';
    else if (token === '--run-root') options.runRoot = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`unknown option: ${token}`);
  }
  return options;
}

function usage() {
  return `behavior-eval-doctor.mjs\n\nUsage:\n  node scripts/behavior-eval-doctor.mjs --suite <suite.json> --run-root <disposable-dir> [--json]\n\nRead-only preflight. It validates the suite and reports whether the proposed\nrun root and environment are suitable for a trusted manual live evaluation.\nIt creates, edits, deletes, launches, authenticates, or publishes nothing.`;
}

function environmentFlagEnabled(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return Boolean(normalized) && !['0', 'false', 'no', 'off'].includes(normalized);
}

function inside(root, candidate) {
  return candidate === root || candidate.startsWith(`${root}${path.sep}`);
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(usage());
  process.exit(0);
}
if (!options.suite || !options.runRoot) throw new Error('--suite and --run-root are required');
const suitePath = path.resolve(options.suite);
const runRoot = path.resolve(options.runRoot);
const suite = JSON.parse(await fs.readFile(suitePath, 'utf8'));
const suiteIssues = validateBehaviorEvalSuite(suite);
const homeRoot = process.env.HOME ? path.resolve(process.env.HOME) : null;
const workingRoot = path.resolve(process.cwd());
const runRootInsideHome = homeRoot ? inside(homeRoot, runRoot) : false;
const runRootInsideWorkingTree = inside(workingRoot, runRoot);
const ci = environmentFlagEnabled(process.env.CI);
const existing = await fs.stat(runRoot).then(() => true).catch(() => false);
const issues = [...suiteIssues];
if (ci) issues.push('live evaluation is disabled in CI');
if (runRootInsideHome) issues.push('run root must not be the operator home or a child of it');
if (runRootInsideWorkingTree) issues.push('run root must not be the current working tree or a child of it');
if (existing) issues.push('run root already exists; use a fresh disposable path');
const result = {
  schemaVersion: 1,
  command: 'behavior-eval-doctor',
  status: issues.length ? 'blocked' : 'pass',
  readOnly: true,
  suite: { path: suitePath, suiteId: suite.suiteId || null, sourceRevision: suite.sourceRevision || null },
  runRoot,
  checks: {
    suiteValid: suiteIssues.length === 0,
    ciDisabled: ci,
    outsideOperatorHome: !runRootInsideHome,
    outsideWorkingTree: !runRootInsideWorkingTree,
    freshRunRoot: !existing,
  },
  requiredIsolation: {
    disposableHome: true,
    disposableXdg: true,
    disposableTmp: true,
    environmentAllowlist: true,
    oneCredentialOnly: true,
    rawArtifactsSensitive: true,
    externalWritesDisabled: true,
  },
  issues,
};
if (options.json) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`Behavior eval doctor: ${result.status.toUpperCase()}`);
  for (const entry of issues) console.log(`- ${entry}`);
}
if (result.status !== 'pass') process.exitCode = 1;
