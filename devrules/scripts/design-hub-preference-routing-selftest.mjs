import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {routeFractalContext} from '../hooks/fractal-routing-runtime.mjs';
const root=fileURLToPath(new URL('..',import.meta.url));
const catalog=JSON.parse(await fs.readFile(new URL('../hooks/hooks.preference.module.json',import.meta.url)));
const [route]=catalog.hooks;assert.equal(route.id,'design-preference-learning');assert.equal(route.decision_owner,'user');assert.equal(route.side_effects,'local');
assert(route.run.some(v=>v.includes('only after explicit user authorization')));
assert(route.run.some(v=>v.includes('not actor identity')));
assert(route.activationContract.requiredActions.some(v=>v.id==='preserve-explicit-private-write-boundary'));
for(const prompt of ['记录我为什么选择这个设计方向的设计偏好。','Record why I selected this design direction and inspect design preference conflicts.']){
 const r=routeFractalContext(root,{prompt,prefix:'.',maxRoutes:12});assert(r.routes.some(v=>v.id===route.id));assert.equal(r.receipt.unresolvedDependencies.length,0);
}
for(const prompt of ['Adjust button spacing within the existing UI.','Reproduce this exact approved screenshot.']){
 const r=routeFractalContext(root,{prompt,prefix:'.',maxRoutes:12});assert(!r.routes.some(v=>v.id===route.id));
}
console.log('design-hub preference routing selftest: PASS');
