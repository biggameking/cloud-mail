#!/usr/bin/env node
// A device without the Codex CLI must report an explicit skip from the Codex
// trust probe instead of failing the suite with spawn ENOENT.
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const probe = path.join(path.dirname(fileURLToPath(import.meta.url)), 'codex-trust-semantics-selftest.mjs');

const { stdout } = await execFileAsync(process.execPath, [probe], {
  env: { ...process.env, DEVRULES_CODEX_BIN: path.join(path.dirname(probe), 'missing-codex-cli-for-skip-probe') },
  encoding: 'utf8',
});
const report = JSON.parse(stdout);
assert.equal(report.status, 'skipped');
assert.equal(report.reason, 'codex-cli-unavailable');
console.log('codex trust semantics skip selftest: PASS');
