#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { auditRepositorySelfModel, readGitChangedEntries } from './model.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

function usage() {
  return `Usage:
  node scripts/repository-self-model/audit.mjs [audit] [--root <path>] [--base <git-ref>] [--json]

The command is read-only. Without --base it checks static repository coverage.
With --base it also audits changed paths against <git-ref>...HEAD.`;
}

function parseArgs(argv) {
  const result = { root: DEFAULT_ROOT, baseRef: null, json: false };
  const args = [...argv];
  if (args[0] === 'audit') args.shift();
  while (args.length > 0) {
    const token = args.shift();
    if (token === '--root') {
      const value = args.shift();
      if (!value) throw new Error('--root requires a path');
      result.root = path.resolve(value);
    } else if (token === '--base') {
      const value = args.shift();
      if (!value) throw new Error('--base requires a git ref');
      result.baseRef = value;
    } else if (token === '--json') {
      result.json = true;
    } else if (token === '--help' || token === '-h') {
      result.help = true;
    } else {
      throw new Error(`unknown argument: ${token}`);
    }
  }
  return result;
}

function printHuman(result, baseRef) {
  const mode = baseRef ? `static + diff (${baseRef}...HEAD)` : 'static';
  console.log(`repository self-model audit: ${result.status} [${mode}]`);
  console.log(`root: ${result.root}`);
  if (result.issues.length === 0) {
    console.log('issues: 0');
    return;
  }
  for (const item of result.issues) {
    console.error(`- ${item.code}${item.path ? ` [${item.path}]` : ''}: ${item.message}`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  const changedEntries = options.baseRef
    ? await readGitChangedEntries({ root: options.root, baseRef: options.baseRef })
    : null;
  const result = await auditRepositorySelfModel({ root: options.root, changedEntries });
  if (options.json) {
    console.log(JSON.stringify({ ...result, baseRef: options.baseRef }, null, 2));
  } else {
    printHuman(result, options.baseRef);
  }
  if (result.status !== 'pass') process.exitCode = 1;
}

main().catch((error) => {
  console.error(`repository self-model audit failed: ${error.message}`);
  process.exitCode = 1;
});
