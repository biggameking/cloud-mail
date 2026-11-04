#!/usr/bin/env node
import { runIntelligenceKernelCli } from './devrules-lib/intelligence-kernel-command.mjs';

runIntelligenceKernelCli(process.argv.slice(2), {
  command: 'node scripts/intelligence-kernel.mjs',
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
}).then(({ exitCode }) => {
  process.exitCode = exitCode;
}).catch((error) => {
  process.stderr.write(`intelligence-kernel error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
