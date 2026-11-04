#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseTestingArgs,
  runTestingCli,
  testingUsage,
} from './devrules-lib/testing-command.mjs';

async function write(root, relativePath, content) {
  const destination = path.join(root, ...relativePath.split('/'));
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, content);
}

const scriptsRoot = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(scriptsRoot, 'devrules.mjs');
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-testing-command-'));
try {
  await write(root, 'tests/command.test.mjs', "test('command', () => {});\n");
  assert.equal(parseTestingArgs(['audit', '--repo', root]).subcommand, 'audit');
  assert.match(testingUsage(), /--all-as-changed/);
  assert.throws(
    () => parseTestingArgs(['audit', '--repo', root, '--changed', '../outside.test.mjs']),
    /canonical repository-relative path/,
  );
  let unavailableOutput = '';
  const unavailable = await runTestingCli(
    ['audit', '--repo', root, '--base', 'missing-base', '--json'],
    { stdout: (value) => { unavailableOutput += value; } },
  );
  assert.equal(unavailable.exitCode, 1);
  assert.equal(JSON.parse(unavailableOutput).status, 'blocked');
  assert.equal(JSON.parse(unavailableOutput).issues[0].code, 'test-continuity-unavailable');

  let output = '';
  let result = await runTestingCli([
    'audit', '--repo', root, '--changed', 'tests/command.test.mjs', '--strict', '--json',
  ], { stdout: (value) => { output += value; } });
  assert.equal(result.exitCode, 1);
  assert.equal(JSON.parse(output).status, 'blocked');

  await write(root, '.devrules/test-evidence.json', `${JSON.stringify({
    schemaVersion: 1,
    recordType: 'devrules-test-evidence',
    tests: [{
      match: 'tests/command.test.mjs',
      risk: 'high',
      claim: 'The command returns the contract-defined result.',
      targetFailure: 'The command returns a result outside the contract.',
      oracle: {
        source: 'an independently authored fixture',
        independence: 'the fixture does not call the implementation under test',
      },
      observationBoundary: 'Observe the public command result and exit code.',
      challenge: 'Inject a result that violates the fixture and require failure.',
      limitations: ['Does not exercise external services.'],
    }],
  }, null, 2)}\n`);
  output = '';
  result = await runTestingCli([
    'audit', '--repo', root, '--changed', 'tests/command.test.mjs', '--strict', '--json',
  ], { stdout: (value) => { output += value; } });
  assert.equal(result.exitCode, 0);
  assert.equal(JSON.parse(output).status, 'pass');

  const topLevel = JSON.parse(execFileSync(process.execPath, [
    cli,
    'testing',
    'audit',
    '--repo', root,
    '--changed', 'tests/command.test.mjs',
    '--strict',
    '--json',
  ], { encoding: 'utf8' }));
  assert.equal(topLevel.status, 'pass');
  assert.equal(topLevel.summary.changedTestCount, 1);
  assert.equal(topLevel.tests[0].classification, 'challenged');

  await write(root, '.devrules/test-evidence.json', '{"schemaVersion":99,"recordType":"devrules-test-evidence","tests":[]}\n');
  output = '';
  result = await runTestingCli(['audit', '--repo', root, '--json'], {
    stdout: (value) => { output += value; },
  });
  assert.equal(result.exitCode, 1);
  assert.equal(JSON.parse(output).issues[0].code, 'future-test-evidence-schema');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('testing command selftest: PASS');
