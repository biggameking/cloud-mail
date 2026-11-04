import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {buildStackedPhasePlan,evaluateDeliveryValidationLanes,validateDeliveryValidationLanesBundle} from './devrules-lib/delivery/validation-lanes.mjs';
const bundle=JSON.parse(await fs.readFile(new URL('../delivery/validation-lanes/design-hub-phase-4.json',import.meta.url),'utf8'));
assert.equal(validateDeliveryValidationLanesBundle(bundle).status,'valid');
const accepted=evaluateDeliveryValidationLanes(bundle);
assert.equal(accepted.canAccept,true);
assert.equal(accepted.canStartStackedDraft,false, 'a merged historical receipt is not an active Draft parent');
assert.equal(accepted.canMerge,true);
assert.equal(accepted.canRelease,true, 'the accepted individual Phase4 scope is declared eligible, not the whole intake');
assert.deepEqual(accepted.blockers['runtime-claim'],['VAL-PRODUCT-RUNTIME']);
assert.deepEqual(accepted.blockers['project-authority-promotion'],['VAL-PRODUCT-RUNTIME']);
// Retain the earlier pending scenario as an explicit fixture, not live status.
const pending=structuredClone(bundle);
pending.pullRequest={prNumber:32,url:'https://github.com/biggameking/devrules/pull/32',branch:pending.source.headRef,headCommit:pending.source.headCommit,draft:true,provisionalOutputs:['design.critique@1','design.pairwise-preference@1']};
for (const lane of pending.lanes) {
  if (['VAL-PRIVATE-PILOTS','VAL-EXACT-ACCEPTANCE'].includes(lane.id)) {
    lane.status='deferred'; lane.evidenceRefs=[]; lane.reason='Fixture: real project acceptance is still pending.';
  }
}
const evaluation=evaluateDeliveryValidationLanes(pending);
assert.equal(evaluation.cloudContinuation,'continuation-authorized');
assert.equal(evaluation.canStartStackedDraft,true);
assert.equal(evaluation.canAccept,false);
assert.equal(evaluation.canMerge,false);
assert.equal(evaluation.canRelease,false);
assert.ok(evaluation.blockers.merge.includes('VAL-PRIVATE-PILOTS'));
assert.ok(evaluation.blockers.merge.includes('VAL-EXACT-ACCEPTANCE'));
assert.deepEqual(evaluation.blockers['runtime-claim'],['VAL-PRODUCT-RUNTIME']);
assert.deepEqual(evaluation.blockers['project-authority-promotion'],['VAL-PRODUCT-RUNTIME']);
assert.ok(!evaluation.blockers.merge.includes('VAL-PRODUCT-RUNTIME'));
const stack=buildStackedPhasePlan(pending,{childPhaseId:'phase-5',childBranch:'feat/design-intelligence-hub-project-compilation'});
assert.equal(stack.status,'authorized');
assert.equal(stack.parent.prNumber,32);
assert.equal(stack.child.baseBranch,bundle.source.headRef);
assert.equal(stack.child.baseCommit,bundle.source.headCommit);
assert.equal(stack.child.draftRequired,true);
assert.equal(stack.child.mergeBlockedUntilParentAccepted,true);
assert.equal(stack.parentAcceptanceStillRequired,true);
assert.equal(stack.restackOnParentChange,true);
console.log('delivery validation lanes Phase 4 continuation selftest: PASS');
