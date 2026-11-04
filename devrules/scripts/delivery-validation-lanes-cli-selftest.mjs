import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runDeliveryValidationLanesCli } from './delivery-validation-lanes.mjs';

async function invoke(args) {
  let stdout = '';
  let stderr = '';
  const result = await runDeliveryValidationLanesCli(args, {
    stdout: (value) => { stdout += value; },
    stderr: (value) => { stderr += value; },
  });
  return { ...result, stdout, stderr };
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'delivery-validation-lanes-cli-'));
try {
  const bundle = {
    schemaVersion: 1,
    capability: 'delivery.validation-lanes@1',
    bundleId: 'phase-4-validation-lanes',
    changeId: 'phase-4-change',
    phaseId: 'phase-4',
    source: {
      baseRef: 'main',
      baseCommit: '1'.repeat(40),
      headRef: 'feat/phase-4',
      headCommit: '2'.repeat(40),
    },
    pullRequest: {
      prNumber: 32,
      url: 'https://github.com/biggameking/devrules/pull/32',
      branch: 'feat/phase-4',
      headCommit: '2'.repeat(40),
      provisionalOutputs: ['design.critique@1'],
      draft: true,
    },
    parent: null,
    policy: {
      deferredLocalDoesNotBlockCloud: true,
      failedCloudObservableBlocksCloud: true,
      acceptanceRequiresProtectedClaimsPassed: true,
      mergeRequiresLocalAcceptance: true,
      releaseRequiresMerge: true,
      dependentAcceptanceRequiresParentMerge: true,
    },
    lanes: [{
      id: 'VAL-CLOUD-SOURCE',
      lane: 'cloud-observable',
      status: 'passed',
      cloudImpact: 'none',
      requiredEnvironment: ['github-connector'],
      execution: {
        kind: 'procedure',
        command: '',
        steps: ['Read back exact remote source.'],
      },
      expectedEvidence: ['Exact remote source and PR readback.'],
      evidenceRefs: ['github:pr:32'],
      protects: ['cloud-development', 'dependent-cloud-development'],
      reason: 'Cloud source checks passed.',
      owner: 'cloud-owner',
      dependencyTags: [],
    }, {
      id: 'VAL-LOCAL-RUNTIME',
      lane: 'repository-local',
      status: 'deferred',
      cloudImpact: 'none',
      requiredEnvironment: ['complete-checkout', 'nodejs'],
      execution: {
        kind: 'command',
        command: 'node scripts/all-selftest.mjs',
        steps: [],
      },
      expectedEvidence: ['All tests exit zero.'],
      evidenceRefs: [],
      protects: ['local-acceptance', 'merge', 'release', 'dependent-acceptance'],
      reason: 'Complete checkout unavailable in connector lane.',
      owner: 'local-owner',
      dependencyTags: [],
    }],
    status: 'current',
  };
  const bundlePath = path.join(temp, 'bundle.json');
  await fs.writeFile(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`);

  let run = await invoke(['validate', '--input', bundlePath, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).status, 'valid');

  run = await invoke(['evaluate', '--input', bundlePath, '--json']);
  assert.equal(run.exitCode, 0, run.stderr);
  const evaluation = JSON.parse(run.stdout);
  assert.equal(evaluation.cloudContinuation, 'continuation-authorized');
  assert.equal(evaluation.canMerge, false);

  run = await invoke([
    'stacked-plan',
    '--input', bundlePath,
    '--child-phase', 'phase-5',
    '--child-branch', 'feat/design-hub-phase-5',
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  const plan = JSON.parse(run.stdout);
  assert.equal(plan.status, 'authorized');
  assert.equal(plan.child.baseBranch, 'feat/phase-4');

  const manifest = {
    changeId: 'phase-4-change',
    source: {
      baseRef: 'main',
      baseCommit: '1'.repeat(40),
      headRef: 'feat/phase-4',
      headCommit: '2'.repeat(40),
    },
    validation: {
      executed: [{
        id: 'VAL-CLOUD-SOURCE',
        command: 'Read remote source.',
        environment: 'Authenticated GitHub connector.',
        result: 'pass',
        evidenceRefs: ['github:pr:32'],
        notes: 'Readback passed.',
      }],
      deferred: [{
        id: 'VAL-LOCAL-RUNTIME',
        reason: 'Complete checkout unavailable.',
        localCommand: 'node scripts/all-selftest.mjs',
        expected: 'All tests pass.',
        blocking: true,
        owner: 'local-owner',
      }],
    },
  };
  const manifestPath = path.join(temp, 'manifest.json');
  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  run = await invoke([
    'compile-manifest',
    '--manifest', manifestPath,
    '--phase', 'phase-4',
    '--json',
  ]);
  assert.equal(run.exitCode, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).lanes.length, 2);

  const unsafePath = path.join(temp, 'unsafe.json');
  await fs.symlink(bundlePath, unsafePath);
  run = await invoke(['validate', '--input', unsafePath, '--json']);
  assert.equal(run.exitCode, 1);
  assert.match(run.stderr, /input-unavailable-or-unsafe/);
  assert.ok(!run.stderr.includes(temp));

  const invalidUtf8Path = path.join(temp, 'invalid-utf8.json');
  const body = JSON.stringify(bundle).replace('Cloud source checks passed.', 'Cloud source checks passed. INVALID_BYTE');
  await fs.writeFile(invalidUtf8Path, Buffer.concat(body.split('INVALID_BYTE').flatMap((part, index) => index ? [Buffer.from([255]), Buffer.from(part)] : [Buffer.from(part)])));
  run = await invoke(['validate', '--input', invalidUtf8Path, '--json']);
  assert.equal(run.exitCode, 1, 'invalid UTF-8 must not silently replace input bytes');
  assert.match(run.stderr, /input-json-invalid/);

  console.log('delivery validation lanes cli selftest: PASS');
} finally {
  await fs.rm(temp, { recursive: true, force: true });
}
