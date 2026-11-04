#!/usr/bin/env node
import { cliCommandMetadata } from './devrules-lib/cli-command-registry.mjs';

const VERSION = '5.96.0';

function writeError(error) {
  process.stderr.write(`devrules error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}

async function runDirectHandler(metadata, argv) {
  const module = await import(metadata.loader);
  const handler = module[metadata.exportName];
  if (typeof handler !== 'function') throw new Error(`command handler ${metadata.exportName} is unavailable`);
  if (metadata.mode === 'direct-routing') {
    const [subcommand, ...rest] = argv;
    if (!['query', 'audit'].includes(subcommand)) throw new Error(`Unknown routing command: ${subcommand || ''}`);
    if (subcommand === 'audit') {
      const auditModule = await import('./devrules-lib/routing-audit.mjs');
      return auditModule.runRoutingAuditCli(rest, {
        stdout: (text) => process.stdout.write(text),
        stderr: (text) => process.stderr.write(text),
      });
    }
    return handler(rest, { stdout: (text) => process.stdout.write(text) });
  }
  return handler(argv, {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  const metadata = cliCommandMetadata(command);
  if (!metadata || command === 'help' || !command) {
    await import('./devrules-legacy.mjs');
    return;
  }
  if (metadata.mode === 'legacy') {
    await import(metadata.loader);
    return;
  }
  const result = await runDirectHandler(metadata, argv);
  if (result && Number.isInteger(result.exitCode)) process.exitCode = result.exitCode;
}

main().catch(writeError);

export { VERSION };
