#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { withFileLock } from './devrules-lib/safe-files.mjs';
const arg = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name)+1] : null;
const source = path.resolve(arg('--baseline-root') || '.');
const selected = arg('--case');
const temp = await fs.mkdtemp(path.join(os.tmpdir(),'goal-fuse-native-'));
const repo = path.join(temp,'repo'); const home = path.join(temp,'home');
const previousHome = process.env.HOME; const previousProfile = process.env.USERPROFILE;
process.env.HOME=home; process.env.USERPROFILE=home;
try {
  await fs.mkdir(path.join(repo,'devrules'),{recursive:true}); await fs.mkdir(path.join(repo,'src'));
  const git=(...args)=>execFileSync('git',['-C',repo,...args],{stdio:'pipe'});
  git('init','-q'); git('config','user.name','fixture');git('config','user.email','fixture@example.invalid');
  await fs.writeFile(path.join(repo,'src/app.js'),'export const screen = 1;');git('add','.');git('commit','-qm','fixture');
  const {codexLivenessStop,codexLivenessPrompt,codexLivenessNativeTurn}=await import(pathToFileURL(path.join(source,'hooks/codex-workflow-liveness.mjs')));
  const observer=await import(pathToFileURL(path.join(source,'hooks/codex-goal-product-stall.mjs')));
  const {goalFuseProductDigest}=await import(pathToFileURL(path.join(source,'hooks/goal-fuse-progress.mjs')));
  const {codexGoalFuseTrigger}=await import(pathToFileURL(path.join(source,'hooks/codex-continuity-recovery.mjs')));
  const hookContext=await import(pathToFileURL(path.join(source,'hooks/codex-global-code-health-context.mjs')));
  const stateDirectory=(session)=>path.join(home,'.local','share','devrules','goal-fuse-v1',
    crypto.createHash('sha256').update(path.resolve(repo)).digest('hex').slice(0,20),
    crypto.createHash('sha256').update(session).digest('hex').slice(0,24));
  const runPreTool=(payload,command='git status --short')=>JSON.parse(execFileSync(process.execPath,[path.join(source,'hooks/codex-global-code-health-hook.mjs')],{
    input:JSON.stringify({...payload,hook_event_name:'PreToolUse',tool_name:'exec_command',tool_use_id:'lock-test',tool_input:{cmd:command}}),
    encoding:'utf8',timeout:10000}));
  const configure=async(mode,extra={})=>fs.writeFile(path.join(repo,'devrules/config.json'),JSON.stringify({goalFuse:{mode,...extra}}));
  const transcript=async(session,turn,goal=true)=>{
    const file=path.join(temp,`${session}.jsonl`);
    const rows=[{type:'session_meta',payload:{id:session,cwd:repo}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'/goal Build and verify this finite product.'}]}},
      {type:'turn_context',payload:{turn_id:turn,cwd:repo}}];
    if(goal) rows.push({type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'<codex_internal_context source="goal">Continue goal</codex_internal_context>'}]}});
    await fs.writeFile(file,rows.map(JSON.stringify).join('\n')+'\n');
    return {session_id:session,turn_id:turn,transcript_path:file,cwd:repo,last_assistant_message:'Only another evidence note was written.'};
  };
  const cases={
    'observation-failure':async()=>{
      await configure('shadow');
      const session='observation-failure';
      const payload=await transcript(session,'goal-observation');
      await observer.observeCodexGoalProductTurn({repo,sessionKey:session,homeDir:home,
        triggerKind:'goal',digest:'last-known-product',event:{turnRef:'prior',stopRef:'prior'}});
      const ref=(value)=>crypto.createHash('sha256').update(value).digest('hex');
      const directory=path.join(home,'.local/share/devrules/goal-fuse-v1',ref(repo).slice(0,20),ref(session).slice(0,24));
      const stateFile=path.join(directory,'state.json');
      const prior=await fs.readFile(stateFile,'utf8');
      const bin=path.join(temp,'git-bin');await fs.mkdir(bin);
      const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
      const shim=path.join(bin,'git');
      await fs.writeFile(shim,`#!${process.execPath}\nimport {spawnSync} from 'node:child_process';\nif(process.argv.includes('--porcelain=v1')) process.stdout.write(Buffer.alloc(33*1024*1024,120));\nelse { const result=spawnSync(${JSON.stringify(realGit)},process.argv.slice(2),{stdio:'inherit'});process.exit(result.status??1); }\n`,{mode:0o755});
      const priorPath=process.env.PATH;process.env.PATH=bin+path.delimiter+priorPath;
      try {
        const observation=await observer.observeCodexGoalProductTurn({repo,sessionKey:session,homeDir:home,
          triggerKind:'goal',event:{turnRef:'next',stopRef:'next'}});
        assert.equal(observation.unavailable,true,'overflow is unknown progress, not a denied command');
        assert.equal(observation.block,false);
        const unavailable=JSON.parse(await fs.readFile(stateFile,'utf8'));
        assert.equal(unavailable.digest,JSON.parse(prior).digest,'failure cannot fabricate product progress');
        assert.equal(unavailable.stalledTurns,JSON.parse(prior).stalledTurns,'failure cannot fabricate stagnation');
        assert.equal(unavailable.observationKnown,false);
        const hook=(cmd)=>JSON.parse(execFileSync(process.execPath,[path.join(source,'hooks/codex-global-code-health-hook.mjs')],{
          input:JSON.stringify({...payload,hook_event_name:'PreToolUse',tool_name:'exec_command',tool_input:{cmd}}),
          encoding:'utf8',timeout:15000,stdio:['pipe','pipe','pipe']}));
        assert.notEqual(hook('git rev-parse HEAD').decision,'block');
        assert.notEqual(hook('devrules safeguard run -- python3 prepare_reviews.py').decision,'block');
        assert.equal(hook('cat .env.local').decision,'block','secret boundary still applies with broken progress observation');
        // A failure to persist observation diagnostics also stays outside the safety gate.
        await fs.unlink(path.join(directory,'events.jsonl'));
        await fs.mkdir(path.join(directory,'events.jsonl'));
        assert.notEqual(hook('git rev-parse HEAD').decision,'block','diagnostic persistence failure cannot deny a routine read');
        assert.equal(JSON.parse(await fs.readFile(stateFile,'utf8')).observationKnown,false,'tool probes cannot turn old data into a fresh observation');
      } finally { process.env.PATH=priorPath; }
    },
    'large-observation':async()=>{
      const expected=await goalFuseProductDigest(repo);
      const bin=path.join(temp,'large-git-bin');await fs.mkdir(bin);
      const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim();
      const shim=path.join(bin,'git');
      await fs.writeFile(shim,`#!${process.execPath}\nimport {spawnSync} from 'node:child_process';import {once} from 'node:events';\nif(process.argv.includes('--porcelain=v1')) { const row='?? .build/'+ 'x'.repeat(2000)+'\\0';for(let i=0;i<18000;i++){if(!process.stdout.write(row))await once(process.stdout,'drain');} }\nelse { const r=spawnSync(${JSON.stringify(realGit)},process.argv.slice(2),{stdio:'inherit'});process.exit(r.status??1); }\n`,{mode:0o755});
      const priorPath=process.env.PATH;process.env.PATH=bin+path.delimiter+priorPath;
      try {
        assert.equal(await goalFuseProductDigest(repo),expected,'a valid file listing above 32 MiB must complete, excluding build files from progress');
      } finally { process.env.PATH=priorPath; }
    },
    shadow:async()=>{
      await configure('shadow');
      let result;
      for(let i=0;i<4;i++) result=await observer.observeCodexGoalProductTurn({repo,sessionKey:'shadow',triggerKind:'goal',homeDir:home,event:{turnRef:`t${i}`,stopRef:`s${i}`}});
      assert.equal(result.block,false,'default shadow must record without changing Stop behavior');
    },
    native:async()=>{
      await configure('enforce');
      const start=await transcript('native','direct',false);
      await codexLivenessPrompt({...start,prompt:'/goal Build and verify this finite product.'},repo);
      await codexLivenessStop({...start,last_assistant_message:'Goal created; product baseline recorded.'},repo);
      let result;
      // No UserPromptSubmit calls on the host Goal turns.
      for(let i=1;i<=3;i++) result=await codexLivenessStop(await transcript('native',`goal-${i}`),repo);
      assert.equal(result.allowStop,true,'native Goal fuse must not generate visible Stop feedback');
      assert.equal(result.followupMessage,'');
      const native=await transcript('native','goal-4');
      const context=await codexLivenessNativeTurn(native,repo);
      assert.match(context.context,/update_goal/,'configured fuse travels as developer context');
      assert.equal((await codexLivenessNativeTurn(native,repo)).context,'','same-turn tools must not repeat fuse context');
      if (observer.codexGoalFuseEvent) {
        const current=await transcript('native','goal-3');
        await observer.codexGoalFuseEvent({...current,tool_name:'functions.update_goal',tool_response:{status:'paused'}},repo,'post');
        const final=await codexLivenessStop({...current,stop_hook_active:true,last_assistant_message:'Paused; needs supervisor input.'},repo);
        assert.equal(final.allowStop,true);assert.equal(final.state,'GOAL_STOPPED','successful Goal readback must not receive an ordinary continuation');
      }
    },
    'private-allowance':async()=>{
      await configure('enforce');
      const first=await transcript('private-allowance','direct',false);
      await codexLivenessPrompt({...first,prompt:'/goal Build and verify this finite product.'},repo);
      await codexLivenessStop({...first,last_assistant_message:'Goal created; product baseline recorded.'},repo);
      let result;
      for(let i=1;i<=3;i++) result=await observer.codexGoalFuseEvent(await transcript('private-allowance',`goal-${i}`),repo,'stop');
      assert.equal(result.state.fuse.attempts,0,'silent Stop has delivered no instruction');
      const next=await transcript('private-allowance','goal-4');
      assert.match((await codexLivenessNativeTurn(next,repo)).context,/repair task-owned causes/);
      assert.equal((await codexLivenessNativeTurn(next,repo)).context,'','same native turn spends only one allowance');
      assert.match((await codexLivenessNativeTurn(await transcript('private-allowance','goal-5'),repo)).context,/repair task-owned causes/);
      const exhausted=await codexLivenessNativeTurn(await transcript('private-allowance','goal-6'),repo);
      assert.doesNotMatch(exhausted.context,/Goal fuse is enabled/,'two delivered contexts end repeated reminders');
    },
    noncompliance:async()=>{
      await configure('enforce');
      let result;
      for(let i=0;i<5;i++) result=await observer.observeCodexGoalProductTurn({repo,sessionKey:'noncompliance',triggerKind:'goal',homeDir:home,event:{turnRef:`t${i}`,stopRef:`s${i}`}});
      result=await observer.observeCodexGoalProductTurn({repo,sessionKey:'noncompliance',triggerKind:'goal',homeDir:home,event:{turnRef:'t4',stopRef:'retry-1'}});
      assert.equal(result.block,false,'after exactly two instructions Stop releases and records noncompliance');
      assert.ok(result.events?.some(e=>e.rule==='fuse-noncompliance'),'noncompliance must be persisted rather than resetting the counter');
    },
    wait:async()=>{
      await configure('enforce',{noProgressTurns:99});
      let result;
      for(let i=0;i<2;i++) result=await observer.observeCodexGoalProductTurn({repo,sessionKey:'wait',triggerKind:'goal',homeDir:home,event:{turnRef:`t${i}`,stopRef:`s${i}`,wait:{reasonId:'device-locked'}}});
      assert.equal(result.block,true,'second same-reason WAIT must escalate even when product fuse has not expired');
    },
    'wait-duration':async()=>{
      await configure('enforce',{noProgressTurns:99});
      await observer.observeCodexGoalProductTurn({repo,sessionKey:'wait-time',triggerKind:'goal',homeDir:home,event:{turnRef:'a',stopRef:'a',at:1000,wait:{reasonId:'device-locked'}}});
      const result=await observer.observeCodexGoalProductTurn({repo,sessionKey:'wait-time',triggerKind:'goal',homeDir:home,event:{turnRef:'b',stopRef:'b',at:1000+90*60000}});
      assert.equal(result.block,true,'WAIT cannot park beyond the configured 90-minute bound');
    },
    probe:async()=>{
      await configure('enforce');
      const payload=await transcript('probe','probe-turn');
      let result;
      if(observer.codexGoalFuseEvent) {
        for(let i=0;i<45;i++) {
          result=await observer.codexGoalFuseEvent({...payload,tool_name:'exec_command',tool_use_id:`read-${i}`,tool_input:{cmd:'git status --short'}},repo,'probe');
          assert.equal(result.block,false,'routine Git reads never use the default strict budget');
        }
        await Promise.all(Array.from({length:32},(_,i)=>observer.codexGoalFuseEvent({...payload,
          tool_name:'exec_command',tool_use_id:`parallel-read-${i}`,tool_input:{cmd:'git status --short'}},repo,'probe')));
        assert.equal(await fs.stat(stateDirectory('probe')).then(()=>true).catch(()=>false),false,
          'concurrent unmetered real-hook observations must not create or contend on a state ledger');
        await observer.observeCodexGoalProductTurn({repo,sessionKey:payload.session_id,triggerKind:'goal',homeDir:home,
          digest:await goalFuseProductDigest(repo),event:{type:'stop',turnRef:'baseline',stopRef:'baseline',at:Date.now()-31*60000,wait:{reasonId:'device-locked'}}});
        for(let i=0;i<9;i++) {
          const event={...payload,tool_name:'exec_command',tool_use_id:`call-${i}`,tool_input:{cmd:'device-probe --json'}};
          result=await observer.codexGoalFuseEvent(event,repo,'probe');
          if(!result.block)await observer.codexGoalFuseEvent({...event,tool_response:{observableState:{locked:true}}},repo,'post');
        }
        assert.equal(result.block,true,'ninth same-class probe must be denied');
        assert.equal((await observer.codexGoalFuseEvent({...payload,tool_input:{cmd:'git rev-parse --show-toplevel'}},repo,'probe')).block,false);
        const live=await transcript('live-probe','live-turn');
        await observer.observeCodexGoalProductTurn({repo,sessionKey:live.session_id,triggerKind:'goal',homeDir:home,
          digest:await goalFuseProductDigest(repo),event:{type:'stop',turnRef:'baseline',stopRef:'baseline',at:Date.now()-31*60000,wait:{reasonId:'device-locked'}}});
        let output;
        for(let i=0;i<9;i++) {
          const event={...live,tool_name:'exec_command',tool_use_id:`live-${i}`,tool_input:{cmd:'device-probe --json'}};
          output=JSON.parse(execFileSync(process.execPath,[path.join(source,'hooks/codex-global-code-health-hook.mjs')],{
            input:JSON.stringify({...event,hook_event_name:'PreToolUse'}),encoding:'utf8'}));
          if(output.decision!=='block')execFileSync(process.execPath,[path.join(source,'hooks/codex-global-code-health-hook.mjs')],{
            input:JSON.stringify({...event,hook_event_name:'PostToolUse',tool_response:{observableState:{locked:true}}}),encoding:'utf8'});
        }
        assert.equal(output.decision,'block','real hook entry must emit the probe denial');
      } else {
        // Exercise the old real PreToolUse entry, not a missing-export assertion.
        const output=execFileSync(process.execPath,[path.join(source,'hooks/codex-global-code-health-hook.mjs')],{input:JSON.stringify({...payload,hook_event_name:'PreToolUse',tool_name:'exec_command',tool_input:{cmd:'git status --short'}}),encoding:'utf8'});
        assert.equal(JSON.parse(output).decision,'block','old PreToolUse lacks the repeated-probe guard');
      }
    },
    'lock-failure':async()=>{
      const lockPathFor=(session)=>path.join(stateDirectory(session),'state-v2.lock');
      const holdLock=async(session,callback)=>{
        const lockPath=lockPathFor(session);
        await fs.mkdir(path.dirname(lockPath),{recursive:true});
        return withFileLock(lockPath,callback);
      };
      await configure('shadow');
      const shadow=await transcript('shadow-lock','shadow-lock-turn');
      assert.equal(hookContext.resolveEventRoot(shadow,hookContext.readCwd(shadow)),repo,'real-hook fixture must resolve the test repository');
      assert.equal((await codexGoalFuseTrigger(shadow,repo)).kind,'goal','real-hook fixture must bind the active Goal turn');
      let shadowOutput;
      await holdLock('shadow-lock',async()=>{ shadowOutput=runPreTool(shadow,'device-probe --json'); });
      assert.notEqual(shadowOutput.decision,'block','shadow-mode bookkeeping contention must not deny the command');

      await configure('enforce');
      const enforced=await transcript('enforced-lock','enforced-lock-turn');
      let enforcedOutput;
      await holdLock('enforced-lock',async()=>{
        await assert.rejects(observer.codexGoalFuseEvent(enforced,repo,'stop',{trigger:{kind:'goal'}}),
          (error)=>error?.code===observer.GOAL_FUSE_STATE_LOCK_ERROR_CODE,
          'the event adapter must surface an explicit enforce-mode lock failure');
        enforcedOutput=runPreTool(enforced,'device-probe --json');
      });
      assert.notEqual(enforcedOutput.decision,'block','progress ledger contention cannot become a safety denial, including enforce mode');
      assert.equal(JSON.stringify(enforcedOutput).includes(temp),false,'the observation failure must not disclose a local path');
      assert.equal(await fs.stat(path.join(stateDirectory('enforced-lock'),'state.json')).then(()=>true).catch(()=>false),false,'busy observation cannot invent a state write');
    },
  };
  for(const [name,test] of Object.entries(cases))if(!selected||selected===name){await test();console.log(`Goal fuse ${name}: PASS`);}
  if(!arg('--baseline-root')&&!selected){
    assert.equal(observer.codexGoalStoppedReadback('functions.exec',{code:'text(await tools.update_goal({status:"paused"}));'},
      {content:[{type:'text',text:'{"goal":{"status":"paused"}}'}]}),true,'single forwarded native Goal result');
    assert.equal(observer.codexGoalStoppedReadback('functions.exec',{code:'text({status:"paused"});'},
      {status:'paused'}),false,'self-authored output cannot discharge a Goal instruction');
    assert.equal(observer.codexGoalStoppedReadback('functions.update_goal',{}, {status:'paused',isError:true}),false,'failed tool result is not a readback');
    const privateWait=await transcript('private-wait','wait-turn');
    const observation=await observer.codexGoalFuseEvent(privateWait,repo,'stop',{wait:{reasonId:'synthetic-private-reason'}});
    assert.equal(JSON.stringify(observation.state).includes('synthetic-private-reason'),false,'live ledger must hash even malformed WAIT reasons');
    await configure('off'); const payload=await transcript('off','turn');
    assert.equal((await observer.codexGoalFuseEvent(payload,repo,'stop')).block,false);
    await configure('enforce');
    const payload2=await transcript('binding','turn');
    assert.equal((await observer.codexGoalFuseEvent({...payload2,session_id:'wrong'},repo,'stop')).block,false,'wrong transcript session cannot activate a fuse');
  }
}finally{process.env.HOME=previousHome; if(previousProfile===undefined)delete process.env.USERPROFILE;else process.env.USERPROFILE=previousProfile; await fs.rm(temp,{recursive:true,force:true});}
