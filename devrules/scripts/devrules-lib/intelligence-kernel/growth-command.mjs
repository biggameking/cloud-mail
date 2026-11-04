import fs from 'node:fs/promises';
import path from 'node:path';

import {
  abandonGrowthCycle,
  auditGrowthState,
  growthStatus,
  importLegacyGrowthSignals,
  openGrowthCycle,
  recordGrowthSignal,
} from './growth.mjs';
import { auditSelfGrowthAssetInventory } from './growth-inventory.mjs';
import { recordOutcomeObservation } from './outcome.mjs';
import { createLearningCandidate } from './learning.mjs';
import { loadExperienceFeedback } from './experience-feedback.mjs';

const MAX_INPUT_BYTES = 2_000_000;
const OPERATIONS = new Set([
  'growth-status',
  'growth-audit',
  'growth-inventory',
  'growth-signal',
  'growth-open',
  'growth-abandon',
  'growth-import-evolution',
  'growth-observe',
  'growth-candidate',
  'growth-feedback',
]);

async function readJsonFile(inputPath, label) {
  if (!inputPath) throw new Error(`${label} requires a JSON file path`);
  const requested = path.resolve(String(inputPath));
  const state = await fs.lstat(requested).catch(() => null);
  if (!state?.isFile() || state.isSymbolicLink()) throw new Error(`${label} must be a regular non-symlink file`);
  if (state.size > MAX_INPUT_BYTES) throw new Error(`${label} exceeds ${MAX_INPUT_BYTES} bytes`);
  const bytes = await fs.readFile(requested);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${label} must contain valid UTF-8`);
  }
  return JSON.parse(text);
}

function value(values, token) {
  if (!values.length || values[0].startsWith('--')) throw new Error(`${token} requires a value`);
  return values.shift();
}

export function parseGrowthArgs(argv) {
  const values = [...argv];
  const operation = values.shift();
  if (!OPERATIONS.has(operation)) throw new Error(`Unknown Intelligence Kernel growth operation: ${operation || ''}`);
  const args = { operation, repo: process.cwd(), inputPath: '', inventoryPath: '', at: '', apply: false, json: false, help: false };
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') args.repo = value(values, token);
    else if (token === '--input') args.inputPath = value(values, token);
    else if (token === '--inventory') args.inventoryPath = value(values, token);
    else if (token === '--at') args.at = value(values, token);
    else if (token === '--apply') args.apply = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown growth argument: ${token}`);
  }
  if (args.at && Number.isNaN(Date.parse(args.at))) throw new Error('--at must be an ISO date-time');
  args.repo = path.resolve(String(args.repo));
  return args;
}

export function growthUsage(command = 'devrules intelligence') {
  return `${command} growth-status --repo <dir> [--json]\n${command} growth-audit --repo <dir> [--json]\n${command} growth-inventory --repo <dir> [--inventory <file>] [--json]\n${command} growth-feedback --repo <dir> --input <proposal.json> [--json]\n${command} growth-signal --repo <dir> --input <signal.json> [--apply] [--json]\n${command} growth-open --repo <dir> --input <cycle.json> [--apply] [--json]\n${command} growth-observe --repo <dir> --input <outcome.json> [--apply] [--json]\n${command} growth-candidate --repo <dir> --input <candidate.json> [--apply] [--json]\n${command} growth-abandon --repo <dir> --input <abandon.json> [--apply] [--json]\n${command} growth-import-evolution --repo <dir> [--input <paths.json>] [--apply] [--json]\n\nWrites are dry-run by default and confined to .devrules/intelligence-kernel/growth/. Outcome and learning records remain candidate-only. Canonical Memory, Retrospective, Outcome Evidence, Delivery, rules, workflows, and registries are never written by these commands.`;
}

export async function executeGrowthCommand(args) {
  const options = { apply: args.apply, now: args.at || undefined };
  if (args.operation === 'growth-status') return growthStatus(args.repo, options);
  if (args.operation === 'growth-audit') return auditGrowthState(args.repo, options);
  if (args.operation === 'growth-inventory') return auditSelfGrowthAssetInventory(args.repo, { inventoryPath: args.inventoryPath || undefined });
  const input = args.inputPath ? await readJsonFile(args.inputPath, '--input') : {};
  if (args.operation === 'growth-feedback') return loadExperienceFeedback(args.repo, input, options);
  if (args.operation === 'growth-signal') return recordGrowthSignal(args.repo, input, options);
  if (args.operation === 'growth-open') return openGrowthCycle(args.repo, input, options);
  if (args.operation === 'growth-observe') return recordOutcomeObservation(args.repo, input, options);
  if (args.operation === 'growth-candidate') return createLearningCandidate(args.repo, input, options);
  if (args.operation === 'growth-abandon') return abandonGrowthCycle(args.repo, input, options);
  if (args.operation === 'growth-import-evolution') return importLegacyGrowthSignals(args.repo, input, options);
  throw new Error(`Unsupported growth operation: ${args.operation}`);
}

function render(result) {
  if (result?.counts && result?.stateDigest) return `GROWTH STATUS\nrevision=${result.revision}\nstate=${result.stateDigest}\ncounts=${JSON.stringify(result.counts)}`;
  if (result?.status && result?.issues) return `GROWTH AUDIT ${result.status}\nissues=${result.issues.join('; ') || 'none'}`;
  if (result?.relatedDecisions && result?.validatedExperience) return `GROWTH FEEDBACK\ndecisions=${result.relatedDecisions.length}\nexperience=${result.validatedExperience.length}`;
  const payload = result?.result || result;
  return `GROWTH ${payload?.status || result?.status || 'ok'}\napplied=${result?.applied ?? false}\nstate=${result?.stateDigest || 'unchanged'}`;
}

export async function runIntelligenceGrowthCli(argv, options = {}) {
  const args = parseGrowthArgs(argv);
  const command = options.command || 'devrules intelligence';
  if (args.help) {
    options.stdout?.(`${growthUsage(command)}\n`);
    return { result: null, exitCode: 0 };
  }
  const result = await executeGrowthCommand(args);
  options.stdout?.(args.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
  return { result, exitCode: result?.status === 'error' ? 2 : 0 };
}
