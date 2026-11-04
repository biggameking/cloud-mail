#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cliCommandMetadata,
  validateCliCommandRegistry,
} from './devrules-lib/cli-command-registry.mjs';
import { runProjectLifecycleCli } from './devrules-lib/project-lifecycle-cli.mjs';

const issues = validateCliCommandRegistry();
assert.deepEqual(issues, [], issues.join('; '));

const metadata = cliCommandMetadata('project-lifecycle');
assert.ok(metadata, 'project-lifecycle command must be registered');
assert.equal(metadata.mode, 'direct-project-lifecycle');
assert.equal(metadata.exportName, 'runProjectLifecycleCli');

let output = '';
const result = await runProjectLifecycleCli(['validate-registry', '--json'], {
  stdout: (text) => { output += text; },
  stderr: () => {},
});
assert.equal(result.exitCode, 0);
const receipt = JSON.parse(output);
assert.equal(receipt.status, 'pass');
assert.equal(receipt.capabilityCount, 12);
assert.equal(receipt.targetCount, 6);

let help = '';
const helpResult = await runProjectLifecycleCli(['--help'], {
  stdout: (text) => { help += text; },
  stderr: () => {},
});
assert.equal(helpResult.exitCode, 0);
assert.match(help, /devrules project-lifecycle/);
assert.match(help, /dry-run by default/);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await assert.rejects(
  runProjectLifecycleCli(['status', '--repo', path.join(root, 'scripts'), '--json'], { stdout: () => {} }),
  /exact Git worktree root/,
);

console.log('project lifecycle CLI selftest: pass (13 assertions)');
