#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { loadDtcgFile } from './design-lib/dtcg.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const library = path.join(root, 'design-hub/styles');
const cli = path.join(here, 'design-style-library.mjs');
const lint = path.join(here, 'design-lint.mjs');
const sync = path.join(here, 'design-sync.mjs');

const catalog = JSON.parse(fs.readFileSync(path.join(library, 'catalog.json'), 'utf8'));
assert(catalog.schemaVersion === 2, 'catalog schema must be 2');
assert(catalog.styles.length >= 4, 'catalog must contain at least four reusable styles');

const ids = catalog.styles.map((style) => style.id);
assert(new Set(ids).size === ids.length, 'catalog contains duplicate style ids');
const signatures = new Map();

for (const entry of catalog.styles) {
  const styleRoot = path.join(library, entry.id);
  const validation = jsonRun([cli, 'validate', '--style', styleRoot, '--json'], 0);
  assert(validation.valid, `${entry.id} is invalid`);
  assert(validation.schemaVersion === 2, `${entry.id} is not Design Pack v2`);
  assert(entry.preview === 'dist/preview.html', `${entry.id} catalog preview path is unexpected`);
  assert(entry.rightsMode, `${entry.id} catalog is missing rights mode`);

  const planned = jsonRun([cli, 'build', '--style', styleRoot, '--json'], 0);
  for (const output of Object.values(planned.outputs)) {
    const file = path.join(styleRoot, output.path);
    assert(fs.existsSync(file), `${entry.id} generated output is missing: ${output.path}`);
    assert(hash(fs.readFileSync(file)) === output.hash, `${entry.id} generated output is stale: ${output.path}`);
  }
  const lintResult = jsonRun([lint, '--design', path.join(styleRoot, 'DESIGN.md'), '--offline', '--format', 'json'], 0);
  assert(lintResult.summary.errors === 0 && lintResult.summary.warnings === 0, `${entry.id} design lint is not clean`);

  const loaded = loadDtcgFile(path.join(styleRoot, 'design.tokens.json'));
  const signature = JSON.stringify({
    background: loaded.resolved.colors?.background,
    primary: loaded.resolved.colors?.primary,
    accent: loaded.resolved.colors?.accent,
    display: loaded.resolved.typography?.display?.fontFamily,
    radius: loaded.resolved.rounded?.lg,
  });
  assert(!signatures.has(signature), `${entry.id} duplicates the core visual signature of ${signatures.get(signature)}`);
  signatures.set(signature, entry.id);
}

const plannedCatalog = jsonRun([cli, 'catalog', '--json'], 0).catalog;
assert(JSON.stringify(plannedCatalog) === JSON.stringify(catalog), 'catalog.json is stale');

const target = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-design-style-apply-'));
try {
  jsonRun([cli, 'apply', '--style', ids[0], '--repo', target, '--apply', '--json'], 0);
  assert(fs.existsSync(path.join(target, 'DESIGN.md')), 'v2 application omitted DESIGN.md');
  assert(fs.existsSync(path.join(target, 'design.tokens.json')), 'v2 application omitted DTCG tokens');
  const out = path.join(target, 'generated');
  jsonRun([sync, '--design', path.join(target, 'DESIGN.md'), '--out', out, '--format', 'json'], 0);
  assert(fs.existsSync(path.join(out, 'design-tokens.css')), 'applied pack did not compile in target');
} finally {
  fs.rmSync(target, { recursive: true, force: true });
}

process.stdout.write(`[design-style-catalog-selftest] OK — ${catalog.styles.length} distinct v2 packs are valid, lint-clean, byte-current, cataloged, and application-compileable\n`);

function jsonRun(args, expectedStatus) {
  const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.status !== expectedStatus) throw new Error(`command exited ${result.status}, expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  try {
    return JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`invalid JSON output: ${error.message}\n${result.stdout}`);
  }
}

function hash(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
