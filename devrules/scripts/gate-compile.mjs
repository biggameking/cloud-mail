#!/usr/bin/env node
// Compile gate-rule frontmatter compile blocks into hooks/gate-registry.json.
// Run: node scripts/gate-compile.mjs [--apply|--check]
import { writeGateRegistry } from './devrules-lib/gate-compile.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const devrulesRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const apply = process.argv.includes('--apply');
const check = process.argv.includes('--check');
const result = writeGateRegistry(devrulesRoot, { apply });
if (check) {
  if (result.changed) {
    console.error(`gate registry is stale: ${result.target} does not match rule frontmatter (run with --apply)`);
    process.exit(1);
  }
  console.log(`gate registry fresh: ${result.ruleCount} rule(s)`);
} else {
  console.log(`${result.applied ? 'Compiled' : 'Would compile'} ${result.ruleCount} gate rule(s) -> ${result.target}${result.changed ? '' : ' (unchanged)'}`);
}
