#!/usr/bin/env node
import assert from 'node:assert/strict';
import { adaptOutcomeEvent } from './devrules-lib/intelligence-kernel/outcome-adapters.mjs';
const now='2026-08-29T12:10:00.000Z';
const cycle={cycleId:'cycle-a',observationOwner:'runtime-owner',createdAt:'2026-08-29T12:00:00.000Z'};
const valid={cycleId:'cycle-a',adapter:'validated-success',sourceOwner:'runtime-owner',sourceRef:'file:observations/a.json',synthetic:false,testFixture:false,actualOutcomes:['Observed routing behavior.'],evidence:[{id:'e-a',kind:'runtime-observation',ref:'file:observations/a.json',claim:'Routing behavior observed.',freshness:'fresh',observedAt:'2026-08-29T12:05:00.000Z'}]};
const cases=[
  ['no verified artifact',i=>i],
  ['merge-only evidence',i=>{i.sourceRef='git:merged';i.evidence[0].ref='git:merged';}],
  ['stale observation',i=>{i.evidence[0].freshness='stale';}],
  ['future observation',i=>{i.evidence[0].observedAt='2027-08-29T12:05:00.000Z';}],
  ['missing observed time',i=>{delete i.evidence[0].observedAt;}],
  ['missing sample provenance',i=>{delete i.synthetic;delete i.testFixture;}],
  ['unknown fields',i=>{i.executionAllowed=true;}],
  ['coerced owner',i=>{i.sourceOwner={owner:'runtime-owner'};}],
  ['discarded actual outcome',i=>{i.actualOutcomes.push({unmet:'regression'});}],
  ['rollback labeled success',i=>{i.adapter='rollback';i.classification='success';}],
  ['success with correction',i=>{i.userCorrection='The route still fails.';}],
  ['success with counterexample',i=>{i.counterexamples=['The second context regressed.'];}],
];
let failed=0;
for(const [name,mutate] of cases){const i=structuredClone(valid);mutate(i);try{assert.throws(()=>adaptOutcomeEvent(i,cycle,{now}),undefined,name);console.log('PASS',name);}catch(e){failed++;console.error('FAIL',name,e.message);}}
if(failed)process.exitCode=1;
else console.log(`outcome intake ${cases.length} negative cases: PASS`);
