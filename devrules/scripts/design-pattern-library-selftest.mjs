#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'scripts', 'design-pattern-library.mjs');
const target = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-pattern-'));

try {
  const listed = run(['list', '--json'], 0);
  assert(listed.entries.length >= 8, 'list omitted catalog entries');
  const shown = run(['show', '--pattern', 'media-catalog-shell', '--json'], 0);
  assert(shown.pattern.id === 'media-catalog-shell', 'show returned the wrong pattern');
  const planned = run(['apply', '--pattern', 'media-catalog-shell', '--repo', target, '--json'], 0);
  assert(planned.status === 'planned' && !fs.existsSync(planned.target), 'apply dry-run wrote output');
  const applied = run(['apply', '--pattern', 'media-catalog-shell', '--repo', target, '--apply', '--json'], 0);
  assert(applied.status === 'applied' && fs.existsSync(applied.target), 'apply omitted the selected contract');
  assert(run(['apply', '--pattern', 'media-catalog-shell', '--repo', target, '--apply', '--json'], 0).status === 'applied', 'identical apply is not idempotent');
  fs.writeFileSync(applied.target, '{}\n');
  assert(run(['apply', '--pattern', 'media-catalog-shell', '--repo', target, '--json'], 2).status === 'conflict', 'differing target was not protected');
  run(['apply', '--pattern', 'editorial-portfolio-shell', '--repo', target, '--json'], 1, false);
  run(['apply', '--pattern', 'narrative-scroll', '--repo', target, '--json'], 1, false);
} finally {
  fs.rmSync(target, { recursive: true, force: true });
}

process.stdout.write('[design-pattern-library-selftest] OK — list, show, dry-run, apply, idempotence, conflict protection, maturity gate, and Experience Pack delegation passed\n');

function run(args, expectedStatus, parse = true) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert(result.status === expectedStatus, `${args.join(' ')} exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  return parse ? JSON.parse(result.stdout) : result;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
