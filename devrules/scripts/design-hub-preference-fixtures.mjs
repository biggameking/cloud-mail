import fs from 'node:fs/promises';
import {designHubDigest} from './devrules-lib/design-hub/contract.mjs';
import {compileEvidenceBoundCritique} from './devrules-lib/design-hub/critique.mjs';
import {createBlindPairwiseBoard, recordPairwiseDecision} from './devrules-lib/design-hub/pairwise.mjs';
import {compilePreferenceCatalog, compilePreferenceObservation} from './devrules-lib/design-hub/preference-observation.mjs';
import {reviewFixture, pairwiseRequest, decisionInput} from './design-hub-review-fixtures.mjs';

export async function preferenceTemplate(name) {
  return JSON.parse(await fs.readFile(new URL(`../templates/design-hub/${name}.template.json`, import.meta.url), 'utf8'));
}
export async function preferenceFixture() {
  const review = await reviewFixture();
  try {
    const critique = compileEvidenceBoundCritique({candidateSet:review.candidateSet,evidenceBundle:review.evidenceBundle,evidenceVerification:review.evidenceVerification,criticRegistry:review.criticRegistry,request:review.request,observationSet:review.observationSet}).critiqueBundle;
    const request = pairwiseRequest(review.candidateSet, critique, {requestId:'phase-6-pairwise-request'});
    const board = createBlindPairwiseBoard({candidateSet:review.candidateSet,critiqueBundle:critique,request}).board;
    const candidate = board.presentationOrder.find(value => value.candidateId === 'focused-stage') || board.presentationOrder[0];
    const makeProof = (id, observedAt) => ({candidateSet:review.candidateSet,critiqueBundle:critique,pairwiseRequest:request,blindBoard:board,decisionReceipt:recordPairwiseDecision({board,critiqueBundle:critique,request,input:{...decisionInput(board,candidate.label),decisionId:id,observedAt}}).receipt});
    const proof = makeProof('phase-6-decision-one', '2026-08-29T09:00:00Z');
    const secondProof = makeProof('phase-6-decision-two', '2026-08-30T09:00:00Z');
    const catalog = compilePreferenceCatalog(proof);
    const selectedMechanism = catalog.mechanisms.find(value => value.candidateId === candidate.candidateId && value.dimension === 'macrostructure');
    const alternativeMechanism = catalog.mechanisms.find(value => value.candidateId !== candidate.candidateId && value.dimension === 'macrostructure');
    const set = review.candidateSet;
    const context = {userRef:'user-1111111111111111',projectRef:set.projectRef,authority:set.authority,intentDigest:set.intentDigest,contentLockDigest:set.contentLockDigest,surfaceIds:set.contentLock.surfaceIds,productDomain:'mobile-consumer',surfaceType:'primary-workflow',taskType:'direction-selection',platform:'mobile',locale:set.contentLock.locale,appearance:set.contentLock.appearance,sessionId:'phase-6-session'};
    const makeAttribution = (id, binding, reject=false) => ({schemaVersion:1,attributionId:id,userRef:context.userRef,projectRef:context.projectRef,projectAuthorityDigest:context.authority.projectAuthorityDigest,decisionReceiptDigest:designHubDigest(binding.decisionReceipt),actorType:'user',explicitness:'explicit',likedMechanismKeys:reject?[]:[selectedMechanism.mechanismKey],rejectedMechanismKeys:reject?[selectedMechanism.mechanismKey]:[],equivalentMechanismKeys:[],reasons:['A synthetic source-regression observation; never real pilot evidence.'],scopeSuggestion:'project',status:'submitted'});
    const firstAttribution=makeAttribution('attribution-one',proof);
    const secondAttribution=makeAttribution('attribution-two',secondProof);
    const conflictProof=makeProof('phase-6-decision-conflict','2026-08-30T10:00:00Z');
    const conflictAttribution=makeAttribution('attribution-conflict',conflictProof,true);
    const observe=(binding,attribution)=>compilePreferenceObservation({...binding,attribution,context}).observation;
    const firstObservation=observe(proof,firstAttribution);
    const secondObservation=observe(secondProof,secondAttribution);
    const conflictObservation=observe(conflictProof,conflictAttribution);
    const promotionRequest={schemaVersion:1,requestId:'project-promotion',userRef:context.userRef,mechanismKey:selectedMechanism.mechanismKey,polarity:'prefer',targetScope:'project',scopeRef:context.projectRef,observationDigests:[firstObservation,secondObservation].map(designHubDigest).sort(),existingRecordDigests:[],explicitConfirmationDigests:[designHubDigest(firstAttribution)],conflictObservationDigests:[],explicitInstructionDigest:'',requestedBy:'user',asOf:'2026-08-30',status:'requested'};
    return {review,proof,secondProof,conflictProof,catalog,selectedMechanism,alternativeMechanism,context,firstAttribution,secondAttribution,conflictAttribution,firstObservation,secondObservation,conflictObservation,promotionRequest,cleanup:()=>review.cleanup()};
  } catch(error) {await review.cleanup();throw error;}
}
