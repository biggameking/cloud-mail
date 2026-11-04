#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { buildWorkflowActivationPlan } from '../hooks/workflow-activation-core.mjs';
import { workflowHostProfile } from '../hooks/workflow-host-adapters.mjs';
import { isUiDissatisfaction, validateUiRefinement, validateRefinementContinuity, validateRefinementArtifacts } from './devrules-lib/ui/refinement.mjs';
import { validateTaskEvidence } from './devrules-lib/ui/task-evidence.mjs';
import { runUiCommand } from './devrules-lib/ui-command.mjs';
import { taskContractDigest } from './devrules-lib/ui/task-contract.mjs';
import { validateSchemaValue } from './devrules-lib/schema-validate.mjs';
import { simpleControlVisualPlan, rasterFixture } from './ui-visual-production-test-support.mjs';
const root=path.resolve(import.meta.dirname,'..');
const repo=await fs.mkdtemp(path.join(os.tmpdir(),'ui-refinement-'));
let count=0;
const check=(value,message)=>{assert.ok(value,message);count+=1;};
const has=(errors,code)=>errors.some(item=>item.code===`ui_refinement_${code}`);
const sha=bytes=>`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}`;
async function file(p,value){const bytes=Buffer.isBuffer(value)?value:Buffer.from(typeof value==='string'?value:JSON.stringify(value));await fs.mkdir(path.dirname(path.join(repo,p)),{recursive:true});await fs.writeFile(path.join(repo,p),bytes);return {path:p,sha256:sha(bytes)};}
try {
  for(const prompt of ['我对当前UI不满意','这个界面还是不好看，总在调细节','各个页面风格不统一，帮我整体优化','只诊断当前UI为什么难看，不要改代码','The current UI looks generic and inconsistent','I am dissatisfied with the current interface']) {
    const r=routeFractalContext(root,{prompt});
    if (prompt.startsWith('只诊断')) check(r.receipt.promptIntent.outcomeMode.mode === 'read_only', 'Diagnosis routing preserves the explicit no-code boundary.');
    check(r.routes.some(n=>n.id==='ui-dissatisfaction-diagnosis'),`Diagnosis route missing: ${prompt}`);
    check(r.routes.some(n=>n.id==='ui-design-standards'),`UI contract owner missing: ${prompt}`);
    const plan=buildWorkflowActivationPlan(r.routes,{routingReceipt:r.receipt,hostProfile:workflowHostProfile('codex')});
    check(plan.obligations.some(o=>o.id==='diagnose-ui-dissatisfaction'),`Diagnosis is not an executable obligation: ${prompt}`);
    check(r.routes.some(n=>n.target.endsWith('design-refactor-existing-project.md')),`Existing refactor workflow is not selected: ${prompt}`);
  }
  for(const prompt of ['数据库性能不满意，修复查询','不要改UI，修复数据库','解释什么是UI设计','Implement a routing test, example: "the UI looks ugly"','之前我被路由到了UI不满意诊断，这次修数据库']) {
    const r=routeFractalContext(root,{prompt});check(!r.routes.some(n=>n.id==='ui-dissatisfaction-diagnosis'),`Unrelated/excluded work routed: ${prompt}`);
  }
  check(!isUiDissatisfaction('不满意'),'A bare complaint must not guess a UI target.');
  const baseline=await file('artifacts/before.png',rasterFixture(800,600));
  const standard=await file('docs/design-materials/standard.md','Project visual standard: semantic type roles and one Button owner; this is a contract fixture, not aesthetic evidence.');
  await file('src/Button.tsx','export const Button = () => <button>Open</button>;');
  const graph={authority:{mode:'project_native',paths:[standard.path]},nodes:[{id:'product.root',kind:'product'},{id:'home',kind:'screen',componentIds:['button']},{id:'settings',kind:'screen',componentIds:['button']},{id:'button',kind:'component',sourcePaths:['src/Button.tsx']}]};
  const task={schemaVersion:1,taskId:'repair-fixture',status:'active',objective:'当前UI不满意',userRole:'visitor',primaryTask:'Open details',scope:{surfaceIds:['home','settings'],sourcePaths:['src/Button.tsx']},constraints:Object.fromEntries(['mustPreserve','mustRemove','mustAdd','mustNot','mustChange','locked','terminology','productFacts'].map(k=>[k,[]])),informationArchitecture:{purpose:'Open details',hierarchy:['subject','action'],primaryActions:['open'],secondaryActions:[]},visualDirection:'Object-led layout with calm control hierarchy',motion:{material:false,requirements:[],reducedMotion:'Static'},targets:[{platform:'web',viewportOrDevice:'800x600',states:['default']}],acceptanceCriteria:[{id:'coherence',statement:'The standard is followed and visual direction is convincing on both screens.',evidenceDimensions:['visual'],constraintRefs:[]}],regressionRisks:[],feedbackLedger:[],variants:{required:false},review:{independentReviewRequired:true},visualProduction:simpleControlVisualPlan(['home','settings'])};
  check(has(validateUiRefinement(task,graph),'missing'),'Dissatisfaction cannot compile without diagnosis.');
  check(validateUiRefinement({...task,objective:'Change the button label'},graph).length===0,'Routine UI edits do not require this diagnosis.');
  const feedbackOnly={...task,objective:'Improve coherence',feedbackLedger:[{statement:'各个页面不统一',disposition:'active'}]};
  check(has(validateUiRefinement(feedbackOnly,graph),'missing'),'Rewording the objective cannot erase active feedback.');
  task.uiRefinement={schemaVersion:1,scope:'product',trigger:'当前UI不满意',reflection:'Fixture: local duplicate button styles drifted while source-only review missed uneven hierarchy.',standard,standardDecision:'retain',direction:'Use one control voice and quieter secondary content.',axes:{consistency:{status:'issue',observation:'Fixture observation: buttons differ between consumers.',evidence:[baseline]},aesthetics:{status:'sound',observation:'Fixture observation: overall composition remains suitable.',evidence:[baseline]}},findings:[{id:'button-drift',axis:'consistency',surfaceIds:['home','settings'],ownerPaths:['src/Button.tsx'],cause:'Duplicated local variants',remedy:'shared-owner',action:'Repair the canonical button and both consumers.',regressionCheck:'Run the existing two-screen component and visual checks.',criterionRefs:['coherence']}]};
  check(validateUiRefinement(task,graph).length===0,'A complete two-axis diagnosis must pass.');
  check((await validateRefinementArtifacts(repo,task)).length===0,'Current standard, owner and baseline bindings pass.');
  const schema=JSON.parse(await fs.readFile(path.join(root,'templates/devrules/ui-task-contract.schema.json'),'utf8'));
  check(validateSchemaValue(task.uiRefinement,schema.properties.uiRefinement,schema).length===0,'Published task schema validates the extension.');
  const standaloneSchema=JSON.parse(await fs.readFile(path.join(root,'templates/devrules/ui-refinement.schema.json'),'utf8'));
  delete standaloneSchema.$schema;
  delete standaloneSchema.$id;
  assert.deepEqual(schema.$defs.uiRefinement, standaloneSchema);
  count+=1;
  for(const [code,mutate] of [
    ['axis_unobserved',t=>delete t.uiRefinement.axes.aesthetics],
    ['axis_unobserved',t=>t.uiRefinement.axes.consistency.evidence=[]],
    ['reflection',t=>t.uiRefinement.reflection=''],
    ['standard_not_active',t=>t.uiRefinement.standard.path='docs/another-standard.md'],
    ['owner_missing',t=>t.uiRefinement.findings[0].ownerPaths=[]],
    ['owner_outside_scope',t=>t.uiRefinement.findings[0].ownerPaths=['README.md']],
    ['finding_incomplete',t=>t.uiRefinement.findings[0].regressionCheck=''],
    ['criterion_unbound',t=>t.uiRefinement.findings[0].criterionRefs=['missing']],
    ['visual_criterion_missing',t=>t.acceptanceCriteria[0].evidenceDimensions=['semantic']],
    ['product_scope_incomplete',t=>t.scope.surfaceIds=['home']],
    ['shared_consumers_missing',t=>t.uiRefinement.findings[0].surfaceIds=['home']],
    ['issue_without_action',t=>t.uiRefinement.findings=[]],
    ['axis_contradiction',t=>t.uiRefinement.axes.consistency.status='sound'],
    ['finding_identity',t=>t.uiRefinement.findings.push({...t.uiRefinement.findings[0]})],
  ]){const next=structuredClone(task);mutate(next);check(has(validateUiRefinement(next,graph),code),`Reject ${code}`);}
  for(const malformed of [null,false,[],{},'invalid']){const next={...task,uiRefinement:malformed};check(validateUiRefinement(next,graph).length>0,'Malformed diagnosis is rejected without a crash.');}
  const dropped=structuredClone(task);delete dropped.uiRefinement;
  check(has(validateRefinementContinuity(task,dropped),'history_dropped'),'Cannot drop diagnosis on continuation.');
  const changed=structuredClone(task);changed.uiRefinement.findings=[];changed.uiRefinement.revisionReason='Updated diagnosis';
  check(has(validateRefinementContinuity(task,changed),'finding_dropped'),'Reason does not authorize erasing existing findings.');
  const altered=structuredClone(task);altered.uiRefinement.direction='A different visual direction';
  check(has(validateRefinementContinuity(task,altered),'revision_unexplained'),'Direction revision needs an explanation.');
  altered.uiRefinement.revisionReason='Fresh render showed the prior composition could not support real content.';
  check(validateRefinementContinuity(task,altered).length===0,'Explained revisions remain possible.');
  const beforeDigest=taskContractDigest(task);check(beforeDigest!==taskContractDigest(altered),'Changing diagnosis invalidates existing approval digest.');
  await file(standard.path,'Modified standard');check(has(await validateRefinementArtifacts(repo,task),'artifact_stale'),'Standard changes invalidate old diagnosis.');
  task.uiRefinement.standard=await file(standard.path,'Restored standard fixture');
  const escaped=structuredClone(task);escaped.uiRefinement.axes.aesthetics.evidence=[{path:'../outside.png',sha256:baseline.sha256}];check(has(await validateRefinementArtifacts(repo,escaped),'artifact_unavailable'),'No path escape.');
  const fake=structuredClone(task);fake.uiRefinement.axes.aesthetics.evidence=[await file('artifacts/prose.png','APPROVED')];check(has(await validateRefinementArtifacts(repo,fake),'baseline_invalid'),'Prose cannot stand in for baseline pixels.');
  const evidence={observations:[{platform:'web',viewportOrDevice:'800x600',state:'default',surfaceIds:['home'],dimension:'visual',result:'pass',evidence:'artifacts/after.png'}],criterionChecks:[{criterionId:'coherence',result:'pass',evidenceRefs:['artifacts/after.png']}]};
  check(validateTaskEvidence(evidence,task,{requireCoverage:true}).some(e=>e.code==='ui_task_target_not_observed'),'One attractive screen cannot close both consumers.');
  evidence.observations.push({...evidence.observations[0],surfaceIds:['settings']});check(validateTaskEvidence(evidence,task,{requireCoverage:true}).length===0,'The existing full-scope evidence owner closes covered findings.');
  await file('package.json',{private:true,dependencies:{react:'fixture'}});await file('src/App.tsx','export const App = () => <main><button>Open details</button></main>;');
  const call=(name,options={})=>runUiCommand(name,{repo,bundleRepo:path.join(repo,'.no-bundle'),...options});
  await call('init',{apply:true});await call('surface',{apply:true});
  const realGraph=JSON.parse(await fs.readFile(path.join(repo,'devrules/reports/ui/product-surface-graph.json'),'utf8'));
  const surfaces=realGraph.nodes.filter(n=>n.id!=='product.root').map(n=>n.id);
  const input=structuredClone(task);input.scope.surfaceIds=surfaces;input.uiRefinement.scope='affected';input.uiRefinement.findings[0].surfaceIds=surfaces;input.visualProduction=simpleControlVisualPlan(surfaces);
  // The project-native design file was discovered and activated by ui init.
  check(realGraph.authority.paths.includes(standard.path),'Real initialization locates the existing project standard.');
  await file('task.json',input);const compiled=await call('contract',{input:'task.json',apply:true});
  check(compiled.exitCode===0,`Public legacy compiler accepts complete diagnosis: ${JSON.stringify(compiled.errors)}`);
  const storedPath='devrules/reports/ui/task-contract.json';let stored=JSON.parse(await fs.readFile(path.join(repo,storedPath),'utf8'));
  check(stored.uiRefinement.findings[0].id==='button-drift','Legacy compiler retains diagnosis.');
  const planned=await call('plan');check(planned.agentContext.uiRefinement.findings.length===1,'Public plan exposes diagnosis to execution.');
  await file('activation.json',{skillUsage:{}});
  for (const artifact of [standard.path, baseline.path]) {
    const original=await fs.readFile(path.join(repo,artifact));
    await file(artifact,Buffer.concat([original,Buffer.from('\nchanged after diagnosis')]));
    const activation=await call('activate',{input:'activation.json',apply:true});
    check(has(activation.errors,'artifact_stale'),`Public activation rereads current diagnosis bytes: ${artifact}`);
    await file(artifact,original);
  }
  input.workProduct={kind:'product_increment',prototypeFocus:[],maturity:'evaluable',exposure:'local_only',dataMode:'fixture',classificationBasis:'explicit',revisionReason:''};input.surfacePolicies=surfaces.map(surfaceId=>({surfaceId,lane:'product',audiences:['consumer'],technicalDetailPolicy:'hidden',exposure:'local_only',dataMode:'fixture',visibleProductObjects:['details'],hiddenImplementationConcepts:['api-route'],classificationBasis:'explicit',revisionReason:''}));input.completionClaim={requested:'affected_surface_runtime_verified',rationale:'Current real-screen and interaction acceptance.'};
  await file('classified.json',input);const classified=await call('contract',{input:'classified.json',apply:true});check(classified.exitCode===0,`Classified compiler retains diagnosis: ${JSON.stringify(classified.errors)}`);
  stored=JSON.parse(await fs.readFile(path.join(repo,storedPath),'utf8'));check(stored.uiRefinement.findings.length===1,'Classified stored diagnosis remains present.');
  delete stored.uiRefinement;stored.taskContractDigest=taskContractDigest(stored);await file(storedPath,stored);
  const approved=await call('approve',{apply:true});check(has(approved.errors,'missing'),'Direct approval rejects stripped diagnosis despite recomputed digest.');
  const audited=await call('audit',{stage:'runtime'});check(has(audited.errors,'missing'),'Runtime audit rechecks diagnosis.');
  console.log(`UI refinement: PASS (${count} behavior assertions; fixtures do not prove aesthetic quality)`);
}finally{await fs.rm(repo,{recursive:true,force:true});}
