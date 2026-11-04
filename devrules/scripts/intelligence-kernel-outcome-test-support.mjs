import fs from 'node:fs/promises';
import path from 'node:path';
import { createIntelligenceFixture, removeIntelligenceFixture, FIXED_TIME } from './intelligence-kernel-test-support.mjs';
import { assessDevRulesFeature,evaluateFeatureActivation,intelligenceDigest,openGrowthCycle,recordGrowthSignal } from './devrules-lib/intelligence-kernel/index.mjs';
import { cycleObservationBinding,outcomeClaim } from './devrules-lib/intelligence-kernel/outcome-contract.mjs';
import { readOutcomeArtifact } from './devrules-lib/intelligence-kernel/outcome-verification.mjs';
export { removeIntelligenceFixture, FIXED_TIME };
export async function outcomeFixture() {
  const root=await createIntelligenceFixture({git:true});
  const evidence=[{id:'problem-a',kind:'runtime-observation',ref:'test:route-gap',claim:'The owner-local route gap recurs.',freshness:'fresh',observedAt:FIXED_TIME}];
  const action={risk:'low',reversible:true,normativeMutation:false,createsOwner:false,globalMutation:false,irreversible:false,localOnly:false,fallbackOwner:'scripts/routing-owner.mjs',scopeRefs:['test:route-gap'],specialistOwners:[]};
  const assessment=await assessDevRulesFeature({root,activationLevel:'L2',now:FIXED_TIME,proposal:{request:'Extend bounded route discovery in the existing owner.',problem:'A recurring route owner discovery gap.',expectedOutcomes:['The route gap resolves in representative runs.'],metadata:{frequency:'recurring',impact:'medium',observationWindow:'one representative run after activation',activationActionDigest:intelligenceDigest(action)},rollback:'Revert the owner-local extension.',evidence}});
  const packet=assessment.decisionPacket,s=packet.systemSnapshot;
  const activationRequest={proposal:packet.proposal,decisionPacket:packet,action,activationLevel:'L2',now:FIXED_TIME,currentAuthority:{repository:s.repository,commitSha:s.commitSha,authorityDigest:s.authorityDigest,commitVerified:true,authorityWorktreeStatus:'clean',workingTreeDigest:s.workingTreeDigest}};
  const activationReceipt=evaluateFeatureActivation(activationRequest);
  if(activationReceipt.status!=='pass')throw new Error(JSON.stringify(activationReceipt));
  await fs.mkdir(path.join(root,'tmp/outcomes'),{recursive:true});
  async function open(context,now='2026-08-29T12:01:00.000Z') {
    const r=await recordGrowthSignal(root,{kind:'recurrence',problemKey:'route-gap',problem:'The bounded route gap recurs.',scope:'routing',sourceOwner:'routing-runtime',sourceRef:`test:problem-${context}`,contextKey:context,evidence},{apply:true,now});
    return (await openGrowthCycle(root,{signalIds:[r.result.signal.signalId],contextKey:context,decisionPacket:packet,activationRequest,activationReceipt},{apply:true,now})).result.cycle;
  }
  return {root,packet,open};
}
// These are explicitly isolated fixture files, not proof of real-world outcomes.
// A false sample flag models the eligible API branch for contract tests only.
export async function outcomeInput(root,cycle,suffix,overrides={}) {
  const sourceRef=`file:tmp/outcomes/source-${suffix}.json`,verificationRef=`file:tmp/outcomes/receipt-${suffix}.json`;
  await fs.writeFile(path.join(root,sourceRef.slice(5)),JSON.stringify({fixture:true,context:suffix,observedRoute:'resolved'}));
  const input={cycleId:cycle.cycleId,adapter:'validated-success',sourceOwner:cycle.observationOwner,sourceRef,synthetic:false,testFixture:false,actualOutcomes:['The route gap resolved without another owner.'],reusableLesson:'Keep bounded route discovery inside the existing owner.',applicability:['routing'],evidence:[{id:`outcome-${suffix}`,kind:'runtime-observation',ref:sourceRef,claim:'A representative route result was observed.',freshness:'fresh',observedAt:'2026-08-29T12:07:00.000Z'}],...overrides};
  const receipt={schemaVersion:1,kind:'outcome-owner-verification',owner:cycle.observationOwner,contextRef:`runtime:independent-run-${suffix}`,cycleDigest:cycleObservationBinding(cycle),claimDigest:intelligenceDigest(outcomeClaim(input)),classification:outcomeClaim(input).classification,
    window:{description:cycle.observationWindow,startedAt:cycle.createdAt,endedAt:'2026-08-29T12:08:00.000Z',complete:true},
    checks:[...cycle.expectedOutcomes.map(criterion=>({kind:'expected-outcome',criterion,result:'met',evidenceRefs:[input.evidence[0].id]})),...cycle.successIndicators.map(criterion=>({kind:'success-indicator',criterion,result:'met',evidenceRefs:[input.evidence[0].id]})),...cycle.failureThresholds.map(criterion=>({kind:'failure-threshold',criterion,result:'not-met',evidenceRefs:[input.evidence[0].id]}))],
    sourceFiles:[{ref:sourceRef,digest:(await readOutcomeArtifact(root,sourceRef)).digest}],reviewedAt:'2026-08-29T12:09:00.000Z',reviewRef:'test:owner-review',realObserved:true,synthetic:false,testFixture:false};
  async function save(){await fs.writeFile(path.join(root,verificationRef.slice(5)),JSON.stringify(receipt));}
  await save();return {input:{...input,verificationRef},receipt,save};
}
