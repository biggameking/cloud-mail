import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { adapterFixture } from './design-hub-adapter-fixtures.mjs';
import { runDesignHubCli } from './devrules-lib/design-hub-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function invoke(args, dependencies) {
  let stdout = '';
  let stderr = '';
  const response = await runDesignHubCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  }, dependencies);
  return { ...response, stdout, stderr };
}

async function writeJson(directory, name, value) {
  const target = path.join(directory, name);
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`);
  return target;
}

const fixture = await adapterFixture({ requestedAdapterIds: ['project-native', 'storybook'] });
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'design-hub-adapter-cli-'));
try {
  const request = await writeJson(temp, 'request.json', fixture.request);
  const candidateSet = await writeJson(temp, 'candidate-set.json', fixture.candidateSet);
  const critique = await writeJson(temp, 'critique.json', fixture.critiqueBundle);
  const pairwiseRequest = await writeJson(temp, 'pairwise-request.json', fixture.pairwiseRequest);
  const board = await writeJson(temp, 'board.json', fixture.blindBoard);
  const decision = await writeJson(temp, 'decision.json', fixture.decisionReceipt);
  const dependencies = { root, repo: fixture.repo };

  let run = await invoke(['adapter', 'list', '--json'], dependencies);
  assert.equal(run.exitCode, 0, run.stderr);
  const list = JSON.parse(run.stdout);
  assert.equal(list.status, 'ready');
  assert.equal(list.defaultPolicy.selection, 'project-native-first');
  assert.equal(list.cloudBoundary.projectWriteAuthorized, false);

  run = await invoke(['adapter', 'inspect', '--id', 'storybook', '--json'], dependencies);
  assert.equal(run.exitCode, 0, run.stderr);
  const inspected = JSON.parse(run.stdout);
  assert.equal(inspected.adapter.id, 'storybook');
  assert.equal(inspected.permissions.adopted, false);
  assert.equal(inspected.permissions.externalExecutionAuthorized, false);

  run = await invoke(['adapter', 'snapshot', '--repo', fixture.repo, '--json'], dependencies);
  assert.equal(run.exitCode, 0, run.stderr);
  const snapshot = JSON.parse(run.stdout);
  assert.equal(snapshot.projectWrites, 0);
  assert.equal(snapshot.networkRequests, 0);

  const planArguments = [
    'adapter', 'plan',
    '--repo', fixture.repo,
    '--input', request,
    '--candidate-set', candidateSet,
    '--critique', critique,
    '--pairwise-request', pairwiseRequest,
    '--board', board,
    '--decision', decision,
    '--json',
  ];
  run = await invoke(planArguments, dependencies);
  assert.equal(run.exitCode, 0, run.stderr);
  const planned = JSON.parse(run.stdout);
  assert.ok(['ready', 'ready-with-unresolved'].includes(planned.status));
  assert.equal(planned.receipt.projectWrites, 0);
  assert.equal(planned.receipt.dependencyInstalls, 0);
  assert.equal(planned.receipt.externalExecutions, 0);
  assert.equal(planned.receipt.networkRequests, 0);
  assert.equal(planned.receipt.localValidation, 'deferred');
  assert.ok(planned.receipt.limitations.includes('phase-4-decision-chain-replayed'));
  assert.match(planned.decisionProof.blindBoardDigest, /^sha256:/);
  assert.ok(!run.stdout.includes(fixture.repo));
  assert.ok(!run.stdout.includes(temp));

  for (const omittedFlag of ['--critique', '--pairwise-request', '--board', '--decision']) {
    const omitted = [...planArguments];
    const index = omitted.indexOf(omittedFlag);
    omitted.splice(index, 2);
    const missing = await invoke(omitted, dependencies);
    assert.equal(missing.exitCode, 1, omittedFlag);
    assert.match(
      missing.stderr,
      /requires request, candidate set, critique, pairwise request, blind board and decision receipt inputs/,
    );
  }

  const apply = await invoke([
    ...planArguments.slice(0, -1), '--apply', '--json',
  ], dependencies);
  assert.equal(apply.exitCode, 1);
  assert.match(apply.stderr, /apply is only available for Session initialization/);

  const misplaced = await invoke([
    'status', '--candidate-set', candidateSet, '--critique', critique, '--json',
  ], dependencies);
  assert.equal(misplaced.exitCode, 1);
  assert.match(misplaced.stderr, /only available for adapter plan/);

  console.log('design-hub adapter cli selftest: PASS');
} finally {
  await fixture.cleanup();
  await fs.rm(temp, { recursive: true, force: true });
}
