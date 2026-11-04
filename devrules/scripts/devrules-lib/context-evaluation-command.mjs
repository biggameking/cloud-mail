import fs from 'node:fs/promises';

import {
  aggregateContextTelemetry,
  createPiContextExperimentCompleter,
  evaluateContextBenchmark,
  evaluateContextEfficiency,
  replayContextSegmentTrace,
  runContextAgentExperiment,
  summarizeContextSegmentTrace,
  validateContextSegmentTrace,
  verifyContextSegmentSources,
  verifyContextHandoffSources,
} from './context-evaluation/index.mjs';
import { assessContextCapacity } from './context-management/capacity.mjs';
import { buildContextHandoffPacket, renderContextHandoff, verifyContextHandoffEntry } from './context-management/handoff.mjs';

const MAX_INPUT_BYTES = 32 * 1024 * 1024;
const TRACE_ACTIONS = new Set(['trace-validate', 'trace-replay', 'trace-summary', 'trace-sources']);
const ACTIONS = new Set(['telemetry', 'benchmark', 'experiment', 'capacity', 'efficiency', 'handoff-build', 'handoff-check', ...TRACE_ACTIONS, 'help']);

function parsePositiveInteger(value, name) {
  if (!/^[1-9]\d*$/.test(String(value || ''))) throw new Error(`${name} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`${name} must be a safe integer`);
  return parsed;
}

function parseArgs(argv) {
  const values = [...argv];
  const action = values[0] && !values[0].startsWith('--') ? values.shift() : 'help';
  const options = { action, input: '', json: false, execute: false, agent: '', model: '', thinking: 'low', atSequence: null };
  while (values.length) {
    const token = values.shift();
    if (token === '--input') options.input = values.shift() || '';
    else if (token === '--repo') options.repo = values.shift() || '';
    else if (token === '--execute') options.execute = true;
    else if (token === '--agent') options.agent = values.shift() || '';
    else if (token === '--model') options.model = values.shift() || '';
    else if (token === '--thinking') options.thinking = values.shift() || '';
    else if (token === '--at-sequence') options.atSequence = parsePositiveInteger(values.shift(), '--at-sequence');
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error('unknown context option');
  }
  if (!ACTIONS.has(options.action)) throw new Error('unknown context action');
  if (options.action !== 'help' && !options.input) throw new Error(`${options.action} requires --input <file>`);
  if (options.action === 'experiment') {
    if (!options.execute) throw new Error('experiment requires --execute because it invokes a configured Agent');
    if (options.agent !== 'pi') throw new Error('experiment currently requires --agent pi');
    if (!options.model) throw new Error('experiment requires --model <provider/model>');
  } else if (options.execute || options.agent || options.model || options.thinking !== 'low') {
    throw new Error('Agent execution options apply only to context experiment');
  }
  if (options.action !== 'trace-replay' && options.atSequence !== null) {
    throw new Error('--at-sequence applies only to context trace-replay');
  }
  if (options.repo !== undefined && (!options.repo || !['trace-sources', 'handoff-check'].includes(options.action))) {
    throw new Error('--repo applies only to context trace-sources or handoff-check and requires a directory');
  }
  return options;
}

function helpText() {
  return `devrules context

Usage:
  devrules context telemetry --input <pi-session.json|jsonl> [--json]
  devrules context benchmark --input <context-memory-benchmark.json> [--json]
  devrules context experiment --input <context-agent-experiment.json> --execute --agent pi --model <provider/model> [--thinking low] [--json]
  devrules context trace-validate --input <context-segment-trace.jsonl> [--json]
  devrules context trace-replay --input <context-segment-trace.jsonl> [--at-sequence <n>] [--json]
  devrules context trace-summary --input <context-segment-trace.jsonl> [--json]
  devrules context trace-sources --input <context-segment-trace.jsonl> [--repo <directory>] [--json]
  devrules context capacity --input <working-set-observation.json> [--json]
  devrules context efficiency --input <matched-efficiency-observations.json> [--json]
  devrules context handoff-build --input <canonical-work-state.json> [--json]
  devrules context handoff-check --input <packet-and-observed-entry.json> [--repo <directory>] [--json]

telemetry, benchmark, and trace actions are read-only. experiment makes bounded, tool-free,
ephemeral Agent calls only after explicit --execute. telemetry emits aggregate compression/cache metrics
without source messages, summaries, model identifiers, paths, or source digests.
benchmark scores content-free, pre-evaluated experiment observations; it does not
execute an Agent or treat a synthetic fixture as product-quality evidence.
trace actions consume metadata-only lifecycle events. Observable use is not model-causality proof;
trace-sources additionally rechecks bounded exact whole-file repo:/file: hashes without printing content.
Lifecycle replay alone never verifies current file bytes.
they never claim model causality
or authorize admission, eviction, deletion, optimization, or runtime mutation.
handoff-build renders a structured document by default; --json returns the full
integrity-bound packet. handoff-check verifies exact source files and entry accounting.
capacity and efficiency remain advisory; unknown usage is null, never zero.
`;
}

async function readBoundedInput(file) {
  const stat = await fs.stat(file);
  if (!stat.isFile()) throw new Error('--input must name a regular file');
  if (stat.size > MAX_INPUT_BYTES) throw new Error(`--input exceeds ${MAX_INPUT_BYTES} bytes`);
  return fs.readFile(file, 'utf8');
}

function render(result) {
  if (result.command === 'context handoff-build') return renderContextHandoff(result.packet);
  if (['context capacity', 'context efficiency', 'context handoff-check'].includes(result.command)) {
    return `${result.command}: ${result.status}${result.recommendation ? ` (${result.recommendation})` : ''}`;
  }
  if (result.command === 'context trace-sources') {
    return `Context source verification: ${result.status} (${result.counts.verified} verified, ${result.counts.changed} changed, ${result.counts.missing} missing).`;
  }
  if (result.command === 'context telemetry') {
    return `Context telemetry: ${result.status} (${result.source.telemetryEventCount} events, ${result.compression.reclaimedCharacters} characters reclaimed)`;
  }
  if (result.command === 'context experiment') {
    return `Context experiment: ${result.status} (${result.benchmarkPacket.cases.length} cases, ${result.receipts.length} Agent calls)`;
  }
  if (result.command === 'context trace-validate') {
    return `Context trace validation: ${result.status} (${result.trace.eventCount} events, ${result.trace.segmentCount} segments)`;
  }
  if (result.command === 'context trace-replay') {
    return `Context trace replay: ${result.status} (${result.state.activeSegments.length} active, ${result.state.evictedSegments.length} evicted)`;
  }
  if (result.command === 'context trace-summary') {
    const coverage = result.lifecycle.useCoverage === null ? 'n/a' : `${Math.round(result.lifecycle.useCoverage * 1000) / 10}%`;
    return `Context trace summary: ${result.status} (${result.lifecycle.admitted} segments, ${coverage} observable-use coverage)`;
  }
  return `Context benchmark: ${result.status} (${result.caseCount} cases, ${result.comparison.baselineArm} -> ${result.comparison.candidateArm})`;
}

async function evaluateReadOnlyAction(options, source) {
  if (options.action === 'capacity') return assessContextCapacity(JSON.parse(source));
  if (options.action === 'efficiency') return evaluateContextEfficiency(JSON.parse(source));
  if (options.action === 'handoff-build') return { schemaVersion: 1, command: 'context handoff-build', status: 'prepared', packet: buildContextHandoffPacket(JSON.parse(source)), sourceFreshnessVerified: false };
  if (options.action === 'handoff-check') {
    const { packet, observed } = JSON.parse(source);
    const entry = verifyContextHandoffEntry(packet, observed);
    const sources = await verifyContextHandoffSources(packet, options);
    return { schemaVersion: 1, command: 'context handoff-check', status: entry.status === 'pass' && sources.status === 'pass' ? 'pass' : 'degraded', entry, sources, nativeGoalTransferred: false };
  }
  if (options.action === 'telemetry') return aggregateContextTelemetry(source);
  if (options.action === 'benchmark') return evaluateContextBenchmark(JSON.parse(source));
  if (options.action === 'trace-validate') return validateContextSegmentTrace(source);
  if (options.action === 'trace-replay') {
    return replayContextSegmentTrace(source, options.atSequence === null ? {} : { atSequence: options.atSequence });
  }
  if (options.action === 'trace-summary') return summarizeContextSegmentTrace(source);
  if (options.action === 'trace-sources') return verifyContextSegmentSources(source, options);
  throw new Error(`unsupported read-only context action: ${options.action}`);
}

export async function runContextEvaluationCli(argv, io = {}) {
  const out = (text) => io.stdout?.(text);
  const err = (text) => io.stderr?.(text);
  try {
    const options = parseArgs(argv);
    if (options.action === 'help') {
      out(helpText());
      return { exitCode: 0, result: null };
    }
    const source = await readBoundedInput(options.input);
    const result = options.action === 'experiment'
      ? await runContextAgentExperiment(JSON.parse(source), {
          complete: createPiContextExperimentCompleter({
            model: options.model,
            thinking: options.thinking,
            cwd: process.cwd(),
          }),
          onProgress: ({ groupId, armId, runnerStatus, parseStatus }) => {
            err(`context experiment progress: ${groupId}/${armId} ${runnerStatus}/${parseStatus}\n`);
          },
      })
      : await evaluateReadOnlyAction(options, source);
    out(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${render(result)}\n`);
    return { exitCode: ['fail', 'degraded', 'empty', 'insufficient-live-evidence', 'incomplete-measurements', 'no-improvement'].includes(result.status) ? 1 : 0, result };
  } catch (error) {
    err(`context error: ${error instanceof Error ? error.message : String(error)}\n`);
    return { exitCode: 1, result: null };
  }
}

export { helpText, parseArgs };
