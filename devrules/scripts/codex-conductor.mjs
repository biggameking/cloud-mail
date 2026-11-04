#!/usr/bin/env node
import fs from 'node:fs/promises';

import {
  dispatchPackage,
  followUpRun,
  listRuns,
  loadRun,
  markAccepted,
  runProgress,
  sendToThread,
  threadStatus,
} from './devrules-lib/codex-conductor.mjs';

const USAGE = `codex-conductor.mjs — a planner dispatches bounded packages to Codex executors

  dispatch --repo <dir> --package <file.md> [--label <name>] [--tier routine|hard]
           [--model <id>] [--effort <level>] [--isolate] [--timeout-min <n>]
      Run one package with \`codex exec\` (no Goal). routine = gpt-6.1-sol/medium,
      hard = gpt-6-luna/max. --isolate uses a short-lived worktree lane on branch
      codex/<run-id>; otherwise the executor works in the primary checkout.
      The executor never commits; the planner accepts and commits.
  followup --run <run-id> --message <text>   Rework in the same Codex session and lane.
  accept   --run <run-id> [--note <text>]    Record that the planner ran acceptance itself.
  show     --run <run-id>                    Print the run record.
  progress --run <run-id>                    Live view: commands so far, latest message, changed files.
  runs     [--repo <dir>] [--limit <n>]      List recent runs.
  send     --thread <id> --message <text>    Queue a message into an existing Codex session.
  status   --thread <id>                     Goal row and latest turn of an existing session.

Output is JSON. See workflows/codex-executor-dispatch.md.`;

function parse(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    if (!key.startsWith('--')) throw new Error(`unexpected argument: ${key}`);
    const name = key.slice(2);
    if (name === 'isolate') { options.isolate = true; continue; }
    const value = rest[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`missing value for ${key}`);
    options[name] = value;
    index += 1;
  }
  return { command, options };
}

function need(options, ...names) {
  for (const name of names) if (!options[name]) throw new Error(`--${name} is required`);
}

async function main() {
  const { command, options } = parse(process.argv.slice(2));
  const timeoutMs = options['timeout-min'] ? Number(options['timeout-min']) * 60_000 : undefined;
  let output;
  switch (command) {
    case 'dispatch':
      need(options, 'repo', 'package');
      output = await dispatchPackage({
        repo: options.repo,
        packageText: await fs.readFile(options.package, 'utf8'),
        label: options.label,
        tier: options.tier,
        model: options.model,
        effort: options.effort,
        isolate: Boolean(options.isolate),
        ...(timeoutMs ? { timeoutMs } : {}),
      });
      break;
    case 'followup':
      need(options, 'run', 'message');
      output = await followUpRun({ runId: options.run, message: options.message, ...(timeoutMs ? { timeoutMs } : {}) });
      break;
    case 'accept':
      need(options, 'run');
      output = await markAccepted({ runId: options.run, note: options.note || '' });
      break;
    case 'progress':
      need(options, 'run');
      output = await runProgress({ runId: options.run });
      break;
    case 'show':
      need(options, 'run');
      output = (await loadRun(options.run)).record;
      break;
    case 'runs':
      output = await listRuns({ repo: options.repo, limit: options.limit ? Number(options.limit) : undefined });
      break;
    case 'send':
      need(options, 'thread', 'message');
      output = await sendToThread({ threadId: options.thread, message: options.message });
      break;
    case 'status':
      need(options, 'thread');
      output = await threadStatus({ threadId: options.thread });
      break;
    default:
      process.stdout.write(`${USAGE}\n`);
      process.exitCode = command && !['help', '--help', '-h'].includes(command) ? 2 : 0;
      return;
  }
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  if (['dispatch', 'followup'].includes(command) && output.status !== 'finished') process.exitCode = 1;
  if (command === 'send' && !output.queued) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`codex-conductor: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
