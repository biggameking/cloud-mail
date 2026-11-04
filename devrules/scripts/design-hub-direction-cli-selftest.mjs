import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runDesignHubDirectionCli } from './design-hub-direction.mjs';
import { syntheticIntent, syntheticKnowledge, syntheticRequest } from './design-hub-direction-fixtures.mjs';

async function invoke(args) {
  let stdout = '';
  let stderr = '';
  const result = await runDesignHubDirectionCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr };
}

const temp = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'design-hub-direction-cli-'));
try {
  const intent = syntheticIntent();
  const knowledge = syntheticKnowledge(intent);
  const request = await syntheticRequest(intent, knowledge);
  const intentPath = path.join(temp, 'intent.json');
  const knowledgePath = path.join(temp, 'knowledge.json');
  const requestPath = path.join(temp, 'request.json');
  await fs.writeFile(intentPath, JSON.stringify(intent));
  await fs.writeFile(knowledgePath, JSON.stringify(knowledge));
  await fs.writeFile(requestPath, JSON.stringify(request));

  let run = await invoke(['compile', '--request', requestPath, '--intent', intentPath, '--knowledge', knowledgePath, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  const compiled = JSON.parse(run.stdout);
  assert.equal(compiled.status, 'compiled');
  assert.equal(compiled.candidateSet.selection.status, 'unselected');
  assert(!run.stdout.includes(temp));

  const candidateSetPath = path.join(temp, 'candidate-set.json');
  await fs.writeFile(candidateSetPath, JSON.stringify(compiled.candidateSet));
  run = await invoke(['validate', '--kind', 'direction-candidate-set', '--input', candidateSetPath, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'valid');

  const workspaceRoot = path.join(temp, 'device-private', 'design-hub', 'candidates');
  await fs.mkdir(path.dirname(workspaceRoot), { recursive: true });
  const createdAt = '2026-08-28T12:00:00Z';
  run = await invoke(['workspace', 'plan', '--candidate-set', candidateSetPath, '--workspace-root', workspaceRoot, '--created-at', createdAt, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  const plan = JSON.parse(run.stdout);
  assert.equal(plan.status, 'planned');
  assert.match(plan.planDigest, /^sha256:[a-f0-9]{64}$/);

  run = await invoke(['workspace', 'apply', '--candidate-set', candidateSetPath, '--workspace-root', workspaceRoot, '--created-at', createdAt, '--expected-plan-digest', plan.planDigest, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'applied');

  run = await invoke(['retry', '--candidate-set', candidateSetPath, '--reason', 'Both candidates need a more product-specific macrostructure before comparison can continue.', '--required-change', 'Replace both macrostructure families.', '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'retry-required');

  run = await invoke(['workspace', 'clean', '--workspace-root', workspaceRoot, '--workspace-id', compiled.candidateSet.candidateSetId, '--expected-candidate-set-digest', compiled.candidateSetDigest, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'cleaned');

  run = await invoke(['compile', '--request', requestPath, '--intent', intentPath, '--json']);
  assert.equal(run.exitCode, 1);
  assert.doesNotMatch(run.stderr, new RegExp(temp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
console.log('design-hub direction cli selftest: PASS');
