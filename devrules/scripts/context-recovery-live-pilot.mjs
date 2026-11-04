#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import { NativeCodexExperimentClient } from './devrules-lib/context-evaluation/native-codex-client.mjs';
import { runRecoveryPilot,validateRecoveryRecipe } from './devrules-lib/context-evaluation/recovery-pilot.mjs';

export async function runRecoveryPilotCli(args,{stdout=console.log}={}) {
  const options=new Map();
  for(let i=0;i<args.length;i++){
    const key=args[i];if(options.has(key)||!['--execute','--input','--output','--binary'].includes(key))throw new Error('invalid or duplicate pilot option');
    const value=key==='--execute'?true:args[++i];if(!value||typeof value==='string'&&value.startsWith('--'))throw new Error('pilot option requires an explicit value');options.set(key,value);
  }
  if(options.size!==4)throw new Error('explicit --execute --input <private recipe> --output <new private dir> --binary <native codex> required');
  const input=path.resolve(options.get('--input')),output=path.resolve(options.get('--output')),binary=path.resolve(options.get('--binary'));
  if(output.startsWith(`${process.cwd()}${path.sep}`))throw new Error('private live receipts must stay outside the source checkout');
  const stat=await fs.lstat(input);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>12*1024*1024)throw new Error('private recipe must be a bounded regular file');
  const body=await fs.readFile(input,'utf8'),recipe=JSON.parse(body);validateRecoveryRecipe(recipe);
  await fs.mkdir(output,{mode:0o700}); // Existing receipts are never overwritten or ambiguously replayed.
  await fs.mkdir(path.join(output,'empty-cwd'),{mode:0o700});
  const binaryDigest=`sha256:${createHash('sha256').update(await fs.readFile(binary)).digest('hex')}`;
  const implementationDigests=Object.fromEntries(await Promise.all(['context-recovery-live-pilot.mjs',...['recovery-pilot','native-codex-client','segment-source-check','efficiency'].map(name=>`devrules-lib/context-evaluation/${name}.mjs`)].map(async ref=>[ref,`sha256:${createHash('sha256').update(await fs.readFile(path.join(path.dirname(fileURLToPath(import.meta.url)),ref))).digest('hex')}`])));
  await fs.writeFile(path.join(output,'admission.json'),JSON.stringify({recordType:'native-recovery-admission',recipeDigest:`sha256:${createHash('sha256').update(body).digest('hex')}`,binaryDigest,implementationDigests,model:recipe.environment.model,effort:recipe.effort,ephemeral:true,sandbox:'read-only',createdAt:new Date().toISOString()},null,2),{mode:0o600,flag:'wx'});
  const client=new NativeCodexExperimentClient(binary,path.join(output,'empty-cwd'));
  try {
    await client.initialize();
    const result=await runRecoveryPilot(recipe,{client,cwd:path.join(output,'empty-cwd'),onTrial:async event=>{
      if(event.receipt)await fs.writeFile(path.join(output,`${event.caseId}-${event.arm}${event.stage?`-${event.stage}`:''}.json`),JSON.stringify(event.receipt,null,2),{mode:0o600,flag:'wx'});
      stdout(JSON.stringify({...event,receipt:undefined}));
    }});
    await fs.writeFile(path.join(output,'result.json'),JSON.stringify(result,null,2),{mode:0o600,flag:'wx'});
    stdout(JSON.stringify({status:'complete',report:result.report,limitations:result.limitations}));
  } finally {client.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await runRecoveryPilotCli(process.argv.slice(2));
