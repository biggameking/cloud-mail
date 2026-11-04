#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';

import { runRecorderIntake } from './devrules-lib/repeatable-operation-intake.mjs';

function parseArgs(argv) {
  const options = { apply: false, json: false, includePreview: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--input') options.input = argv[++index];
    else if (token === '--out') options.output = argv[++index];
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--preview') options.includePreview = true;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}
function usage() {
  return `repeatable-operation-intake.mjs

Usage:
  node scripts/repeatable-operation-intake.mjs --repo <repo> --input <relative.json> [--out <relative.md>] [--preview] [--dry-run|--apply] [--json]

The default is a zero-write dry-run. --apply writes one new project-local draft
and refuses to replace different existing content. Raw recordings are never read.`;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(usage());
  process.exit(0);
}
const result = await runRecorderIntake(options);
if (options.json) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`Recorder intake: ${result.status}`);
  console.log(`Input: ${result.input}`);
  console.log(`Output: ${result.output ?? 'not selected'}`);
  console.log(`Unresolved: ${result.compiled.gate.unresolved.length}`);
  if (options.includePreview) console.log(`\n${result.preview}`);
}
