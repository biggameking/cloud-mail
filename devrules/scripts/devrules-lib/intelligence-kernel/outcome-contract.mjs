import {
  DIGEST, SAFE_ID, array, assertIntelligencePublicSafe, booleanValue, datetime,
  enumValue, exact, fail, intelligenceDigest, numberValue, string, stringArray,
  validateEvidenceRef,
} from './contract-core.mjs';

export const OUTCOME_ADAPTER_KINDS = Object.freeze(['user-correction','rollback','regression','recurrence','rework','cost','quality','unexpected-outcome','validated-success']);
export const OUTCOME_CLASSIFICATIONS = Object.freeze(['success','partial','failure','rollback','evidence-insufficient']);
export const LEARNING_TARGET_OWNERS = Object.freeze(['memory-governance','retrospective-evidence-governance']);
export const OUTCOME_TEXT_FIELDS = Object.freeze(['userCorrection','regressionOrRework','costImpact','qualityImpact','causalAssessment','reusableLesson','lessonKey']);
export const OUTCOME_LIST_FIELDS = Object.freeze(['actualOutcomes','unexpectedEffects','applicability','counterexamples']);
export const OUTCOME_CLAIM_FIELDS = Object.freeze(['cycleId','adapter','sourceOwner','sourceRef','classification','synthetic','testFixture',...OUTCOME_TEXT_FIELDS,...OUTCOME_LIST_FIELDS,'evidence']);
const INPUT_FIELDS = [...OUTCOME_CLAIM_FIELDS,'observationId','episodeId','confidenceBefore','verificationRef'];
const VERIFICATION_FIELDS = ['schemaVersion','kind','owner','contextRef','cycleDigest','claimDigest','classification','window','checks','sourceFiles','reviewedAt','reviewRef','realObserved','synthetic','testFixture'];


export function assertOutcomePublicSafe(value,p='$') {
  assertIntelligencePublicSafe(value,p);
  const visit=(v,q)=>{
    if(typeof v==='string'&&/(?:^|[\s"'])(?:\/(?:Users|home|Volumes|private|tmp|var|etc|root)\/|[A-Za-z]:[\\/]|~\/)/.test(v))fail('private-absolute-path',q);
    if(Array.isArray(v))v.forEach((x,i)=>visit(x,`${q}[${i}]`));
    else if(v&&typeof v==='object')for(const [k,x]of Object.entries(v))visit(x,`${q}.${k}`);
  };visit(value,p);return value;
}
export function outcomeDirection(classification) {
  return ({success:'positive', partial:'mixed', failure:'negative',rollback:'negative','evidence-insufficient':'unknown'})[classification];
}
export function defaultOutcomeClassification(adapter) {
  return adapter === 'validated-success' ? 'success' : adapter === 'rollback' ? 'rollback' : ['regression','rework','recurrence','cost','quality'].includes(adapter) ? 'failure' : 'partial';
}
export function assertOutcomeInput(input, p = '$.outcomeInput') {
  exact(input, INPUT_FIELDS, ['cycleId','adapter','sourceOwner','sourceRef','evidence','synthetic','testFixture'], p);
  for (const key of ['cycleId','observationId','episodeId']) if (input[key] !== undefined) string(input[key], `${p}.${key}`, {max:160,pattern:SAFE_ID});
  enumValue(input.adapter, OUTCOME_ADAPTER_KINDS, `${p}.adapter`);
  if (input.classification !== undefined) enumValue(input.classification, OUTCOME_CLASSIFICATIONS, `${p}.classification`);
  for (const key of ['sourceOwner','sourceRef','verificationRef']) if (input[key] !== undefined) string(input[key], `${p}.${key}`, {max:1000});
  for (const key of OUTCOME_TEXT_FIELDS) if (input[key] !== undefined) string(input[key], `${p}.${key}`, {max:3000,allowEmpty:true});
  if (input.lessonKey) string(input.lessonKey, `${p}.lessonKey`, {max:160,pattern:SAFE_ID});
  for (const key of OUTCOME_LIST_FIELDS) if (input[key] !== undefined) stringArray(input[key], `${p}.${key}`, {max:64,unique:true,itemMax:1000});
  for (const key of ['synthetic','testFixture']) booleanValue(input[key], `${p}.${key}`);
  if (input.confidenceBefore !== undefined) numberValue(input.confidenceBefore, `${p}.confidenceBefore`, {min:0,max:1});
  array(input.evidence, `${p}.evidence`, {max:128,unique:true}).forEach((e,i)=>validateEvidenceRef(e, `${p}.evidence[${i}]`));
  if (new Set(input.evidence.map(e=>e.id)).size !== input.evidence.length) fail('duplicate-evidence-id',p);
  assertOutcomePublicSafe(input, p);
  return input;
}
export function assertOutcomeSemantics(claim) {
  const classification=claim.classification;
  if(classification!=='evidence-insufficient'&&!claim.actualOutcomes.length)throw new Error('terminal outcome requires actual outcomes');
  if(classification!=='evidence-insufficient') {
    if(claim.adapter==='rollback'&&classification!=='rollback')throw new Error('rollback adapter classification mismatch');
    if(['regression','rework','recurrence'].includes(claim.adapter)&&!['failure','partial'].includes(classification))throw new Error('negative adapter classification mismatch');
    if(claim.adapter==='user-correction'&&!claim.userCorrection)throw new Error('user correction adapter requires correction');
    if(['regression','rework'].includes(claim.adapter)&&!claim.regressionOrRework)throw new Error('regression/rework adapter requires observed defect');
    if(claim.adapter==='cost'&&!claim.costImpact)throw new Error('cost adapter requires measured impact');
    if(claim.adapter==='quality'&&!claim.qualityImpact)throw new Error('quality adapter requires measured impact');
    if(claim.adapter==='unexpected-outcome'&&!claim.unexpectedEffects.length)throw new Error('unexpected outcome adapter requires observed effect');
  }
  if(classification==='success'&&(claim.userCorrection||claim.regressionOrRework||claim.counterexamples.length||claim.unexpectedEffects.length))throw new Error('success cannot discard unresolved adverse evidence');
  return claim;
}
export function outcomeClaim(input) {
  const claim = Object.fromEntries(OUTCOME_CLAIM_FIELDS.map(key => [key,
    input[key] ?? (OUTCOME_LIST_FIELDS.includes(key) ? [] : OUTCOME_TEXT_FIELDS.includes(key) ? '' : undefined),
  ]));
  claim.classification = input.classification ?? defaultOutcomeClassification(input.adapter);
  if (!claim.causalAssessment) claim.causalAssessment = 'Association only; the observation does not establish causation.';
  if (claim.reusableLesson && !claim.lessonKey) claim.lessonKey = `lesson-${intelligenceDigest(claim.reusableLesson.toLowerCase()).slice(7,23)}`;
  return structuredClone(claim);
}
export function cycleObservationBinding(cycle) {
  const {state,updatedAt,outcomeObservationId,outcomeClassification,lessonKey,episodeId,closeReason,closeEvidence,...binding} = cycle;
  return intelligenceDigest(binding);
}
export function assertOutcomeVerification(receipt, p = '$.verification') {
  exact(receipt, VERIFICATION_FIELDS, VERIFICATION_FIELDS, p);
  if (receipt.schemaVersion !== 1 || receipt.kind !== 'outcome-owner-verification') fail('outcome-verification-kind',p);
  for (const key of ['owner','contextRef','reviewRef']) string(receipt[key], `${p}.${key}`, {max:1000});
  for (const key of ['cycleDigest','claimDigest']) string(receipt[key], `${p}.${key}`, {pattern:DIGEST});
  enumValue(receipt.classification, OUTCOME_CLASSIFICATIONS, `${p}.classification`);
  datetime(receipt.reviewedAt, `${p}.reviewedAt`);
  for (const key of ['realObserved','synthetic','testFixture']) booleanValue(receipt[key], `${p}.${key}`);
  exact(receipt.window, ['description','startedAt','endedAt','complete'], ['description','startedAt','endedAt','complete'], `${p}.window`);
  string(receipt.window.description, `${p}.window.description`, {max:500});
  datetime(receipt.window.startedAt, `${p}.window.startedAt`); datetime(receipt.window.endedAt, `${p}.window.endedAt`);
  booleanValue(receipt.window.complete, `${p}.window.complete`);
  if (receipt.window.startedAt > receipt.window.endedAt || receipt.window.endedAt > receipt.reviewedAt) fail('outcome-window-order',p);
  array(receipt.checks, `${p}.checks`, {min:1,max:192,unique:true}).forEach((c,i)=>{
    const q=`${p}.checks[${i}]`;exact(c,['kind','criterion','result','evidenceRefs'],['kind','criterion','result','evidenceRefs'],q);
    enumValue(c.kind,['expected-outcome','success-indicator','failure-threshold'],`${q}.kind`);
    enumValue(c.result,['met','not-met','insufficient'],`${q}.result`);string(c.criterion,`${q}.criterion`,{max:1000});
    stringArray(c.evidenceRefs,`${q}.evidenceRefs`,{min:1,max:128,unique:true,itemMax:160,pattern:SAFE_ID});
  });
  array(receipt.sourceFiles, `${p}.sourceFiles`, {min:1,max:128,unique:true}).forEach((s,i)=>{
    const q=`${p}.sourceFiles[${i}]`;exact(s,['ref','digest'],['ref','digest'],q);string(s.ref,`${q}.ref`,{max:1000});string(s.digest,`${q}.digest`,{pattern:DIGEST});
  });
  if(new Set(receipt.sourceFiles.map(s=>s.ref)).size!==receipt.sourceFiles.length) fail('duplicate-outcome-source',p);
  assertOutcomePublicSafe(receipt,p);return receipt;
}
export function assertVerificationBinding(verification, claim, cycle, now) {
  const p='$.outcomeVerification';
  exact(verification,['receiptRef','receiptDigest','receipt'],['receiptRef','receiptDigest','receipt'],p);
  string(verification.receiptRef,`${p}.receiptRef`,{max:1000});
  const r=assertOutcomeVerification(verification.receipt);
  if (verification.receiptDigest !== intelligenceDigest(r) || r.claimDigest !== intelligenceDigest(claim)
    || r.cycleDigest !== cycleObservationBinding(cycle) || r.owner !== cycle.observationOwner
    || r.owner !== claim.sourceOwner || r.classification !== claim.classification) fail('outcome-verification-binding',p);
  if (!r.realObserved || r.synthetic || r.testFixture || claim.synthetic || claim.testFixture || !r.window.complete) fail('non-real-or-incomplete-observation',p);
  if (r.window.description !== cycle.observationWindow || r.window.startedAt < cycle.createdAt || r.reviewedAt > now) fail('outcome-window-binding',p);
  const sourceRefs=new Set(r.sourceFiles.map(s=>s.ref));
  if (!sourceRefs.has(claim.sourceRef)) fail('outcome-source-ref-unbound',p);
  if (!claim.evidence.length || claim.evidence.some(e=>!['runtime-observation','user-stated','validated-history'].includes(e.kind)
    || e.freshness!=='fresh' || !e.observedAt || e.observedAt<r.window.startedAt || e.observedAt>r.window.endedAt || !sourceRefs.has(e.ref))) fail('outcome-evidence-not-current-observation',p);
  const evidenceIds=new Set(claim.evidence.map(e=>e.id));
  const required=[...cycle.expectedOutcomes.map(c=>['expected-outcome',c]),...cycle.successIndicators.map(c=>['success-indicator',c]),...cycle.failureThresholds.map(c=>['failure-threshold',c])];
  if(r.checks.length!==required.length || required.some(([kind,c])=>r.checks.filter(x=>x.kind===kind&&x.criterion===c).length!==1)
    || r.checks.some(c=>c.result==='insufficient'||c.evidenceRefs.some(id=>!evidenceIds.has(id)))) fail('outcome-criteria-not-covered',p);
  const positive=r.checks.filter(c=>c.kind!=='failure-threshold'),negative=r.checks.filter(c=>c.kind==='failure-threshold');
  if(claim.classification==='success'&&(positive.some(c=>c.result!=='met')||negative.some(c=>c.result==='met'))) fail('success-contradicts-observed-checks',p);
  if(['failure','rollback'].includes(claim.classification)&&!positive.some(c=>c.result==='not-met')&&!negative.some(c=>c.result==='met')) fail('negative-outcome-without-negative-check',p);
  return verification;
}
export function assertOutcomeObservation(o, p='$') {
  const keys=['schemaVersion','observationId','createdAt','decisionId','contextKey','direction','realObserved','verification','candidateOnly',...OUTCOME_CLAIM_FIELDS];
  exact(o,keys,keys,p);
  if(o.schemaVersion!==2||o.candidateOnly!==true)fail('outcome-candidate-contract',p);
  for(const key of ['observationId','decisionId','contextKey'])string(o[key],`${p}.${key}`,{max:160,pattern:SAFE_ID});
  datetime(o.createdAt,`${p}.createdAt`);booleanValue(o.realObserved,`${p}.realObserved`);
  assertOutcomeInput(Object.fromEntries(OUTCOME_CLAIM_FIELDS.map(k=>[k,o[k]])),p);
  assertOutcomeSemantics(o);
  if(o.direction!==outcomeDirection(o.classification))fail('outcome-direction-mismatch',p);
  if(o.realObserved !== (o.verification !== null))fail('outcome-real-verification-mismatch',p);
  if(o.verification) { assertOutcomeVerification(o.verification.receipt); if(o.synthetic||o.testFixture)fail('synthetic-real-outcome',p); }
  assertIntelligencePublicSafe(o,p);return o;
}
export function assertLearningCandidate(c,p='$') {
  const keys=['schemaVersion','candidateId','createdAt','status','lessonKey','targetOwner','lesson','observationIds','episodeIds','cycleIds','contextKeys','direction','applicability','counterexamples','evidenceRefs','blockedReasons','candidateOnly','promotionPerformed','sourceDigest'];
  exact(c,keys,keys,p);
  if(c.schemaVersion!==2||c.candidateOnly!==true||c.promotionPerformed!==false)fail('learning-candidate-contract',p);
  for(const key of ['candidateId','lessonKey'])string(c[key],`${p}.${key}`,{max:160,pattern:SAFE_ID});
  datetime(c.createdAt,`${p}.createdAt`);enumValue(c.status,['candidate','blocked'],`${p}.status`);
  enumValue(c.targetOwner,LEARNING_TARGET_OWNERS,`${p}.targetOwner`);enumValue(c.direction,['positive','negative','mixed','unknown'],`${p}.direction`);
  string(c.lesson,`${p}.lesson`,{max:4000});string(c.sourceDigest,`${p}.sourceDigest`,{pattern:DIGEST});
  for(const key of ['observationIds','episodeIds','cycleIds','contextKeys','evidenceRefs','applicability','counterexamples','blockedReasons']) stringArray(c[key],`${p}.${key}`,{max:4096,unique:true,itemMax:1000});
  if((c.status==='candidate') !== (c.blockedReasons.length===0))fail('learning-status-blockers-mismatch',p);
  if(c.status==='candidate'&&(c.cycleIds.length<2||c.contextKeys.length<2||c.counterexamples.length||!['positive','negative'].includes(c.direction)))fail('learning-evidence-insufficient',p);
  assertIntelligencePublicSafe(c,p);return c;
}
export function assertOutcomeStateBindings(state,p='$') {
  const observations=new Map(state.observations.map(o=>[o.observationId,o]));
  const episodes=new Map(state.episodes.map(e=>[e.episodeId,e]));
  const usedEpisodes=new Set();
  for(const o of state.observations) {
    const c=state.cycles.find(c=>c.cycleId===o.cycleId);
    if(!c||c.decisionId!==o.decisionId||c.contextKey!==o.contextKey||o.createdAt<c.createdAt)fail('outcome-cycle-binding',p);
    if(o.verification)assertVerificationBinding(o.verification,outcomeClaim(o),c,o.createdAt);
  }
  for(const c of state.cycles) {
    if(c.outcomeObservationId) {
      const o=observations.get(c.outcomeObservationId);
      if(!o||o.cycleId!==c.cycleId||o.classification!==c.outcomeClassification||o.lessonKey!==c.lessonKey)fail('cycle-outcome-binding',p);
    }
    if(c.state!=='closed')continue;
    const o=observations.get(c.outcomeObservationId),e=episodes.get(c.episodeId);
    if(!o?.realObserved||o.classification==='evidence-insufficient'||!e||usedEpisodes.has(e.episodeId)
      ||e.sourceDecisionId!==c.decisionId||e.contextSnapshotId!==c.snapshotId||e.state!=='outcome-verified'
      ||e.reusableLesson!==o.reusableLesson||e.selectedOption!==c.selectedOption
      ||intelligenceDigest(e.evidence)!==intelligenceDigest(o.evidence)
      ||intelligenceDigest(e.actualOutcomes)!==intelligenceDigest(o.actualOutcomes)
      ||intelligenceDigest(e.expectedOutcomes)!==intelligenceDigest(c.expectedOutcomes)
      ||e.userCorrection!==o.userCorrection||e.regressionOrRework!==o.regressionOrRework
      ||intelligenceDigest(e.counterexamples)!==intelligenceDigest(o.counterexamples))fail('episode-outcome-binding',p);
    usedEpisodes.add(e.episodeId);
  }
  if(usedEpisodes.size!==episodes.size)fail('orphan-outcome-episode',p);
  for(const c of state.learningCandidates) {
    if(c.cycleIds.some(id=>!state.cycles.some(c=>c.cycleId===id))||c.observationIds.some(id=>!observations.has(id))||c.episodeIds.some(id=>!episodes.has(id)))fail('learning-missing-source',p);
  }
}
