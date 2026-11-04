#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rule = await fs.readFile(
  path.join(root, 'rules', 'decision-threshold-governance.md'),
  'utf8',
);

assert.match(rule, /derive it from the slowest credible[\s\S]*measured or documented case plus margin/i);
assert.match(rule, /Do not apply that fallback floor to bounded status probes,[\s\S]*focused unit tests/i);
assert.match(rule, /For a bounded short operation,[\s\S]*at least three observations/i);
assert.match(rule, /unknown long-running build,[\s\S]*at least 15 minutes/i);
assert.doesNotMatch(
  rule,
  /Do not classify a task as stalled until there has been at least 15 minutes/i,
  'the long-running fallback must not become a universal wait floor',
);

process.stdout.write('decision threshold policy selftest: PASS\n');
