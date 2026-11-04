#!/usr/bin/env node
/** Preserve the public standalone CLI introduced by PR #147. No second root command. */
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  runUiComponentSourcingCli as runBoundedUiSourcingCli,
  uiComponentSourcingHelp,
} from './devrules-lib/ui-component-sourcing-command.mjs';

/** Existing API returns the source plan/report object, not a new command envelope. */
export async function runUiComponentSourcingCli(argv) {
  const result = await runBoundedUiSourcingCli([...argv, '--json']);
  if (!result.result) throw new Error('ui-source-input-unavailable-or-invalid');
  return result.result;
}

// macOS may pass /var through argv while ESM resolves the same file under /private/var.
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]))) {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(uiComponentSourcingHelp());
  } else {
    try {
      const result = await runUiComponentSourcingCli(argv);
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      if (['blocked', 'BLOCKED'].includes(result.status)) process.exitCode = 1;
    } catch {
      process.stderr.write('ui-source error: invalid or unavailable scoped input.\n');
      process.exitCode = 1;
    }
  }
}
