#!/usr/bin/env node
import assert from 'node:assert/strict';
import { simpleControlVisualPlan } from './ui-visual-production-test-support.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runUiCommand as runUiCommandBase } from './devrules-lib/ui-command.mjs';
import { activationDigest } from './devrules-lib/ui/task-contract.mjs';
import { commandSkillsDispatchResolve } from './devrules-lib/skills-dispatch-command.mjs';
import { isSealedSkillReceipt } from '../hooks/workflow-completion-policy.mjs';

function runUiCommand(command, options = {}) {
  if (!options.repo) return runUiCommandBase(command, options);
  return runUiCommandBase(command, {
    ...options,
    bundleRepo: path.join(options.repo, '.fixture-skills-bundle-unavailable'),
  });
}

async function writeJson(target, value) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function writeArtifact(target, content) {
  const payload = Buffer.from(content);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, payload);
  return `sha256:${crypto.createHash('sha256').update(payload).digest('hex')}`;
}

async function fixture(prefix, callback) {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    await writeJson(path.join(repo, 'package.json'), {
      private: true,
      dependencies: { react: 'fixture', electron: 'fixture' },
    });
    await fs.mkdir(path.join(repo, 'src'), { recursive: true });
    await fs.writeFile(path.join(repo, 'src/App.tsx'), 'export const App = () => <main><button>Continue</button></main>;\n');
    await runUiCommand('init', { repo, apply: true });
    await callback(repo);
  } finally {
    await fs.rm(repo, { recursive: true, force: true });
  }
}

async function activate(repo, task) {
  const graph = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/product-surface-graph.json'), 'utf8'));
  const surfaceId = graph.nodes.find(({ id }) => id !== 'product.root').id;
  task.scope = { surfaceIds: [surfaceId], sourcePaths: ['src/App.tsx'] };
  task.visualProduction = simpleControlVisualPlan([surfaceId]);
  if (!Object.prototype.hasOwnProperty.call(task, 'interactionContracts')) {
    task.interactionContracts = [directInteractionContract(surfaceId)];
  }
  await writeJson(path.join(repo, 'task.json'), task);
  const contract = await runUiCommand('contract', { repo, input: 'task.json', apply: true });
  assert.equal(contract.exitCode, 0, JSON.stringify(contract.errors));
  const dispatch = await commandSkillsDispatchResolve(
    {
      skill: 'ui-visual-quality',
      json: true,
      bundleRepo: path.join(repo, '.fixture-skills-bundle-unavailable'),
    },
    { output: () => {} },
  );
  await writeJson(path.join(repo, 'activation-input.json'), {
    skillUsage: {
      skillId: dispatch.skillId,
      instructionDigest: dispatch.skillMdDigest,
      readComplete: true,
      usedFor: ['intent review', 'render and dynamic-evidence review'],
    },
  });
  const activation = await runUiCommand('activate', {
    repo,
    input: 'activation-input.json',
    apply: true,
    bundleRepo: path.join(repo, '.fixture-skills-bundle-unavailable'),
  });
  assert.equal(activation.exitCode, 0, JSON.stringify(activation.errors));
  assert.equal(activation.authorityMode, 'devrules_floor_only');
  assert(isSealedSkillReceipt(activation.workflowObservation, { id: 'ui-visual-quality' }));
  return surfaceId;
}

function directInteractionContract(surfaceId) {
  return {
    id: 'primary-interaction',
    kind: 'direct-control',
    surfaceIds: [surfaceId],
    owner: 'fixture-primary-interaction-owner',
  };
}

function anchoredInteractionContract(surfaceId) {
  return {
    id: 'anchored-menu',
    kind: 'anchored-overlay',
    surfaceIds: [surfaceId],
    owner: 'fixture-anchored-menu-owner',
    anchorSource: 'trigger-view',
    coordinateSpace: 'presentation-host-local',
    coordinateConversion: 'source-view-to-presentation-host',
    invalidAnchorBehavior: 'suppress',
    motionOrigin: 'trigger-frame',
    placement: 'clamp-near-trigger',
    widthPolicy: 'content-fit-with-trigger-floor',
    maxContentWidth: 280,
    attachmentPolicy: 'connector-or-flush-edge',
    motionModel: 'final-rect-edge-reveal',
    reducedMotionBehavior: 'no-spatial-transform',
    noReflow: true,
    spatialTolerance: 12,
    maxAttachmentGap: 12,
    maxReflow: 1,
    requiredPositions: ['top', 'middle', 'bottom'],
  };
}

function anchorAssertion(position, direction, triggerY, menuY) {
  return {
    contractId: 'anchored-menu',
    position,
    direction,
    coordinateSpace: 'presentation-host-local',
    attachmentMode: 'connector',
    triggerFrame: { x: 170, y: triggerY, width: 100, height: 40 },
    triggerFrameAfter: { x: 170, y: triggerY, width: 100, height: 40 },
    menuFrame: { x: 100, y: menuY, width: 240, height: 180 },
    result: 'pass',
  };
}

function baseTask(overrides = {}) {
  return {
    schemaVersion: 1,
    taskId: overrides.taskId || 'generic-ui-task',
    objective: overrides.objective || 'Improve a user-facing surface without changing product facts.',
    userRole: 'product user',
    primaryTask: 'Understand the surface and complete its primary action.',
    constraints: overrides.constraints || {
      mustPreserve: [], mustRemove: [], mustAdd: [], mustNot: [],
      mustChange: [], locked: [], terminology: [], productFacts: [],
    },
    informationArchitecture: {
      purpose: 'Support one clear primary task.',
      hierarchy: ['context', 'primary content', 'primary action', 'secondary actions'],
      primaryActions: ['continue'],
      secondaryActions: [],
    },
    visualDirection: 'Use project-owned choices while meeting the universal quality floor.',
    motion: overrides.motion || { material: false, requirements: [], reducedMotion: 'Preserve meaning without movement.' },
    targets: [{
      platform: 'web', viewportOrDevice: '1280x800', states: ['default'],
      fullContentRangeRequired: overrides.fullContentRangeRequired !== false,
      runtimeIdentityRequired: true,
    }],
    acceptanceCriteria: [{ id: 'runtime-current', statement: 'Current runtime is observed.', evidenceDimensions: ['visual', 'interaction'] }],
    regressionRisks: [{ constraintRefs: (overrides.feedbackLedger || []).flatMap((entry) => entry.constraintRefs), id: 'intent-regression', statement: 'Active user constraints do not regress.', evidenceDimensions: ['visual', 'interaction'] }],
    feedbackLedger: overrides.feedbackLedger || [],
    variants: overrides.variants || { required: false, minimumCount: 0, requiredDifferentiationAxes: [], normalSpeedRequired: false },
    review: { independentReviewRequired: true },
  };
}

async function evidenceBase(repo) {
  const visualSha = await writeArtifact(path.join(repo, 'artifacts/current.png'), 'rendered pixels');
  const interactionSha = await writeArtifact(path.join(repo, 'artifacts/interaction.log'), 'interaction trace');
  const accessibilitySha = await writeArtifact(path.join(repo, 'artifacts/accessibility.json'), '{"violations":[]}');
  const motionSha = await writeArtifact(path.join(repo, 'artifacts/motion.mp4'), 'normal-speed motion capture');
  return {
    runtime: {
      target: 'web:fixture', sourceRevision: 'revision:current', artifactIdentity: 'bundle:current',
      processIdentity: 'process:current', instanceIdentity: 'instance:current', launchState: 'fresh-launch',
      captureSource: 'target-runtime', staleInstanceCheck: 'passed', restartCheck: 'passed',
    },
    review: {
      status: 'pass', producerId: 'producer', evaluatorId: 'evaluator', gateId: 'gate', independence: 'independent',
      largestResidual: 'No material residual claimed by this fixture.', nextRepairHypothesis: 'None for the bounded fixture.', contradictions: [],
    },
    artifacts: { visualSha, interactionSha, accessibilitySha, motionSha },
  };
}

function passingObservations(surfaceId, evidence) {
  return [
    {
      dimension: 'visual', platform: 'web', surfaceIds: [surfaceId], state: 'default', viewportOrDevice: '1280x800',
      appearance: 'light', locale: 'en', command: 'render-current-target', method: 'rendered_capture',
      evidence: 'artifacts/current.png', evidenceSha256: evidence.artifacts.visualSha, result: 'pass',
    },
    {
      dimension: 'interaction', platform: 'web', surfaceIds: [surfaceId], state: 'default', viewportOrDevice: '1280x800',
      appearance: 'light', locale: 'en', command: 'exercise-primary-path', method: 'interaction_run',
      evidence: 'artifacts/interaction.log', evidenceSha256: evidence.artifacts.interactionSha, result: 'pass',
    },
    {
      dimension: 'accessibility', platform: 'web', surfaceIds: [surfaceId], state: 'default', viewportOrDevice: '1280x800',
      appearance: 'light', locale: 'en', command: 'run-accessibility-path', method: 'accessibility_run',
      evidence: 'artifacts/accessibility.json', evidenceSha256: evidence.artifacts.accessibilitySha, result: 'pass',
    },
  ];
}

await fixture('devrules-ui-variant-regression-', async (repo) => {
  const task = baseTask({
    taskId: 'perceptual-variant-regression',
    motion: { material: true, requirements: ['Variants must be distinguishable at normal speed.'], reducedMotion: 'Preserve identity without motion.' },
    constraints: {
      mustPreserve: [{ id: 'preserve-core-icon', statement: 'Preserve the approved core icon.', target: 'core-icon', targetType: 'asset' }],
      mustRemove: [], mustAdd: [], mustNot: [], mustChange: [], locked: [], terminology: [], productFacts: [],
    },
    variants: {
      required: true,
      minimumCount: 3,
      requiredDifferentiationAxes: ['shape', 'motion', 'identifier'],
      normalSpeedRequired: true,
    },
  });
  const surfaceId = await activate(repo, task);
  const evidence = await evidenceBase(repo);
  await writeJson(path.join(repo, 'evidence.json'), {
    runtime: evidence.runtime,
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'] },
    review: evidence.review,
    constraintChecks: [{ constraintId: 'preserve-core-icon', result: 'pass', evidenceRefs: ['artifacts/current.png'] }],
    variantComparison: {
      result: 'pass', variantIds: ['one', 'two', 'three'], differentiationAxes: ['color', 'opacity'],
      normalSpeedObserved: false, evidenceRefs: ['artifacts/current.png'],
    },
    scope: { coverageMode: 'explicit', surfaceIds: [surfaceId], basis: 'affected-surface' },
    observations: passingObservations(surfaceId, evidence),
  });
  const recorded = await runUiCommand('evidence', { repo, input: 'evidence.json', apply: true });
  assert.equal(recorded.exitCode, 0, JSON.stringify(recorded.errors));
  const approval = await runUiCommand('approve', { repo });
  assert.equal(approval.exitCode, 2);
  const codes = new Set(approval.errors.map(({ code }) => code));
  assert(codes.has('missing_evidence_dimension'));
  assert(codes.has('variants_differ_only_superficially'));
  assert(codes.has('required_variant_axes_missing'));
  assert(codes.has('variant_motion_not_observed_at_normal_speed'));
});

await fixture('devrules-ui-feedback-regression-', async (repo) => {
  const constraints = {
    mustPreserve: [{ id: 'preserve-required-entry', statement: 'Preserve the required service entry.', target: 'service-entry', targetType: 'behavior' }],
    mustRemove: [{ id: 'remove-obsolete-menu', statement: 'Remove the obsolete menu.', target: 'obsolete-menu', targetType: 'component' }],
    mustAdd: [],
    mustNot: [{ id: 'prohibit-false-option', statement: 'Do not represent a product fact as a selectable option.', target: 'false-option', targetType: 'content' }],
    mustChange: [{ id: 'change-content-hierarchy', statement: 'Reorganize content into the accepted hierarchy.', target: 'content-hierarchy', targetType: 'surface' }],
    locked: [{ id: 'lock-approved-asset', statement: 'Do not replace the approved asset with a placeholder drawing.', target: 'approved-asset', targetType: 'asset' }],
    terminology: [{ id: 'remove-legacy-term', statement: 'The superseded term must not reappear.', target: 'legacy-term', targetType: 'content' }],
    productFacts: [],
  };
  const task = baseTask({
    taskId: 'feedback-regression',
    constraints,
    feedbackLedger: [{
      id: 'feedback-structure-rejected',
      statement: 'The rejected nested-card structure must not return.',
      disposition: 'rejected',
      constraintRefs: ['change-content-hierarchy'],
      regressionCheckRequired: true,
    }],
  });
  const surfaceId = await activate(repo, task);
  const droppedHistory = { ...task, feedbackLedger: [] };
  await writeJson(path.join(repo, 'dropped-history-task.json'), droppedHistory);
  const continuity = await runUiCommand('contract', { repo, input: 'dropped-history-task.json' });
  assert.equal(continuity.exitCode, 2);
  assert(continuity.errors.some(({ code }) => code === 'ui_feedback_history_dropped'));
  const movedConstraint = structuredClone(task);
  movedConstraint.constraints.mustRemove.push(movedConstraint.constraints.mustPreserve.pop());
  await writeJson(path.join(repo, 'moved-constraint.json'), movedConstraint);
  const moved = await runUiCommand('contract', { repo, input: 'moved-constraint.json' });
  assert.equal(moved.exitCode, 2);
  assert(moved.errors.some(({ code }) => code === 'ui_constraint_identity_rewritten'));
  const duplicateCriterion = structuredClone(task);
  duplicateCriterion.regressionRisks[0].id = duplicateCriterion.acceptanceCriteria[0].id;
  await writeJson(path.join(repo, 'duplicate-criterion.json'), duplicateCriterion);
  const duplicate = await runUiCommand('contract', { repo, input: 'duplicate-criterion.json' });
  assert.equal(duplicate.exitCode, 2);
  assert(duplicate.errors.some(({ code }) => code === 'ui_contract_criterion_id_duplicate'));

  const missingInteractionModel = structuredClone(task);
  missingInteractionModel.interactionContracts = [];
  await writeJson(path.join(repo, 'missing-interaction-model.json'), missingInteractionModel);
  const missingModel = await runUiCommand('contract', { repo, input: 'missing-interaction-model.json' });
  assert.equal(missingModel.exitCode, 2);
  assert(missingModel.errors.some(({ code }) => code === 'ui_contract_interaction_model_missing'));

  const evidence = await evidenceBase(repo);
  await writeJson(path.join(repo, 'evidence.json'), {
    runtime: evidence.runtime,
    coverage: { fullContentRange: false, observedExtremes: ['start'], notes: 'Only the first viewport was observed.' },
    review: evidence.review,
    constraintChecks: [],
    scope: { coverageMode: 'explicit', surfaceIds: [surfaceId], basis: 'affected-surface' },
    observations: passingObservations(surfaceId, evidence),
  });
  const recorded = await runUiCommand('evidence', { repo, input: 'evidence.json', apply: true });
  assert.equal(recorded.exitCode, 0, JSON.stringify(recorded.errors));
  const approval = await runUiCommand('approve', { repo });
  assert.equal(approval.exitCode, 2);
  assert(approval.errors.some(({ code }) => code === 'full_content_range_not_observed'));
  assert(approval.errors.filter(({ code }) => code === 'ui_hard_constraint_not_checked').length >= 6);

  const missingRuntime = {
    ...evidence.runtime,
    processIdentity: '',
    staleInstanceCheck: '',
  };
  await writeJson(path.join(repo, 'untraceable-evidence.json'), {
    runtime: missingRuntime,
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'] },
    review: evidence.review,
    constraintChecks: [],
    scope: { coverageMode: 'explicit', surfaceIds: [surfaceId], basis: 'affected-surface' },
    observations: passingObservations(surfaceId, evidence),
  });
  const untraceable = await runUiCommand('evidence', { repo, input: 'untraceable-evidence.json' });
  assert.equal(untraceable.exitCode, 2);
  assert(untraceable.errors.some(({ code }) => code === 'runtime_identity_incomplete'));

  const constraintIds = Object.values(constraints).flat().map(({ id }) => id);
  await writeJson(path.join(repo, 'command-only-constraint-evidence.json'), {
    runtime: evidence.runtime,
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'] },
    review: evidence.review,
    constraintChecks: constraintIds.map((constraintId) => ({
      constraintId,
      result: 'pass',
      evidenceRefs: ['render-current-target'],
    })),
    scope: { coverageMode: 'explicit', surfaceIds: [surfaceId], basis: 'affected-surface' },
    observations: passingObservations(surfaceId, evidence),
  });
  const commandOnly = await runUiCommand('evidence', {
    repo,
    input: 'command-only-constraint-evidence.json',
    apply: true,
  });
  assert.equal(commandOnly.exitCode, 0, JSON.stringify(commandOnly.errors));
  const commandOnlyApproval = await runUiCommand('approve', { repo });
  assert.equal(commandOnlyApproval.exitCode, 2);
  assert(commandOnlyApproval.errors.some(({ code }) => code === 'ui_constraint_evidence_ref_unbound'));

  await writeJson(path.join(repo, 'passing-floor-evidence.json'), {
    runtime: evidence.runtime,
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'] },
    review: evidence.review,
    constraintChecks: constraintIds.map((constraintId) => ({
      constraintId,
      result: 'pass',
      evidenceRefs: ['artifacts/current.png', 'artifacts/interaction.log'],
    })),
    scope: { coverageMode: 'explicit', surfaceIds: [surfaceId], basis: 'affected-surface' },
    observations: passingObservations(surfaceId, evidence),
  });
  const passingEvidence = await runUiCommand('evidence', { repo, input: 'passing-floor-evidence.json', apply: true });
  assert.equal(passingEvidence.exitCode, 0, JSON.stringify(passingEvidence.errors));
  const good = JSON.parse(await fs.readFile(path.join(repo, 'passing-floor-evidence.json'), 'utf8'));
  good.criterionChecks = [...task.acceptanceCriteria, ...task.regressionRisks].map(({ id }) => ({
    criterionId: id, result: 'pass', evidenceRefs: ['artifacts/current.png', 'artifacts/interaction.log'],
  }));
  await writeJson(path.join(repo, 'passing-floor-evidence.json'), good);
  await runUiCommand('evidence', { repo, input: 'passing-floor-evidence.json', apply: true });
  const floorApproval = await runUiCommand('approve', { repo });
  assert.equal(floorApproval.exitCode, 0, JSON.stringify(floorApproval.errors));

  const anchoredTask = baseTask({ taskId: 'anchored-overlay-regression' });
  anchoredTask.interactionContracts = [anchoredInteractionContract(surfaceId)];
  const anchoredSurfaceId = await activate(repo, anchoredTask);
  const anchoredInput = {
    runtime: evidence.runtime,
    coverage: { fullContentRange: true, observedExtremes: ['start', 'end'] },
    review: evidence.review,
    constraintChecks: [],
    criterionChecks: anchoredTask.acceptanceCriteria.concat(anchoredTask.regressionRisks).map(({ id }) => ({
      criterionId: id, result: 'pass', evidenceRefs: ['artifacts/current.png', 'artifacts/interaction.log'],
    })),
    scope: { coverageMode: 'explicit', surfaceIds: [anchoredSurfaceId], basis: 'anchored-menu-regression' },
    observations: passingObservations(anchoredSurfaceId, evidence).map((item) => item.dimension === 'interaction'
      ? {
        ...item,
        anchorAssertions: [
          anchorAssertion('top', 'below', 100, 146),
          anchorAssertion('middle', 'below', 350, 396),
          anchorAssertion('bottom', 'above', 700, 514),
        ],
      }
      : item),
  };
  await writeJson(path.join(repo, 'anchored-good.json'), anchoredInput);
  const anchoredRecorded = await runUiCommand('evidence', { repo, input: 'anchored-good.json', apply: true });
  assert.equal(anchoredRecorded.exitCode, 0, JSON.stringify(anchoredRecorded.errors));
  const anchoredApproval = await runUiCommand('approve', { repo });
  assert.equal(anchoredApproval.exitCode, 0, JSON.stringify(anchoredApproval.errors));

  const detachedAnchor = structuredClone(anchoredInput);
  detachedAnchor.observations.find(({ dimension }) => dimension === 'interaction').anchorAssertions[0].menuFrame.x = 260;
  await writeJson(path.join(repo, 'anchored-detached.json'), detachedAnchor);
  const detachedRecorded = await runUiCommand('evidence', { repo, input: 'anchored-detached.json' });
  assert.equal(detachedRecorded.exitCode, 2);
  assert(detachedRecorded.errors.some(({ code }) => code === 'ui_anchor_alignment_exceeded'));

  const oversizedAnchor = structuredClone(anchoredInput);
  oversizedAnchor.observations.find(({ dimension }) => dimension === 'interaction').anchorAssertions[0].menuFrame.width = 300;
  await writeJson(path.join(repo, 'anchored-oversized.json'), oversizedAnchor);
  const oversizedRecorded = await runUiCommand('evidence', { repo, input: 'anchored-oversized.json' });
  assert.equal(oversizedRecorded.exitCode, 2);
  assert(oversizedRecorded.errors.some(({ code }) => code === 'ui_anchor_width_exceeded'));

  const missingAttachmentMode = structuredClone(anchoredInput);
  delete missingAttachmentMode.observations.find(({ dimension }) => dimension === 'interaction').anchorAssertions[0].attachmentMode;
  await writeJson(path.join(repo, 'anchored-missing-attachment.json'), missingAttachmentMode);
  const missingAttachmentRecorded = await runUiCommand('evidence', { repo, input: 'anchored-missing-attachment.json' });
  assert.equal(missingAttachmentRecorded.exitCode, 2);
  assert(missingAttachmentRecorded.errors.some(({ code }) => code === 'ui_anchor_attachment_mode_invalid'));

  const missingBottom = structuredClone(anchoredInput);
  const missingBottomAssertions = missingBottom.observations.find(({ dimension }) => dimension === 'interaction').anchorAssertions;
  missingBottomAssertions.pop();
  await writeJson(path.join(repo, 'anchored-missing-position.json'), missingBottom);
  const missingBottomRecorded = await runUiCommand('evidence', { repo, input: 'anchored-missing-position.json', apply: true });
  assert.equal(missingBottomRecorded.exitCode, 0, JSON.stringify(missingBottomRecorded.errors));
  const missingBottomApproval = await runUiCommand('approve', { repo });
  assert.equal(missingBottomApproval.exitCode, 2);
  assert(missingBottomApproval.errors.some(({ code }) => code === 'ui_anchor_position_not_observed'));

  await activate(repo, task);

  const partialSha = await writeArtifact(path.join(repo, 'artifacts/partial.png'), 'partial observation fixture');
  const missed = [];
  for (const [name, code, mutate] of [
    ['wrong viewport', 'ui_task_target_not_observed', (value) => value.observations.forEach((item) => { item.viewportOrDevice = '320x640'; })],
    ['wrong state', 'ui_task_target_not_observed', (value) => value.observations.forEach((item) => { item.state = 'loading'; })],
    ['missing criterion proof', 'ui_criterion_not_checked', (value) => { value.criterionChecks = []; }],
    ['unbound criterion proof', 'ui_criterion_evidence_unbound', (value) => { value.criterionChecks[0].evidenceRefs = ['artifacts/not-observed.log']; }],
    ['partial constraint proof', 'ui_constraint_evidence_ref_unbound', (value) => {
      value.observations.push({ ...value.observations[0], evidence: 'artifacts/partial.png', evidenceSha256: partialSha, result: 'partial', notes: 'The constraint was not verified.' });
      value.constraintChecks[0].evidenceRefs = ['artifacts/partial.png'];
    }],
  ]) {
    const bad = structuredClone(good);
    mutate(bad);
    await writeJson(path.join(repo, 'negative-evidence.json'), bad);
    const recordedNegative = await runUiCommand('evidence', { repo, input: 'negative-evidence.json', apply: true });
    assert.equal(recordedNegative.exitCode, 0, JSON.stringify(recordedNegative.errors));
    const result = await runUiCommand('approve', { repo });
    if (result.exitCode !== 2 || !result.errors.some((error) => error.code === code)) missed.push(name);
  }
  await runUiCommand('evidence', { repo, input: 'passing-floor-evidence.json', apply: true });
  const recordedPath = path.join(repo, 'devrules/reports/ui/runtime-evidence.json');
  const tampered = JSON.parse(await fs.readFile(recordedPath, 'utf8'));
  tampered.runtime.processIdentity = 'unbound-replacement-process';
  await writeJson(recordedPath, tampered);
  const tamperedApproval = await runUiCommand('approve', { repo });
  if (tamperedApproval.exitCode !== 2 || !tamperedApproval.errors.some(({ code }) => code === 'stale_ui_evidence_digest')) missed.push('tampered semantic evidence');

  const activationPath = path.join(repo, 'devrules/reports/ui/activation.json');
  const activationText = await fs.readFile(activationPath, 'utf8');
  const staleSkill = JSON.parse(activationText);
  staleSkill.skillDispatch.closureDigest = `sha256:${'0'.repeat(64)}`;
  staleSkill.activationDigest = activationDigest(staleSkill);
  await writeJson(activationPath, staleSkill);
  const staleSkillEvidence = await runUiCommand('evidence', { repo, input: 'passing-floor-evidence.json' });
  if (staleSkillEvidence.exitCode !== 2 || !staleSkillEvidence.errors.some(({ code }) => code === 'stale_ui_skill_dispatch_receipt')) missed.push('stale Skill instructions');
  await fs.writeFile(activationPath, activationText);

  task.review.independentReviewRequired = false;
  await activate(repo, task);
  good.review = { ...good.review, independence: 'phase_separated_self_review', producerId: 'same-agent', evaluatorId: 'same-agent', gateId: 'same-agent' };
  await writeJson(path.join(repo, 'self-review-evidence.json'), good);
  await runUiCommand('evidence', { repo, input: 'self-review-evidence.json', apply: true });
  const selfReviewed = await runUiCommand('approve', { repo });
  assert.equal(selfReviewed.exitCode, 0, JSON.stringify(selfReviewed.errors));
  if (selfReviewed.approval?.manualConfirmationRequired?.length || selfReviewed.manualConfirmationRequired?.length) missed.push('unrequested human confirmation');
  console.log('UI acceptance gaps:', JSON.stringify(missed));
  assert.deepEqual(missed, [], 'required task evidence must be enforced');
});

console.log('ui task governance selftest: PASS');
