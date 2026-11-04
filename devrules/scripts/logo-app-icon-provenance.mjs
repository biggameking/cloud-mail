#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { validateLogoAppIconProvenance } from './devrules-lib/logo-app-icon-provenance.mjs';

function parseArgs(argv) {
  const options = { json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--file') options.file = path.resolve(argv[++index]);
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return console.log('Usage: node logo-app-icon-provenance.mjs --file <provenance.json> [--json]');
  if (!options.file) throw new Error('--file is required');
  const record = JSON.parse(await fs.readFile(options.file, 'utf8'));
  const validation = validateLogoAppIconProvenance(record);
  const result = { status: validation.valid ? 'pass' : 'blocked', file: options.file, ...validation };
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`Logo/App Icon provenance: ${result.status.toUpperCase()}`);
    for (const issue of validation.issues) console.log(`Issue: ${issue.path}: ${issue.message}`);
  }
  if (!validation.valid) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`Logo/App Icon provenance check failed: ${error.message}`);
  process.exitCode = 1;
});
