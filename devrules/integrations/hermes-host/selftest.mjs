#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const python = process.env.DEVRULES_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const commands = [
  [process.execPath, ['--test', ...['adapter.test.mjs', 'registration.test.mjs', 'continuation.test.mjs', 'sidecar.test.mjs']
    .map((file) => path.join(directory, 'tests', file))]],
  [python, ['-m', 'unittest', 'discover', '-s', path.join(directory, 'tests'), '-p', 'test_*.py', '-v']],
];
let failed = false;
for (const [executable, argv] of commands) {
  const result = spawnSync(executable, argv, { stdio: 'inherit', shell: false, windowsHide: true });
  if (result.error || result.status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
