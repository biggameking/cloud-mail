import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tests = [
  'scripts/design-hub-adapter-intake-selftest.mjs',
  'scripts/design-hub-adapter-contract-selftest.mjs',
  'scripts/design-hub-adapter-registry-selftest.mjs',
  'scripts/design-hub-project-native-adapter-selftest.mjs',
  'scripts/design-hub-project-native-adapter-hardening-selftest.mjs',
  'scripts/design-hub-project-compilation-selftest.mjs',
  'scripts/design-hub-project-compilation-chain-selftest.mjs',
  'scripts/design-hub-adapter-cli-selftest.mjs',
  'scripts/design-hub-adapter-routing-selftest.mjs',
  'scripts/design-hub-adapter-module-selftest.mjs',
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

console.log('design-hub adapter aggregate selftest: PASS');
