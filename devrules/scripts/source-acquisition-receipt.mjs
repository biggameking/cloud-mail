#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import {
  assertSourceInterpretationAllowed,
  buildVerifiedSourceAcquisitionReceipt,
  validateVerifiedSourceAcquisitionReceipt,
} from './devrules-lib/source-acquisition-receipt.mjs';

function usage() {
  return `source-acquisition-receipt.mjs

Usage:
  node scripts/source-acquisition-receipt.mjs build --input <source.json> [--output <receipt.json>] [--json]
  node scripts/source-acquisition-receipt.mjs validate --input <receipt.json> [--require-interpretation] [--json]
`;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { command, json: false, requireInterpretation: false };
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === '--input') options.input = rest[++index];
    else if (token === '--output') options.output = rest[++index];
    else if (token === '--json') options.json = true;
    else if (token === '--require-interpretation') options.requireInterpretation = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function readJson(filePath) {
  const resolved = path.resolve(filePath);
  const stat = fs.lstatSync(resolved);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > 4 * 1024 * 1024) {
    throw new Error('Input must be a bounded regular non-symlink JSON file');
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

const options = parseArgs(process.argv.slice(2));
if (options.help || !['build', 'validate'].includes(options.command) || !options.input) {
  process.stdout.write(usage());
  process.exitCode = options.help ? 0 : 2;
} else {
  const input = readJson(options.input);
  const receipt = options.command === 'build'
    ? buildVerifiedSourceAcquisitionReceipt(input)
    : validateVerifiedSourceAcquisitionReceipt(input);
  if (options.requireInterpretation) assertSourceInterpretationAllowed(receipt);
  if (options.output) {
    const output = path.resolve(options.output);
    fs.writeFileSync(output, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  }
  const result = {
    status: 'pass',
    receiptId: receipt.receiptId,
    disposition: receipt.disposition,
    platform: receipt.identity.platform,
    objectType: receipt.identity.objectType,
    objectId: receipt.identity.objectId,
  };
  process.stdout.write(`${JSON.stringify(options.json ? result : receipt, null, 2)}\n`);
}
