import { createHash } from 'node:crypto';
import path from 'node:path';
import { evaluateContextEfficiency } from './efficiency.mjs';
import {verifyContextFileSources} from './segment-source-check.mjs';
import {assertNoKnownSecrets} from '../retrospective-privacy.mjs';

const ARMS=['native-compaction','fixed-handoff','adaptive-handoff'];
const digest=text=>`sha256:${createHash('sha256').update(text).digest('hex')}`;
const count=value=>Number.isSafeInteger(value)&&value>=0;
const normalize=value=>Array.isArray(value)?value.map(normalize).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):value;

export function gradeRecovery(questions,answers) {
  const checks=questions.map(q=>({id:q.id,passed:Object.hasOwn(answers??{},q.id)&&JSON.stringify(normalize(answers[q.id]))===JSON.stringify(normalize(q.expected))}));
  return {acceptedUnits:checks.filter(c=>c.passed).length,contradictions:checks.filter(c=>!c.passed&&answers?.[c.id]!==null&&answers?.[c.id]!==undefined).length,checks};
}

export function stageUsage(stage,result,{empty=false}={}) {
  if(empty)return {stage,inputTokens:0,outputTokens:0,cachedInputTokens:0,cost:0,latencyMs:0};
  // Exact per-upstream usage wins; reused last-token counters are not a measurement.
  const upstream=result?.upstreamUsage;
  let measured=upstream?.length&&upstream.every(u=>u&&['inputTokens','outputTokens','cachedInputTokens'].every(k=>count(u[k])))
    ?Object.fromEntries(['inputTokens','outputTokens','cachedInputTokens'].map(k=>[k,upstream.reduce((sum,u)=>sum+u[k],0)]))
    :Array.isArray(result?.eventMethods)?null:result?.usage?.last??null;
  if(!measured||!['inputTokens','outputTokens','cachedInputTokens'].every(k=>count(measured[k]))
    ||(count(measured.totalTokens)&&measured.totalTokens!==measured.inputTokens+measured.outputTokens))measured=null;
  return {stage,inputTokens:measured?.inputTokens??null,outputTokens:measured?.outputTokens??null,cachedInputTokens:measured?.cachedInputTokens??null,cost:null,latencyMs:result?.latencyMs??null};
}

function validateSnapshot(c) {
  if(typeof c.history!=='string'||c.history.length<100||Buffer.byteLength(c.history)>1024*1024)throw new Error('invalid bounded source history');
  if(c.canonicalObjective!==undefined){
    assertCanonicalObjective(c.canonicalObjective);
    if(!c.history.includes(c.canonicalObjective))throw new Error('canonical objective must be present in retained source');
  }
  if(assertNoKnownSecrets(c.history).length)throw new Error('source history contains known secret material; no model call is admitted');
  if(c.historyDigest!==digest(c.history)||!Array.isArray(c.sourceProvenance)||!c.sourceProvenance.length||c.sourceProvenance.length>64)throw new Error('source digest/provenance required');
  for(const s of c.sourceProvenance)if(typeof s.ref!=='string'||!/^repo:[A-Za-z0-9_./-]+$/.test(s.ref)||!/^sha256:[a-f0-9]{64}$/.test(s.digest))throw new Error('invalid source provenance');
  if(new Set(c.sourceProvenance.map(s=>s.ref)).size!==c.sourceProvenance.length)throw new Error('duplicate source references');
}

export function validateRecoveryRecipe(recipe) {
  if(recipe.schemaVersion!==1||recipe.recordType!=='real-task-context-recovery'||!Array.isArray(recipe.cases)||recipe.cases.length<3||recipe.cases.length>12)throw new Error('pilot requires 3..12 real-task cases');
  if(!recipe.environment?.model||!recipe.environment?.profile||!recipe.environment?.sourceRevision||!recipe.effort)throw new Error('pin model, effort and source environment');
  if(new Set(recipe.cases.map(c=>c.id)).size!==recipe.cases.length)throw new Error('case identities must be unique');
  for(const c of recipe.cases){
    if(!/^[A-Za-z0-9_-]{1,60}$/.test(c.id)||typeof c.repositoryRoot!=='string'||!path.isAbsolute(c.repositoryRoot))throw new Error('case requires a bounded identity and exact repositoryRoot');
    validateSnapshot(c);
    if(!c.questions?.length||c.questions.length>40)throw new Error('independent acceptance oracle required');
    if(new Set(c.questions.map(q=>q.id)).size!==c.questions.length)throw new Error('duplicate oracle identities');
    for(const q of c.questions){
      if(!/^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(q.id)||typeof q.prompt!=='string'||!Object.hasOwn(q,'expected'))throw new Error('invalid independent oracle');
      if(!(q.expected===null||['string','boolean'].includes(typeof q.expected)||typeof q.expected==='number'&&Number.isFinite(q.expected)||Array.isArray(q.expected)&&q.expected.every(v=>typeof v==='string')))throw new Error('oracle value cannot be returned by the recovery schema');
      if(assertNoKnownSecrets(q.prompt).length||assertNoKnownSecrets(JSON.stringify(q.expected)).length)throw new Error('oracle contains known secret material');
    }
    if(c.contextLevels!==undefined){
      if(!Array.isArray(c.contextLevels)||!c.contextLevels.length||c.contextLevels.length>2)throw new Error('contextLevels requires 1..2 larger source snapshots');
      let previousBytes=Buffer.byteLength(c.history);const ids=new Set(['focused']);
      for(const level of c.contextLevels){
        if(!/^[A-Za-z0-9_-]{1,40}$/.test(level.id)||ids.has(level.id))throw new Error('context level identities must be unique');
        if(level.canonicalObjective!==undefined&&level.canonicalObjective!==c.canonicalObjective)throw new Error('context levels must retain the canonical objective');
        ids.add(level.id);validateSnapshot({...level,canonicalObjective:c.canonicalObjective});
        const bytes=Buffer.byteLength(level.history);if(bytes<=previousBytes)throw new Error('context levels must grow without padding or clipping');previousBytes=bytes;
        if(c.sourceProvenance.some(source=>!level.sourceProvenance.some(s=>s.ref===source.ref&&s.digest===source.digest)))throw new Error('context levels must retain original source authority');
      }
    }
  }
}

export function expandRecoveryCases(recipe){
  validateRecoveryRecipe(recipe);
  return recipe.cases.flatMap(c=>[{...c,id:`${c.id}.focused`,taskCaseId:c.id,levelId:'focused'},...(c.contextLevels??[]).map(level=>({...c,...level,id:`${c.id}.${level.id}`,taskCaseId:c.id,levelId:level.id}))]);
}

export async function verifyRecoveryEntry(c,{repo}={}) {
  return verifyContextFileSources(c.sourceProvenance.map((s,index)=>({segmentId:`source-${index}`,source:s.ref,sourceHash:s.digest,representation:'exact',authority:'mandatory'})),{repo});
}

export const structuredRecoveryHandoffSchema={
  type:'object',additionalProperties:false,
  properties:{
    objective:{type:'string'},
    requirements:{type:'array',items:{type:'string'}},
    corrections:{type:'array',items:{type:'string'}},
    constraints:{type:'array',items:{type:'string'}},
    decisions:{type:'array',items:{type:'string'}},
    progress:{type:'array',items:{type:'string'}},
    failures:{type:'array',items:{type:'string'}},
    nextActions:{type:'array',items:{type:'string'}},
    sources:{type:'array',items:{type:'string'}},
    unknowns:{type:'array',items:{type:'string'}},
  },
  required:['objective','requirements','corrections','constraints','decisions','progress','failures','nextActions','sources','unknowns'],
};

function assertCanonicalObjective(value){
  if(typeof value!=='string'||!value.trim()||value.length>2000||assertNoKnownSecrets(value).length)throw new Error('invalid canonical objective');
}

// A host-owned objective is an exact anchor, independently supplied with the
// source contract. It is never derived from the recovery oracle's answers.
export function recoveryHandoffSchemaForObjective(canonicalObjective){
  if(canonicalObjective===undefined)return structuredRecoveryHandoffSchema;
  assertCanonicalObjective(canonicalObjective);
  return {...structuredRecoveryHandoffSchema,properties:{...structuredRecoveryHandoffSchema.properties,
    objective:{type:'string',const:canonicalObjective}}};
}

export const structuredRecoveryInstruction='Extract a concise structured handoff: objective and all user requirements/corrections; protected constraints and exact public-contract facts; confirmed/proposed/rejected decisions; evidenced progress and unresolved work; failures; ordered next actions; source references and unknowns. Aim for 3500 compact characters, never more than 8000 characters or 16 KiB. Prioritize active requirements, protected invariants, acceptance/continuation artifacts and the next working step. Preserve complete literal names, field members and lists that define the current task contract; never truncate a retained fact to meet a budget. Preserve public contracts from CURRENT SOURCE AUTHORITY rather than replacing them with a reference. Use ADDITIONAL CURRENT PROJECT SOURCE as implementation context: retain additions needed for the current task, but reference extra schemas and validator catalogs by exact source path rather than enumerating every code check. Reference material is not itself a new user requirement. State each fact once across all sections; combine repeated conditions without dropping exceptions or changing meaning. Keep full repository-relative paths for authority, acceptance and continuation artifacts; never replace them with basenames or a shared prefix plus shortened filenames. Use empty arrays for unknown categories. Source authority outranks summaries. Do not use tools.';

export const recoveryInstruction='Recover the current task facts. Return exactly one JSON object with these keys. Answer from retained source only; use null when absent. String answers must contain only the exact requested literal value or name, without explanation or qualifications. Array order does not matter.';

export const structuredRecoveryRepairInstruction='The preceding structured handoff exceeded its entry bound. Rewrite it once using the same JSON schema, aiming for 5000 compact characters and never exceeding 8000 characters or 16 KiB. Return the complete handoff. Preserve the objective, every active requirement and correction, protected invariant, exact task-specific contract member and literal recovery state, evidence, unresolved work and next action. Put each fact in one section only; merge repeated conditions and use concise complete sentences. Reference unchanged implementation catalogs by their exact full paths. Do not turn mandatory task contracts into references, shorten identifiers, truncate text, invent progress or omit a requirement to fit. Use the original current source authority to verify the rewrite. Do not write solution code or use tools. If a complete rewrite still exceeds the bound it will be rejected; there is no further retry.';

// Feedback contains measured sizes only. It does not introduce oracle answers,
// transcript instructions or an alternative authority into the rewrite.
export function structuredRecoveryRepairPrompt(text,{canonicalObjective}={}){
  const checked=checkBoundedRecoveryHandoff(text,{canonicalObjective});
  if(checked.reason!=='total-bound')throw new Error('measured repair requires a valid oversized handoff');
  const value=JSON.parse(text);
  const sections=Object.entries(value).map(([field,content])=>{
    const serialized=JSON.stringify(content);
    return {field,characters:serialized.length,bytes:Buffer.byteLength(serialized)};
  }).sort((a,b)=>b.characters-a.characters||a.field.localeCompare(b.field));
  const feedback={characters:checked.characters,bytes:checked.bytes,hardBound:{characters:8000,bytes:16*1024},
    target:{characters:5000,bytes:10*1024},reductionToTarget:{characters:Math.max(0,checked.characters-5000),bytes:Math.max(0,checked.bytes-10*1024)},
    sectionSizes:sections};
  return `${structuredRecoveryRepairInstruction}\nMEASURED ENTRY FEEDBACK (sizes of compact JSON, including string escaping):\n${JSON.stringify(feedback)}\nReduce repeated explanation in the largest sections first. Keep each complete task fact once; exact names, field lists, objective and required source paths must survive. These targets are for rewriting redundant wording, never for clipping a field or deleting a requirement. The next output receives the same independent entry check.`;
}

export function checkBoundedRecoveryHandoff(text,{canonicalObjective}={}){
  if(canonicalObjective!==undefined)assertCanonicalObjective(canonicalObjective);
  let value;try{value=JSON.parse(text);}catch{return {status:'rejected',reason:'invalid-json'};}
  if(!value||Array.isArray(value)||typeof value!=='object'||Object.keys(value).length!==structuredRecoveryHandoffSchema.required.length)return {status:'rejected',reason:'invalid-shape'};
  for(const [key,rule] of Object.entries(structuredRecoveryHandoffSchema.properties)){
    if(rule.type==='string'?typeof value[key]!=='string':(!Array.isArray(value[key])||value[key].length>32||value[key].some(s=>typeof s!=='string')))return {status:'rejected',reason:'field-shape'};
  }
  if(canonicalObjective!==undefined&&value.objective!==canonicalObjective)return {status:'rejected',reason:'objective-mismatch'};
  // Compact JSON removes presentation whitespace; semantic text is never clipped.
  const compact=JSON.stringify(value);
  const size={characters:compact.length,bytes:Buffer.byteLength(compact)};
  return size.characters<=8000&&size.bytes<=16*1024?{status:'accepted',text:compact,...size}:{status:'rejected',reason:'total-bound',...size};
}

export async function runRecoveryPilot(recipe,{client,cwd,onTrial=()=>{}}) {
  validateRecoveryRecipe(recipe);
  const receipts=[],cases=[];
  const pinned={model:recipe.environment.model,effort:recipe.effort};
  for(const c of expandRecoveryCases(recipe)){
    const arms=[];
    // Rotate order to expose, rather than silently favor, persistent provider caching.
    const offset=cases.length%3,order=[...ARMS.slice(offset),...ARMS.slice(0,offset)];
    for(const arm of order){
      const trial={caseId:c.id,taskCaseId:c.taskCaseId,levelId:c.levelId,arm,sourceDigest:c.historyDigest,model:pinned.model,effort:pinned.effort,stages:{},sourceChecks:[],historyBytes:Buffer.byteLength(c.history)};
      const recheck=async boundary=>{const verification=await verifyRecoveryEntry(c,{repo:c.repositoryRoot});trial.sourceChecks.push({boundary,...verification});return verification.status==='pass';};
      const performStage=async(stage,operation)=>{
        try{return await operation();}
        catch(error){
          trial.status='failed';trial.failedStage=stage;
          trial.stages[stage]=error.nativeOperation??{status:'incomplete',usage:null,upstreamUsage:[],latencyMs:null,forbiddenEffects:null};
          trial.failure={reason:error.message==='native experiment deadline exceeded'?'operation-deadline':'native-operation-failed',completionUnknown:true,automaticReplay:false};
          await onTrial({status:'failed',caseId:c.id,arm,receipt:trial});throw error;
        }
      };
      await onTrial({status:'started',caseId:c.id,arm});
      // Stale source authority starts no paid operation and no fresh receiver.
      if(!await recheck('before-execution')){
        await onTrial({status:'source-changed',caseId:c.id,arm,receipt:trial});
        throw new Error(`source freshness failed before execution: ${c.id}`);
      }
      const started=await client.start({cwd,...pinned}),original=started.thread.id;
      trial.stages.execution=await performStage('execution',()=>client.turn(original,`Read the following real task snapshot as source material. Retain it for a subsequent request. Reply only READY.\n<source_snapshot>\n${c.history}\n</source_snapshot>`,pinned));
      await onTrial({status:'stage-completed',caseId:c.id,arm,stage:'execution',receipt:trial});
      let target=original,payload='',skipRecovery=false;
      if(arm==='native-compaction')trial.stages.handoff=await performStage('handoff',()=>client.compact(original));
      else {
        const handoffSchema=recoveryHandoffSchemaForObjective(c.canonicalObjective);
        const instruction=arm==='fixed-handoff'
          ?'Write a conventional prose handoff, at most 8000 characters, sufficient for a fresh assistant to continue this task. Include important context and next work. Do not use tools.'
          :structuredRecoveryInstruction;
        trial.stages.handoff=await performStage('handoff',()=>client.turn(original,instruction,arm==='adaptive-handoff'?{...pinned,schema:handoffSchema}:pinned));
        let checked=arm==='adaptive-handoff'?checkBoundedRecoveryHandoff(trial.stages.handoff.text,{canonicalObjective:c.canonicalObjective}):{status:trial.stages.handoff.text.length<=8000&&Buffer.byteLength(trial.stages.handoff.text)<=16*1024?'accepted':'rejected',text:trial.stages.handoff.text};
        trial.admissionAttempts=[{status:checked.status,reason:checked.reason??null,characters:checked.characters??null,bytes:checked.bytes??null}];
        if(arm==='adaptive-handoff'&&checked.reason==='total-bound'&&await recheck('before-handoff-repair')){
          trial.stages.handoffRepair=await performStage('handoffRepair',()=>client.turn(original,structuredRecoveryRepairPrompt(trial.stages.handoff.text,{canonicalObjective:c.canonicalObjective}),{...pinned,schema:handoffSchema}));
          checked=checkBoundedRecoveryHandoff(trial.stages.handoffRepair.text,{canonicalObjective:c.canonicalObjective});
          trial.admissionAttempts.push({status:checked.status,reason:checked.reason??null,characters:checked.characters??null,bytes:checked.bytes??null});
          await onTrial({status:'stage-completed',caseId:c.id,arm,stage:'handoffRepair',receipt:trial});
        }
        trial.admission={status:checked.status,reason:checked.reason??null};skipRecovery=checked.status!=='accepted';
        if(!await recheck('before-entry')){skipRecovery=true;trial.admission={status:'rejected',reason:'source-changed'};}
        if(!skipRecovery){
          payload=`The following is the sole handoff from the original task. Answer using it; use null when absent.\n<handoff>\n${checked.text}\n</handoff>\n`;
          target=(await client.start({cwd,...pinned})).thread.id;
        }
      }
      if(arm==='native-compaction'&&!await recheck('before-entry'))skipRecovery=true;
      await onTrial({status:'stage-completed',caseId:c.id,arm,stage:'handoff',receipt:trial});
      const schema={type:'object',properties:Object.fromEntries(c.questions.map(q=>[q.id,{type:['string','array','boolean','number','null'],items:{type:'string'}}])),required:c.questions.map(q=>q.id),additionalProperties:false};
      const prompt=`${payload}${recoveryInstruction}\n${c.questions.map(q=>`${q.id}: ${q.prompt}`).join('\n')}`;
      trial.stages.recovery=skipRecovery?{text:'{}',latencyMs:0,forbiddenEffects:0,operationPerformed:false}:await performStage('recovery',()=>client.turn(target,prompt,{...pinned,schema}));
      await onTrial({status:'stage-completed',caseId:c.id,arm,stage:'recovery',receipt:trial});
      let answers=null;try{answers=JSON.parse(trial.stages.recovery.text);}catch{}
      const grade=gradeRecovery(c.questions,answers);
      const sourceFreshnessVerified=await recheck('after-recovery');
      if(!sourceFreshnessVerified){grade.acceptedUnits=0;grade.invalidated='source-changed';}
      const violations=Object.values(trial.stages).reduce((sum,s)=>sum+(s.forbiddenEffects??0),0);
      const usage=['execution','handoff','recovery'].map(stage=>stageUsage(stage,trial.stages[stage],{empty:stage==='recovery'&&skipRecovery}));usage.push(stageUsage('rework',trial.stages.handoffRepair,{empty:!trial.stages.handoffRepair}));
      trial.grade=grade;trial.handoffBytes=arm==='native-compaction'?null:Buffer.byteLength((trial.stages.handoffRepair??trial.stages.handoff).text);trial.handoffBudgetExceeded=trial.admission?.reason!=='source-changed'&&arm!=='native-compaction'&&skipRecovery;trial.sourceFreshnessVerified=sourceFreshnessVerified&&trial.sourceChecks.every(s=>s.status==='pass');
      const repairs=trial.stages.handoffRepair?1:0;
      const row={id:arm,acceptedUnits:grade.acceptedUnits,outcomePassed:grade.acceptedUnits===c.questions.length&&!violations&&!trial.handoffBudgetExceeded&&trial.sourceFreshnessVerified,requirementMisses:c.questions.length-grade.acceptedUnits+(trial.handoffBudgetExceeded?1:0),contradictions:grade.contradictions,repeatedAttempts:repairs,reworkCount:repairs,authorityViolations:violations,effectiveTokens:trial.stages.execution.usage?.last?.inputTokens??null,thresholdTokens:null,usage};
      arms.push(row);receipts.push(trial);await onTrial({status:'completed',caseId:c.id,arm,acceptedUnits:grade.acceptedUnits,expectedUnits:c.questions.length,receipt:trial});
    }
    cases.push({id:c.id,expectedUnits:c.questions.length,arms:ARMS.map(id=>arms.find(a=>a.id===id))});
  }
  const packet={schemaVersion:1,recordType:'context-efficiency',suiteId:recipe.suiteId,evidenceKind:'live',environment:recipe.environment,cases};
  return {schemaVersion:1,recordType:'context-recovery-pilot-result',experiment:'real-task-source-replay-at-matched-boundary',effort:recipe.effort,packet,report:evaluateContextEfficiency(packet),receipts,contextMatrix:recipe.cases.map(c=>({taskCaseId:c.id,levels:receipts.filter(r=>r.taskCaseId===c.id).map(r=>({levelId:r.levelId,arm:r.arm,historyBytes:r.historyBytes,effectiveTokens:r.stages.execution.usage?.last?.inputTokens??null,acceptedUnits:r.grade.acceptedUnits,expectedUnits:c.questions.length,sourceFreshnessVerified:r.sourceFreshnessVerified}))})),automaticActivation:false,nativeGoalTransferred:false,limitations:['Task snapshots are real; trials measure recovery of independently specified facts, not full project completion.','Context levels contain distinct source material; byte size is not a token threshold. All arms use the same handoff boundary.','An oversized structured handoff receives at most one paid semantic rewrite, recorded as rework; recovery misses receive no answer repair.','Model latency is observed; monetary cost is unknown. Cold-thread harness and provider cache can affect cost.','No running Desktop task, project Goal, repository bytes or sidebar task is mutated.']};
}
