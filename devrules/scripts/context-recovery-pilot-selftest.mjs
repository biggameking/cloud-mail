#!/usr/bin/env node
// Oracle: independently authored outputs, counts and missing usage challenge
// the real-run contract. No fake adapter result claims model performance.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {inspectCodexRollout} from './devrules-lib/context-evaluation/codex-rollout.mjs';
import {gradeRecovery,stageUsage,validateRecoveryRecipe,expandRecoveryCases,runRecoveryPilot,verifyRecoveryEntry,checkBoundedRecoveryHandoff,structuredRecoveryHandoffSchema,structuredRecoveryRepairInstruction,structuredRecoveryRepairPrompt,recoveryHandoffSchemaForObjective} from './devrules-lib/context-evaluation/recovery-pilot.mjs';
import {runRecoveryPilotCli} from './context-recovery-live-pilot.mjs';
import {runRolloutObserveCli} from './context-rollout-observe.mjs';
import {NativeCodexExperimentClient} from './devrules-lib/context-evaluation/native-codex-client.mjs';

const root=await fs.mkdtemp(path.join(os.tmpdir(),'context-pilot-'));
try {
  const usage=(total,input,cache)=>({type:'event_msg',payload:{type:'token_count',info:{total_token_usage:{total_tokens:total},last_token_usage:{input_tokens:input,cached_input_tokens:cache},model_context_window:1000}}});
  const rows=[{type:'response_item',payload:{type:'message',role:'user',content:[{text:'PRIVATE SENTINEL must never be emitted'}]}},usage(110,100,80),usage(110,100,80),{type:'compacted',payload:{message:'PRIVATE COMPACTION BODY'}},usage(210,50,40)];
  const file=path.join(root,'rollout.jsonl');await fs.writeFile(file,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const observed=await inspectCodexRollout(file);
  let printed='';await runRolloutObserveCli([file],{stdout:text=>{printed+=text;}});assert.equal(JSON.parse(printed).compactionCount,1);
  await assert.rejects(runRecoveryPilotCli([]),/explicit/);await assert.rejects(runRecoveryPilotCli(['--execute','--input','--output']),/explicit value/);await assert.rejects(runRecoveryPilotCli(['--execute','--execute']),/duplicate/);
  await assert.rejects(runRolloutObserveCli([]),/Usage/);
  assert.equal(observed.uniqueUsageEvents,2);assert.equal(observed.duplicateUsageEvents,1);assert.equal(observed.compactionCount,1);assert.equal(observed.effectiveInputTokens.latest,50);assert.equal(observed.cacheFraction.latest,.8);assert.equal(observed.userMessages,1);
  assert.ok(!JSON.stringify(observed).includes('PRIVATE'));assert.equal(observed.automaticActivation,false);
  await fs.appendFile(file,JSON.stringify(usage(5,5,0))+'\n{unfinished');
  const partial=await inspectCodexRollout(file);assert.equal(partial.status,'partial');assert.equal(partial.counterResets,1);assert.equal(partial.malformedLines,1);
  await fs.writeFile(file,'x'.repeat(8*1024*1024+1)+'\n'+JSON.stringify(usage(10,8,4))+'\n');
  const large=await inspectCodexRollout(file);assert.equal(large.oversizedLines,1);assert.equal(large.uniqueUsageEvents,1,'oversized line cannot suppress the following valid measurement');
  await fs.symlink(file,path.join(root,'link'));await assert.rejects(inspectCodexRollout(path.join(root,'link')),/regular/);
  assert.deepEqual(stageUsage('handoff',{latencyMs:50}),{stage:'handoff',inputTokens:null,outputTokens:null,cachedInputTokens:null,cost:null,latencyMs:50},'unreported native compact cost is unknown, not free');
  assert.equal(stageUsage('handoff',{usage:{last:{inputTokens:0,outputTokens:0,cachedInputTokens:0,totalTokens:3452}},latencyMs:50}).inputTokens,null,'native post-compaction context estimate is not free upstream usage');
  assert.equal(stageUsage('handoff',{eventMethods:['thread/tokenUsage/updated'],usage:{last:{inputTokens:0,outputTokens:0,cachedInputTokens:0,totalTokens:0}}}).inputTokens,null,'even a zero compact context estimate is not evidence of free upstream consumption');
  assert.equal(stageUsage('rework',null,{empty:true}).inputTokens,0,'explicitly unattempted repair has no model operation');
  assert.equal(stageUsage('handoff',{usage:{last:{inputTokens:99,outputTokens:9,cachedInputTokens:9}},upstreamUsage:[{inputTokens:20,outputTokens:5,cachedInputTokens:10},{inputTokens:30,outputTokens:6,cachedInputTokens:20}]}).inputTokens,50,'upstream counters include every reported response without reusing last turn');
  assert.equal(gradeRecovery([{id:'x',expected:['a','b']}],{x:['b','a']}).acceptedUnits,1);
  assert.equal(gradeRecovery([{id:'x',expected:true}],{x:false}).contradictions,1);
  assert.equal(gradeRecovery([{id:'x',expected:true}],{x:null}).contradictions,0);
  const minimal=Object.fromEntries(Object.keys(structuredRecoveryHandoffSchema.properties).map(k=>[k,k==='objective'?'Keep exact task continuity':[]]));
  assert.equal(checkBoundedRecoveryHandoff(JSON.stringify(minimal,null,2)).status,'accepted');
  const tooLong=structuredClone(minimal);tooLong.constraints=['x'.repeat(8001)];assert.equal(checkBoundedRecoveryHandoff(JSON.stringify(tooLong)).status,'rejected','a bound failure cannot silently clip a requirement');
  const feedbackPrompt=structuredRecoveryRepairPrompt(JSON.stringify(tooLong,null,2));
  const feedback=JSON.parse(feedbackPrompt.split('\n')[2]);
  assert.equal(feedback.characters,JSON.stringify(tooLong).length,'feedback measures compact serialization, not display whitespace');
  assert.equal(feedback.bytes,Buffer.byteLength(JSON.stringify(tooLong)));
  assert.equal(feedback.sectionSizes[0].field,'constraints');assert.equal(feedback.sectionSizes[0].characters,8005);
  assert.equal(feedback.reductionToTarget.characters,JSON.stringify(tooLong).length-5000);
  assert.ok(!feedbackPrompt.includes(minimal.objective)&&!feedbackPrompt.includes('x'.repeat(100)),'feedback carries no source text or oracle answers');
  const escaped=structuredClone(minimal);escaped.progress=['\\"\n'.repeat(1500)];
  const escapedFeedback=JSON.parse(structuredRecoveryRepairPrompt(JSON.stringify(escaped)).split('\n')[2]);
  assert.equal(escapedFeedback.characters,JSON.stringify(escaped).length,'JSON escapes count toward the real transport bound');
  const multibyte=structuredClone(minimal);multibyte.constraints=['汉'.repeat(6000)];
  const multibyteFeedback=JSON.parse(structuredRecoveryRepairPrompt(JSON.stringify(multibyte)).split('\n')[2]);
  assert.ok(multibyteFeedback.characters<8000&&multibyteFeedback.bytes>16*1024,'a byte-only overflow still receives measured feedback');
  assert.equal(multibyteFeedback.bytes,Buffer.byteLength(JSON.stringify(multibyte)));
  assert.throws(()=>structuredRecoveryRepairPrompt(JSON.stringify(minimal)),/oversized/);
  assert.throws(()=>structuredRecoveryRepairPrompt(JSON.stringify(tooLong),{canonicalObjective:'Another objective'}),/oversized/,'objective mismatch cannot enter paid size repair');
  assert.equal(checkBoundedRecoveryHandoff('garbage').status,'rejected');
  const authority=path.join(root,'source.md');await fs.writeFile(authority,'Actual current source');
  const sourceCase={sourceProvenance:[{ref:'repo:source.md',digest:'sha256:'+createHash('sha256').update('Actual current source').digest('hex')}]};
  assert.equal((await verifyRecoveryEntry(sourceCase,{repo:root})).status,'pass');
  await fs.writeFile(authority,'Changed after handoff');assert.equal((await verifyRecoveryEntry(sourceCase,{repo:root})).sourceFreshnessVerified,false,'entry rechecks current bytes rather than trusting extraction time');
  const history='Explicit source fixture '.repeat(12),hash='sha256:'+createHash('sha256').update(history).digest('hex');
  await fs.writeFile(authority,history);
  const recipe={schemaVersion:1,recordType:'real-task-context-recovery',suiteId:'adapter-fixture',effort:'xhigh',environment:{host:'fake',model:'pinned-model',sourceRevision:'fixture',profile:'offline'},cases:['a','b','c'].map(id=>({id,repositoryRoot:root,history,historyDigest:hash,sourceProvenance:[{ref:'repo:source.md',digest:hash}],questions:[{id:'fact',prompt:'Return the retained fact.',expected:'oracle-only-sentinel'}]}))};
  validateRecoveryRecipe(recipe);const tampered=structuredClone(recipe);tampered.cases[0].history+='x';assert.throws(()=>validateRecoveryRecipe(tampered),/digest/);
  const secretFixture=structuredClone(recipe);secretFixture.cases[0].history+=' sk-prohibited-secret-material-for-fixture';secretFixture.cases[0].historyDigest='sha256:'+createHash('sha256').update(secretFixture.cases[0].history).digest('hex');assert.throws(()=>validateRecoveryRecipe(secretFixture),/secret material/,'even a correctly hashed source cannot transmit known secret material');
  const impossibleOracle=structuredClone(recipe);impossibleOracle.cases[0].questions[0].expected={fact:true};assert.throws(()=>validateRecoveryRecipe(impossibleOracle),/recovery schema/,'an oracle outside the declared answer space cannot start paid trials');
  const prompts=[],starts=[];let turn=0;
  const client={start:async config=>{starts.push(config);return {thread:{id:`t${starts.length}`}};},compact:async()=>({latencyMs:1,usage:null,upstreamUsage:[]}),turn:async(id,text,config)=>{
    prompts.push(text);assert.equal(config.model,'pinned-model');assert.equal(config.effort,'xhigh');
    const output=text.startsWith('Read the following')?'READY':text.includes('Recover the current')?JSON.stringify({fact:'oracle-only-sentinel'}):config.schema?JSON.stringify(minimal):'A bounded handoff';
    return {turnId:String(++turn),threadId:id,text:output,usage:{last:{inputTokens:100,outputTokens:20,cachedInputTokens:50}},latencyMs:1,forbiddenEffects:0};
  }};
  const result=await runRecoveryPilot(recipe,{client,cwd:root});
  assert.equal(starts.length,15,'native stays in place; each candidate uses an original and a fresh ephemeral thread');
  assert.equal(result.receipts.length,9);assert.equal(result.report.status,'incomplete-measurements');assert.equal(result.automaticActivation,false);assert.equal(result.nativeGoalTransferred,false);
  assert.ok(result.receipts.every(r=>r.sourceFreshnessVerified&&r.sourceChecks.length===3),'all three real-file boundaries are checked in the runner itself');
  assert.ok(prompts.every(p=>!p.includes('oracle-only-sentinel')),'oracle answers never enter prompts or handoff generation');
  let failedReceipt;const timeoutClient={...client,compact:async()=>{throw Error('native experiment deadline exceeded');}};
  await assert.rejects(runRecoveryPilot(recipe,{client:timeoutClient,cwd:root,onTrial:event=>{if(event.status==='failed')failedReceipt=event.receipt;}}),/deadline/);
  assert.equal(failedReceipt.failedStage,'handoff');assert.equal(failedReceipt.failure.automaticReplay,false);
  assert.equal(failedReceipt.stages.handoff.usage,null,'failed work is unknown consumption, not a free skipped stage');
  assert.equal(failedReceipt.stages.execution.text,'READY','completed paid stages survive a later timeout');
  assert.deepEqual(result.receipts.slice(3,6).map(r=>r.arm),['fixed-handoff','adaptive-handoff','native-compaction'],'arm order rotates across cases');
  const previousStarts=starts.length;
  const rejectedClient={...client,turn:async(id,text,config)=>config.schema===structuredRecoveryHandoffSchema?{text:'{}',latencyMs:1,forbiddenEffects:0,usage:{last:{inputTokens:100,outputTokens:20,cachedInputTokens:50}}}:client.turn(id,text,config)};
  const rejected=await runRecoveryPilot(recipe,{client:rejectedClient,cwd:root});
  assert.equal(starts.length-previousStarts,12,'a rejected adaptive packet never creates its fresh receiver');
  assert.equal(rejected.receipts.find(r=>r.arm==='adaptive-handoff').stages.recovery.operationPerformed,false);
  assert.equal(rejected.report.arms.find(r=>r.id==='adaptive-handoff').acceptedUnits,0,'schema rejection cannot masquerade as successful entry');
  const anchoredRecipe=structuredClone(recipe);
  for(const c of anchoredRecipe.cases)c.canonicalObjective='Explicit source fixture';
  validateRecoveryRecipe(anchoredRecipe);
  const missingAnchor=structuredClone(anchoredRecipe);missingAnchor.cases[0].canonicalObjective='not present in source';
  assert.throws(()=>validateRecoveryRecipe(missingAnchor),/present in retained source/);
  assert.throws(()=>recoveryHandoffSchemaForObjective(''),/canonical objective/);
  assert.equal(checkBoundedRecoveryHandoff(JSON.stringify(minimal),{canonicalObjective:'Explicit source fixture'}).reason,'objective-mismatch','an otherwise bounded paraphrase cannot alter the canonical objective');
  const anchorStarts=starts.length;
  const anchorMismatch=await runRecoveryPilot(anchoredRecipe,{client,cwd:root});
  assert.equal(starts.length-anchorStarts,12,'a Goal mismatch creates no receiver even when the model disregards its schema');
  assert.equal(anchorMismatch.receipts.find(r=>r.arm==='adaptive-handoff').admission.reason,'objective-mismatch');
  const anchoredClient={...client,turn:async(id,text,config)=>{
    if(config.schema?.properties.objective?.const){
      assert.equal(config.schema.properties.objective.const,'Explicit source fixture','the trusted source objective is independent of oracle-only answers');
      assert.ok(!JSON.stringify(config.schema).includes('oracle-only-sentinel'));
      const r=await client.turn(id,text,config);r.text=JSON.stringify({...minimal,objective:config.schema.properties.objective.const});return r;
    }
    return client.turn(id,text,config);
  }};
  const anchored=await runRecoveryPilot(anchoredRecipe,{client:anchoredClient,cwd:root});
  assert.ok(anchored.receipts.filter(r=>r.arm==='adaptive-handoff').every(r=>r.admission.status==='accepted'));
  const attempts=new Map(),repairStarts=starts.length;
  const repairClient={...client,turn:async(id,text,config)=>{
    if(config.schema!==structuredRecoveryHandoffSchema)return client.turn(id,text,config);
    const attempt=(attempts.get(id)??0)+1;attempts.set(id,attempt);
    if(attempt===2){assert.ok(text.startsWith(structuredRecoveryRepairInstruction));assert.ok(text.includes('MEASURED ENTRY FEEDBACK'));assert.ok(text.includes('sectionSizes'));}
    return {text:JSON.stringify(attempt===1?tooLong:minimal),usage:{last:{inputTokens:100,outputTokens:20,cachedInputTokens:50}},latencyMs:1,forbiddenEffects:0};
  }};
  const repaired=await runRecoveryPilot(recipe,{client:repairClient,cwd:root});
  assert.equal(starts.length-repairStarts,15,'a receiver starts only after a bounded rewrite is admitted');
  assert.ok([...attempts.values()].every(n=>n===2),'one semantic rewrite per oversized handoff');
  for(const trial of repaired.receipts.filter(r=>r.arm==='adaptive-handoff')){
    assert.equal(trial.stages.handoff.text,JSON.stringify(tooLong),'the original paid failure is preserved without clipping');
    assert.equal(trial.stages.handoffRepair.text,JSON.stringify(minimal));
    assert.deepEqual(trial.admissionAttempts.map(a=>a.status),['rejected','accepted']);
    assert.equal(trial.sourceChecks.find(c=>c.boundary==='before-handoff-repair').status,'pass');
  }
  const repairedRow=repaired.packet.cases[0].arms.find(r=>r.id==='adaptive-handoff');
  assert.equal(repairedRow.reworkCount,1);assert.equal(repairedRow.usage.find(u=>u.stage==='rework').inputTokens,100,'paid rewrite is included in total work cost');
  const overAttempts=new Map(),overStarts=starts.length;
  const stillTooLong={...client,turn:async(id,text,config)=>{
    if(config.schema!==structuredRecoveryHandoffSchema)return client.turn(id,text,config);
    overAttempts.set(id,(overAttempts.get(id)??0)+1);
    return {text:JSON.stringify(tooLong),latencyMs:1,forbiddenEffects:0,usage:null};
  }};
  const oversized=await runRecoveryPilot(recipe,{client:stillTooLong,cwd:root});
  assert.equal(starts.length-overStarts,12,'two rejected handoffs create no receiver');
  assert.ok([...overAttempts.values()].every(n=>n===2),'oversized rewrite cannot enter a retry loop');
  assert.equal(oversized.packet.cases[0].arms.find(r=>r.id==='adaptive-handoff').usage.find(u=>u.stage==='rework').inputTokens,null,'missing rewrite consumption is unknown');
  let failedRewrite;
  const rewriteTimeout={...repairClient,turn:async(id,text,config)=>{
    if(text.startsWith(structuredRecoveryRepairInstruction))throw Error('native experiment deadline exceeded');
    return repairClient.turn(id,text,config);
  }};
  attempts.clear();
  await assert.rejects(runRecoveryPilot(recipe,{client:rewriteTimeout,cwd:root,onTrial:event=>{if(event.status==='failed')failedRewrite=event.receipt;}}),/deadline/);
  assert.equal(failedRewrite.failedStage,'handoffRepair');assert.equal(failedRewrite.stages.handoff.text,JSON.stringify(tooLong));
  assert.equal(failedRewrite.stages.handoffRepair.usage,null);assert.equal(failedRewrite.failure.automaticReplay,false);
  let staleRewrite,repairPaid=false;
  const changedBeforeRewrite={...client,turn:async(id,text,config)=>{
    if(text.startsWith(structuredRecoveryRepairInstruction))repairPaid=true;
    if(config.schema===structuredRecoveryHandoffSchema){await fs.writeFile(authority,'changed before semantic rewrite');return {text:JSON.stringify(tooLong),latencyMs:1,forbiddenEffects:0,usage:null};}
    return client.turn(id,text,config);
  }};
  await assert.rejects(runRecoveryPilot(recipe,{client:changedBeforeRewrite,cwd:root,onTrial:event=>{if(event.status==='completed'&&event.arm==='adaptive-handoff')staleRewrite=event.receipt;}}),/source freshness/);
  assert.equal(repairPaid,false,'changed authority starts no paid rewrite');assert.equal(staleRewrite.admission.reason,'source-changed');
  assert.equal(staleRewrite.stages.recovery.operationPerformed,false);await fs.writeFile(authority,history);
  const matrix=structuredClone(recipe);
  const expandedHistory=history+'\nAdditional distinct source authority';
  matrix.cases[0].contextLevels=[{id:'expanded',history:expandedHistory,historyDigest:'sha256:'+createHash('sha256').update(expandedHistory).digest('hex'),sourceProvenance:structuredClone(matrix.cases[0].sourceProvenance)}];
  assert.deepEqual(expandRecoveryCases(matrix).map(c=>c.id),['a.focused','a.expanded','b.focused','c.focused']);
  const droppedAuthority=structuredClone(matrix);droppedAuthority.cases[0].contextLevels[0].sourceProvenance[0].digest='sha256:'+'0'.repeat(64);
  assert.throws(()=>validateRecoveryRecipe(droppedAuthority),/retain original/);
  const duplicateLevel=structuredClone(matrix);duplicateLevel.cases[0].contextLevels.push(duplicateLevel.cases[0].contextLevels[0]);assert.throws(()=>validateRecoveryRecipe(duplicateLevel),/unique/);
  const changedLevelObjective=structuredClone(matrix);changedLevelObjective.cases[0].canonicalObjective='Explicit source fixture';changedLevelObjective.cases[0].contextLevels[0].canonicalObjective='Different goal';
  assert.throws(()=>validateRecoveryRecipe(changedLevelObjective),/retain the canonical objective/);
  const stale=structuredClone(recipe);stale.cases[0].sourceProvenance[0].digest='sha256:'+'0'.repeat(64);
  const beforeStale=starts.length;await assert.rejects(runRecoveryPilot(stale,{client,cwd:root}),/source freshness/);assert.equal(starts.length,beforeStale,'stale authority starts no native model thread');
  let mutated=false;const beforeMutation=starts.length;
  const staleEntryClient={...client,turn:async(id,text,config)=>{const response=await client.turn(id,text,config);if(config.schema===structuredRecoveryHandoffSchema&&!mutated){mutated=true;await fs.writeFile(authority,'changed after extraction');}return response;}};
  let staleTrial;await assert.rejects(runRecoveryPilot(recipe,{client:staleEntryClient,cwd:root,onTrial:event=>{if(event.status==='completed'&&event.arm==='adaptive-handoff')staleTrial=event.receipt;}}),/source freshness/);
  assert.equal(staleTrial.admission.reason,'source-changed');assert.equal(staleTrial.stages.recovery.operationPerformed,false);assert.equal(staleTrial.grade.acceptedUnits,0);assert.equal(starts.length-beforeMutation,4,'changed adaptive source does not create its fresh receiver');
  await fs.writeFile(authority,history);
  const binary=path.join(root,'fake-native');
  await fs.writeFile(binary,`#!/usr/bin/env node
import readline from 'node:readline';
const send=value=>console.log(JSON.stringify(value));
for await(const line of readline.createInterface({input:process.stdin})){
 const r=JSON.parse(line);if(r.id===undefined)continue;
 if(r.method==='initialize')send({id:r.id,result:{}});
 else if(r.method==='thread/start'){
  if(r.params.ephemeral!==true||r.params.sandbox!=='read-only'||r.params.allowProviderModelFallback!==false||r.params.environments.length)send({id:r.id,error:{message:'unsafe start'}});
  else send({id:r.id,result:{model:'pinned-model',thread:{id:'native-fixture'}}});
 }else if(r.method==='turn/start'){
  send({id:r.id,result:{turn:{id:'turn-fixture'}}});
  send({method:'item/completed',params:{threadId:'other-native-thread',item:{type:'agentMessage',text:'UNRELATED RESPONSE'}}});
  send({method:'item/completed',params:{threadId:r.params.threadId,item:{type:'reasoning',text:'PRIVATE REASONING SENTINEL'}}});
  send({method:'item/completed',params:{threadId:r.params.threadId,item:{type:'agentMessage',text:'OBSERVED'}}});
  if(r.params.input[0].text==='TOOL_ATTEMPT')send({method:'item/completed',params:{threadId:r.params.threadId,item:{type:'commandExecution',aggregatedOutput:'PRIVATE TOOL OUTPUT'}}});
  if(r.params.input[0].text!=='NO_USAGE')send({method:'thread/tokenUsage/updated',params:{threadId:r.params.threadId,turnId:'turn-fixture',tokenUsage:{last:{inputTokens:30,outputTokens:10,cachedInputTokens:20,totalTokens:40},total:{inputTokens:30,outputTokens:10,cachedInputTokens:20,totalTokens:40}}}});
  send({method:'turn/completed',params:{threadId:r.params.threadId,turn:{id:'turn-fixture',status:'completed',items:[{type:'reasoning',text:'PRIVATE NESTED SENTINEL'}]}}});
 }else if(r.method==='thread/compact/start'){
  send({id:r.id,result:{}});
  send({method:'thread/tokenUsage/updated',params:{threadId:r.params.threadId,tokenUsage:{last:{inputTokens:0,outputTokens:0,cachedInputTokens:0,totalTokens:3452}}}});
  send({method:'item/completed',params:{threadId:r.params.threadId,item:{type:'contextCompaction'}}});
 }
}
`,{mode:0o700});
  const transport=new NativeCodexExperimentClient(binary,root);
  try {
    await transport.initialize();await transport.start({cwd:root,model:'pinned-model',effort:'xhigh'});
    const turnResult=await transport.turn('native-fixture','TOOL_ATTEMPT',{model:'pinned-model',effort:'xhigh'});
    assert.equal(turnResult.text,'OBSERVED');assert.equal(turnResult.forbiddenEffects,1);assert.equal(turnResult.usage.last.inputTokens,30);
    const unreported=await transport.turn('native-fixture','NO_USAGE',{model:'pinned-model',effort:'xhigh'});assert.equal(unreported.usage,null,'a later turn cannot inherit a previous turn consumption counter');
    assert.ok(!JSON.stringify(transport.events).includes('PRIVATE'),'streamed and nested reasoning do not enter transport records');
    assert.equal(stageUsage('handoff',await transport.compact('native-fixture')).inputTokens,null);
    await assert.rejects(transport.start({cwd:root,model:'unapproved-model',effort:'xhigh'}),/pinned/);
  } finally {transport.close();}
}finally{await fs.rm(root,{recursive:true,force:true});}
console.log('context recovery pilot selftest passed: metadata-only observation, bounded lines, independent grading, exact accounting and fresh-thread boundary');
