#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadProjectPortfolioAsync, loadProjectPortfolioSync, projectPortfolioPaths,
} from '../hooks/project-portfolio-records.mjs';
import { inspectProjectRegistrationAsync, inspectProjectRegistration } from '../hooks/project-portfolio-core.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const digest = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-portfolio-async-'));
let cases = 0;
async function parity(directory) {
  assert.equal(digest(await loadProjectPortfolioAsync(directory)), digest(loadProjectPortfolioSync(directory)),
    'async reads must preserve every record, validation issue and deterministic order');
  cases += 1;
}
try {
  await parity(root);
  await parity(temporary);
  const paths = projectPortfolioPaths(temporary);
  await fs.mkdir(paths.projects, { recursive: true });
  // More than two batches exercise bounded reading without relying on live data.
  for (let index = 39; index >= 0; index -= 1) {
    await fs.writeFile(path.join(paths.projects, `case-${index}.json`),
      JSON.stringify({ schemaVersion: 2, recordType: 'wrong', status: 'active', recordId: `case-${index}` }));
  }
  await parity(temporary);
  await fs.writeFile(path.join(paths.projects, 'malformed.json'), '{');
  await fs.writeFile(path.join(paths.projects, 'null.json'), 'null');
  await fs.writeFile(path.join(paths.projects, 'ignored.txt'), '{');
  await fs.mkdir(path.join(paths.projects, 'directory.json'));
  if (process.platform !== 'win32') await fs.symlink('malformed.json', path.join(paths.projects, 'ignored-link.json'));
  await parity(temporary);
  const options = { registryRoot: temporary, runtimeDeviceId: 'fixture-device' };
  assert.deepEqual(await inspectProjectRegistrationAsync(temporary, options), inspectProjectRegistration(temporary, options));
  cases += 1;
  const sourceOptions = { registryRoot: root };
  assert.equal(digest(await inspectProjectRegistrationAsync(root, sourceOptions)),
    digest(inspectProjectRegistration(root, sourceOptions)));
  cases += 1;
  console.log(`project portfolio async selftest: PASS (${cases} parity cases)`);
} finally {
  await fs.rm(temporary, { recursive: true, force: true });
}
