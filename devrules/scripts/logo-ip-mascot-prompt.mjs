#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { compileLogoIpMascotPlan } from './devrules-lib/logo-ip-mascot-prompt.mjs';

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
  if (options.help) {
    console.log('Usage: node logo-ip-mascot-prompt.mjs --file <plan.json> [--json]');
    return;
  }
  if (!options.file) throw new Error('--file is required');
  const plan = JSON.parse(await fs.readFile(options.file, 'utf8'));
  const result = compileLogoIpMascotPlan(plan);
  if (options.json) console.log(JSON.stringify({ file: options.file, ...result }, null, 2));
  else if (result.status === 'pass') {
    for (const candidate of result.candidates) {
      console.log(`${candidate.label} (${candidate.corner})\n${candidate.prompt}\n`);
    }
  } else {
    console.error('IP mascot prompt plan: BLOCKED');
    for (const issue of result.issues) console.error(`Issue: ${issue.path}: ${issue.message}`);
  }
  if (result.status !== 'pass') process.exitCode = 1;
}

main().catch((error) => {
  console.error(`IP mascot prompt compilation failed: ${error.message}`);
  process.exitCode = 1;
});
