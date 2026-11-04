#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';

import { runAcquisitionReceipt } from './devrules-lib/external-acquisition-receipt.mjs';

function parseArgs(argv) {
  const options = { apply: false, json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--input') options.input = argv[++index];
    else if (token === '--out') options.output = argv[++index];
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}
function usage() {
  return `external-acquisition-receipt.mjs

Usage:
  node scripts/external-acquisition-receipt.mjs --repo <repo> --input <relative.json> [--out <relative.json>] [--dry-run|--apply] [--json]

The default is a zero-write validation dry-run. --apply writes one canonical
project-local receipt and refuses to replace different existing content.`;
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(usage());
  process.exit(0);
}
const result = await runAcquisitionReceipt(options);
if (options.json) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`Acquisition receipt: ${result.status}`);
  console.log(`Receipt: ${result.receipt.receiptId}`);
  console.log(`Channel/backend: ${result.receipt.channel}/${result.receipt.activeBackend ?? 'none'}`);
  console.log(`Output: ${result.output ?? 'not selected'}`);
}
