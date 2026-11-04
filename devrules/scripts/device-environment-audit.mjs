#!/usr/bin/env node
import { collectDeviceEnvironmentAudit } from './devrules-lib/device-environment-audit.mjs';

function usage() {
  return 'Usage: node scripts/device-environment-audit.mjs audit [--app-path <absolute-path-below-home>] [--env-prefix <UPPERCASE_PREFIX>] [--json]';
}

function parseArgs(argv) {
  const args = { appPaths: [], envPrefix: '', json: false };
  if (argv.shift() !== 'audit') throw new Error(usage());
  while (argv.length) {
    const flag = argv.shift();
    if (flag === '--app-path') {
      const value = argv.shift();
      if (!value || value.startsWith('--')) throw new Error('--app-path requires an absolute path');
      args.appPaths.push(value);
    } else if (flag === '--env-prefix') {
      const value = argv.shift();
      if (!value || value.startsWith('--')) throw new Error('--env-prefix requires a prefix');
      args.envPrefix = value;
    } else if (flag === '--json') args.json = true;
    else throw new Error(usage());
  }
  return args;
}

try {
  const args = parseArgs(process.argv.slice(2));
  const result = collectDeviceEnvironmentAudit(args);
  process.stdout.write(`${JSON.stringify(result, null, args.json ? 2 : 0)}\n`);
  if (result.status === 'unsupported') process.exitCode = 2;
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 2;
}
