// UI fixture execution, task contracts and synthetic runtime evidence.
import assert from 'node:assert/strict';
import { simpleControlVisualPlan } from './ui-visual-production-test-support.mjs';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runUiCommand as runUiCommandBase } from './devrules-lib/ui-command.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
export const cli = path.join(scriptDir, 'devrules.mjs');

export function runUiCommand(command, options = {}) {
  if (!options.repo) return runUiCommandBase(command, options);
  return runUiCommandBase(command, {
    ...options,
    bundleRepo: path.join(options.repo, '.fixture-skills-bundle-unavailable'),
  });
}

export async function writeJson(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function writeArtifact(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content);
  return `sha256:${crypto.createHash('sha256').update(content).digest('hex')}`;
}

export async function prepareUiTask(repo, overrides = {}) {
  await runUiCommand('surface', { repo, apply: true });
  const graph = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/product-surface-graph.json'), 'utf8'));
  let surfaceIds = graph.nodes
    .filter(({ id, kind }) => id !== 'product.root' && ['route', 'screen', 'shell', 'logical'].includes(kind))
    .map(({ id }) => id);
  if (!surfaceIds.length) surfaceIds.push(graph.nodes.find(({ id }) => id !== 'product.root').id);
  if (overrides.surfaceIds) surfaceIds = overrides.surfaceIds;
  const task = {
    schemaVersion: 1,
    taskId: overrides.taskId || 'ui-selftest-task',
    objective: 'Verify the affected user-facing surface under the shared UI execution contract.',
    userRole: 'fixture user',
    primaryTask: 'Complete the primary surface task.',
    scope: { surfaceIds, sourcePaths: [] },
    visualProduction: simpleControlVisualPlan(surfaceIds),
    constraints: {
      mustPreserve: [], mustRemove: [], mustAdd: [], mustNot: [],
      mustChange: [], locked: [], terminology: [], productFacts: [],
    },
    informationArchitecture: {
      purpose: 'Support the primary task.', hierarchy: ['primary task'],
      primaryActions: ['continue'], secondaryActions: [],
    },
    visualDirection: 'Use the active project authority without imposing a shared visual style.',
    motion: { material: overrides.motion === true, requirements: [], reducedMotion: 'Preserve meaning without motion.' },
    targets: [{
      platform: overrides.platform || 'web', viewportOrDevice: '1280x800', states: overrides.states || ['default'],
      fullContentRangeRequired: overrides.fullContentRangeRequired !== false, runtimeIdentityRequired: true,
    }],
    acceptanceCriteria: [{ id: 'current-runtime', statement: 'Current runtime is observed.', evidenceDimensions: ['visual', 'interaction'] }],
    regressionRisks: [{ id: 'active-contract', statement: 'Active constraints remain satisfied.', evidenceDimensions: ['visual'] }],
    interactionContracts: [{
      id: 'primary-interaction', kind: 'direct-control', surfaceIds, owner: 'fixture-primary-interaction-owner',
    }],
    feedbackLedger: [],
    variants: overrides.variants || { required: false, minimumCount: 0, requiredDifferentiationAxes: [], normalSpeedRequired: false },
    review: { independentReviewRequired: true },
  };
  if (overrides.surfaceIds) task.visualProduction.revisionReason = 'This case deliberately narrows the affected form surfaces for focused evidence coverage.';
  await writeJson(path.join(repo, 'ui-task-input.json'), task);
  const contract = await runUiCommand('contract', { repo, input: 'ui-task-input.json', apply: true });
  assert.equal(contract.exitCode, 0, JSON.stringify(contract.errors));
  const dispatch = spawnSync(
    process.execPath,
    [
      cli, 'skills', 'dispatch', 'resolve',
      '--skill', 'ui-visual-quality',
      '--bundle-repo', path.join(repo, '.fixture-skills-bundle-unavailable'),
      '--json',
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(dispatch.status, 0, dispatch.stderr);
  const resolved = JSON.parse(dispatch.stdout);
  await writeJson(path.join(repo, 'ui-activation-input.json'), {
    skillUsage: {
      skillId: 'ui-visual-quality',
      instructionDigest: resolved.skillMdDigest,
      readComplete: true,
      usedFor: ['visual direction', 'rendered evidence review'],
    },
  });
  const activation = await runUiCommand('activate', {
    repo,
    input: 'ui-activation-input.json',
    apply: true,
    bundleRepo: path.join(repo, '.fixture-skills-bundle-unavailable'),
  });
  assert.equal(activation.exitCode, 0, JSON.stringify(activation.errors));
  return { graph, surfaceIds };
}

export async function baseRuntimeEvidence(repo) {
  const visualSha = await writeArtifact(path.join(repo, 'artifacts/runtime.png'), Buffer.from('current rendered pixels'));
  const interactionSha = await writeArtifact(path.join(repo, 'artifacts/interaction.log'), Buffer.from('interaction run trace'));
  const accessibilitySha = await writeArtifact(path.join(repo, 'artifacts/accessibility.json'), Buffer.from('{"violations":[]}'));
  return {
    runtime: {
      target: 'web:fixture', sourceRevision: 'fixture-revision', artifactIdentity: 'bundle:fixture-build',
      processIdentity: 'process:fixture', instanceIdentity: 'instance:fixture', launchState: 'fresh-launch',
      captureSource: 'fixture-browser', staleInstanceCheck: 'passed', restartCheck: 'passed',
    },
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'], notes: 'Complete fixture range observed.' },
    review: {
      status: 'pass', producerId: 'producer-fixture', evaluatorId: 'evaluator-fixture', gateId: 'gate-fixture',
      independence: 'independent', largestResidual: 'No material fixture residual.',
      nextRepairHypothesis: 'None for the bounded fixture.', contradictions: [],
    },
    constraintChecks: [],
    criterionChecks: [
      { criterionId: 'current-runtime', result: 'pass', evidenceRefs: ['artifacts/runtime.png', 'artifacts/interaction.log'] },
      { criterionId: 'active-contract', result: 'pass', evidenceRefs: ['artifacts/runtime.png'] },
    ],
    artifacts: { visualSha, interactionSha, accessibilitySha },
  };
}

export async function fixture(prefix, callback) {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    await callback(repo);
  } finally {
    await fs.rm(repo, { recursive: true, force: true });
  }
}
