#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import {
  queryWorkReceipts,
  recordWorkReceipt,
  showWorkReceipt,
} from './devrules-lib/work-receipts.mjs';

function parseArgs(argv) {
  const options = { command: argv[0] || 'list', apply: false, json: false };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--file') options.file = path.resolve(argv[++index]);
    else if (token === '--query') options.query = argv[++index];
    else if (token === '--id') options.id = argv[++index];
    else if (token === '--limit') options.limit = Number(argv[++index]);
    else if (token === '--home-dir') options.homeDir = path.resolve(argv[++index]);
    else if (token === '--data-root') options.dataRoot = path.resolve(argv[++index]);
    else if (token === '--apply') options.apply = true;
    else if (token === '--json') options.json = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function render(result) {
  if (result.receipt) {
    return `${result.receipt.receiptId}: ${result.receipt.objective} (${result.status})`;
  }
  return (result.receipts || [])
    .map((receipt) => `${receipt.receiptId} ${receipt.completedAt} ${receipt.objective}`)
    .join('\n') || 'No work receipts found.';
}

const options = parseArgs(process.argv.slice(2));
let result;
if (options.command === 'record') {
  if (!options.file) throw new Error('record requires --file <json>');
  const raw = JSON.parse(await fs.readFile(options.file, 'utf8'));
  result = await recordWorkReceipt(raw, options);
} else if (options.command === 'list') {
  result = await queryWorkReceipts(options);
} else if (options.command === 'search') {
  if (!options.query) throw new Error('search requires --query <text>');
  result = await queryWorkReceipts(options);
} else if (options.command === 'show') {
  result = await showWorkReceipt(options.id, options);
} else {
  throw new Error('Usage: work-receipt.mjs record --repo <repo> --file <json> [--apply] | list [--repo <repo>] | search --query <text> | show --id <receipt-id>');
}

console.log(options.json ? JSON.stringify(result, null, 2) : render(result));
