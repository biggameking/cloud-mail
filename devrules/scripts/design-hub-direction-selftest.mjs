import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = [
  'scripts/design-hub-direction-contract-selftest.mjs',
  'scripts/design-hub-direction-synthesis-selftest.mjs',
  'scripts/design-hub-direction-workspace-selftest.mjs',
  'scripts/design-hub-direction-cli-selftest.mjs',
  'scripts/design-hub-direction-routing-selftest.mjs',
  'scripts/design-hub-direction-module-selftest.mjs',
  'scripts/design-hub-direction-pilot-selftest.mjs',
];
for (const test of tests) {
  const result = spawnSync(process.execPath, [path.join(root, test)], {
    cwd: root,
    encoding: 'utf8',
  });
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log('design-hub direction aggregate selftest: PASS');
