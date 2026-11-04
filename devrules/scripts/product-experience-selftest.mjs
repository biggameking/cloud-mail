#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createSelftestHarness } from './devrules-lib/project-lifecycle-control/selftest-harness.mjs';
import { runExperienceAction, currentExperienceDecision, readExperienceState } from './devrules-lib/product-experience/store.mjs';
import { evaluateReview } from './devrules-lib/product-experience/evaluation.mjs';
import { validateContract } from './devrules-lib/product-experience/contract.mjs';
import { applyExperienceDecision } from './devrules-lib/product-experience/lifecycle.mjs';

const h = await createSelftestHarness();
const contract = {
  schemaVersion: 1, initiativeId: 'expense-user-outcome',
  intent: { user: 'A person recording everyday expenses', context: 'Record lunch and correct its amount', task: 'Record 23, change to 28, revisit and check the monthly total', nonGoals: ['Financial advice'] },
  outcomes: [{ id: 'expense', userResult: 'A corrected expense remains available and is included once in the monthly total', sourceRef: 'docs/PRD.md' }],
  criteria: [{ id: 'persistent-expense', outcomeId: 'expense', claim: 'Revisiting shows amount 28 and monthly total 28', method: 'interaction', blocking: true }],
  phases: [{ id: 'core', criterionIds: ['persistent-expense'], repairCapabilityId: 'product.lifecycle-assessment', expansionCapabilityIds: ['product.acceptance'] }, { id: 'renamed-phase', criterionIds: ['persistent-expense'], repairCapabilityId: 'product.lifecycle-assessment', expansionCapabilityIds: ['product.acceptance'] }],
};
const run = (action, input, apply = true) => runExperienceAction(h.project, action, input, { apply });
let serial = 0;
async function prepare(phaseId = 'core') {
  const r = await run('prepare', { phaseId, producerId: 'builder', candidate: { id: `candidate-${++serial}`, entry: 'http://127.0.0.1/expenses', environment: 'local test', sourcePaths: ['src/app.js'] } });
  const packet = JSON.stringify(r.packet);
  assert.doesNotMatch(packet, /sourcePaths|producerId|persistent-expense|"criteria"|implementationHints/);
  return r.roundId;
}
async function observe(roundId, result, observer = 'independent-user') {
  const relative = `.devrules/trace-${serial}.txt`;
  await fs.writeFile(path.join(h.project, relative), `Observed round ${serial}: enter 23; save; edit to 28; revisit; actual result=${result}\n`);
  return run('observe', { roundId, observer: { id: observer, transportRef: 'native-test:independent-observer' }, journeys: [{ outcomeId: 'expense', result, actions: ['Entered 23 and saved', 'Changed amount to 28', 'Revisited the list and monthly summary'], observed: result === 'passed' ? 'Both displayed 28' : 'The saved expense disappeared on revisit', artifacts: [{ path: relative, kind: 'interaction' }] }] });
}
function review(roundId, result, extra = {}) {
  return run('review', { roundId, reviewer: { id: 'independent-user', transportRef: 'native-test:independent-observer' }, criteria: [{ criterionId: 'persistent-expense', validity: 'adequate', counterexample: 'A success toast could appear while the entry is lost; revisit and monthly readback detect this.', reason: 'The observation checks persistence and aggregation through the user interface.', result }], resolutions: [], ...extra });
}
try {
  const commit = await h.setup();
  assert.equal(await currentExperienceDecision(h.project), null, 'unconfigured projects retain existing behavior');
  await h.command('adopt', { apply: true });
  const artifact = await h.writeArtifact('assessment', { schemaVersion: 1, recordType: 'project-lifecycle-assessment-receipt', status: 'passed', sourceCommit: commit, observedOutcome: 'Existing phase assessed.' });
  await h.command('record', { apply: true, capability: 'product.lifecycle-assessment', artifact });
  const before = await h.command('plan', { target: 'software.release-candidate', apply: true });
  assert.ok(before.plan.nextTaskIds.includes('lifecycle:product.acceptance'));
  assert.ok(before.plan.nextTaskIds.includes('lifecycle:repository.full-audit'));

  await run('init', contract, false);
  assert.equal(await currentExperienceDecision(h.project), null, 'dry-run does not create state');
  await assert.rejects(run('init', { ...contract, outcomes: [...contract.outcomes, { id: 'forgotten-user-result', userResult: 'A required result missing from the proposed criteria', sourceRef: 'docs/PRD.md' }] }), /every anchored user outcome/, 'an anchored outcome cannot silently disappear from criterion coverage');
  await run('init', contract);
  await assert.rejects(run('init', { ...contract, intent: { ...contract.intent, task: 'Only display a success toast' } }), /silently replace/);
  let round = await prepare();
  await assert.rejects(observe(round, 'passed', 'builder'), /producer/);
  await assert.rejects(review(round, 'passed'), /sealed first-use/);
  await observe(round, 'failed');
  const rewritten = structuredClone((await readExperienceState(h.project)).rounds.at(-1).observation);
  rewritten.journeys[0].result = 'passed';
  await assert.rejects(run('observe', rewritten), /sealed/);
  const falsePass = await review(round, 'passed');
  assert.equal(falsePass.decision.status, 'changes-required', 'developer green tests cannot overrule observed data loss');
  assert.ok(falsePass.decision.openFindings[0].reasons.includes('first-use-counterevidence'));
  const failedRound = round;
  const plan = (await h.command('plan', { target: 'software.release-candidate' })).plan;
  assert.ok(!plan.nextTaskIds.includes('lifecycle:product.acceptance'), 'dependent expansion is withheld');
  assert.ok(plan.nextTaskIds.includes('lifecycle:product.experience-review'), 'repair is dispatchable');
  assert.ok(plan.nextTaskIds.includes('lifecycle:repository.full-audit'), 'independent audit remains dispatchable');
  const decision = await currentExperienceDecision(h.project);
  assert.throws(() => applyExperienceDecision(plan, { ...decision, contract: { ...contract, phases: contract.phases.map((phase) => ({ ...phase, repairCapabilityId: 'typo.owner' })) } }), /registered safe/);
  assert.throws(() => applyExperienceDecision(plan, { ...decision, contract: { ...contract, phases: contract.phases.map((phase) => ({ ...phase, expansionCapabilityIds: ['typo.expansion'] })) } }), /unknown expansion/);
  assert.throws(() => validateContract({ ...contract, phases: contract.phases.map((phase, index) => ({ ...phase, repairCapabilityId: index ? 'another.owner' : phase.repairCapabilityId })) }), /share one/);
  const registry = new Map(plan.tasks.map((task) => [task.capabilityId, task]));
  const unrelated = { ...plan, complete: true, tasks: plan.tasks.filter((task) => task.capabilityId === 'product.lifecycle-assessment'), nextTaskIds: [] };
  assert.equal(applyExperienceDecision(unrelated, decision, registry).complete, true, 'a known future expansion outside this target does not block unrelated completion');
  const repairFingerprint = plan.tasks.find((task) => task.capabilityId === 'product.experience-review').attemptFingerprint;
  const dispatch = await h.command('advance', { apply: true, limit: 1 });
  assert.deepEqual(dispatch.selectedTaskIds, ['lifecycle:product.experience-review'], 'the actual scheduler dispatches the experience repair');
  const packet = JSON.parse(await fs.readFile(path.join(h.project, '.devrules/project-lifecycle/dispatch/product.experience-review.json')));
  assert.equal(packet.executionIntent, 'repair');
  assert.ok(packet.instruction.some((item) => item.includes('Do not import a generic lifecycle pass')));
  const handoff = await h.command('handoff');
  assert.match(handoff.markdown, /Do not import a generic lifecycle pass/);
  const adoptedAgain = await h.command('adopt', { apply: true });
  assert.equal(adoptedAgain.complete, false, 're-adoption cannot erase experience failure');
  const rerecorded = await h.command('record', { apply: true, capability: 'product.lifecycle-assessment', artifact });
  assert.equal(rerecorded.complete, false, 're-importing an unrelated green receipt cannot erase experience failure');

  round = await prepare('renamed-phase');
  await observe(round, 'failed');
  const repeated = await review(round, 'failed');
  assert.equal(repeated.decision.progress.driftReviewRequired, true, 'renaming phase and candidate does not hide no-product-gain rounds');
  const plan2 = (await h.command('plan', { target: 'software.release-candidate' })).plan;
  assert.equal(plan2.tasks.find((task) => task.capabilityId === 'product.experience-review').attemptFingerprint, repairFingerprint, 'report/candidate/phase churn does not reopen a dispatch budget');
  const repeatedRound = round;

  round = await prepare();
  await observe(round, 'passed');
  const unresolved = await review(round, 'passed');
  assert.equal(unresolved.decision.status, 'changes-required', 'a later green observation cannot silently erase old counterevidence');
  assert.equal(unresolved.decision.action, 'review', 'a currently passing journey with unresolved historical findings needs explicit review rather than speculative repair');

  round = await prepare();
  await observe(round, 'passed');
  const accepted = await review(round, 'passed', { resolutions: [failedRound, repeatedRound].map((roundId) => ({ roundId, criterionId: 'persistent-expense', change: 'Corrected storage handling; fresh revisit trace now shows the retained entry and total.' })) });
  assert.equal(accepted.decision.status, 'accepted', 'fresh observed correction explicitly resolves the prior failure');
  assert.deepEqual(accepted.decision.progress.gained, ['persistent-expense']);
  assert.ok((await h.command('plan', { target: 'software.release-candidate' })).plan.nextTaskIds.includes('lifecycle:product.acceptance'), 'dependent work resumes after reobservation');

  round = await prepare();
  await observe(round, 'failed');
  const regression = await review(round, 'failed');
  assert.equal(regression.decision.progress.regressionEpoch, 1);
  const regressionPlan = (await h.command('plan', { target: 'software.release-candidate' })).plan;
  assert.notEqual(regressionPlan.tasks.find((task) => task.capabilityId === 'product.experience-review').attemptFingerprint, repairFingerprint, 'a proven capability regressing gets a new bounded correction attempt');
  assert.ok((await h.command('advance', { apply: true, limit: 1 })).selectedTaskIds.includes('lifecycle:product.experience-review'), 'the scheduler actually dispatches the later regression');
  const regressionRound = round;
  round = await prepare(); await observe(round, 'passed');
  await review(round, 'passed', { resolutions: [{ roundId: regressionRound, criterionId: 'persistent-expense', change: 'Reobserved repair of the later regression.' }] });

  round = await prepare();
  await observe(round, 'passed');
  const weak = await review(round, 'passed', { criteria: [{ criterionId: 'persistent-expense', validity: 'inadequate', counterexample: 'A success toast does not prove the entry survives revisit.', reason: 'The proposed acceptance only checked a toast.', result: 'passed' }] });
  assert.equal(weak.decision.status, 'changes-required', 'criterion validity is independent from reported compliance');
  const weakRound = round;
  const amendment = { roundId: round, reviewer: { id: 'independent-user', transportRef: 'native-test:criterion-review' }, criterionId: 'persistent-expense', claim: 'After a fresh revisit, the retained amount and monthly aggregate both equal 28', method: 'interaction', reason: 'Express the required revisit readback explicitly; preserve the original user result.', sourceRef: 'docs/PRD.md' };
  await assert.rejects(run('revise', { ...amendment, sourceRef: 'new-unapproved-product' }), /original requirement/);
  await run('revise', amendment);
  round = await prepare();
  const amendedRound = (await readExperienceState(h.project)).rounds.at(-1);
  assert.equal(amendedRound.criteria[0].claim, amendment.claim);
  await observe(round, 'passed');
  const restored = await review(round, 'passed', { resolutions: [{ roundId: weakRound, criterionId: 'persistent-expense', change: 'Revised the inadequate measurement and reobserved the required unchanged user outcome.' }] });
  assert.equal(restored.decision.status, 'accepted');
  assert.deepEqual(restored.decision.progress.gained, [], 'restoring a previously proven capability is not new net product gain');

  const state = await readExperienceState(h.project);
  const originalTrace = await fs.readFile(path.join(h.project, '.devrules/trace-1.txt'));
  await fs.writeFile(path.join(h.project, '.devrules/trace-1.txt'), 'rewritten as passed');
  await assert.rejects(run('status', null), /evidence changed/, 'rewritten historical counterevidence invalidates acceptance');
  const damagedPlan = (await h.command('plan', { target: 'software.release-candidate' })).plan;
  assert.equal(damagedPlan.experience.evidenceIntegrity, 'changed');
  assert.ok(damagedPlan.nextTaskIds.includes('lifecycle:repository.full-audit'), 'raw evidence damage does not halt independent work');
  assert.ok(!damagedPlan.nextTaskIds.includes('lifecycle:product.acceptance'));
  await fs.writeFile(path.join(h.project, '.devrules/trace-1.txt'), originalTrace);
  assert.equal((await readExperienceState(h.project)).rounds.length, state.rounds.length);
  await fs.writeFile(path.join(h.project, 'src/app.js'), 'export const changed = true;\n');
  assert.equal((await currentExperienceDecision(h.project)).status, 'review-required', 'changed product cannot reuse old acceptance');
  await assert.rejects(run('status', null), /evidence changed/);

  await assert.rejects(run('prepare', { phaseId: 'core', producerId: 'builder', candidate: { id: 'escape', entry: 'local', environment: 'test', sourcePaths: ['../outside'] } }), /repository-relative/);
  await fs.symlink(path.join(h.project, 'src/app.js'), path.join(h.project, 'link.js'));
  await assert.rejects(run('prepare', { phaseId: 'core', producerId: 'builder', candidate: { id: 'link', entry: 'local', environment: 'test', sourcePaths: ['link.js'] } }), /symlink/);
  round = await prepare();
  await assert.rejects(prepare(), /finish the current independent review/, 'unchanged source cannot reopen a pending round');
  await observe(round, 'failed');
  const interruptedRound = round;
  await fs.writeFile(path.join(h.project, 'src/app.js'), 'export const fixed = true;\n');
  round = await prepare();
  assert.ok((await readExperienceState(h.project)).rounds.find((item) => item.id === interruptedRound).invalidated);
  await observe(round, 'passed');
  const interruptedPass = await review(round, 'passed');
  assert.equal(interruptedPass.decision.status, 'changes-required', 'a build change retains already observed negative evidence');
  round = await prepare();
  await observe(round, 'passed');
  const resumed = await review(round, 'passed', { resolutions: [{ roundId: interruptedRound, criterionId: 'persistent-expense', change: 'The candidate changed during first use; the new candidate was independently reobserved and the prior failure resolved.' }] });
  assert.equal(resumed.decision.status, 'accepted', 'an interrupted first-use review has a bounded recovery path');

  await fs.writeFile(path.join(h.project, 'src/other.js'), 'export const separate = true;\n');
  const next = await run('prepare', { phaseId: 'core', producerId: 'builder', candidate: { id: 'different-source-list', entry: 'local', environment: 'test', sourcePaths: ['src/other.js'] } });
  serial += 1; await observe(next.roundId, 'passed'); await review(next.roundId, 'passed');
  assert.ok((await readExperienceState(h.project)).rounds.at(-1).candidate.sources.some((source) => source.path === 'src/app.js'), 'later candidates keep earlier declared build inputs in freshness coverage');
  await fs.writeFile(path.join(h.project, 'src/app.js'), 'export const regressed = true;\n');
  assert.equal((await currentExperienceDecision(h.project)).sourceChanged, true, 'changing a source omitted by the caller still invalidates acceptance');

  // Regression cases from the independent audit: duplicate, relabeled, and
  // incapable appended artifacts are not a fresh observation of a resolution.
  const currentState = await readExperienceState(h.project);
  const prior = currentState.rounds.find((entry) => entry.id === failedRound);
  const current = structuredClone(currentState.rounds.at(-1));
  const originalArtifact = prior.observation.journeys[0].artifacts[0];
  const reviewInput = { ...current.review.input, resolutions: [{ roundId: failedRound, criterionId: 'persistent-expense', change: 'Claimed repair with reused capture bytes.' }] };
  for (const artifacts of [[{ ...originalArtifact, path: 'renamed.txt' }], [originalArtifact, originalArtifact], [originalArtifact, { path: 'unrelated.txt', kind: 'runtime', sha256: 'sha256:unrelated-new-bytes' }]]) {
    current.observation.journeys[0].artifacts = artifacts;
    assert.throws(() => evaluateReview(reviewInput, current, currentState), /fresh capable bytes/);
  }
  const relabeledState = structuredClone(currentState);
  relabeledState.rounds.find((entry) => entry.id === failedRound).observation.journeys[0].artifacts[0].kind = 'visual';
  current.observation.journeys[0].artifacts = [originalArtifact];
  assert.throws(() => evaluateReview(reviewInput, current, relabeledState), /fresh capable bytes/, 'changing a modality label cannot mint new bytes');
  console.log('Product experience selftest: PASS — independent first use, invalid criteria, counterevidence, repair/expansion dispatch, drift, source and artifact integrity, dry-run and path safety.');
} finally { await h.cleanup(); }
