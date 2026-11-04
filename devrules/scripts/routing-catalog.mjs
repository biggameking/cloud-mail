#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditRoutingCatalog,
  compileRoutingCatalog,
  migrateRoutingCatalog,
} from './devrules-lib/routing-catalog.mjs';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const options = { command: '', root: defaultRoot, apply: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--') && !options.command) options.command = arg;
    else if (arg === '--root') options.root = path.resolve(argv[++index]);
    else if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') options.apply = false;
    else if (arg === '--json') options.json = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!['migrate', 'compile', 'audit'].includes(options.command)) {
    throw new Error('Usage: routing-catalog.mjs migrate|compile|audit [--root <devrules>] [--dry-run|--apply] [--json]');
  }
  return options;
}

function print(result, json) {
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  console.log(`Routing catalog: ${result.status || (result.changed ? 'changed' : 'current')}`);
  console.log(`Domains: ${result.domainCount}; nodes: ${result.nodeCount}`);
  for (const issue of result.issues || []) console.log(`- ${issue}`);
  for (const action of result.actions || []) {
    console.log(`- ${action.action}: ${action.path} (${action.mode})`);
  }
}

const options = parseArgs(process.argv.slice(2));
let result;
if (options.command === 'migrate') {
  result = await migrateRoutingCatalog(options.root, { apply: options.apply });
} else if (options.command === 'compile') {
  result = await compileRoutingCatalog(options.root, { apply: options.apply });
} else {
  result = await auditRoutingCatalog(options.root);
  if (result.status !== 'pass') process.exitCode = 1;
}
print(result, options.json);
