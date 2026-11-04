#!/usr/bin/env node
import assert from 'node:assert/strict';
import { advanceGoalFuse, goalFuseConfig, classifyGoalProbe, goalWaitClass } from '../hooks/goal-fuse-policy.mjs';
const config = goalFuseConfig({ goalFuse: { mode: 'enforce' } });
const stop = (i, additions = {}) => ({ type: 'stop', kind: 'goal', at: i * 60000, turnRef: `t${i}`, stopRef: `s${i}`, digest: 'product-a', ...additions });
const advance = (state, event, options = config) => advanceGoalFuse(state,
  {...event,...(event.probeClass && !event.probeRef ? {probeRef:`same-action-${event.probeClass}`} : {})},options);
const wait = { reasonId: 'device-locked' };
let state = {};
assert.equal(advance({}, stop(1)).state.stalledTurns,0,'the first observation establishes a baseline, not a stalled turn');
assert.equal(advance({}, stop(1,{digest:undefined})).state.stalledTurns,0,'missing product observation cannot prove stagnation');
{
  const known=advance(advance({},stop(1)).state,stop(2)).state;
  const unknown=advance(known,stop(3,{digest:undefined})).state;
  assert.equal(unknown.stalledTurns,known.stalledTurns,'unavailable observation does not invent another stalled turn');
  assert.equal(advance(unknown,stop(4)).state.stalledTurns,0,'a gap requires a new baseline before claiming consecutive unchanged turns');
}
{
  let different=advance({},stop(1,{wait})).state;
  for(let i=0;i<12;i++){
    different=advance(different,{type:'post',kind:'goal',at:60000,digest:'product-a',probeClass:'network',probeRef:`different-target-${i}`,probeEvidence:'same-observed-state'}).state;
    const next=advance(different,{type:'probe',kind:'goal',at:32*60000+i,digest:'product-a',probeClass:'network',probeRef:`different-target-${i}`,eventRef:`different-${i}`});
    assert.equal(next.block,false,'different network targets are not the same repeated action');different=next.state;
  }
}
for (let i = 1; i <= 4; i++) {
  const result = advance(state, stop(i, { evidenceRefs: [`artifact:proof-${i}`], phaseId: `phase-${i}` })); state = result.state;
  assert.equal(result.block, i === 4, 'new evidence and phases cannot refresh product progress');
}
let result = advance(state, stop(4, { stopRef: 'second-stop' })); state = result.state;
assert.equal(result.block, true, 'Stop hook loop receives the second mandatory instruction');
result = advance(state, stop(4, { stopRef: 'third-stop' })); state = result.state;
assert.equal(result.block, false); assert.ok(result.events.some(e => e.rule === 'fuse-noncompliance'));
result = advance(state, stop(4)); assert.ok(result.events.some(e => e.rule === 'fuse-noncompliance'), 'new native turns do not reset noncompliance');
result = advance(state, { type: 'post', kind: 'goal', at: 5e5, goalStopped: true, digest: 'product-a' });
assert.equal(advance(result.state, stop(5)).block, false, 'confirmed goal stop discharges the instruction');
assert.equal(advance(state, { ...stop(5), kind: 'direct' }).block, false, 'direct human message permits a fresh alignment');
state = {};
for (let i = 1; i <= 20; i++) { result = advance(state, stop(i, { digest: `product-${i}` })); state = result.state; assert.equal(result.block, false, 'real progress never fuses'); }
for (const mode of ['shadow', 'off']) {
  state = {}; for (let i = 1; i <= 5; i++) { result = advance(state, stop(i), goalFuseConfig({ goalFuse: { mode } })); state = result.state; assert.equal(result.block, false); }
  if (mode === 'shadow') assert.ok(result.events.some(e => e.rule === 'no-product-progress'));
}
assert.equal(goalFuseConfig({ goalFuse: { mode: 'enforce' } }, { goalFuse: { mode: 'off' } }).mode, 'off');
assert.equal(goalFuseConfig().mode, 'shadow');
assert.throws(() => goalFuseConfig({goalFuse:{mode:'invalid'}}));
state = advance({}, stop(1, { wait })).state;
result = advance(state, stop(2, { wait })); assert.ok(result.events.some(e => e.rule === 'wait-repeat'));
state=advance(state,{type:'post',kind:'goal',at:80e3,probeClass:'device-probe',probeEvidence:'locked',digest:'product-a'}).state;
result = advance(state, { type: 'post', kind: 'goal', at: 90e3, probeClass:'device-probe', probeEvidence: 'unlocked', digest:'product-a' });
assert.equal(advance(result.state, stop(2, { wait })).events.some(e => e.rule === 'wait-repeat'), false, 'new verified probe evidence renews the repetition bound');
result = advance(state, stop(2, { wait, at: 91*60000 })); assert.ok(result.events.some(e => e.rule === 'wait-duration'));
assert.equal(goalWaitClass({reasonId:'exact-id',reason:'device'}), 'exact-id');
assert.equal(goalWaitClass({reason:'device locked'}), 'device');
state = advance({},stop(1,{wait})).state;
for(let i=0;i<12;i++) {
  const unobserved=advance(state,{type:'probe',kind:'goal',at:32*60000+i,digest:'product-a',probeClass:'device-probe',eventRef:`unknown-${i}`});
  assert.equal(unobserved.block,false,'command repetition without known results is not proven wall polling');state=unobserved.state;
}
state=advance(state,{type:'post',kind:'goal',at:61000,digest:'product-a',probeClass:'device-probe',probeEvidence:'locked'}).state;
for (let i = 1; i <= 9; i++) {
  const event={kind:'goal',at:32*60000+i*1000,digest:'product-a',probeClass:'device-probe',eventRef:`p${i}`};
  result=advance(state,{...event,type:'probe'});state=result.state;assert.equal(result.block,i===9);
  if(!result.block)state=advance(state,{...event,type:'post',probeEvidence:'locked'}).state;
}
assert.equal(advance(state,{type:'probe',kind:'goal',at:32*60000+10000,digest:'product-a',probeClass:'device-probe',eventRef:'p9'}).block,true,'a denied retry stays denied without counting another completion');
{
 const gap=advance(state,{type:'post',kind:'goal',at:32*60000+10001,digest:'product-a',probeClass:'device-probe'}).state;
 assert.equal(advance(gap,{type:'probe',kind:'goal',at:32*60000+10002,digest:'product-a',probeClass:'device-probe'}).block,false,'unknown results break the operation comparison chain');
}
assert.equal(advance(state,{type:'probe',kind:'goal',at:4000000,digest:'product-a',probeClass:'device-probe',eventRef:'outside'}).block,false,'expired rolling window');
for (const probeClass of ['git-read','devrules-cli']) {
  state = {};
  for (let i=0;i<100;i++) {
    result=advance(state,{type:'probe',kind:'goal',at:i*1000,digest:'product-a',probeClass,eventRef:`routine-${i}`});
    state=result.state; assert.equal(result.block,false,'routine reads have no strict default probe budget');
  }
  assert.equal(state.probes.length,0,'unbudgeted reads do not occupy the strict probe ledger');
}
const custom=goalFuseConfig({goalFuse:{mode:'enforce',probeLimit:2,probeLimits:{'git-read':40,'device-probe':null}}});
state={};
state=advance({},stop(1,{digest:'a'}),custom).state;
state=advance(state,{type:'post',kind:'goal',at:61000,digest:'a',probeClass:'git-read',probeEvidence:'unchanged-read'}).state;
for(let i=0;i<41;i++) {
 const event={kind:'goal',at:32*60000+i*1000,digest:'a',probeClass:'git-read',eventRef:`git-${i}`};
 result=advance(state,{...event,type:'probe'},custom);state=result.state;assert.equal(result.block,i===40,'explicit budget counts completed observations');
 if(!result.block)state=advance(state,{...event,type:'post',probeEvidence:'unchanged-read'},custom).state;
}
state=advance({},stop(1,{wait,digest:'a'}),custom).state;
state=advance(state,{type:'post',kind:'goal',at:61000,digest:'a',probeClass:'network',probeEvidence:'unavailable'}).state;
for(let i=0;i<3;i++) {
 const event={kind:'goal',at:32*60000+i*1000,digest:'a',probeClass:'network',eventRef:`network-${i}`};
 result=advance(state,{...event,type:'probe'},custom);state=result.state;assert.equal(result.block,i===2,'external budget counts completed observations');
 if(!result.block)state=advance(state,{...event,type:'post',probeEvidence:'unavailable'},custom).state;
}
assert.equal(advance({}, {type:'probe',kind:'goal',at:0,digest:'a',probeClass:'device-probe'},custom).state.probes.length,0);
for (const probeLimits of [{network:0},{network:1.5},{typo:8},[],null]) assert.throws(()=>goalFuseConfig({goalFuse:{probeLimits}}),'invalid category configuration must fail visibly');
state = advance({},stop(1)).state;
state = advance(state, { type:'post',kind:'goal',at:62000,turnRef:'t2',digest:'product-b' }).state;
for(let i=0;i<45;i++) { result=advance(state,{type:'probe',kind:'goal',at:63000+i,digest:'product-b',probeClass:'git-read'},custom); state=result.state; assert.equal(result.block,false,'product progress inside the window prevents an explicit read budget false positive'); }
assert.equal(advance(state,stop(2,{digest:'product-b'})).state.stalledTurns,0,'product change earlier in the same turn counts at Stop');
for(const cmd of ['git rev-parse --show-toplevel','git -C repo rev-parse --git-dir','devrules location source','devrules --version']) assert.equal(classifyGoalProbe(cmd),'');
for(const [cmd,kind] of [['git status --short','git-read'],['git log -5','git-read'],['devrules repo publish-readiness','publish-gate'],['device-probe --json','device-probe'],['xcrun xcresulttool get','xcresult'],['devrules audit --repo .','devrules-cli'],['git fetch origin','network'],['git ls-remote --heads origin','network'],['openssl s_client -connect host.invalid:443','network'],['curl --head https://host.invalid','network']]) assert.equal(classifyGoalProbe(cmd),kind);
assert.equal(classifyGoalProbe('git rev-parse --show-toplevel; git status'),'git-read','metadata exemption cannot hide a compound probe');
assert.equal(classifyGoalProbe('echo "devrules audit"'),'','quoted documentation is not an executed probe');
assert.equal(classifyGoalProbe("cat <<'NOTE'\ngit status\nNOTE"),'','a literal heredoc is not an executed probe');
for(const probeClass of ['device-probe','publish-gate','xcresult','network']) {
  state={};
  for(let i=0;i<50;i++) { result=advance(state,{type:'probe',kind:'goal',at:i*1000,digest:'a',probeClass});state=result.state;assert.equal(result.block,false,'external category alone is not evidence of waiting'); }
}
state=advance({},stop(1,{wait})).state;
state.probes=Array.from({length:8},(_,i)=>({at:59000+i,class:'device-probe',ref:`old-${i}`}));
assert.equal(advance(state,{type:'probe',kind:'goal',at:61000,digest:'product-a',probeClass:'device-probe'}).block,false,'pre-WAIT exploration from an older ledger is not counted after refinement');
console.log('Goal fuse policy selftest: PASS');
