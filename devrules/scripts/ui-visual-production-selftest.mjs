#!/usr/bin/env node
import assert from 'node:assert/strict';
import { testEvidenceBoundaries, testVisualVerdictBoundaries } from './devrules-lib/ui/evidence-boundary-test-support.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validateVisualProduction, validateVisualProductionContinuity, visualProductionDigest } from './devrules-lib/ui/visual-production.mjs';
import { validateVisualProductionArtifacts } from './devrules-lib/ui/visual-production-artifacts.mjs';
import { validateTaskEvidence } from './devrules-lib/ui/task-evidence.mjs';
import { runUiCommand } from './devrules-lib/ui-command.mjs';
import { simpleControlVisualPlan, rasterFixture } from './ui-visual-production-test-support.mjs';

import { validateSchemaValue } from './devrules-lib/schema-validate.mjs';
import { activateUiTask, taskContractDigest, validateUiTaskContract, validateTaskContractContinuity, readUiTaskContext, compileUiTaskContract as compileLegacyContract } from './devrules-lib/ui/task-contract.mjs';
import { compileUiTaskContract as compileClassifiedContract } from './devrules-lib/ui/task-contract-classified.mjs';

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'ui-visual-production-'));
let assertions = 0;
const ok = (condition, message) => { assert(condition, message); assertions += 1; };
const has = (errors, code) => errors.some((error) => error.code === code);
const hash = (bytes) => `sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
async function file(relative, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));
  await fs.mkdir(path.dirname(path.join(repo, relative)), { recursive: true });
  await fs.writeFile(path.join(repo, relative), bytes);
  return { path: relative, sha256: hash(bytes) };
}
function task(surfaceId = 'surface.home') {
  return {
    schemaVersion: 1, taskId: 'visual-production-test', status: 'active',
    objective: 'Let a visitor inspect a ceramic object and open its detail view.',
    userRole: 'visitor', primaryTask: 'Inspect an object and open its details.',
    scope: { surfaceIds: [surfaceId], sourcePaths: ['src/App.tsx'] },
    constraints: Object.fromEntries(['mustPreserve', 'mustRemove', 'mustAdd', 'mustNot', 'mustChange', 'locked', 'terminology', 'productFacts'].map((key) => [key, []])),
    informationArchitecture: { purpose: 'Inspect an object.', hierarchy: ['object', 'title', 'details action'], primaryActions: ['open details'], secondaryActions: [] },
    visualDirection: 'An object-led composition with quiet controls.',
    motion: { material: false, requirements: [], reducedMotion: 'Static composition.' },
    targets: [{ platform: 'web', viewportOrDevice: '1280x800', states: ['default'], runtimeIdentityRequired: true }],
    acceptanceCriteria: [{ id: 'object-quality', statement: 'The object retains its material and silhouette.', evidenceDimensions: ['visual'], constraintRefs: [] }],
    regressionRisks: [], feedbackLedger: [], variants: { required: false }, review: { independentReviewRequired: true },
    visualProduction: simpleControlVisualPlan([surfaceId]),
  };
}
function complexTask() {
  const current = task();
  Object.assign(current.visualProduction.regions[0], {
    id: 'ceramic-object', role: 'core-asset', visualDemand: 'complex', route: 'generated-image',
    appearance: 'An irregular glazed ceramic vessel with believable thickness, textured glaze and soft studio light.',
    tool: 'image generation fixture', provenance: 'Locally generated fixture asset, no external source.',
    reason: 'The object has one fixed camera angle; an image can preserve silhouette and material without a runtime 3D engine.',
    acceptance: ['Irregular silhouette, ceramic thickness and glaze remain visible at target size.'],
  });
  return current;
}
async function sampleFor(current) {
  const png = rasterFixture(1280, 800);
  const asset = await file('assets/object.png', png);
  const render = await file('artifacts/current.png', png);
  const region = current.visualProduction.regions[0];
  return {
    schemaVersion: 1, regionId: region.id, planDigest: visualProductionDigest(current),
    surfaceId: region.surfaceId, platform: 'web', capture: { viewportWidth: 1280, viewportHeight: 800, pixelRatio: 1 }, viewportOrDevice: '1280x800', state: 'default',
    status: 'pass', routeDecision: 'retain', placeholderAbsent: true, remainingDefects: [],
    reviewMethod: 'rendered-inspection', reviewer: 'integrity-test-fixture',
    routeReason: 'Fixture only: exercises binding and rejection rules, not perceived quality.',
    authority: { kind: 'brief', description: current.visualProduction.brief }, asset, render,
    production: { route: region.route, tool: region.tool, operation: 'Generated local test raster fixture.', output: asset },
    checks: Object.fromEntries(['subject', 'material', 'composition', 'integration'].map((key) => [key, { status: 'pass', observation: 'Fixture declaration for contract validation only.' }])),
  };
}
async function bindSample(current, sample) {
  current.visualProduction.regions[0].sample = await file('artifacts/sample.json', sample);
}
try {
  const simple = task();
  ok(validateVisualProduction(simple, { required: true }).length === 0, 'Ordinary controls must not require generated assets or 3D.');
  const missing = task(); delete missing.visualProduction;
  ok(has(validateVisualProduction(missing, { required: true }), 'ui_visual_production_missing'), 'No decision cannot pass activation.');
  for (const plan of [null, false, [], {}, { schemaVersion: 1, regions: [null] }, { schemaVersion: 1, regions: 'wrong' }]) {
    const current = task(); current.visualProduction = plan;
    ok(validateVisualProduction(current, { required: true }).length > 0, 'Malformed plans must fail without throwing.');
    visualProductionDigest(current);
  }
  const cases = [
    ['ui_visual_complex_geometry_substitute', (p) => { p.regions[0].route = 'native-geometry'; }],
    ['ui_visual_placeholder_forbidden', (p) => { p.regions[0].placeholder = true; }],
    ['ui_visual_tool_not_ready', (p) => { p.regions[0].capability = 'unavailable'; }],
    ['ui_visual_tool_not_ready', (p) => { p.regions[0].capability = 'unverified'; }],
    ['ui_visual_spatial_route_mismatch', (p) => { p.regions[0].behavior = 'spatial-interactive'; }],
    ['ui_visual_decision_incomplete', (p) => { p.regions[0].reason = 'replace-with-reason'; }],
    ['ui_visual_placeholder_unknown', (p) => { delete p.regions[0].placeholder; }],
    ['ui_visual_region_id_invalid', (p) => { p.regions.push(structuredClone(p.regions[0])); }],
    ['ui_visual_surface_unclassified', (p) => { p.regions[0].surfaceId = 'not-in-scope'; }],
  ];
  for (const [code, mutate] of cases) {
    const current = complexTask(); mutate(current.visualProduction);
    ok(has(validateVisualProduction(current), code), `Expected ${code}`);
  }
  const unavailableSample = complexTask(); unavailableSample.visualProduction.stage = 'sample';
  unavailableSample.visualProduction.regions[0].capability = 'unavailable';
  ok((await validateVisualProductionArtifacts(repo, unavailableSample)).length === 0, 'Unavailable capability permits planning and sample investigation.');
  ok(has(await validateVisualProductionArtifacts(repo, unavailableSample, { completion: true }), 'ui_visual_sample_not_delivery'), 'Sample phase cannot claim delivery.');
  const prototype = complexTask();
  Object.assign(prototype.visualProduction, { intent: 'technical-prototype', prototypeAuthority: 'renderer-prototype', prototypeExit: 'Replace stand-ins and reclassify before visual acceptance.' });
  prototype.constraints.mustAdd.push({ id: 'renderer-prototype', statement: 'Test the renderer only with implementation stand-ins.', status: 'active', source: 'active-user-request' });
  Object.assign(prototype.visualProduction.regions[0], { route: 'native-geometry', placeholder: true });
  prototype.workProduct = { kind: 'prototype', prototypeFocus: ['implementation'], classificationBasis: 'explicit' };
  ok(validateVisualProduction(prototype).length === 0, 'Explicit implementation prototype may use stand-ins.');
  const unboundPrototype = structuredClone(prototype); unboundPrototype.visualProduction.prototypeAuthority = 'Invented permission';
  ok(has(validateVisualProduction(unboundPrototype), 'ui_visual_prototype_authority_unbound'), 'Prototype authority must resolve to a current user constraint.');
  prototype.workProduct.prototypeFocus.push('look_and_feel');
  ok(has(validateVisualProduction(prototype), 'ui_visual_prototype_unjustified'), 'Look-and-feel prototype cannot escape quality through prototype classification.');
  const current = complexTask();
  ok(has(await validateVisualProductionArtifacts(repo, current), 'ui_visual_artifact_binding_missing'), 'Complex integration requires a sample.');
  const sample = await sampleFor(current); await bindSample(current, sample);
  ok((await validateVisualProductionArtifacts(repo, current)).length === 0, 'Current consistent sample permits integration.');
  const evidence = { observations: [{ dimension: 'visual', result: 'pass', platform: 'web', surfaceIds: current.scope.surfaceIds, state: sample.state, viewportOrDevice: sample.viewportOrDevice, evidence: sample.render.path, evidenceSha256: sample.render.sha256 }] };
  ok((await validateVisualProductionArtifacts(repo, current, { evidence, completion: true })).length === 0, 'Final observation must bind exact reviewed pixels.');
  const multiTarget = structuredClone(current); multiTarget.targets.push({ platform: 'web', viewportOrDevice: '390x844', states: ['default'] });
  ok(has(validateTaskEvidence(evidence, multiTarget, { requireCoverage: true, requiredDimensions: ['visual'] }), 'ui_task_target_not_observed'), 'Representative desktop sample cannot replace final mobile coverage in the existing evidence owner.');
  const coveredTargets = structuredClone(evidence); coveredTargets.observations.push({ ...coveredTargets.observations[0], viewportOrDevice: '390x844' });
  ok(!has(validateTaskEvidence(coveredTargets, multiTarget, { requireCoverage: true, requiredDimensions: ['visual'] }), 'ui_task_target_not_observed'), 'Existing final coverage checks every declared target separately.');
  const stale = structuredClone(evidence); stale.observations[0].evidenceSha256 = `sha256:${'0'.repeat(64)}`;
  ok(has(await validateVisualProductionArtifacts(repo, current, { evidence: stale, completion: true }), 'ui_visual_final_capture_unbound'), 'Different final pixels cannot reuse sample approval.');
  for (const [code, mutate] of [
    ['ui_visual_sample_scope_mismatch', (s) => { s.platform = 'ios'; }],
    ['ui_visual_capture_size_mismatch', (s) => { s.capture.pixelRatio = 2; }],
    ['ui_visual_production_chain_unbound', (s) => { s.production.route = 'offline-3d'; }],
    ['ui_visual_sample_rejected', (s) => { s.routeDecision = 'change'; }],
    ['ui_visual_sample_rejected', (s) => { s.remainingDefects = ['Plastic-looking glaze.']; }],
    ['ui_visual_sample_rejected', (s) => { s.placeholderAbsent = false; }],
    ['ui_visual_sample_check_missing', (s) => { s.checks.material.status = 'fail'; }],
    ['ui_visual_sample_check_missing', (s) => { s.checks.material.observation = ''; }],
    ['ui_visual_sample_binding_mismatch', (s) => { s.planDigest = `sha256:${'0'.repeat(64)}`; }],
    ['ui_visual_sample_scope_mismatch', (s) => { s.viewportOrDevice = 'another-device'; }],
    ['ui_visual_reference_binding_mismatch', (s) => { s.authority = { kind: 'reference', artifact: s.asset }; }],
    ['ui_visual_artifact_unsafe', (s) => { s.asset.path = '../outside.png'; }],
    ['ui_visual_artifact_binding_missing', (s) => { s.asset.sha256 = { toString: null }; }],
    ['ui_visual_artifact_binding_missing', (s) => { s.render.sha256 = { toString: null }; }],
    ['ui_visual_sample_scope_mismatch', (s) => { s.viewportOrDevice = { toString: null }; }],
  ]) {
    const bad = structuredClone(sample); mutate(bad); await bindSample(current, bad);
    ok(has(await validateVisualProductionArtifacts(repo, current), code), `Expected artifact rejection ${code}`);
  }
  const fake = structuredClone(sample); fake.asset = await file('assets/fake.txt', 'I claim to be a model'); fake.production.output = fake.asset;
  await bindSample(current, fake);
  ok(has(await validateVisualProductionArtifacts(repo, current), 'ui_visual_asset_type_mismatch'), 'Text cannot masquerade as a generated image.');
  const tiny = structuredClone(sample); tiny.render = await file('artifacts/tiny.png', rasterFixture(1, 1)); await bindSample(current, tiny);
  ok(has(await validateVisualProductionArtifacts(repo, current), 'ui_visual_capture_size_mismatch'), 'One pixel cannot stand in for the declared viewport.');
  const wrongPlatform = structuredClone(evidence); wrongPlatform.observations[0].platform = 'ios'; await bindSample(current, sample);
  ok(has(await validateVisualProductionArtifacts(repo, current, { evidence: wrongPlatform, completion: true }), 'ui_visual_final_capture_unbound'), 'Final evidence cannot cross platform boundaries.');
  const offline = complexTask(); offline.visualProduction.regions[0].route = 'offline-3d';
  const offlineSample = await sampleFor(offline); await bindSample(offline, offlineSample);
  ok(has(await validateVisualProductionArtifacts(repo, offline), 'ui_visual_3d_source_missing'), '3D production needs the actual scene source.');
  offlineSample.production.sourceArtifacts = [{ kind: 'scene', ...fake.asset }]; await bindSample(offline, offlineSample);
  ok(has(await validateVisualProductionArtifacts(repo, offline), 'ui_visual_3d_source_invalid'), 'Text cannot masquerade as a scene.');
  const scene = await file('assets/scene.obj', 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
  offlineSample.production.sourceArtifacts = [{ kind: 'model', ...scene }]; await bindSample(offline, offlineSample);
  ok((await validateVisualProductionArtifacts(repo, offline)).length === 0, 'A bound supported source and render establish structural production evidence, not realism.');
  const sceneKit = await file('assets/scene.scn', Buffer.from('bplist00\0SCNScene\0SCNNode\0SCNGeometry'));
  offlineSample.production.sourceArtifacts = [{ kind: 'scene', ...sceneKit }]; await bindSample(offline, offlineSample);
  ok((await validateVisualProductionArtifacts(repo, offline)).length === 0, 'A bound SceneKit archive is accepted as a supported native 3D source.');
  const realtime = structuredClone(offline); realtime.visualProduction.regions[0].route = 'realtime-3d';
  realtime.visualProduction.regions[0].behavior = 'spatial-interactive';
  const realtimeSample = await sampleFor(realtime); realtimeSample.production.sourceArtifacts = [{ kind: 'model', ...scene }];
  realtimeSample.asset = fake.asset; realtimeSample.production.output = fake.asset; await bindSample(realtime, realtimeSample);
  ok(has(await validateVisualProductionArtifacts(repo, realtime), 'ui_visual_asset_type_mismatch'), 'Realtime output also cannot be arbitrary text beside a legitimate source.');
  realtimeSample.asset = scene; realtimeSample.production.output = scene; await bindSample(realtime, realtimeSample);
  ok((await validateVisualProductionArtifacts(repo, realtime)).length === 0, 'A bound runtime model passes artifact structure; interaction remains independently required.');
  await bindSample(current, sample);
  await file(sample.asset.path, 'changed asset bytes');
  ok(has(await validateVisualProductionArtifacts(repo, current), 'ui_visual_artifact_stale'), 'Replacing the model/image invalidates sample acceptance.');
  const changed = structuredClone(current); changed.visualProduction.regions[0].appearance = 'A different object.';
  ok(visualProductionDigest(current) !== visualProductionDigest(changed), 'Appearance changes invalidate production bindings.');
  const dropped = structuredClone(current); delete dropped.visualProduction;
  ok(has(validateVisualProductionContinuity(current, dropped), 'ui_visual_plan_dropped'), 'Same task cannot discard the visual contract.');
  const downgraded = structuredClone(current); downgraded.visualProduction.regions[0].visualDemand = 'simple';
  ok(has(validateVisualProductionContinuity(current, downgraded), 'ui_visual_intent_change_unexplained'), 'Failed complex demand cannot silently become simple.');

  for (const mutate of [
    (p) => { p.regions[0].route = 'offline-3d'; }, (p) => { p.regions[0].capability = 'unavailable'; },
    (p) => { p.regions[0].acceptance = ['A lesser requirement.']; }, (p) => { p.brief = 'Different authority'; },
    (p) => { p.stage = 'sample'; },
  ]) {
    const revised = structuredClone(current); mutate(revised.visualProduction);
    ok(has(validateVisualProductionContinuity(current, revised), 'ui_visual_intent_change_unexplained'), 'Semantic decision changes and stage regression need an explanation.');
  }
  const schema = JSON.parse(await fs.readFile(new URL('../templates/devrules/ui-task-contract.schema.json', import.meta.url), 'utf8'));
  ok(validateSchemaValue(simple.visualProduction, schema.properties.visualProduction, schema).length === 0, 'The real schema resolves its visual-production reference.');
  ok(validateSchemaValue({ ...simple.visualProduction, stage: 'unknown' }, schema.properties.visualProduction, schema).length > 0, 'The schema actually checks visual fields.');

  // Exercise real public contract/activation/approval/audit paths, not imports only.
  await file('package.json', { private: true, dependencies: { react: 'fixture' } });
  await file('src/App.tsx', 'export const App = () => <main><button>Open details</button></main>;');
  const call = (command, options = {}) => runUiCommand(command, { repo, bundleRepo: path.join(repo, '.fixture-bundle-unavailable'), ...options });
  await call('init', { apply: true }); await call('surface', { apply: true });
  const graph = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/product-surface-graph.json'), 'utf8'));
  const surfaceId = graph.nodes.find((node) => node.id !== 'product.root').id;
  const input = task(surfaceId); delete input.visualProduction;
  await file('task.json', input);
  const refused = await call('contract', { input: 'task.json', apply: true });
  ok(refused.exitCode === 2 && has(refused.errors, 'ui_visual_production_missing'), 'Public compilation requires the route decision.');
  input.visualProduction = simpleControlVisualPlan([surfaceId]); await file('task.json', input);
  const compiled = await call('contract', { input: 'task.json', apply: true });
  ok(compiled.exitCode === 0, `Simple contract compiles: ${JSON.stringify(compiled.errors)}`);
  const stored = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), 'utf8'));
  ok(stored.visualProduction.regions[0].route === 'native-geometry', 'Legacy normalization retains the production decision.');
  ok(compiled.visualProductionDigest === visualProductionDigest(stored), 'Public digest matches the persisted contract.');
  const classified = structuredClone(input);
  classified.taskId = 'classified-visual-production-test';
  classified.workProduct = { kind: 'product_increment', prototypeFocus: [], maturity: 'evaluable', exposure: 'local_only', dataMode: 'fixture', classificationBasis: 'explicit', revisionReason: '' };
  classified.surfacePolicies = [{ surfaceId, lane: 'product', audiences: ['consumer'], technicalDetailPolicy: 'hidden', exposure: 'local_only', dataMode: 'fixture', visibleProductObjects: ['ceramic object'], hiddenImplementationConcepts: ['api-route'], classificationBasis: 'explicit', revisionReason: '' }];
  classified.completionClaim = { requested: 'affected_surface_runtime_verified', rationale: 'Inspect the ceramic image and open its material details on the current target.' };
  await file('classified-task.json', classified);
  const classifiedResult = await call('contract', { input: 'classified-task.json', apply: true });
  ok(classifiedResult.exitCode === 0, `Classified contract compiles: ${JSON.stringify(classifiedResult.errors)}`);
  const classifiedStored = JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), 'utf8'));
  ok(classifiedStored.visualProduction.regions[0].route === 'native-geometry', 'Classified normalization retains the production decision.');
  ok(classifiedResult.visualProductionDigest === visualProductionDigest(classifiedStored), 'Classified plan digest uses the persisted normalized contract.');
  // Sample JSON is a separate persisted boundary from the outer task contract.
  // A fresh outer digest must not let malformed sample fields crash activation.
  await file('sample-activation.json', { skillUsage: {} });
  for (const contract of [stored, classifiedStored]) for (const field of ['asset', 'render', 'viewportOrDevice']) {
    const candidate = structuredClone(contract);
    candidate.visualProduction = complexTask().visualProduction;
    candidate.visualProduction.regions[0].surfaceId = surfaceId;
    const badSample = await sampleFor(candidate);
    if (field === 'viewportOrDevice') badSample[field] = { toString: null };
    else badSample[field].sha256 = { toString: null };
    await bindSample(candidate, badSample);
    candidate.taskContractDigest = taskContractDigest(candidate);
    const saved = await file('devrules/reports/ui/task-contract.json', candidate);
    const activation = await call('activate', {
      input: 'sample-activation.json', apply: true,
      statePath: path.join(repo, '.no-skill-state.json'),
      env: { ...process.env, DEVRULES_SKILLS_ROOT: path.join(repo, '.no-skills') },
    });
    const expected = field === 'viewportOrDevice' ? 'ui_visual_sample_scope_mismatch' : 'ui_visual_artifact_binding_missing';
    ok(activation.exitCode === 2 && has(activation.errors, expected), 'Public activation returns the field rejection, not a conversion exception.');
    ok(hash(await fs.readFile(path.join(repo, saved.path))) === saved.sha256, 'Rejected activation preserves the saved contract bytes.');
  }
  await file('devrules/reports/ui/task-contract.json', classifiedStored);
  await testEvidenceBoundaries({ repo, file, call, graph, contracts: [stored, classifiedStored], ok });
  await testVisualVerdictBoundaries({ repo, file, ok });
  const malformedContracts = [
    ['non-numeric schema', (value) => { value.schemaVersion = { toString: null }; }],
    ['targets object', (value) => { value.targets = {}; }],
    ['null target', (value) => { value.targets = [null]; }],
    ['target states object', (value) => { value.targets[0].states = {}; }],
    ['constraint group object', (value) => { value.constraints.mustPreserve = {}; }],
    ['null feedback', (value) => { value.feedbackLedger = [null]; }],
    ['feedback references object', (value) => { value.feedbackLedger = [{ id: 'feedback', statement: 'Keep detail.', constraintRefs: {} }]; }],
    ['criterion dimensions object', (value) => { value.acceptanceCriteria[0].evidenceDimensions = {}; }],
    ['null interaction', (value) => { value.interactionContracts = [null]; }],
    ['interaction surfaces object', (value) => { value.interactionContracts = [{ id: 'open', kind: 'direct-control', owner: 'detail', surfaceIds: {} }]; }],
    ['motion requirements object', (value) => { value.motion.requirements = {}; }],
    ['variant axes object', (value) => { value.variants.requiredDifferentiationAxes = {}; }],
    ['non-text objective', (value) => { value.objective = { toString: null }; }],
    ['non-text requested claim', (value) => { value.completionClaim = { requested: { toString: null } }; }],
    ['non-text visual hash', (value) => { value.visualProduction.reference = { path: 'ref.png', sha256: { toString: null } }; }],
  ];
  const contractBytes = await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'));
  const protectedReceipts = ['activation.json', 'runtime-evidence.json', 'approval.json'];
  const receiptBytes = Buffer.from('{"fixture":"prior-receipt-bytes"}\n');
  for (const name of protectedReceipts) await file(`devrules/reports/ui/${name}`, receiptBytes);
  await file('contract-evidence.json', { schemaVersion: 1, observations: [], semanticChecks: [] });
  for (const [label, mutate] of malformedContracts) {
    for (const source of [input, classified]) {
      const malformed = structuredClone(source); mutate(malformed);
      await file('contract-input.json', malformed);
      const rejected = await call('contract', { input: 'contract-input.json', apply: true });
      ok(rejected.exitCode === 2 && has(rejected.errors, 'ui_contract_shape_invalid'), `Compilation rejects ${label} for both contract modes.`);
      const compile = source === input ? compileLegacyContract : compileClassifiedContract;
      const direct = await compile(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'contract-input.json', apply: true });
      ok(direct.exitCode === 2 && has(direct.errors, 'ui_contract_shape_invalid'), `Direct compilation rejects ${label}.`);
      assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json')), contractBytes);
    }
    for (const source of [stored, classifiedStored]) {
      const malformed = structuredClone(source); mutate(malformed); malformed.taskContractDigest = taskContractDigest(malformed);
      await file('devrules/reports/ui/task-contract.json', malformed);
      ok(has(validateUiTaskContract(malformed, graph), 'ui_contract_shape_invalid'), `Direct validation rejects saved ${label}.`);
      ok(has(validateTaskContractContinuity(malformed, source), 'ui_contract_shape_invalid'), `Continuity rejects saved ${label}.`);
      ok(validateTaskContractContinuity(malformed, { ...source, taskId: 'unrelated-task' }).length === 0, 'Continuity only compares the same task.');
      const context = await readUiTaskContext(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, graph);
      ok(has(context.errors, 'ui_contract_shape_invalid') && context.contract === null, `Context rejects saved ${label} before downstream use.`);
      const direct = await activateUiTask(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'contract-evidence.json', apply: true });
      ok(direct.exitCode === 2 && has(direct.errors, 'ui_contract_shape_invalid'), `Direct activation rejects saved ${label}.`);
      for (const command of ['activate', 'evidence', 'approve', 'audit']) {
        const rejected = await call(command, { input: 'contract-evidence.json', apply: true, stage: 'runtime' });
        ok(rejected.exitCode === 2 && has(rejected.errors, 'ui_contract_shape_invalid'), `${command} rejects saved ${label} for both contract modes.`);
        if (command === 'audit') ok(rejected.claimCeiling.maximum === 'implementation_progress', 'Malformed contracts cannot prove completion.');
        assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), 'utf8')), malformed);
        for (const name of protectedReceipts) assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui', name)), receiptBytes);
      }
    }
    await fs.writeFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), contractBytes);
  }
  for (const name of protectedReceipts) await fs.rm(path.join(repo, 'devrules/reports/ui', name));
  for (const source of [input, classified]) {
    const shorthand = structuredClone(source); shorthand.taskId += '-shorthand';
    shorthand.constraints.mustPreserve = ['Keep object details visible.'];
    shorthand.acceptanceCriteria = ['Object details remain visible.'];
    await file('shorthand-task.json', shorthand);
    const accepted = await call('contract', { input: 'shorthand-task.json' });
    ok(accepted.exitCode === 0, `Both contract modes preserve documented string shorthand: ${JSON.stringify(accepted.errors)}`);
    assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json')), contractBytes);
  }
  for (const skillUsage of [{ usedFor: {} }, { usedFor: [{ toString: null }] }, { skillId: { toString: null } }]) {
    await file('invalid-activation.json', { skillUsage });
    await file('devrules/reports/ui/activation.json', receiptBytes);
    const rejected = await call('activate', { input: 'invalid-activation.json', apply: true });
    ok(rejected.exitCode === 2 && has(rejected.errors, 'ui_activation_input_shape_invalid'), 'Activation rejects malformed usage before dispatch.');
    assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui/activation.json')), receiptBytes);
  }
  await fs.rm(path.join(repo, 'devrules/reports/ui/activation.json'));
  const readyPlan = await call('plan', { apply: true });
  ok(readyPlan.agentContext.status === 'ready_for_product_first_implementation', 'Compiled classified context remains ready.');
  const reportNames = ['product-surface-graph.json', 'analysis-report.json', 'execution-plan.json'];
  const planBytes = await Promise.all(reportNames.map((name) => fs.readFile(path.join(repo, 'devrules/reports/ui', name))));
  for (const [label, mutate, expectedCode, rebindTask] of [
    ['stale classification', (value) => { value.workProduct.dataMode = 'sandbox'; }, 'stale_ui_classification_digest', true],
    ['stale contract', (value) => { value.objective += ' with changed scope'; }, 'stale_ui_task_contract_digest', false],
    ['targets object', (value) => { value.targets = {}; }, 'ui_agent_context_shape_invalid', true],
    ['null target', (value) => { value.targets = [null]; }, 'ui_agent_context_shape_invalid', true],
    ['constraint group object', (value) => { value.constraints.mustPreserve = {}; }, 'ui_agent_context_shape_invalid', true],
    ['null constraint', (value) => { value.constraints.mustPreserve = [null]; }, 'ui_agent_context_shape_invalid', true],
    ['null feedback', (value) => { value.feedbackLedger = [null]; }, 'ui_agent_context_shape_invalid', true],
    ['non-text feedback', (value) => { value.feedbackLedger = [{ disposition: 'active', statement: { toString: null } }]; }, 'ui_agent_context_shape_invalid', true],
    ['scope object', (value) => { value.scope.surfaceIds = {}; }, 'ui_agent_context_shape_invalid', true],
    ['non-text objective', (value) => { value.objective = { toString: null }; }, 'ui_agent_context_shape_invalid', true],
    ['non-text surface id', (value) => { value.surfacePolicies[0].surfaceId = { toString: null }; }, 'ui_agent_context_shape_invalid', true],
    ['non-text visual hash', (value) => { value.visualProduction.reference = { path: 'reference.png', sha256: { toString: null } }; }, 'ui_agent_context_shape_invalid', true],
    ['non-text standard hash', (value) => { value.uiRefinement = { schemaVersion: 1, standard: { path: 'standard.md', sha256: { toString: null } } }; }, 'ui_agent_context_shape_invalid', true],
    ['non-text baseline hash', (value) => { value.uiRefinement = { schemaVersion: 1, axes: { consistency: { status: 'sound', observation: 'Baseline inspected.', evidence: [{ path: 'baseline.png', sha256: { toString: null } }] } } }; }, 'ui_agent_context_shape_invalid', true],
    ['null visual region', (value) => { value.visualProduction.regions = [null]; }, 'ui_visual_region_invalid', true],
  ]) {
    const corrupted = structuredClone(classifiedStored); mutate(corrupted);
    if (rebindTask) corrupted.taskContractDigest = taskContractDigest(corrupted);
    await file('devrules/reports/ui/task-contract.json', corrupted);
    const blockedPlan = await call('plan', { apply: true });
    ok(blockedPlan.exitCode === 2 && has(blockedPlan.errors, expectedCode), `Plan rejects ${label}.`);
    ok(blockedPlan.agentContext.status === 'contract_needs_repair', `Plan cannot mark ${label} ready.`);
    assert.deepEqual(await Promise.all(reportNames.map((name) => fs.readFile(path.join(repo, 'devrules/reports/ui', name)))), planBytes);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), 'utf8')), corrupted);
  }
  await file('devrules/reports/ui/task-contract.json', classifiedStored);
  // Raw shape rejection must precede semantic readers and leave stored reports intact.
  const priorContractBytes = await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'));
  for (const [label, mutate, code] of [
    ['prototype focus string', (value) => { value.workProduct.kind = 'prototype'; value.workProduct.prototypeFocus = 'role'; }, 'ui_work_product_focus_input_invalid'],
    ['prototype focus object', (value) => { value.workProduct.kind = 'prototype'; value.workProduct.prototypeFocus = {}; }, 'ui_work_product_focus_input_invalid'],
    ['null surface policy', (value) => { value.surfacePolicies = [null]; }, 'ui_surface_policy_entry_invalid'],
    ['non-array policies', (value) => { value.surfacePolicies = {}; }, 'ui_surface_policy_input_invalid'],
  ]) {
    const malformed = structuredClone(classified); mutate(malformed);
    await file('malformed-task.json', malformed);
    const rejected = await call('contract', { input: 'malformed-task.json', apply: true });
    ok(rejected.exitCode === 2 && has(rejected.errors, code), `Raw ${label} returns its boundary blocker.`);
    ok(rejected.actions.every(({ action }) => action === 'blocked_by_work_product_boundary'), `Raw ${label} performs no report writes.`);
    const direct = await compileClassifiedContract(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'malformed-task.json', apply: true });
    ok(direct.exitCode === 2 && has(direct.errors, code), `Direct classified compilation rejects ${label}.`);
    assert.deepEqual(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json')), priorContractBytes);
    const corrupted = structuredClone(classifiedStored); mutate(corrupted);
    await file('devrules/reports/ui/task-contract.json', corrupted);
    const activation = await activateUiTask(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'contract-evidence.json' });
    ok(activation.exitCode === 2 && has(activation.errors, code), `Direct activation rejects ${label}.`);
    await fs.writeFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), priorContractBytes);
  }
  const malformedEvidence = { schemaVersion: 1, observations: [null], semanticChecks: [] };
  await file('malformed-evidence.json', malformedEvidence);
  const malformedRecord = await call('evidence', { input: 'malformed-evidence.json', apply: true });
  ok(malformedRecord.exitCode === 2 && has(malformedRecord.errors, 'ui_final_observation_shape_invalid'), 'Malformed evidence is rejected before semantic readers.');
  await file('devrules/reports/ui/runtime-evidence.json', malformedEvidence);
  for (const command of ['approve', 'audit']) {
    const blocked = await call(command, { apply: true, stage: 'runtime' });
    ok(blocked.exitCode === 2 && has(blocked.errors, 'ui_final_observation_shape_invalid'), `${command} rejects malformed stored evidence.`);
    if (command === 'audit') ok(blocked.claimCeiling.maximum === 'implementation_progress', 'Malformed proof cannot claim runtime completion.');
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/runtime-evidence.json'), 'utf8')), malformedEvidence);
  }
  await fs.rm(path.join(repo, 'devrules/reports/ui/runtime-evidence.json'));
  const malformedStored = structuredClone(classifiedStored); malformedStored.workProduct.prototypeFocus = {};
  await file('devrules/reports/ui/task-contract.json', malformedStored);
  for (const command of ['activate', 'evidence', 'approve', 'audit']) {
    const blocked = await call(command, { apply: true, stage: 'runtime', input: 'malformed-evidence.json' });
    ok(blocked.exitCode === 2 && has(blocked.errors, 'ui_work_product_focus_input_invalid'), `${command} rejects malformed stored classification.`);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), 'utf8')), malformedStored);
  }
  await fs.writeFile(path.join(repo, 'devrules/reports/ui/task-contract.json'), priorContractBytes);
  const stripped = structuredClone(classified); delete stripped.workProduct; delete stripped.surfacePolicies; delete stripped.completionClaim;
  await file('stripped-task.json', stripped);
  const downgrade = await call('contract', { input: 'stripped-task.json', apply: true });
  ok(has(downgrade.errors, 'ui_classification_history_dropped'), 'Public legacy fallback cannot drop the same task classification.');
  const corrupt = structuredClone(classifiedStored); corrupt.workProduct.kind = 'unsupported'; corrupt.taskContractDigest = taskContractDigest(corrupt);
  await file('devrules/reports/ui/task-contract.json', corrupt); await file('activation.json', { skillUsage: {} });
  const directActivation = await activateUiTask(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'activation.json' });
  ok(has(directActivation.errors, 'stale_ui_classification_digest'), 'Direct exported activation also checks classification integrity.');
  const missingMarkers = structuredClone(classifiedStored); delete missingMarkers.classificationSchemaVersion; delete missingMarkers.classificationEnforcement;
  missingMarkers.taskContractDigest = taskContractDigest(missingMarkers); await file('devrules/reports/ui/task-contract.json', missingMarkers);
  const markerActivation = await activateUiTask(repo, { taskContractReport: 'devrules/reports/ui/task-contract.json' }, { graph }, { input: 'activation.json' });
  ok(has(markerActivation.errors, 'ui_classification_extension_invalid'), 'Stored classification fields cannot bypass validation by deleting their enforcement markers.');
  await file('devrules/reports/ui/task-contract.json', classifiedStored);
  const planned = await call('plan');
  ok(planned.agentContext.visualProduction.regions[0].route === 'native-geometry', 'Public planning context exposes the production route.');
  // Tampering with a persisted contract must not bypass later boundaries.
  delete stored.visualProduction; await file('devrules/reports/ui/task-contract.json', stored);
  const activated = await call('activate', { input: 'unused.json', apply: true });
  ok(has(activated.errors, 'ui_visual_production_missing'), 'Activation rechecks missing decisions before Skill invocation.');
  const approved = await call('approve', { apply: true });
  ok(has(approved.errors, 'ui_visual_production_missing'), 'Approval rechecks visual production even with absent/stale other evidence.');
  const audited = await call('audit', { stage: 'runtime' });
  ok(has(audited.errors, 'ui_visual_production_missing'), 'Runtime audit cannot retain an earlier claim without a production plan.');
  console.log(`ui visual production selftest: PASS (${assertions} behavioral assertions; artifact fixtures are not aesthetic proof)`);
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}
