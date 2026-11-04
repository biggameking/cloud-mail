#!/usr/bin/env node
import { piGoalRunnerStatus, runPiGoalRunner } from './devrules-lib/pi-goal-runner.mjs';

function parseArgs(argv) {
  const args = { command: 'run', json: false };
  const values = [...argv];
  if (values[0] && !values[0].startsWith('-')) args.command = values.shift();
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--session') args.sessionFile = values.shift();
    else if (token === '--cwd') args.cwd = values.shift();
    else if (token === '--pi') args.piCommand = values.shift();
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function usage() {
  return `pi-goal-runner.mjs\n\nUsage:\n  node scripts/pi-goal-runner.mjs status --session <session.jsonl> [--json]\n  node scripts/pi-goal-runner.mjs run --session <session.jsonl> [--cwd <dir>] [--pi <command>] [--json]\n\nThe runner resumes one active Pi Goal through RPC. A device-local lease prevents two runner processes from owning the same session. It never adds --approve or broadens Pi project trust.`;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write(`${usage()}\n`);
} else if (!args.sessionFile) {
  throw new Error('--session is required');
} else {
  const result = args.command === 'status'
    ? await piGoalRunnerStatus(args.sessionFile)
    : args.command === 'run'
      ? await runPiGoalRunner(args)
      : (() => { throw new Error(`Unknown command: ${args.command}`); })();
  process.stdout.write(args.json ? `${JSON.stringify(result, null, 2)}\n` : `${result.status}: ${result.sessionFile}\n`);
}
