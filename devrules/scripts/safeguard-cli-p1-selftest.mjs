#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runSafeguardCli } from './devrules-lib/safeguard-command.mjs';

async function run(args) {
  let stdout = '';
  const result = await runSafeguardCli(args, { stdout(value) { stdout += value; }, stderr() {} });
  return { result, parsed: stdout ? JSON.parse(stdout) : null, stdout };
}

async function runCommand(args, options = {}) {
  let stdout = '';
  let stderr = '';
  const result = await runSafeguardCli(args, {
    cwd: options.cwd,
    env: options.env,
    stdout(value) { stdout += Buffer.isBuffer(value) ? value.toString('utf8') : value; },
    stderr(value) { stderr += Buffer.isBuffer(value) ? value.toString('utf8') : value; },
  });
  return { result, stdout, stderr };
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safeguard-cli-p1-'));
  try {
    await fs.mkdir(path.join(root, 'src'));
    await fs.writeFile(path.join(root, 'src', 'app.ts'), 'const needle = true;\n', 'utf8');
    await fs.writeFile(path.join(root, '.env.local'), 'EXAMPLE_TOKEN=needle\n', 'utf8');

    const pathStatus = await run(['path-status', '--repo', root, '--path', '.env.local', '--json']);
    assert.equal(pathStatus.result.exitCode, 0);
    assert.equal(pathStatus.parsed.sensitive, true);
    assert.equal(pathStatus.stdout.includes('.env.local'), false);

    const search = await run(['safe-search', '--repo', root, '--literal', 'needle', '--json']);
    assert.equal(search.parsed.filesWithMatches, 1);
    assert.deepEqual(search.parsed.matches[0], { path: 'src/app.ts', lineNumbers: [1] });
    assert.equal(search.stdout.includes('EXAMPLE_TOKEN'), false);

    const plan = await run([
      'plan-stage', '--stage', 'release', '--surface', 'source', '--surface', 'dependency',
      '--surface', 'package', '--domain', 'secret-output', '--domain', 'supply-chain',
      '--material-artifact', '--available-adapter', 'secret-scanning',
      '--available-adapter', 'dependency-vulnerability', '--available-adapter', 'sbom', '--json',
    ]);
    assert.equal(plan.parsed.stage.stage, 'release');
    assert.equal(plan.parsed.plan.status, 'ready');

    const coverage = await run(['coverage', '--host', 'cursor', '--strict', '--json']);
    assert.equal(coverage.result.exitCode, 78);
    assert.equal(coverage.parsed.status, 'degraded');
    assert.equal(coverage.parsed.host.completeOutputBoundary, false);
    assert.equal(coverage.parsed.host.controlledCommandOutput, true);

    const safeRun = await runCommand(['run', '--host', 'codex', '--', process.execPath, '-e', 'process.stdout.write("safe-output")']);
    assert.equal(safeRun.result.exitCode, 0);
    assert.equal(safeRun.stdout, 'safe-output');

    const canary = ['ghp', '_', '123456789012345678901234567890'].join('');
    const quarantinedRun = await runCommand([
      'run', '--host', 'cursor', '--', process.execPath, '-e', 'process.stdout.write(process.argv[1])', canary,
    ]);
    assert.equal(quarantinedRun.result.exitCode, 78);
    assert.equal(quarantinedRun.result.status, 'quarantined');
    assert.equal(`${quarantinedRun.stdout}${quarantinedRun.stderr}`.includes(canary), false);

    const blockedRun = await runCommand(['run', '--host', 'pi', '--', 'cat', '.env.local'], { cwd: root });
    assert.equal(blockedRun.result.exitCode, 78);
    assert.equal(blockedRun.result.status, 'blocked-before-execution');
    assert.equal(`${blockedRun.stdout}${blockedRun.stderr}`.includes('EXAMPLE_TOKEN'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
  console.log('Safeguard CLI P1 selftest passed');
}

main();
