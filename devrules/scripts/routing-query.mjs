#!/usr/bin/env node
import { runRoutingCli } from './devrules-lib/routing-command.mjs';

try {
  const result = runRoutingCli(process.argv.slice(2), {
    command: 'node scripts/routing-query.mjs',
    contract: 'legacy',
    stdout: (text) => process.stdout.write(text),
  });
  process.exitCode = result.exitCode;
} catch (error) {
  process.stderr.write(`routing-query: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
