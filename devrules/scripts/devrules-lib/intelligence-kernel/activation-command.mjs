import fs from 'node:fs/promises';
import path from 'node:path';

import { evaluateFeatureActivation } from './activation.mjs';
import { assertActivationInput } from './activation-input.mjs';
import { inspectDevRulesRepository } from './repository.mjs';

const MAX_INPUT_BYTES = 2_000_000;

async function readJson(inputPath) {
  if (!inputPath) throw new Error('gate requires --input <activation-request.json>');
  const requested = path.resolve(String(inputPath));
  const state = await fs.lstat(requested);
  if (!state?.isFile() || state.isSymbolicLink()) throw new Error('--input must be a regular non-symlink JSON file');
  if (state.size > MAX_INPUT_BYTES) throw new Error(`--input exceeds ${MAX_INPUT_BYTES} bytes`);
  return JSON.parse(await fs.readFile(requested, 'utf8'));
}

function parse(argv) {
  const values = [...argv];
  if (values.shift() !== 'gate') throw new Error('activation command must start with gate');
  const args = { input: '', root: process.cwd(), json: false, userOverride: false, kernelAvailable: true };
  while (values.length) {
    const token = values.shift();
    if (token === '--input') args.input = values.shift() || '';
    else if (token === '--repo') { args.root = values.shift(); if (!args.root || args.root.startsWith('--')) throw new Error('--repo requires a path'); }
    else if (token === '--json') args.json = true;
    else if (token === '--user-override') args.userOverride = true;
    else if (token === '--kernel-unavailable') args.kernelAvailable = false;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown gate argument: ${token}`);
  }
  return args;
}

function usage(command) {
  return `${command} gate --input <activation-request.json> [--repo <path>] [--kernel-unavailable] [--json]`;
}

export async function runIntelligenceActivationCli(argv, options = {}) {
  const args = parse(argv);
  const command = options.command || 'devrules intelligence';
  if (args.help) {
    options.stdout?.(`${usage(command)}\n`);
    return { result: null, exitCode: 0 };
  }
  const input = await readJson(args.input);
  assertActivationInput(input);
  // A flag cannot mint a user decision. Only a task-bound receipt is considered,
  // and the existing authority owner must verify its actual source.
  let currentAuthority = input.currentAuthority;
  if (args.kernelAvailable && input.kernelAvailable !== false && input.decisionPacket) {
    const observed = await inspectDevRulesRepository(args.root);
    currentAuthority = Object.fromEntries(['repository','commitSha','authorityDigest','commitVerified','authorityWorktreeStatus','workingTreeDigest'].filter((key) => observed[key] !== undefined).map((key) => [key, observed[key]]));
  }
  const result = evaluateFeatureActivation({
    ...input,
    userOverride: args.userOverride || input.userOverride === true,
    kernelAvailable: args.kernelAvailable && input.kernelAvailable !== false,
    currentAuthority,
  });
  options.stdout?.(args.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : `ACTIVATION ${result.status}\nallowed=${result.executionAllowed}\nlevel=${result.activationLevel}\ndecision=${result.implementationDecision || 'none'}\nblockers=${result.blockers.join(',') || 'none'}\nreceipt=${result.receiptDigest}\n`);
  return { result, exitCode: result.status === 'blocked' ? 2 : 0 };
}
