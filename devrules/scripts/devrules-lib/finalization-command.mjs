import fs from 'node:fs/promises';
import path from 'node:path';

import {
  executeFinalization,
  publicFinalizationRecord,
  resumeFinalization,
} from './finalization/executor.mjs';
import {
  inspectFinalizationGitState,
  publicFinalizationGitState,
} from './finalization/git-state.mjs';
import { planFinalization } from './finalization/planner.mjs';
import { readFinalizationRecord } from './finalization/store.mjs';

const ACTIONS = new Set(['inspect', 'plan', 'audit', 'apply', 'resume', 'status', 'help']);

export function parseFinalizationArgs(argv) {
  const values = [...argv];
  const action = values[0] && !values[0].startsWith('--') ? values.shift() : 'help';
  const options = {
    action,
    repo: process.cwd(),
    input: '',
    transaction: '',
    expectedPlanDigest: '',
    apply: false,
    push: false,
    converge: false,
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') options.repo = values.shift() || '';
    else if (token === '--input') options.input = values.shift() || '';
    else if (token === '--transaction') options.transaction = values.shift() || '';
    else if (token === '--expected-plan-digest') options.expectedPlanDigest = values.shift() || '';
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--push') options.push = true;
    else if (token === '--converge') options.converge = true;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error(`unknown finalize option: ${token}`);
  }
  if (!ACTIONS.has(options.action)) throw new Error(`unknown finalize action: ${options.action}`);
  if (!options.repo) throw new Error('--repo requires a value');
  options.repo = path.resolve(options.repo);
  if (['plan', 'audit', 'apply'].includes(options.action) && !options.input) {
    throw new Error(`${options.action} requires --input <manifest.json>`);
  }
  if (['resume', 'status'].includes(options.action) && !options.transaction) {
    throw new Error(`${options.action} requires --transaction <id>`);
  }
  if (options.converge && !options.push) throw new Error('--converge requires --push');
  if (options.push && !['apply', 'resume'].includes(options.action)) throw new Error('--push is supported only by apply or resume');
  if (options.apply && !['apply', 'resume'].includes(options.action)) throw new Error('--apply is supported only by apply or resume');
  return options;
}
export function finalizationHelpText() {
  return `devrules finalize

Usage:
  devrules finalize inspect --repo <dir> [--json]
  devrules finalize plan|audit --repo <dir> --input <manifest.json> [--json]
  devrules finalize apply --repo <dir> --input <manifest.json> --expected-plan-digest <digest> [--push] [--converge] [--dry-run|--apply] [--json]
  devrules finalize status --repo <dir> --transaction <id> [--json]
  devrules finalize resume --repo <dir> --transaction <id> [--push] [--converge] [--dry-run|--apply] [--json]

inspect, plan, audit, status, and dry-run execution are read-only. Mutation
requires --apply; remote publication additionally requires --push. A devrules
release uses --converge only after verified branch and annotated-tag readback.
The manifest is Agent-produced structured scope, never executable transcript text.
`;
}

async function readManifest(options) {
  const target = path.resolve(options.repo, options.input);
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('--input must be a regular JSON file');
  return JSON.parse(await fs.readFile(target, 'utf8'));
}

function render(result) {
  if (result.kind === 'devrules-finalization-git-state') {
    return `Finalization inspect: ${result.changedPaths.length} changed path(s); ${result.fingerprint}`;
  }
  if (result.recordType === 'devrules-finalization-plan') {
    return `Finalization plan: ${result.status}; ${result.features.length} feature(s); ${result.transactionId}`;
  }
  return `Finalization transaction: ${result.status}; ${result.transactionId}`;
}

export async function runFinalizationCli(argv, io = {}, dependencies = {}) {
  const out = (value) => io.stdout?.(value);
  const err = (value) => io.stderr?.(value);
  try {
    const options = parseFinalizationArgs(argv);
    if (options.action === 'help') {
      out(finalizationHelpText());
      return { exitCode: 0 };
    }
    let result;
    if (options.action === 'inspect') {
      result = publicFinalizationGitState(await inspectFinalizationGitState(options.repo));
    } else if (options.action === 'status') {
      const record = await readFinalizationRecord(options.repo, options.transaction);
      if (!record) throw new Error(`finalization transaction not found: ${options.transaction}`);
      result = publicFinalizationRecord(record);
    } else if (options.action === 'resume') {
      result = publicFinalizationRecord(await resumeFinalization(options.repo, options.transaction, options, dependencies));
    } else {
      const manifest = await readManifest(options);
      if (options.action === 'apply') {
        result = await executeFinalization(options.repo, manifest, options, dependencies);
        if (result.recordType === 'devrules-finalization-transaction') result = publicFinalizationRecord(result);
      } else {
        result = (await planFinalization(options.repo, manifest, dependencies)).plan;
        result.command = `finalize ${options.action}`;
      }
    }
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    const blocked = result.status === 'blocked' || result.status === 'interrupted';
    return { exitCode: blocked ? 1 : 0, result };
  } catch (error) {
    err(`finalize error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1 };
  }
}
