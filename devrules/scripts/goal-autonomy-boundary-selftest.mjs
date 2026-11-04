#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
const authorityRule = fs.readFileSync(new URL('../rules/goal-first-autonomous-continuation/blocking-authority.md',import.meta.url),'utf8');
const continuationRule = fs.readFileSync(new URL('../rules/goal-first-autonomous-continuation/continuation-exhaustion.md',import.meta.url),'utf8');
assert.match(authorityRule,/required user or safety outcome remains required/);
assert.match(continuationRule,/safety hard stops are not waivable/);
assert.match(continuationRule,/third unchanged turn\s+requires diagnosis and a different executable next action/i);
assert.match(continuationRule,/counter is an\s+adaptation trigger, never proof that the whole task is blocked/i);
assert.match(continuationRule,/keep the Goal active while safe Agent-executable\s+work remains/i);
assert.match(continuationRule,/foreground human presence[\s\S]*pause on the first truthful\s+observation/i);
import { applyGoalEvent, createGoalCreatedEvent, createGoalCheckpointEvent, createGoalEditedEvent, emptyGoalRuntimeState } from './devrules-lib/goal/index.mjs';
import { admitGoalCriteria, normalizeGoalCriterionPolicy } from './devrules-lib/goal/constraint-admission.mjs';
import { evaluateGoalBlockerDecision, legacyAttemptObstacle, goalBlockerDecisionDigest } from './devrules-lib/goal/blocker-decision.mjs';
import { resolveGoalRoleObstacle } from './devrules-lib/goal/orchestrator-autonomy.mjs';
const failures = [];
function check(label, fn) { try { fn(); } catch (error) { failures.push(`${label}: ${error.message}`); } }
const goal = { id: 'boundary-goal', objective: 'Complete current requirements', acceptanceCriteria: [{ id: 'target', text: 'Actual target evidence passes' }] };
const base = { id: 'boundary', blockedAction: 'Publish build abc to production project X', reason: 'Authority is absent', classification: 'protected-authority', criterionId: 'target' };
const decide = (obstacle) => evaluateGoalBlockerDecision({ goal, obstacle: { ...base, ...obstacle } });
for (const source of ['user', 'safety']) for (const applicability of ['current', 'downstream', 'unavailable']) {
  check(`${source}/${applicability} required evidence retained`, () => {
    const criterion = normalizeGoalCriterionPolicy({ id:'target', text:'Required target proof', source, sourceRef: source === 'safety' ? 'safety-bottom-line:production' : 'user-request', applicability, verification:'deferred', authorityClass: source === 'safety' ? 'production' : 'none', blocking:false });
    assert.equal(criterion.blocking,true);
  });
}
check('missing repository provenance rejected', () => assert.throws(() => normalizeGoalCriterionPolicy({ id:'target', text:'Required', source:'repository' }), /sourceRef|protects/));
check('role label preserves protected boundary', () => assert.equal(normalizeGoalCriterionPolicy({id:'target',text:'Required permission',source:'user',actorKind:'workflow-role',authorityClass:'production'}).authorityClass,'production'));
check('malformed criterion container rejected', () => assert.throws(() => admitGoalCriteria({}, {objective:'Goal'}), /array/));
check('protected role cannot grant consent', () => assert.equal(decide({ authority: {actorKind:'workflow-role', authorityClass:'production'} }).disposition,'request-authority'));
check('explicit unprotected workflow role delegates', () => assert.equal(decide({ authority: {actorKind:'workflow-role', authorityClass:'none'} }).disposition,'delegate'));
check('hard stop cannot be delegated', () => assert.notEqual(decide({classification:'safety-hard-stop',authority:{actorKind:'workflow-role',authorityClass:'financial'}}).disposition,'delegate'));
check('hard stop cannot be authorized away', () => assert.notEqual(decide({classification:'safety-hard-stop',authority:{actorKind:'human',authorityClass:'financial',alreadyAuthorized:true,evidenceRef:'user:1'}}).disposition,'execute-authorized'));
check('already-authorized label is not evidence', () => assert.equal(decide({classification:'already-authorized'}).disposition,'reject-blocker'));
check('unbound authority evidence denied', () => assert.equal(decide({authority:{actorKind:'human',authorityClass:'production',alreadyAuthorized:true,evidenceRef:'user:1'}}).disposition,'request-authority'));
const boundAuthority = { actorKind:'human',authorityClass:'production',alreadyAuthorized:true,evidenceRef:'user:1',goalId:goal.id,actionDigest:goalBlockerDecisionDigest({goalId:goal.id,blockedAction:base.blockedAction,authorityClass:'production'}) };
check('exact scoped authority accepted', () => assert.equal(decide({authority:boundAuthority}).disposition,'execute-authorized'));
check('different target cannot reuse authority', () => assert.equal(decide({blockedAction:'Publish build abc to production project Y',authority:boundAuthority}).disposition,'request-authority'));
check('different goal cannot reuse authority', () => assert.equal(evaluateGoalBlockerDecision({goal:{...goal,id:'another-goal'},obstacle:{...base,authority:boundAuthority}}).disposition,'request-authority'));
check('real owner is not inferred fictional', () => {
 const obstacle=legacyAttemptObstacle(goal,{blockerKind:'authority',reason:'The owner must approve',key:'owner'});
 assert.equal(obstacle.classification,'protected-authority');assert.equal(decide(obstacle).disposition,'reject-blocker');
});
check('unstructured blocker never dispatches original operation', () => assert.equal(resolveGoalRoleObstacle({state:{goal},role:'manager',roundId:'round-1',result:{action:'blocked',instruction:'I cannot publish without consent',claimIds:['target']}}).nextAction,'record-continue'));
check('protected action stays paused with independent work', () => {const r=decide({authority:{actorKind:'human',authorityClass:'production'},independentWork:[{id:'docs',status:'available'}]});assert.equal(r.disposition,'continue-independent');assert.equal(r.protectedActionOnly,true);});
check('current repository gate cannot be silently deferred or replaced by proxy', () => {
 const admitted=admitGoalCriteria([{id:'target',text:'Required exact target',source:'repository',sourceRef:'repo:contract',protects:'target-runtime'},{id:'other',text:'Requested outcome',source:'user'}],{objective:goal.objective});
 const requiredGoal={...goal,acceptanceCriteria:admitted.blockingCriteria,constraintPolicy:admitted.policy};
 for (const classification of ['downstream-deferred','platform-unavailable-proxyable']) assert.equal(evaluateGoalBlockerDecision({goal:requiredGoal,obstacle:{...base,classification}}).disposition,'reject-blocker');
});
check('checkpoint decision cannot be forged during replay', () => {
 let state=emptyGoalRuntimeState();state=applyGoalEvent(state,createGoalCreatedEvent(state,{id:'event-goal',objective:'Preserve authority',acceptanceCriteria:['Verified'],at:1}));
 const event=createGoalCheckpointEvent(state,{phase:'diagnose',summary:'Authority missing',turnId:'t1',attempt:{key:'action1',outcome:'blocked',obstacle:{...base,criterionId:'criterion-1',authority:{actorKind:'human',authorityClass:'production'}}},at:2});
 event.autonomyDecision={...event.autonomyDecision,disposition:'execute-authorized'};
 assert.throws(()=>applyGoalEvent(state,event),/deterministic decision/);
});
check('stale policy contents cannot enter replay',()=>{
 const state=emptyGoalRuntimeState();const event=createGoalCreatedEvent(state,{id:'policy-goal',objective:'Preserve requirements',acceptanceCriteria:['Verified'],at:1});
 event.goal.constraintPolicy=structuredClone(event.goal.constraintPolicy);event.goal.constraintPolicy.byCriterionId['criterion-1'].blocking=false;
 assert.throws(()=>applyGoalEvent(state,event),/policy digest/);
});
check('policy-only requirement change invalidates prior evidence',()=>{
 let state=emptyGoalRuntimeState();state=applyGoalEvent(state,createGoalCreatedEvent(state,{id:'policy-edit',objective:'Preserve proof freshness',acceptanceCriteria:[{id:'target',text:'Verified',source:'user'}],at:1}));
 state.evidenceByCriterion={target:{receiptId:'prior-proof'}};state.proofReceipts={'prior-proof':{id:'prior-proof'}};
 const event=createGoalEditedEvent(state,{acceptanceCriteria:[{id:'target',text:'Verified',source:'user',authorityClass:'production'}],at:2});
 assert.equal(event.acceptanceChanged,false);assert.equal(event.constraintPolicyChanged,true);
 state=applyGoalEvent(state,event);assert.deepEqual(state.evidenceByCriterion,{});assert.deepEqual(state.proofReceipts,{});assert.equal(state.goal.acceptanceUpdatedAt,2);
});
check('resumed checkpoint rejects inherited approval without manufacturing progress', () => {
 let state = emptyGoalRuntimeState();
 state = applyGoalEvent(state, createGoalCreatedEvent(state, { id: 'resume-goal', objective: 'Finish local review', acceptanceCriteria: ['Reviewed'], at: 1 }));
 const input = { phase: 'review', summary: 'Revalidate prior question', turnId: 'turn-1', attempt: { key: 'local-review', outcome: 'blocked', obstacle: { ...base, criterionId: 'criterion-1', authority: { actorKind: 'human', authorityClass: 'none' } } }, at: 2 };
 const event = createGoalCheckpointEvent(state, input);
 assert.equal(event.autonomyDecision.schemaVersion, 3);
 assert.equal(event.autonomyDecision.disposition, 'reject-blocker');
 assert.equal(event.attempt.blockerKind, 'none');
 state = applyGoalEvent(state, JSON.parse(JSON.stringify(event)));
 for (let turn = 2; turn <= 4; turn += 1) {
  assert.throws(() => createGoalCheckpointEvent(state, { ...input, turnId: 'turn-' + turn, at: turn + 1 }), /unchanged attempt key/);
  assert.equal(state.goal.status, 'active');
 }
});
check('carried untyped approvals cannot become terminal through repetition', () => {
 let replayed = { ...base, authority: { actorKind: 'human', authorityClass: 'none' } };
 for (let turn = 0; turn < 4; turn += 1) {
  replayed = JSON.parse(JSON.stringify(replayed));
  const result = decide(replayed);
  assert.equal(result.disposition, 'reject-blocker');
  assert.equal(result.terminalEligible, false);
 }
 for (const schemaVersion of [1, 2]) assert.equal(evaluateGoalBlockerDecision({ goal, obstacle: replayed, schemaVersion }).disposition, 'request-authority');
});
console.log('Goal authority gaps:', JSON.stringify(failures,null,2));assert.deepEqual(failures,[]);console.log('Goal autonomy boundary selftest: PASS');
