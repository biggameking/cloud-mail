import {
  renderProjectLifecycleResult,
  runProjectLifecycleCommand,
} from './project-lifecycle-control/command.mjs';

function usage() {
  return `Usage:
  devrules project-lifecycle <action> --repo <project> [options]

Actions:
  validate-registry | adopt | status | plan | reconcile | record | event
  advance | phase-exit | approve | decisions | handoff | audit-state

Common options:
  --repo <path>
  --state-dir <repo-relative-path>
  --target <target-id>
  --input <phase-card.json> (phase-exit; read-only)
  --template-root <devrules-source-root>
  --apply
  --json

The command is dry-run by default. It coordinates existing specialist owners and
never grants App Review submission, public release, payment, legal, identity,
credential, destructive, or irreversible external authority.`;
}

function parseArgs(argv) {
  const args = [...argv];
  const first = args.shift() || '';
  const action = ['--help', '-h'].includes(first) ? '' : first;
  const options = { help: ['--help', '-h'].includes(first) };
  while (args.length) {
    const token = args.shift();
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`unexpected project-lifecycle argument: ${token}`);
    const key = token.slice(2);
    if (['apply', 'json', 'include-protected'].includes(key)) {
      options[key] = true;
      if (key === 'include-protected') options.includeProtected = true;
      continue;
    }
    const value = args.shift();
    if (value === undefined || value.startsWith('--')) throw new Error(`${token} requires a value`);
    options[key] = value;
    options[key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
  }
  return { action, options };
}

export async function runProjectLifecycleCli(argv, io = {}) {
  const stdout = io.stdout || ((text) => process.stdout.write(text));
  const { action, options } = parseArgs(argv);
  if (!action || options.help) {
    stdout(`${usage()}\n`);
    return { exitCode: 0, status: 'help' };
  }
  const result = await runProjectLifecycleCommand(action, options);
  stdout(options.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : `${renderProjectLifecycleResult(result)}\n`);
  return {
    exitCode: ['fail', 'blocked', 'no-progress-blocked'].includes(result.status) ? 1 : 0,
    status: result.status,
    result,
  };
}
