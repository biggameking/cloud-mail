#!/usr/bin/env node
import assert from 'node:assert/strict';
import { goalFuseReplayReport, loadGoalFuseReplay, replayGoalFuse } from './goal-fuse-replay.mjs';
const report=await goalFuseReplayReport();
assert.deepEqual(report.counts,{turns:244,commits:498,probeEvents:20919});
const byRule=Object.fromEntries(report.comparison.map(row=>[row.rule,row]));
for(const [rule,turn,goalTurn,day] of [['no-product-progress',16,12,9],['wait-repeat',150,140,15],['wait-duration',151,141,15],['combined',16,12,9]]){
  assert.equal(byRule[rule].new.turn,turn,rule);assert.equal(byRule[rule].new.goalTurn,goalTurn,rule);assert.equal(byRule[rule].new.day,day,rule);
}
assert.equal(byRule.combined.old.turn,16,'current origin already has an independent product stall guard');
assert.equal(byRule.combined.oldBlockCount,35,'old one-shot reminders reset and repeat rather than recording noncompliance');
assert.equal(byRule['wait-repeat'].old,null);assert.equal(byRule['probe-repeat'].old,null);
assert.equal(byRule['probe-repeat'].new,null,'historical categories cannot establish repetition of the same operation');
assert.equal(report.probeTiming,'observed-v2');
assert.equal(report.probeSensitivity,undefined,'timestamp fixture removes interpolation models');
assert.equal(report.exploration.early30.probeBlocks,0,'first 30 turns cannot be misclassified as wall polling');
assert.equal(report.exploration.dense.probeBlocks,0,'entire product-dense September 18-19 window has no probe interception');
assert.equal(report.counterexample.productCommits,3);assert.equal(report.counterexample.events.length,0,'a real product-dense window is not intercepted');
const {turns,commits}=await loadGoalFuseReplay();
const dense=turns.filter(t=>t.start>='2026-09-18'&&t.start<'2026-09-20');
const result=replayGoalFuse(dense,commits);
// Entire 18-19 window contains document-only/idle gaps. Do not falsely claim
// it is universally productive. Every genuinely changed product turn must
// nevertheless be free of the no-product rule. Strict external probe budgets
// additionally require a declared WAIT, absent from this exploration window.
const changedTurns=dense.filter(t=>commits.some(c=>c.product>0&&Date.parse(c.t)>=Date.parse(t.start)&&Date.parse(c.t)<=Date.parse(t.end)));
assert.ok(changedTurns.length>=30);
for(const t of changedTurns)assert.equal(result.events.some(e=>e.fixtureIndex===t.i&&e.rule==='no-product-progress'),false,`product progress in fixture turn ${t.i}`);
assert.equal(result.events.some(e=>e.rule==='wait-repeat'||e.rule==='wait-duration'),false);
assert.equal(result.events.some(e=>e.rule==='probe-repeat'),false);
const observedKinds=new Set();
for(const turn of turns) {
  assert.ok(Array.isArray(turn.probe_events),'v2 rows must contain timestamp events, not a silent fallback');
  for(const [at,kind] of turn.probe_events) {
    assert.ok(Number.isFinite(Date.parse(at)));assert.ok(Date.parse(at)>=Date.parse(turn.start)&&Date.parse(at)<=Date.parse(turn.end));
    observedKinds.add(kind);
  }
}
assert.equal(observedKinds.size,8);
console.log(`Goal fuse replay selftest: PASS (${changedTurns.length} real product turns protected; full window idle gaps remain visible)`);
