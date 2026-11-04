#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { convergeInstalledTemplateProjects } from './devrules-lib/template-auto-update-installed-projects.mjs';

async function writeModule(templateRoot, source) {
  const modulePath = path.join(templateRoot, 'scripts', 'devrules-lib', 'template-auto-update-projects.mjs');
  await fs.mkdir(path.dirname(modulePath), { recursive: true });
  await fs.writeFile(modulePath, source);
  return modulePath;
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-installed-projects-selftest-'));
  try {
    const candidate = path.join(root, 'candidate');
    await writeModule(candidate, `
export async function registeredTemplateProjects(options) {
  return { owner: 'candidate-release', registrationMarker: options.marker };
}
export async function syncRegisteredTemplateProjects(registration, options) {
  if (registration.owner !== 'candidate-release') throw new Error('old registration implementation was used');
  return { status: 'candidate-convergence', registrationMarker: registration.registrationMarker, convergenceMarker: options.marker };
}
`);
    const converged = await convergeInstalledTemplateProjects(candidate, { marker: 'registered-by-candidate' }, { marker: 'synced-by-candidate' });
    assert.deepEqual(converged, {
      status: 'candidate-convergence',
      registrationMarker: 'registered-by-candidate',
      convergenceMarker: 'synced-by-candidate',
    });

    await assert.rejects(
      convergeInstalledTemplateProjects(path.join(root, 'missing'), {}, {}),
      /lacks its project convergence module/,
    );

    const invalid = path.join(root, 'invalid');
    await writeModule(invalid, 'export const unsupported = true;\n');
    await assert.rejects(
      convergeInstalledTemplateProjects(invalid, {}, {}),
      /does not export the required contract/,
    );

    const directory = path.join(root, 'directory');
    const directoryModule = path.join(directory, 'scripts', 'devrules-lib', 'template-auto-update-projects.mjs');
    await fs.mkdir(directoryModule, { recursive: true });
    await assert.rejects(
      convergeInstalledTemplateProjects(directory, {}, {}),
      /not a regular release file/,
    );
    process.stdout.write('template auto-update installed projects selftest: PASS\n');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(`template auto-update installed projects selftest: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
