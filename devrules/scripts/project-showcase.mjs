#!/usr/bin/env node
// Standalone entry for projects that carry devrules/scripts:
//   node devrules/scripts/project-showcase.mjs build --repo . --apply
// Equivalent to `devrules showcase ...`; see workflows/project-showcase.md.

import { runProjectShowcaseCli } from './devrules-lib/project-showcase/command.mjs';

try {
  const result = await runProjectShowcaseCli(process.argv.slice(2));
  process.exitCode = result.exitCode;
} catch (error) {
  process.stderr.write(`project-showcase: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
