#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const templateRoot = path.resolve(scriptDir, '..');
const devrulesCli = path.join(scriptDir, 'devrules.mjs');
const legacyCli = path.join(scriptDir, 'routing-query.mjs');

async function run(file, args, options = {}) {
  return execFileAsync(process.execPath, [file, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
    ...options,
  });
}

async function main() {
  const queryArgs = [
    '--repo', templateRoot,
    '--prompt', '实现共享脚本和工作流变更',
    '--path', 'scripts/global-devrules.mjs',
    '--path', 'hooks/pi-global-routing-extension.ts',
    '--fact', 'change.executable=true',
    '--fact', 'change.surface=pi',
    '--event', 'before-edit',
    '--event', 'host-adapter',
    '--json',
  ];
  const stable = JSON.parse((await run(devrulesCli, ['routing', 'query', ...queryArgs])).stdout);
  assert.equal(stable.schemaVersion, 1);
  assert.match(stable.receiptId, /^sha256:[a-f0-9]{16}$/);
  assert.equal(stable.inputProvenance.source, 'cli-prompt');
  assert.match(stable.inputProvenance.rawPromptDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(stable.inputProvenance.interpretedPromptDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(stable).includes(queryArgs[3]), false, 'compact routing output must not retain the raw prompt');
  assert.ok(Array.isArray(stable.routes));
  assert.ok(stable.routes.length > 0);
  assert.ok(stable.routes.every((route) => typeof route.id === 'string' && typeof route.target === 'string'));
  assert.ok(Array.isArray(stable.requiredReads));
  assert.equal(Object.hasOwn(stable, 'receipt'), false, 'stable CLI must not expose the full internal receipt');

  const repeated = JSON.parse((await run(devrulesCli, ['routing', 'query', ...queryArgs])).stdout);
  assert.equal(repeated.receiptId, stable.receiptId, 'the same evidence must produce a stable receipt id');

  const paraphraseArgs = [...queryArgs];
  paraphraseArgs[3] = `${queryArgs[3]}。`;
  const paraphrased = JSON.parse((await run(devrulesCli, ['routing', 'query', ...paraphraseArgs])).stdout);
  assert.notEqual(paraphrased.inputProvenance.rawPromptDigest, stable.inputProvenance.rawPromptDigest);

  const legacy = JSON.parse((await run(legacyCli, queryArgs)).stdout);
  assert.equal(legacy.receipt.schemaVersion, 3);
  assert.equal(Object.hasOwn(legacy, 'schemaVersion'), false, 'legacy JSON shape must remain compatible');
  assert.deepEqual(legacy.routes.map((route) => route.id), stable.routes.map((route) => route.id));

  const help = (await run(devrulesCli, ['routing', 'query', '--help'])).stdout;
  assert.match(help, /devrules routing query/);
  assert.match(help, /compact schema-versioned JSON contract/);

  const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'routing-command-empty-'));
  try {
    await assert.rejects(
      run(devrulesCli, ['routing', 'query', '--repo', emptyRoot, '--prompt', 'test', '--json']),
      /No devrules routing authority found/,
    );
  } finally {
    await fs.rm(emptyRoot, { recursive: true, force: true });
  }

  await assert.rejects(
    run(devrulesCli, ['routing', 'query', '--repo', templateRoot, '--fact', 'missing-separator', '--json']),
    /--fact requires key=value/,
  );
  process.stdout.write('routing command selftest: PASS\n');
}

main().catch((error) => {
  process.stderr.write(`routing command selftest: FAIL\n${error.stack ?? error.message}\n`);
  process.exitCode = 1;
});
