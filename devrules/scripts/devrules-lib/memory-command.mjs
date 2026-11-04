import { commandMemoryCompact } from './memory-evolution.mjs';
import {
  renderProjectMemoryBridgeResult,
  renderProjectMemoryPacketResult,
  runProjectMemoryBridgeCommand,
  runProjectMemoryPacketCommand,
} from './project-memory-command.mjs';

const USAGE = `devrules memory

Usage:
  devrules memory bridge --repo <game-project> --input <project-observation.json> [--check|--dry-run] [--json]
  devrules memory packet --repo <game-project> --task <runtime-task-id> [--lane <lane>] [--subject <id>]... [--max-chars <2000-24000>] [--json]
  devrules memory packet --repo <game-project> --lane <lane> --subject <id> [--subject <id>]... [--max-chars <2000-24000>] [--json]
  devrules memory compact --repo <dir> [--truth-input <reviewed-json>] [--dry-run|--apply] [--json]

The game-production bridge writes candidate-only device-private memory. It
never mutates tracked Project Truth, plan facts, runtime state, or game gates.
The packet command is read-only and assembles only the requested game lane and
focused subjects beneath the current plan authority.`;

function assignOption(options, name, value) {
  if (name !== 'subject') {
    options[name] = value;
    return;
  }
  const current = options[name];
  options[name] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value];
}

function parseArgs(argv) {
  const positionals = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) {
      positionals.push(argument);
      continue;
    }
    const raw = argument.slice(2);
    const separator = raw.indexOf('=');
    if (separator >= 0) {
      assignOption(options, raw.slice(0, separator), raw.slice(separator + 1));
      continue;
    }
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      assignOption(options, raw, next);
      index += 1;
    } else {
      assignOption(options, raw, true);
    }
  }
  return { positionals, options };
}

export async function runMemoryCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const { positionals, options } = parseArgs(Array.isArray(argv) ? argv : []);
  const [subcommand] = positionals;
  if (!subcommand || subcommand === 'help' || options.help === true) {
    stdout(`${USAGE}\n`);
    return { exitCode: 0 };
  }
  if (subcommand === 'compact') {
    await commandMemoryCompact(options);
    return { exitCode: 0 };
  }
  if (subcommand === 'bridge') {
    const result = await runProjectMemoryBridgeCommand(options);
    stdout(options.json === true
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${renderProjectMemoryBridgeResult(result)}\n`);
    return { exitCode: 0, result };
  }
  if (subcommand === 'packet') {
    const result = await runProjectMemoryPacketCommand(options);
    stdout(options.json === true
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${renderProjectMemoryPacketResult(result)}\n`);
    return { exitCode: 0, result };
  }
  throw new Error(`Unknown memory command: ${subcommand}`);
}
