import fs from 'node:fs/promises';
import path from 'node:path';

import {
  assessDevRulesFeature,
  replayDecisionPacket,
  replayDevRulesDecision,
  snapshotDevRulesFeature,
} from './engine.mjs';

const MAX_INPUT_BYTES = 2_000_000;
const OPERATIONS = new Set(['assess', 'snapshot', 'replay']);
const VALUED_OPTIONS = new Set([
  '--repo', '--request', '--proposal', '--snapshot', '--packet', '--commit',
  '--repository', '--activation', '--at',
]);

async function readJsonFile(inputPath, label) {
  const requested = path.resolve(String(inputPath || ''));
  if (!inputPath) throw new Error(`${label} requires a JSON file path`);
  const state = await fs.lstat(requested).catch(() => null);
  if (!state?.isFile() || state.isSymbolicLink()) {
    throw new Error(`${label} must be a regular non-symlink file`);
  }
  if (state.size > MAX_INPUT_BYTES) throw new Error(`${label} exceeds ${MAX_INPUT_BYTES} bytes`);
  const bytes = await fs.readFile(requested);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`${label} must contain valid UTF-8`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON: ${error.message}`);
  }
}

function readOptionValue(values, token) {
  if (!values.length || values[0].startsWith('--')) {
    throw new Error(`${token} requires a value`);
  }
  return values.shift();
}

export function parseIntelligenceKernelArgs(argv) {
  const values = [...argv];
  const first = values[0] && !values[0].startsWith('-') ? values.shift() : 'assess';
  const args = {
    operation: first,
    repo: process.cwd(),
    request: '',
    proposalPath: '',
    snapshotPath: '',
    packetPath: '',
    commitSha: '',
    repository: '',
    activationLevel: '',
    at: '',
    json: false,
    explain: false,
    help: false,
  };
  const seen = new Set();
  while (values.length) {
    const token = values.shift();
    if (VALUED_OPTIONS.has(token)) {
      if (seen.has(token)) throw new Error(`${token} may be provided only once`);
      seen.add(token);
      const value = readOptionValue(values, token);
      if (token === '--repo') args.repo = value;
      else if (token === '--request') args.request = value;
      else if (token === '--proposal') args.proposalPath = value;
      else if (token === '--snapshot') args.snapshotPath = value;
      else if (token === '--packet') args.packetPath = value;
      else if (token === '--commit') args.commitSha = value;
      else if (token === '--repository') args.repository = value;
      else if (token === '--activation') args.activationLevel = value;
      else if (token === '--at') args.at = value;
    } else if (token === '--json') args.json = true;
    else if (token === '--explain') args.explain = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!OPERATIONS.has(args.operation)) {
    throw new Error(`Unknown intelligence operation: ${args.operation}`);
  }
  if (args.activationLevel && !['L0', 'L1', 'L2', 'L3'].includes(args.activationLevel)) {
    throw new Error('--activation must be L0, L1, L2, or L3');
  }
  if (args.at && Number.isNaN(Date.parse(args.at))) throw new Error('--at must be an ISO date-time');
  if (args.commitSha && !/^[a-f0-9]{7,64}$/.test(args.commitSha)) {
    throw new Error('--commit must be a hexadecimal commit identity');
  }
  if (args.request && args.proposalPath) throw new Error('Use either --request or --proposal, not both');
  if (args.packetPath && (args.proposalPath || args.snapshotPath)) {
    throw new Error('Use --packet or --proposal/--snapshot replay inputs, not both');
  }
  args.repo = path.resolve(String(args.repo));
  return args;
}

export function intelligenceKernelUsage(command = 'devrules intelligence') {
  return `${command}

Usage:
  ${command} assess --repo <dir> (--request <text> | --proposal <file>) [--commit <sha>] [--repository <id>] [--activation L0|L1|L2|L3] [--at <iso>] [--json]
  ${command} snapshot --repo <dir> (--request <text> | --proposal <file>) [--commit <sha>] [--activation L0|L1|L2|L3] [--at <iso>] [--json]
  ${command} replay --packet <decision-packet.json> [--json]
  ${command} replay --proposal <file> --snapshot <file> --activation L0|L1|L2|L3 [--at <iso>] [--json]

All operations are read-only. Assess and snapshot inspect canonical DevRules
module manifests plus rule/workflow authority. Replay performs no repository
scan and recomputes a decision from already bound inputs. --commit only checks
the observed Git HEAD; it cannot certify an unversioned or dirty authority tree.`;
}

function renderText(result, { explain = false } = {}) {
  if (result.operation === 'snapshot') {
    return [
      `SNAPSHOT ${result.snapshot.snapshotId}`,
      `activation=${result.activation.level}`,
      `repository=${result.repositorySummary.repository}`,
      `commit=${result.repositorySummary.commitSha}`,
      `relevant=${result.snapshot.relevantCapabilities.map((entry) => `${entry.id}:${entry.match}:${entry.score}`).join(',') || 'none'}`,
      `unknowns=${result.snapshot.unknowns.map((entry) => entry.id).join(',') || 'none'}`,
    ].join('\n');
  }
  const packet = result.decisionPacket;
  const lines = [
    `DECISION ${packet.decision.type}`,
    `id=${packet.decisionId}`,
    `activation=${packet.activationLevel}`,
    `confidence=${packet.decision.confidence}`,
    `owner=${packet.routing.owner || 'none'}`,
    `packet=${packet.packetDigest}`,
    `reason=${packet.decision.rationale}`,
  ];
  if (result.operation === 'replay') lines.push(`identical=${result.identical ?? 'not-compared'}`);
  if (explain) {
    lines.push(`matches=${packet.systemSnapshot.relevantCapabilities.map((entry) => `${entry.id}:${entry.match}:${entry.score}`).join(',') || 'none'}`);
    lines.push(`gates=${packet.hardGates.map((entry) => `${entry.id}:${entry.status}`).join(',')}`);
    lines.push(`unknowns=${packet.unknowns.map((entry) => entry.id).join(',') || 'none'}`);
  }
  return lines.join('\n');
}

export async function executeIntelligenceKernel(args) {
  if (args.operation === 'replay') {
    if (args.packetPath) {
      return replayDecisionPacket(await readJsonFile(args.packetPath, '--packet'));
    }
    if (!args.proposalPath || !args.snapshotPath || !args.activationLevel) {
      throw new Error('replay requires --packet or --proposal, --snapshot, and --activation');
    }
    return replayDevRulesDecision({
      proposal: await readJsonFile(args.proposalPath, '--proposal'),
      snapshot: await readJsonFile(args.snapshotPath, '--snapshot'),
      activationLevel: args.activationLevel,
      now: args.at || undefined,
    });
  }
  let proposal = args.request;
  if (args.proposalPath) proposal = await readJsonFile(args.proposalPath, '--proposal');
  if (!proposal) throw new Error(`${args.operation} requires --request or --proposal`);
  const input = {
    root: args.repo,
    proposal,
    commitSha: args.commitSha || undefined,
    repository: args.repository || undefined,
    activationLevel: args.activationLevel || undefined,
    now: args.at || undefined,
  };
  return args.operation === 'snapshot'
    ? snapshotDevRulesFeature(input)
    : assessDevRulesFeature(input);
}

export async function runIntelligenceKernelCli(argv, options = {}) {
  const args = parseIntelligenceKernelArgs(argv);
  const command = options.command || 'devrules intelligence';
  if (args.help) {
    options.stdout?.(`${intelligenceKernelUsage(command)}\n`);
    return { result: null, exitCode: 0 };
  }
  const result = await executeIntelligenceKernel(args);
  options.stdout?.(args.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : `${renderText(result, args)}\n`);
  return { result, exitCode: 0 };
}
