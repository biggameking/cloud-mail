#!/usr/bin/env node
// Read-only aggregate replay: no conversation text, host sessions or account APIs.
// v2 supplies observed probe timestamps/categories, never command text.
// Commit-aligned progress is aggregate; net-zero/uncommitted changes are unknown.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { advanceGoalFuse, goalFuseConfig } from '../hooks/goal-fuse-policy.mjs';
const root = path.dirname(fileURLToPath(import.meta.url));
export async function loadGoalFuseReplay() {
  const load = async (name) => (await fs.readFile(path.join(root,'fixtures/goal-fuse',name),'utf8')).trim().split('\n').map(JSON.parse);
  return { turns:await load('old-thread-turns-v2.jsonl'), commits:await load('old-repo-commits.jsonl') };
}

// Frozen 30ee8de6 codex-goal-product-stall.mjs accounting. The overlay alone
// lets unmatched host turns stop, but the independent runtime stall guard runs
// before that overlay and DOES request a block. It resets after every reminder.
export function legacyProductStop(previous, kind, digest) {
  if (kind !== 'goal' && !previous) return {state:null,block:false};
  const unchanged = previous?.digest === digest;
  const stalledTurns = kind === 'goal' ? (unchanged ? previous.stalledTurns + 1 : 0)
    : kind === 'direct' ? 0 : unchanged ? previous.stalledTurns : 0;
  const block = kind === 'goal' && stalledTurns >= 3;
  return {state:{digest,stalledTurns:block?0:stalledTurns},block};
}

export function replayGoalFuse(turns, commits, { rule='combined', probeLimits } = {}) {
  const config = goalFuseConfig({goalFuse:{mode:'shadow',
    noProgressTurns:rule==='combined'||rule==='no-product-progress'?3:1000000,
    waitRepeatLimit:rule==='combined'||rule==='wait-repeat'?2:1000000,
    waitMaxMinutes:rule==='combined'||rule==='wait-duration'?90:1000000,
    probeLimit:rule==='combined'||rule==='probe-repeat'?8:1000000,
    ...(probeLimits ? {probeLimits} : {})}});
  let state={}; let legacy=null; let goalNumber=0; let oldProduct=0; let product=0;
  const first={}; let oldFirst=null; const events=[]; const oldBlocks=[];
  const origin=Date.parse(turns[0].start);
  const point=(turn,at)=>({turn:turn.i+1,fixtureIndex:turn.i,goalTurn:goalNumber,
    day:Math.floor((at-origin)/86400000)+1,at:new Date(at).toISOString()});
  const timeline=commits.map((commit,index)=>({at:Date.parse(commit.t),type:'commit',commit,index})).sort((a,b)=>a.at-b.at);
  let cursor=0;
  const consume=(at)=>{
    while(cursor<timeline.length&&timeline[cursor].at<=at){
      const entry=timeline[cursor++];
      if(entry.commit.product>0) product++;
      if(entry.commit.product>0||entry.commit.media>0)oldProduct++;
      if(entry.commit.product>0){state=advanceGoalFuse(state,{type:'post',kind:'unknown',at:entry.at,digest:`p${product}`,turnRef:activeTurn},config).state;}
    }
  };
  let activeTurn='';
  for(const turn of turns){
    const start=Date.parse(turn.start),end=Date.parse(turn.end); activeTurn=`turn-${turn.i}`;
    consume(start);
    const kind=turn.trigger==='human'?'direct':turn.trigger==='goal-continuation'?'goal':'unknown';
    if(kind==='goal')goalNumber++;
    // Non-human injected turns are neither product progress nor alignment authority.
    let result=advanceGoalFuse(state,{type:'post',kind,at:start,digest:`p${product}`,turnRef:activeTurn},config);state=result.state;
    const probes=kind==='goal'?(turn.probe_events||[]).map(([at,probeClass])=>({at:Date.parse(at),probeClass})):[];
    probes.sort((a,b)=>a.at-b.at||a.probeClass.localeCompare(b.probeClass));
    for(let i=0;i<probes.length;i++){
      const probe=probes[i];consume(probe.at);
      result=advanceGoalFuse(state,{type:'probe',kind,at:probe.at,digest:`p${product}`,turnRef:activeTurn,probeClass:probe.probeClass,eventRef:`${activeTurn}-probe-${i}`},config);state=result.state;
      if(result.events.length)for(const event of result.events){const entry={rule:event.rule,...point(turn,event.at)};events.push(entry);first[event.rule]||=entry;}
    }
    consume(end);
    // out_signals contains categories/hit counts, not fresh successful probe
    // state readbacks; hit-count changes and wait_hash renaming give no credit.
    result=advanceGoalFuse(state,{type:'stop',kind,at:end,digest:`p${product}`,turnRef:activeTurn,stopRef:activeTurn,
      wait:turn.wait_class?{reasonId:turn.wait_class}:undefined},config);state=result.state;
    for(const event of result.events){const entry={rule:event.rule,...point(turn,event.at)};events.push(entry);first[event.rule]||=entry;}
    const old=legacyProductStop(legacy,kind,`p${oldProduct}`);legacy=old.state;
    if(old.block){const entry=point(turn,end);oldBlocks.push(entry);oldFirst||=entry;}
  }
  const relevant=rule==='combined'?Object.values(first):first[rule]?[first[rule]]:[];
  return {rule,probeTiming:'observed-v2',first:relevant.sort((a,b)=>a.at.localeCompare(b.at))[0]||null,
    perRule:first,oldFirst,oldBlockCount:oldBlocks.length,events,oldBlocks,turns:turns.length,goalTurns:goalNumber};
}

export async function goalFuseReplayReport(){
  const {turns,commits}=await loadGoalFuseReplay();
  const rules=['no-product-progress','wait-repeat','wait-duration','probe-repeat','combined'];
  const results=rules.map(rule=>replayGoalFuse(turns,commits,{rule}));
  const window=turns.filter(turn=>turn.i>=25&&turn.i<=26);
  const counterexample=replayGoalFuse(window,commits);
  const early=replayGoalFuse(turns.slice(0,30),commits,{rule:'probe-repeat'});
  const dense=turns.filter(t=>t.start>='2026-09-18'&&t.start<'2026-09-20');
  const denseProbes=replayGoalFuse(dense,commits,{rule:'probe-repeat'});
  return {schemaVersion:2,source:'aggregate-features-with-observed-probe-times',counts:{turns:turns.length,commits:commits.length,probeEvents:turns.reduce((n,t)=>n+(t.probe_events||[]).length,0)},
    limitations:['Exact metadata-read exemptions are absent from category-only probe events.','Product commits imply a content transition; uncommitted edits and net-zero blob changes cannot be reconstructed.','Neither aggregate WAIT classes nor output signals prove a fully admitted private WAIT or newly verified probe evidence.','Old comparison includes the current independent product stall guard; historical deployment timing is unknown.'],
    comparison:results.map(({rule,first,oldFirst,oldBlockCount})=>({rule,new:first,old:rule==='no-product-progress'||rule==='combined'?oldFirst:null,oldBlockCount:rule==='no-product-progress'||rule==='combined'?oldBlockCount:0})),
    probeTiming:'observed-v2',
    exploration:{early30:{turns:30,probeBlocks:early.events.filter(e=>e.rule==='probe-repeat').length,first:early.first},dense:{window:'2026-09-18 through 2026-09-19',turns:dense.length,probeBlocks:denseProbes.events.filter(e=>e.rule==='probe-repeat').length,first:denseProbes.first}},
    counterexample:{window:'2026-09-18 product-dense turns 26-27',turns:window.length,events:counterexample.events,productCommits:commits.filter(c=>c.product>0&&Date.parse(c.t)>=Date.parse(window[0].start)&&Date.parse(c.t)<=Date.parse(window.at(-1).end)).length},
  };
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.includes('--help'))console.log('node scripts/goal-fuse-replay.mjs [--json]\nRead-only aggregate fixture replay; stdout is one JSON report. No writes or host API calls.');
  else console.log(JSON.stringify(await goalFuseReplayReport(),null,2));
}
