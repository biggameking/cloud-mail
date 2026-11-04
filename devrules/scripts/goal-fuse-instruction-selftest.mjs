#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const flag=process.argv.indexOf('--baseline-root');
const source=flag<0?path.resolve('.'):path.resolve(process.argv[flag+1]);
const {GOAL_FUSE_INSTRUCTION,advanceGoalFuse,goalFuseConfig}=await import(pathToFileURL(path.join(source,'hooks/goal-fuse-policy.mjs')));
assert.match(GOAL_FUSE_INSTRUCTION,/goalFuse\.mode=enforce/,'instruction must identify configuration, not presumed user speech');
assert.doesNotMatch(GOAL_FUSE_INSTRUCTION,/standing user|user pause instruction|explicitly enabled/i,'hook must not invent user authorization');
assert.match(GOAL_FUSE_INSTRUCTION,/repair task-owned causes; continue every safe executable requirement/);
assert.match(GOAL_FUSE_INSTRUCTION,/"blocked" only when its real external-blocker conditions are met/);
assert.match(GOAL_FUSE_INSTRUCTION,/"paused" only at the user's explicit request/);
const config=goalFuseConfig({goalFuse:{mode:'enforce'}});
let state={}, result;
for(let i=1;i<=4;i++) {
  result=advanceGoalFuse(state,{type:'stop',kind:'goal',at:i*60000,digest:'a',turnRef:`t${i}`,stopRef:`s${i}`},config);state=result.state;
}
assert.match(result.instruction,/Trigger: no-product-progress/);
assert.match(result.instruction,/3 native Goal turns/);
const retry=advanceGoalFuse(state,{type:'stop',kind:'goal',at:4*60000,digest:'a',turnRef:'t4',stopRef:'s4'},config);
assert.equal(retry.instruction,result.instruction,'duplicate Stop must carry the original trigger facts');
console.log('Goal fuse instruction selftest: PASS');
