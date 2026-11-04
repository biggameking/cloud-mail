#!/usr/bin/env node
import { runTestingCli } from './devrules-lib/testing-command.mjs';

try {
  const result = await runTestingCli(process.argv.slice(2), {
    command: 'node scripts/test-evidence-audit.mjs',
  });
  process.exitCode = result.exitCode;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
