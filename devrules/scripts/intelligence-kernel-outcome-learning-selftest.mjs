#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {recordOutcomeObservation,createLearningCandidate,loadExperienceFeedback,readGrowthState,upgradeGrowthState,assertGrowthState} from './devrules-lib/intelligence-kernel/index.mjs';
import {outcomeFixture,outcomeInput,removeIntelligenceFixture,FIXED_TIME} from './intelligence-kernel-outcome-test-support.mjs';
const {root,packet,open}=await outcomeFixture(),now='2026-08-29T12:10:00.000Z';
try {
  const first=await open('context-a'),a=await outcomeInput(root,first,'a');
  const before=await fs.readFile(path.join(root,'.devrules/intelligence-kernel/growth/state.json'));
  const dry=await recordOutcomeObservation(root,a.input,{now});assert.equal(dry.applied,false);assert.equal(dry.result.status,'closed');
  assert.deepEqual(await fs.readFile(path.join(root,'.devrules/intelligence-kernel/growth/state.json')),before);
  const observedA=await recordOutcomeObservation(root,a.input,{apply:true,now});
  assert.equal(observedA.result.status,'closed');assert.equal(observedA.result.episode.confidenceAfter,observedA.result.episode.confidenceBefore);
  const lessonKey=observedA.result.observation.lessonKey,targetOwner='memory-governance';
  const blocked=await createLearningCandidate(root,{lessonKey,targetOwner},{apply:true,now});assert.equal(blocked.result.candidate.status,'blocked');
  const second=await open('context-b','2026-08-29T12:02:00.000Z'),b=await outcomeInput(root,second,'b');
  await recordOutcomeObservation(root,b.input,{apply:true,now});
  const candidate=await createLearningCandidate(root,{lessonKey,targetOwner},{apply:true,now});
  assert.equal(candidate.result.candidate.status,'candidate');assert.equal(candidate.result.candidate.promotionPerformed,false);
  const repeat=await createLearningCandidate(root,{lessonKey,targetOwner},{apply:true,now:'2026-08-29T12:11:00.000Z'});assert.equal(repeat.changed,false);
  assert.equal((await loadExperienceFeedback(root,packet.proposal)).sourceEpisodeIds.length,2);
  assert.equal((await loadExperienceFeedback(root,packet.proposal,{maxItems:0})).sourceEpisodeIds.length,0);
  for(const maxItems of [-1,9,1.5,'2'])await assert.rejects(()=>loadExperienceFeedback(root,packet.proposal,{maxItems}),/maxItems/);
  const stored=(await readGrowthState(root)).state;assertGrowthState(stored);assert.equal(stored.schemaVersion,2);
  for(const mutate of [s=>s.episodes[0].sourceDecisionId='decision-foreign',s=>s.episodes[0].actualOutcomes=['invented'],s=>s.cycles[0].episodeId=s.cycles[1].episodeId,s=>s.observations[0].classification='rollback',s=>s.observations[0].sourceOwner='foreign-owner',s=>s.observations.push(structuredClone(s.observations[0]))]){const s=structuredClone(stored);mutate(s);assert.throws(()=>assertGrowthState(s));}
  const third=await open('context-c','2026-08-29T12:03:00.000Z');
  const correction={cycleId:third.cycleId,adapter:'user-correction',sourceOwner:third.observationOwner,sourceRef:'runtime:correction',synthetic:false,testFixture:false,actualOutcomes:['The old route still fails.'],userCorrection:'The proposed behavior is incorrect.',reusableLesson:a.input.reusableLesson,evidence:[]};
  const negative=await recordOutcomeObservation(root,correction,{apply:true,now});assert.equal(negative.result.status,'observing');assert.equal(negative.result.episode,null);
  assert.equal((await readGrowthState(root)).state.learningCandidates[0].status,'blocked');
  assert.equal((await loadExperienceFeedback(root,packet.proposal)).sourceEpisodeIds.length,0);
  const same=await createLearningCandidate(root,{lessonKey,targetOwner},{apply:true,now});assert.equal(same.result.candidate.status,'blocked');
  const legacy={schemaVersion:1,revision:3,updatedAt:FIXED_TIME,signals:[],cycles:[],migrationReceipts:[]};const original=JSON.stringify(legacy);const upgraded=upgradeGrowthState(legacy);assert.equal(upgraded.schemaVersion,2);assert.equal(JSON.stringify(legacy),original);assert.deepEqual(upgraded.observations,[]);
  assert.throws(()=>upgradeGrowthState({...legacy,unrecognized:true}));
  console.log('outcome learning: fixture lifecycle, no-op, bounds, joins, counterevidence and v1 upgrade PASS; no real-world learning eligibility claimed');
}finally{await removeIntelligenceFixture(root);}
