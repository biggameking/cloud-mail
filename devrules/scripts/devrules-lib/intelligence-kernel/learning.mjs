import { SAFE_ID, exact, string, assertIntelligencePublicSafe, intelligenceDigest } from './contract-core.mjs';
import { LEARNING_TARGET_OWNERS, assertLearningCandidate, assertGrowthState, growthRecordId } from './growth-contract.mjs';
import { mutateGrowthState } from './growth-store.mjs';
import { revalidateOutcomeArtifacts } from './outcome-verification.mjs';

const unique=values=>[...new Set(values)];
export function learningSources(state,lessonKey) {
  const matching=state.observations.filter(o=>o.lessonKey===lessonKey);
  const problems=new Set(state.cycles.filter(c=>matching.some(o=>o.cycleId===c.cycleId)).map(c=>c.problemKey));
  const cycles=state.cycles.filter(c=>problems.has(c.problemKey)||c.lessonKey===lessonKey);
  const cycleIds=new Set(cycles.map(c=>c.cycleId));
  const observations=state.observations.filter(o=>cycleIds.has(o.cycleId));
  const episodes=state.episodes.filter(e=>cycles.some(c=>c.episodeId===e.episodeId));
  return {cycles,observations,episodes};
}
export function hasAdverseObservation(o) {
  return !!(o.counterexamples.length||o.userCorrection||o.regressionOrRework||o.unexpectedEffects.length||['negative','mixed'].includes(o.direction));
}
export function compileLearningCandidate(state,input={},options={}) {
  assertGrowthState(state);
  exact(input,['lessonKey','targetOwner','candidateId'],['lessonKey','targetOwner'],'$.learningInput');
  for(const key of ['lessonKey','candidateId'])if(input[key]!==undefined)string(input[key],`$.learningInput.${key}`,{max:160,pattern:SAFE_ID});
  if(!LEARNING_TARGET_OWNERS.includes(input.targetOwner))throw new Error('unsupported learning target owner');
  assertIntelligencePublicSafe(input);
  const now=options.now??new Date().toISOString(),{lessonKey,targetOwner}=input;
  const sources=learningSources(state,lessonKey);
  const rows=sources.cycles.flatMap(c=>{
    if(c.state!=='closed'||c.lessonKey!==lessonKey)return [];
    return [{cycle:c,observation:state.observations.find(o=>o.observationId===c.outcomeObservationId),episode:state.episodes.find(e=>e.episodeId===c.episodeId)}];
  });
  const contextKeys=unique(rows.map(r=>r.cycle.contextKey));
  const contextRefs=unique(rows.map(r=>r.observation.verification?.receipt.contextRef));
  const directions=unique(rows.map(r=>r.observation.direction)),lessons=unique(rows.map(r=>r.episode.reusableLesson));
  const counterexamples=unique(sources.observations.flatMap(o=>o.counterexamples));
  const blockedReasons=[];
  if(rows.length<2)blockedReasons.push('fewer-than-two-closed-loops');
  if(contextKeys.length<2||contextRefs.length<2||contextRefs.some(r=>!r))blockedReasons.push('fewer-than-two-independent-contexts');
  const seenRefs=new Set(),seenDigests=new Set();
  for(const r of rows)for(const source of r.observation.verification?.receipt.sourceFiles??[]) {
    if(seenRefs.has(source.ref)||seenDigests.has(source.digest))blockedReasons.push('reused-observation-source');
    seenRefs.add(source.ref);seenDigests.add(source.digest);
  }
  if(rows.some(r=>!r.observation.realObserved||r.observation.synthetic||r.observation.testFixture))blockedReasons.push('non-real-or-test-observation');
  if(directions.length!==1||!['positive','negative'].includes(directions[0]))blockedReasons.push('outcome-direction-conflict-or-uncertainty');
  if(lessons.length!==1||!lessons[0])blockedReasons.push('lesson-content-not-stable');
  if(counterexamples.length)blockedReasons.push('unresolved-counterexamples');
  if(sources.observations.some(o=>o.userCorrection))blockedReasons.push('unreviewed-user-correction');
  if(sources.observations.some(o=>o.regressionOrRework))blockedReasons.push('unresolved-regression-or-rework');
  if(sources.observations.some(o=>o.unexpectedEffects.length))blockedReasons.push('unresolved-unexpected-effects');
  if(sources.observations.some(o=>o.lessonKey&&o.lessonKey!==lessonKey||o.direction!==directions[0]||!o.realObserved))blockedReasons.push('other-observation-conflict-or-uncertainty');
  if(sources.cycles.some(c=>['open','observing'].includes(c.state)))blockedReasons.push('observation-still-open');
  const candidate={
    schemaVersion:2,candidateId:input.candidateId??growthRecordId('learning',{lessonKey,targetOwner}),createdAt:now,
    status:blockedReasons.length?'blocked':'candidate',lessonKey,targetOwner,lesson:lessons[0]||'No stable reusable lesson has been established.',
    observationIds:unique(sources.observations.map(o=>o.observationId)),episodeIds:unique(rows.map(r=>r.episode.episodeId)),cycleIds:unique(sources.cycles.map(c=>c.cycleId)),
    contextKeys,direction:directions.length===1?directions[0]:'mixed',applicability:unique(rows.flatMap(r=>r.episode.applicability)),counterexamples,
    evidenceRefs:unique(sources.observations.flatMap(o=>o.evidence.map(e=>e.id))),blockedReasons:unique(blockedReasons),candidateOnly:true,promotionPerformed:false,sourceDigest:intelligenceDigest(sources),
  };
  return assertLearningCandidate(candidate);
}
export function refreshLearningCandidates(state,now) {
  // Recompute against all observations, including unfinished counterevidence.
  state.learningCandidates=state.learningCandidates.map(old=>({...compileLearningCandidate(state,{lessonKey:old.lessonKey,targetOwner:old.targetOwner,candidateId:old.candidateId},{now}),createdAt:old.createdAt}));
}
export async function createLearningCandidate(root,input={},options={}) {
  return mutateGrowthState(root,async(state,context)=>{
    const candidate=compileLearningCandidate(state,input,{now:context.now});
    for(const id of candidate.observationIds) {
      const o=state.observations.find(o=>o.observationId===id),c=state.cycles.find(c=>c.cycleId===o.cycleId);
      if(o.realObserved&&!await revalidateOutcomeArtifacts(root,o,c))throw new Error('learning source artifacts no longer match');
    }
    const index=state.learningCandidates.findIndex(c=>c.candidateId===candidate.candidateId),existing=state.learningCandidates[index];
    if(existing) {
      if(existing.lessonKey!==candidate.lessonKey||existing.targetOwner!==candidate.targetOwner)throw new Error('learning candidate ID belongs to another lesson/owner');
      candidate.createdAt=existing.createdAt;
      if(intelligenceDigest(existing)===intelligenceDigest(candidate))return {changed:false,result:{status:'existing',candidate,promotionPerformed:false}};
      state.learningCandidates[index]=candidate;
    }else state.learningCandidates.push(candidate);
    return {changed:true,result:{status:candidate.status,candidate,promotionPerformed:false,promotionOwner:candidate.targetOwner}};
  },options);
}
