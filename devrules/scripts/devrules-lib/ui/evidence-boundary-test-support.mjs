import { validateTaskContractContinuity, compileUiTaskContract as compileLegacyContract } from './task-contract.mjs';
import { compileUiTaskContract as compileClassifiedContract } from './task-contract-classified.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as legacy from './evidence.mjs';
import * as classified from './evidence-classified.mjs';
import { validateUiEvidenceArtifacts } from './evidence-artifacts.mjs';

// Reuse the public command fixture; these are hostile JSON shapes, not UI quality proof.
export async function testEvidenceBoundaries({ repo, file, call, graph, contracts, ok }) {
  const directory = 'devrules/reports/ui';
  const config = { runtimeEvidenceReport: `${directory}/runtime-evidence.json`, approvalReport: `${directory}/approval.json`,
    taskContractReport: `${directory}/task-contract.json`, activationReport: `${directory}/activation.json`,
    authority: { mode: 'devrules_floor_only' }, requiredEvidence: [] };
  const base = {
    schemaVersion: 4, scope: { coverageMode: 'explicit', surfaceIds: contracts[0].scope.surfaceIds, basis: 'Affected surface.' },
    runtime: {}, coverage: { observedExtremes: [] }, review: { contradictions: [] }, constraintChecks: [], criterionChecks: [],
    semanticChecks: [], variantComparison: null,
    observations: [{ dimension: 'visual', platform: 'web', surfaceIds: contracts[0].scope.surfaceIds, state: 'default',
      viewportOrDevice: '1280x800', appearance: 'light', locale: 'en', result: 'not_observed', notes: 'Boundary fixture only.',
      limitations: [], anchorAssertions: [] }],
  };
  const mutations = [
    ['coverage collection', (v) => { v.coverage.observedExtremes = {}; }],
    ['review collection', (v) => { v.review.contradictions = {}; }],
    ['constraint refs', (v) => { v.constraintChecks = [{ constraintId: 'preserve', result: 'pass', evidenceRefs: {} }]; }],
    ['criterion refs', (v) => { v.criterionChecks = [{ criterionId: 'quality', result: 'pass', evidenceRefs: {} }]; }],
    ['variant axes', (v) => { v.variantComparison = { variantIds: [], differentiationAxes: {}, evidenceRefs: [] }; }],
    ['null constraint', (v) => { v.constraintChecks = [null]; }],
    ['null criterion', (v) => { v.criterionChecks = [null]; }],
    ['anchor entry', (v) => { v.observations[0].anchorAssertions = [null]; }],
    ['anchor geometry', (v) => { v.observations[0].anchorAssertions = [{ triggerFrame: { x: { toString: null } } }]; }],
    ['observation refs', (v) => { v.observations[0].surfaceIds = {}; }],
    ['artifact path', (v) => { v.observations[0].evidence = { toString: null }; }],
    ['artifact hash', (v) => { v.observations[0].evidenceSha256 = { toString: null }; }],
    ['limitations entry', (v) => { v.observations[0].limitations = [{ toString: null }]; }],
    ['runtime identity', (v) => { v.runtime.target = { toString: null }; }],
    ['scope basis', (v) => { v.scope.basis = { toString: null }; }],
    ['semantic refs', (v) => { v.semanticChecks = [{ evidenceRefs: {} }]; }],
    ['null semantic entry', (v) => { v.semanticChecks = [null]; }],
  ];
  const original = await fs.readFile(path.join(repo, config.taskContractReport));
  const sentinel = Buffer.from('{"fixture":"preserve prior approval and evidence bytes"}\n');
  for (const contract of contracts) {
    await file(config.taskContractReport, contract);
    for (const [label, mutate] of mutations) {
      const broken = structuredClone(base); mutate(broken);
      await file('boundary-evidence.json', broken);
      await file(config.runtimeEvidenceReport, sentinel); await file(config.approvalReport, sentinel);
      const publicRecord = await call('evidence', { input: 'boundary-evidence.json', apply: true });
      ok(publicRecord.exitCode === 2 && publicRecord.errors.some((e) => e.code === 'ui_evidence_shape_invalid'), `Public record blocks ${label}.`);
      for (const api of [legacy, classified]) {
        const result = await api.recordUiEvidence(repo, config, { graph }, { input: 'boundary-evidence.json', apply: true });
        ok(result.exitCode === 2 && result.errors.some((e) => e.code === 'ui_evidence_shape_invalid'), `Direct record blocks ${label}.`);
      }
      assert.deepEqual(await fs.readFile(path.join(repo, config.runtimeEvidenceReport)), sentinel);
      await file(config.runtimeEvidenceReport, broken);
      const brokenBytes = await fs.readFile(path.join(repo, config.runtimeEvidenceReport));
      ok(legacy.validateUiEvidence(broken, graph).some((e) => e.code === 'ui_evidence_shape_invalid'), `Pure validation blocks ${label}.`);
      for (const api of [legacy, classified]) {
        const result = await api.approveUiEvidence(repo, config, { graph }, { blockers: [], findings: [] }, { apply: true });
        ok(result.exitCode === 2 && result.errors.some((e) => e.code === 'ui_evidence_shape_invalid'), `Direct approval blocks ${label}.`);
        const current = await api.validateCurrentApproval(repo, config, { graph }, { blockers: [], findings: [] });
        ok(current.errors.some((e) => e.code === 'ui_evidence_shape_invalid'), `Direct current approval blocks ${label}.`);
      }
      for (const command of ['approve', 'audit']) {
        const result = await call(command, { apply: true, stage: 'runtime' });
        ok(result.exitCode === 2 && result.errors.some((e) => e.code === 'ui_evidence_shape_invalid'), `Public ${command} blocks ${label}.`);
        if (command === 'audit') ok(result.claimCeiling.maximum === 'implementation_progress', `Audit cannot promote ${label}.`);
      }
      assert.deepEqual(await fs.readFile(path.join(repo, config.runtimeEvidenceReport)), brokenBytes);
      assert.deepEqual(await fs.readFile(path.join(repo, config.approvalReport)), sentinel);
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, config.taskContractReport), 'utf8')), contract);
    }
  }
  for (const [label, mutate, code] of [
    ['focus collection', (v) => { v.workProduct.prototypeFocus = {}; }, 'ui_work_product_focus_input_invalid'],
    ['null policy', (v) => { v.surfacePolicies = [null]; }, 'ui_surface_policy_entry_invalid'],
    ['policy collection', (v) => { v.surfacePolicies = {}; }, 'ui_surface_policy_input_invalid'],
  ]) {
    const contract = structuredClone(contracts[1]); mutate(contract);
    await file(config.taskContractReport, contract); await file('boundary-evidence.json', base);
    await file(config.runtimeEvidenceReport, base); await file(config.approvalReport, sentinel);
    ok(validateTaskContractContinuity(contract, contracts[1]).some((e) => e.code === code), `History rejects prior ${label}.`);
    ok(validateTaskContractContinuity(contracts[1], contract).some((e) => e.code === code), `History rejects current ${label}.`);
    ok(validateTaskContractContinuity(contract, { ...contracts[1], taskId: 'different-task' }).length === 0, `Different task remains independent of ${label}.`);
    await file('boundary-task.json', contracts[1]);
    const compiled = await call('contract', { input: 'boundary-task.json', apply: true });
    ok(compiled.exitCode === 2 && compiled.errors.some((e) => e.code === code), `Public compilation rejects corrupt history ${label}.`);
    for (const compile of [compileLegacyContract, compileClassifiedContract]) {
      const result = await compile(repo, config, { graph }, { input: 'boundary-task.json', apply: true });
      ok(result.exitCode === 2 && result.errors.some((e) => e.code === code), `Direct compilation rejects corrupt history ${label}.`);
    }
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, config.taskContractReport), 'utf8')), contract);
    const evidenceBytes = await fs.readFile(path.join(repo, config.runtimeEvidenceReport));
    for (const api of [legacy, classified]) {
      const record = await api.recordUiEvidence(repo, config, { graph }, { input: 'boundary-evidence.json', apply: true });
      ok(record.exitCode === 2 && record.errors.some((e) => e.code === code), `Direct record rejects stored ${label}.`);
      const approval = await api.approveUiEvidence(repo, config, { graph }, { findings: [] }, { apply: true });
      ok(approval.exitCode === 2 && approval.errors.some((e) => e.code === code), `Direct approval rejects stored ${label}.`);
      const current = await api.validateCurrentApproval(repo, config, { graph }, { findings: [] });
      ok(current.errors.some((e) => e.code === code), `Direct audit rejects stored ${label}.`);
    }
    assert.deepEqual(await fs.readFile(path.join(repo, config.runtimeEvidenceReport)), evidenceBytes);
    assert.deepEqual(await fs.readFile(path.join(repo, config.approvalReport)), sentinel);
  }
  await fs.writeFile(path.join(repo, config.taskContractReport), original);
  await fs.rm(path.join(repo, config.runtimeEvidenceReport)); await fs.rm(path.join(repo, config.approvalReport));
}

export async function testVisualVerdictBoundaries({ repo, file, ok }) {
  const reference = await file('artifacts/verdict-reference.png', 'reference bytes');
  const current = await file('artifacts/verdict-current.png', 'current bytes');
  const comparison = await file('artifacts/verdict-diff.png', 'comparison bytes');
  const observation = { dimension: 'visual', method: 'visual_comparison', surfaceIds: ['surface.home'], state: 'default',
    viewportOrDevice: '1280x800', appearance: 'light', locale: 'en', referenceEvidence: reference.path, referenceSha256: reference.sha256,
    currentEvidence: current.path, currentSha256: current.sha256, diffEvidence: comparison.path, diffSha256: comparison.sha256 };
  const verdict = { schemaVersion: 1, status: 'pass', bindings: { reference: reference.sha256, current: current.sha256, comparison: comparison.sha256 },
    scope: { surfaceIds: observation.surfaceIds, state: observation.state, viewportOrDevice: observation.viewportOrDevice, appearance: 'light', locale: 'en' },
    contradictions: [], checks: Object.fromEntries(['composition', 'typography', 'identity_assets', 'material', 'system_boundary'].map((key) => [key, 'pass'])),
    largestResidual: 'Fixture-only residual.', nextRepairHypothesis: 'Inspect real pixels separately.' };
  for (const field of ['largestResidual', 'nextRepairHypothesis']) {
    const broken = structuredClone(verdict); broken[field] = { toString: null };
    const binding = await file('artifacts/verdict.json', broken);
    const result = await validateUiEvidenceArtifacts(repo, { observations: [{ ...observation, verdictEvidence: binding.path, verdictSha256: binding.sha256 }] });
    ok(result.some((e) => e.code === 'visual_verdict_reasoning_missing' && e.field === field), `Hash-bound verdict rejects non-text ${field}.`);
  }
  const invalidRow = structuredClone(verdict); invalidRow.checks.composition = { toString: null };
  const rowBinding = await file('artifacts/verdict.json', invalidRow);
  const rowResult = await validateUiEvidenceArtifacts(repo, { observations: [{ ...observation, verdictEvidence: rowBinding.path, verdictSha256: rowBinding.sha256 }] });
  ok(rowResult.some((e) => e.code === 'visual_review_row_not_passed' && e.row === 'composition'), 'Malformed review rows return diagnostics without coercion.');
  const binding = await file('artifacts/verdict.json', verdict);
  const valid = { observations: [{ ...observation, verdictEvidence: binding.path, verdictSha256: binding.sha256 }] };
  ok((await validateUiEvidenceArtifacts(repo, valid)).length === 0, 'Valid hash-bound verdict remains accepted.');
  await file(current.path, 'tampered current bytes');
  ok((await validateUiEvidenceArtifacts(repo, valid)).some((e) => e.code === 'evidence_artifact_hash_mismatch'), 'Changed artifacts still invalidate the verdict binding.');
}
