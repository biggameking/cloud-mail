#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Separate process for TypeScript stripping. Actual Goal/Watcher extension and
// Watcher module registration execute; only SDK/session transport and unrelated
// native tool events are supplied by a fixture. The real strict gate and managed
// event constructors/reducer are imported by watcher-goal-test-support.
test('default Pi module registration supplies its native Goal adapter and verifier', async () => {
  const script = `
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { goalFixture } from ${JSON.stringify(pathToFileURL(path.join(root, 'scripts/watcher-goal-test-support.mjs')).href)};
const cleanups=[];const f=await goalFixture({after:(fn)=>cleanups.push(fn)});
const projection=path.join(f.temp,'projection');await fs.mkdir(path.join(projection,'goal'),{recursive:true});
const sourceRoot=${JSON.stringify(root)};
const key='watcher-pi-registration-fixture';globalThis[key]=f;
try {
 const watcher=JSON.parse(await fs.readFile(path.join(sourceRoot,'modules/super-watcher/module.json'),'utf8'));
 const goal=JSON.parse(await fs.readFile(path.join(sourceRoot,'modules/goal-kernel/module.json'),'utf8'));
 const nativeFiles=goal.resources.find(x=>x.id==='pi-adapter').files;
 for(const required of ['pi-goal-watcher-service.mjs','pi-goal-round-control.mjs']) assert(nativeFiles.includes(required));
 assert(watcher.projections.pi.limitations.includes('pi-goal-strict-static-analysis-only'));
 assert(watcher.projections.codex.limitations.includes('default-execution-adapter-not-registered'));
 for(const file of ['safe-files.mjs',...watcher.resources.find(x=>x.id==='kernel').files]) await fs.copyFile(path.join(sourceRoot,'scripts/devrules-lib',file),path.join(projection,file));
 for(const file of ['pi-global-goal-extension.ts','pi-goal-watcher-service.mjs','pi-super-watcher-extension.ts','pi-module-super-watcher-registration.ts']) await fs.copyFile(path.join(sourceRoot,'hooks',file),path.join(projection,file));
 const original=await fs.readFile(path.join(projection,'pi-global-goal-extension.ts'),'utf8');
 const block=original.match(/import \\{([\\s\\S]*?)\\} from '\\.\\/goal\\/index\\.mjs';/)[1];
 const names=block.split(',').map(x=>x.trim()).filter(Boolean);
 await fs.writeFile(path.join(projection,'goal/index.mjs'), names.map(n=>'export const '+n+'=globalThis['+JSON.stringify(key)+'].native['+JSON.stringify(n)+']||(()=>{throw new Error("unused native event")});').join('\\n'));
 await fs.writeFile(path.join(projection,'pi-goal-controller.mjs'),
  'export const createGoalController=()=>globalThis['+JSON.stringify(key)+'].controller;\\n'+
  ['__setGoalStallLimitForTests','__setGoalVisibleStallLimitForTests','conciseToolContent','goalSystemContext','isGoalResumeMessage','renderGoalSummary','textResult'].map(n=>'export const '+n+'=()=>"";').join('\\n')+
  '\\nexport const GOAL_TOOL_NAMES=new Set(); export const nowSeconds=()=>Math.trunc(Date.now()/1000);');
 await fs.writeFile(path.join(projection,'pi-goal-orchestration-controller.mjs'),
  'export const createPiGoalOrchestrationBridge=(_pi,options)=>{if(!options.orchestrationController)throw new Error("missing native orchestration owner");return globalThis['+JSON.stringify(key)+'].bridge};');
 const params=['CheckpointParams','ConfigureGoalAcceptanceParams','CreateGoalParams','GetGoalParams','ManagedRunParams','RunGoalRoundParams','UpdateGoalParams','WaitGoalParams','WakeGoalParams'];
 await fs.writeFile(path.join(projection,'pi-goal-surface.mjs'),params.map(n=>'export const '+n+'={};').join('\\n'));
 const commands=new Map(),tools=new Map(),events=new Map(),messages=[];
 const pi={registerCommand:(n,v)=>commands.set(n,v),registerTool:(v)=>tools.set(v.name,v),on:(n,v)=>{const a=events.get(n)||[];a.push(v);events.set(n,a)}};
 const nativeModule=await import(pathToFileURL(path.join(projection,'pi-global-goal-extension.ts')));
 const goalService=nativeModule.default(pi,{getOrchestrationController:()=>({invokeFreshRole:()=>{}}),compatibilityAliases:false});
 assert.equal(typeof goalService.supervision.execute,'function');assert.equal(goalService.controller,undefined);
 const watcherModule=await import(pathToFileURL(path.join(projection,'pi-module-super-watcher-registration.ts')));
 watcherModule.default(pi,{services:new Map([['goal-kernel',goalService],['governed-orchestration',{}]])});
 assert.deepEqual([...commands.keys()],['devrules-goal-runtime-readback','devrules-goal','watcher']);assert(!tools.has('watcher'));
 const ctx={...f.ctx,ui:{notify:(message,level)=>messages.push({message,level})}};
 const stateFile=path.join(f.temp,'private','missions.json');
 for(const command of ['adopt-goal demo','start demo','run demo --adapter pi-goal --allowed-path source.txt --max-ticks 6','status demo']) {
   await commands.get('watcher').handler(command+' --state "'+stateFile+'"',ctx);
 }
 assert(!messages.some(x=>x.level==='error'),JSON.stringify(messages));
 assert(messages.some(x=>x.message.includes('state=completed')),JSON.stringify(messages));
 const state=JSON.parse(await fs.readFile(stateFile,'utf8')).missions[0];
 assert.equal(state.acceptance.verifierId,'devrules-goal-gate-v2');assert.equal(f.calls(),1);
 for(const name of ['session_before_switch','session_before_fork','session_before_tree','session_shutdown']) assert(events.has(name));
 console.log('actual Goal export + Watcher module registration + actual store/gate path: PASS');
} finally { delete globalThis[key];for(const cleanup of cleanups)await cleanup(); }
`;
  const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], { encoding: 'utf8', timeout: 15_000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /actual Goal export .* PASS/);
});
