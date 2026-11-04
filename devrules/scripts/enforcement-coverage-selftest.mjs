#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEnforcementCoverage } from './enforcement-coverage.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-enforcement-coverage-'));
try {
  fs.mkdirSync(path.join(fixture, 'rules'), { recursive: true });
  fs.mkdirSync(path.join(fixture, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(fixture, '.devrules-source-journal', 'checkpoint', 'files', 'workflows'), { recursive: true });
  fs.writeFileSync(
    path.join(fixture, 'rules', 'current-rule.md'),
    '---\nenforcement: hard\n---\n# Current Rule\n',
  );
  fs.writeFileSync(
    path.join(fixture, 'scripts', 'current-rule-selftest.mjs'),
    "console.log('current-rule');\n",
  );
  fs.writeFileSync(
    path.join(fixture, '.devrules-source-journal', 'checkpoint', 'files', 'workflows', 'historical-rule.md'),
    '---\nenforcement: hard\n---\n# Historical Rule\n',
  );
  fs.mkdirSync(path.join(fixture, 'releases', 'v0.0.1'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'releases', 'v0.0.1', 'old.md'), '---\nenforcement: hard\n---\n# Old\n');
  const fixtureCoverage = buildEnforcementCoverage(fixture);
  assert.equal(fixtureCoverage.provesBehavior, false);
  assert.equal(fixtureCoverage.evidenceKind, 'selftest-text-reference');
  assert.equal(fixtureCoverage.scope, 'current-source');
  assert.equal(fixtureCoverage.totalHardDocs, 1, 'ignored recovery journals must not become current governance source');
  assert.equal(fixtureCoverage.docs[0].document, path.join('rules', 'current-rule.md'));
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

const coverage = buildEnforcementCoverage(root);
assert.equal(coverage.schemaVersion, 1);
assert.equal(coverage.advisory, true, 'enforcement coverage must stay an advisory review signal');
assert.ok(coverage.totalHardDocs >= 8, `expected at least 8 hard-enforcement docs, got ${coverage.totalHardDocs}`);
assert.equal(
  coverage.uncoveredDocs.length,
  0,
  'every enforcement: hard document must have at least one selftest reference; uncovered: ' +
    coverage.uncoveredDocs.map((d) => d.document).join(', '),
);

for (const doc of coverage.docs) {
  assert.ok(doc.selftests.length > 0, `${doc.document} must reference at least one selftest`);
}

const cli = spawnSync(process.execPath, [
  path.join(root, 'scripts', 'enforcement-coverage.mjs'),
  '--root', root,
  '--json',
], { encoding: 'utf8' });
assert.equal(cli.status, 0, cli.stderr);
const cliCoverage = JSON.parse(cli.stdout);
assert.equal(cliCoverage.totalHardDocs, coverage.totalHardDocs);
assert.equal(cliCoverage.coveredDocs, coverage.coveredDocs);

console.log(`enforcement coverage selftest: PASS (${coverage.coveredDocs}/${coverage.totalHardDocs} hard docs referenced; behavior not assessed)`);
