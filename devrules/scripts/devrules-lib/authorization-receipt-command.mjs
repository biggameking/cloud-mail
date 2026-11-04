import fs from 'node:fs/promises';
import path from 'node:path';

import {
  authorizationReceiptStatus,
  checkAuthorizationReceipts,
  grantAuthorizationReceipt,
  revokeAuthorizationReceipt,
} from '../../hooks/authorization-receipt-core.mjs';

function parse(argv) {
  const [action, ...tokens] = argv;
  const options = { action, repo: '', input: '', receipt: '', dataRoot: '', apply: false, json: false };
  while (tokens.length) {
    const token = tokens.shift();
    if (token === '--repo') options.repo = path.resolve(String(tokens.shift() || ''));
    else if (token === '--input') options.input = path.resolve(String(tokens.shift() || ''));
    else if (token === '--receipt') options.receipt = String(tokens.shift() || '');
    else if (token === '--data-root') options.dataRoot = path.resolve(String(tokens.shift() || ''));
    else if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options.apply = false;
    else if (token === '--json') options.json = true;
    else throw new Error(`Unknown authority option: ${token}`);
  }
  if (!['grant', 'check', 'status', 'revoke'].includes(action)) throw new Error(`Unknown authority action: ${action || ''}`);
  if (!options.repo) throw new Error('authority command requires --repo <dir>');
  return options;
}

async function input(file, label) {
  if (!file) throw new Error(`${label} requires --input <json>`);
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

function render(result) {
  if (result.command === 'authority status') {
    return `Authorization receipts: ${result.counts.active} active, ${result.counts.expired} expired, ${result.counts.revoked} revoked`;
  }
  if (result.command === 'authority check') {
    return `Authorization: ${result.status} (${result.reason})${result.receiptId ? ` via ${result.receiptId}` : ''}`;
  }
  return `${result.command}: ${result.status} (${result.receipt.receiptId})`;
}

export async function runAuthorizationReceiptCli(argv, io = {}) {
  const options = parse(argv);
  const shared = { repo: options.repo, dataRoot: options.dataRoot || undefined, apply: options.apply };
  let result;
  if (options.action === 'grant') result = await grantAuthorizationReceipt(await input(options.input, 'authority grant'), shared);
  else if (options.action === 'check') result = await checkAuthorizationReceipts(await input(options.input, 'authority check'), shared);
  else if (options.action === 'status') result = await authorizationReceiptStatus(shared);
  else result = await revokeAuthorizationReceipt(options.receipt, shared);
  io.stdout?.(`${options.json ? JSON.stringify(result, null, 2) : render(result)}\n`);
  return { exitCode: options.action === 'check' && !result.authorized ? 2 : 0, result };
}
