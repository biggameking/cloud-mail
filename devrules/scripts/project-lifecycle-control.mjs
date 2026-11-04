#!/usr/bin/env node
import process from 'node:process';

import {
  renderProjectLifecycleResult,
  runProjectLifecycleCommand,
} from './devrules-lib/project-lifecycle-control/command.mjs';

function usage() {
  return `Usage:
  node scripts/project-lifecycle-control.mjs <action> --repo <project> [options]

Actions:
  validate-registry   Validate capability/target ownership and DAGs
  adopt               Read and classify any existing project; --apply persists state
  status              Show current inferred state, receipts, target and next tasks
  plan                 Compile a deterministic target plan; use --target <id>
  reconcile            Rescan, derive events and selectively invalidate receipts
  record               Import a specialist JSON artifact as capability evidence
  event                Record an explicit event such as apple_policy_changed
  advance              Emit bounded workflow dispatch packets without executing owners
  approve              Record one exact user-confirmed A4 decision
  decisions            Show current and stale protected decisions
  handoff              Render the exact current local-Agent handoff
  audit-state           Audit persisted plan and evidence integrity

Common options:
  --repo <path>                 Target project repository
  --state-dir <relative-path>   Default: .devrules/project-lifecycle
  --target <target-id>          Terminal outcome; default is project.continuable
  --template-root <path>        devrules source root (normally auto-resolved)
  --apply                       Perform local control-plane writes
  --json                        Emit JSON instead of the human summary

Record options:
  --capability <id> --artifact <repo-relative-json>
  [--status passed|failed|blocked|not_applicable]
  [--producer-command <command>] [--rationale <text>] [--decision-ref <logical-ref>]

Protected approval:
  approve --capability <A4-id> --confirmed-by user --authority-ref <logical-ref> --apply
  advance --include-protected --apply   # only after the exact approval is current

The coordinator never executes specialist workflows or external mutations. It
classifies, compiles gaps, invalidates stale evidence, emits dispatch packets,
and preserves existing owner/authority boundaries.`;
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
    if (!token.startsWith('--')) throw new Error(`unexpected argument: ${token}`);
    const key = token.slice(2);
    if (['apply', 'json', 'include-protected'].includes(key)) {
      options[key] = true;
      if (key === 'include-protected') options.includeProtected = true;
      continue;
    }
    const value = args.shift();
    if (value === undefined || value.startsWith('--')) throw new Error(`${token} requires a value`);
    options[key] = value;
    const camel = key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    options[camel] = value;
  }
  return { action, options };
}

async function main() {
  const { action, options } = parseArgs(process.argv.slice(2));
  if (!action || options.help) {
    console.log(usage());
    return;
  }
  const result = await runProjectLifecycleCommand(action, options);
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(renderProjectLifecycleResult(result));
  if (['fail', 'blocked', 'no-progress-blocked'].includes(result.status)) process.exitCode = 1;
}

main().catch((error) => {
  console.error(`project lifecycle control failed: ${error.message}`);
  process.exitCode = 1;
});
