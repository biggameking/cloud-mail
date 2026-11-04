#!/usr/bin/env node
import { renderTemplateAutoUpdateResult, runTemplateAutoUpdateCommand } from './devrules-lib/template-auto-update-command.mjs';

function parse(argv) {
  const options = { apply: false, json: false }, values = [...argv];
  const subcommand = values[0] && !values[0].startsWith('-') ? values.shift() : 'run';
  while (values.length) {
    const token = values.shift();
    if (token === '--apply') options.apply = true;
    else if (token === '--dry-run') options['dry-run'] = true;
    else if (token === '--json') options.json = true;
    else if (token === '--allow-major') options['allow-major'] = true;
    else if (token === '--reconcile-ownership') options['reconcile-ownership'] = true;
    else if (token === '--all-projects') options['all-projects'] = true;
    else if (token === '--include-prerelease') options['include-prerelease'] = true;
    else if (token === '--device-opt-in') options['device-opt-in'] = true;
    else if (token === '--runtime-config') options['runtime-config'] = values.shift();
    else if (token === '--status-file') options['status-file'] = values.shift();
    else if (token === '--history-file') options['history-file'] = values.shift();
    else if (token === '--limit') options.limit = values.shift();
    else if (token === '--lock-file') options['lock-file'] = values.shift();
    else if (token === '--releases-dir') options['releases-dir'] = values.shift();
    else if (token === '--temporary-dir') options['temporary-dir'] = values.shift();
    else if (token === '--device-commit-ledger') options['device-commit-ledger'] = values.shift();
    else if (token === '--policy-file') options['policy-file'] = values.shift();
    else if (token === '--launcher-path') options['launcher-path'] = values.shift();
    else if (token === '--schedule') options.schedule = values.shift();
    else if (token === '--version') options.version = values.shift();
    else if (token === '--reason') options.reason = values.shift();
    else if (token === '--to') options.to = values.shift();
    else if (token === '--pin-file') options['pin-file'] = values.shift();
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return { subcommand, options };
}
function usage() { return `template-auto-update.mjs

Usage:
  node scripts/template-auto-update.mjs status [--json]
  node scripts/template-auto-update.mjs history [--limit N] [--json]
  node scripts/template-auto-update.mjs pin [--version <version> [--reason <text>] --apply] [--json]
  node scripts/template-auto-update.mjs unpin [--apply] [--json]
  node scripts/template-auto-update.mjs rollback --to <installed version> [--apply] [--json]
  node scripts/template-auto-update.mjs run [--apply] [--allow-major] [--reconcile-ownership] [--device-commit-ledger <file>] [--json]
  node scripts/template-auto-update.mjs agent-status [--json]
  node scripts/template-auto-update.mjs ensure-agent [--apply] [--allow-major] [--reconcile-ownership] [--json]
  node scripts/template-auto-update.mjs uninstall-agent [--apply] [--json]

Run defaults to dry-run and converges only maintained projects assigned to the
current logical device in the global project maintenance registry. It never scans
workspaces or reads activity markers. Major releases require --allow-major.
Installing the scheduler persists device opt-in; status and agent-status are read-only.
Releases listed in the tracked registry/release-withdrawals.json are skipped, a
device pin caps automatic updates, and rollback activates an installed release
and pins it.`; }
async function main() {
  const { subcommand, options } = parse(process.argv.slice(2));
  if (options.help) { process.stdout.write(`${usage()}\n`); return; }
  const result = await runTemplateAutoUpdateCommand(subcommand, options, {});
  process.stdout.write(options.json ? `${JSON.stringify(result, null, 2)}\n` : `${renderTemplateAutoUpdateResult(result)}\n`);
  if (['failed', 'blocked', 'blocked-major', 'locked', 'invalid', 'opt-in-required'].includes(result.status)) process.exitCode = 1;
}
main().catch((error) => { process.stderr.write(`template-auto-update: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 2; });
