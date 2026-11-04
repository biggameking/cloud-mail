import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { digest, fileState, git, hash, identity, inventoryProject, runtime, safePath } from './project-adaptation-inventory.mjs';
import { rewrite, validatePlan } from './project-adaptation-plan.mjs';
const run = promisify(execFile);

async function storeRoot(repo) {
  // Journals contain source preimages and must never become ordinary staged data.
  if(git(repo,['ls-files','-z','--',runtime]).trim())throw new Error('adaptation runtime contains tracked files');
  try{git(repo,['check-ignore','-q','--',runtime+'/privacy-probe']);}
  catch{throw new Error('adaptation runtime must be ignored by Git before execution');}
  let current = repo;
  for (const part of runtime.split('/')) {
    current=path.join(current,part);
    await fs.mkdir(current,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e;});
    const stat=await fs.lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('unsafe adaptation store');
  }
  return current;
}
async function locked(repo, fn) {
  const root=await storeRoot(repo), lock=path.join(root,'lock');
  const handle=await fs.open(lock,'wx',0o600).catch(e=>{if(e.code==='EEXIST')throw new Error('adaptation lock exists; inspect owner before explicit recovery');throw e;});
  try {await handle.writeFile(JSON.stringify({pid:process.pid,createdAt:new Date().toISOString()}));await handle.sync();return await fn(root);}
  finally {await handle.close();await fs.unlink(lock);}
}
async function save(root, journal) {
  const target=path.join(root,journal.plan.id+'.json'), temporary=target+'.next';
  const handle=await fs.open(temporary,'wx',0o600);
  try {await handle.writeFile(JSON.stringify(journal,null,2)+'\n');await handle.sync();}finally{await handle.close();}
  await fs.rename(temporary,target);
}
async function loadJournal(root,id) {
  const target=path.join(root,id+'.json');
  const stat=await fs.lstat(target).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(!stat)return null;
  if(!stat.isFile() || stat.isSymbolicLink() || stat.size>64*1024*1024)throw new Error('unsafe transaction journal');
  const journal=JSON.parse(await fs.readFile(target,'utf8'));
  validatePlan(journal.plan);
  if(journal.plan.id!==id)throw new Error('transaction identity mismatch');
  for(const [states,bytes] of [[journal.plan.before,journal.beforeBytes],[journal.after,journal.afterBytes]]) {
    if(!same(Object.keys(states).sort(),Object.keys(journal.plan.before).sort()))throw new Error('journal path mismatch');
    for(const [rel,state]of Object.entries(states))if(state) {
      const value=Buffer.from(bytes[rel]||'','base64');
      if(hash(value)!==state.hash || value.length!==state.size)throw new Error('journal preimage integrity failure');
    }
  }
  return journal;
}
async function checks(repo, spec) {
  const results=[];
  for (const check of spec.checks) {
    try {
      await run(check.argv[0],check.argv.slice(1),{cwd:repo,timeout:120000,maxBuffer:1024*1024,encoding:'utf8'});
      results.push({argv:check.argv,purpose:check.purpose,status:'pass'});
    } catch {throw new Error(`project verification failed: ${check.purpose}; inspect command locally (output withheld)`);}
  }
  return results;
}
function same(a,b) {return digest(a)===digest(b);}
async function assertStates(repo, states) {
  for(const [rel,state] of Object.entries(states)) if(!same(await fileState(repo,rel),state)) throw new Error(`file state changed: ${rel}`);
}
async function materialize(repo, states, bytes, root, expected) {
  for(const [rel,state] of Object.entries(states)) {
    const full=await safePath(repo,rel);
    if(!same(await fileState(repo,rel),expected[rel]))throw new Error(`concurrent file change: ${rel}`);
    if(state===null) {await fs.unlink(full).catch(e=>{if(e.code!=='ENOENT')throw e;});continue;}
    await fs.mkdir(path.dirname(full),{recursive:true});
    await safePath(repo,rel);
    const staging=path.join(root,'content-'+hash(rel)+'.tmp');
    const handle=await fs.open(staging,'wx',state.mode);
    try{await handle.writeFile(Buffer.from(bytes[rel],'base64'));await handle.chmod(state.mode);await handle.sync();}finally{await handle.close();}
    await fs.rename(staging,full);
  }
}
async function prepare(repo,plan) {
  const beforeBytes={}, afterBytes={}, after={...plan.before};
  for(const [rel,state] of Object.entries(plan.before)) if(state) beforeBytes[rel]=(await fs.readFile(await safePath(repo,rel))).toString('base64');
  if(Object.values(beforeBytes).reduce((sum,value)=>sum+value.length,0)>24*1024*1024)throw new Error('migration batch exceeds journal budget; split the boundary');
  Object.assign(afterBytes,beforeBytes);
  for(const edit of plan.spec.edits) afterBytes[edit.path]=rewrite(Buffer.from(beforeBytes[edit.path],'base64'),edit).toString('base64');
  for(const move of plan.spec.moves) {afterBytes[move.to]=afterBytes[move.from];delete afterBytes[move.from];after[move.to]=after[move.from];after[move.from]=null;}
  for(const [rel,bytes] of Object.entries(afterBytes)) {const value=Buffer.from(bytes,'base64');after[rel]={hash:hash(value),mode:after[rel].mode,size:value.length};}
  return {schemaVersion:1,status:'prepared',plan,beforeBytes,afterBytes,after,checks:[]};
}
async function rollbackKnown(repo,root,journal) {
  // Only preimages and complete intended postimages are eligible. Later user edits
  // and interrupted partial writes remain preserved for explicit reconciliation.
  const observed={};
  for(const rel of Object.keys(journal.plan.before)) {
    const state=await fileState(repo,rel);
    observed[rel]=state;
    if(!same(state,journal.plan.before[rel]) && !same(state,journal.after[rel])) throw new Error(`recovery conflict; preserve current bytes: ${rel}`);
  }
  await materialize(repo,journal.plan.before,journal.beforeBytes,root,observed);
  await assertStates(repo,journal.plan.before);
  journal.status='rolled-back';await save(root,journal);
}
export async function applyAdaptation(repo,plan,options={}) {
  validatePlan(plan);
  if(options.reviewedPlan!==plan.id) throw new Error('exact reviewed plan digest required');
  const current=await identity(repo);
  if(!same(current,plan.repository))throw new Error('repository identity changed');
  return locked(repo,async root=>{
    const journalPrior=await loadJournal(root,plan.id);
    if(journalPrior) {
      const journal=journalPrior;
      if(journal.status!=='applied')throw new Error('transaction already exists; recover or create a fresh plan');
      await assertStates(repo,journal.after);return {id:plan.id,status:'already-applied',verification:'not-rerun',priorVerification:journal.checks,claim:'Migration postimages still match; prior checks are historical evidence.'};
    }
    for(const name of await fs.readdir(root))if(/^[a-f0-9]{64}\.json$/.test(name)) {
      const pending=await loadJournal(root,name.slice(0,-5));
      if(!['applied','rolled-back'].includes(pending.status))throw new Error('recover pending adaptation before starting another batch');
    }
    const before=await inventoryProject(repo,{profile:plan.spec.profile});
    if(before.baselineDigest!==plan.baselineDigest)throw new Error('stale adaptation baseline');
    await assertStates(repo,plan.before);
    const preflight=await checks(repo,plan.spec);
    if((await inventoryProject(repo,{profile:plan.spec.profile})).baselineDigest!==plan.baselineDigest)throw new Error('verification changed baseline; inspect and replan');
    const journal=await prepare(repo,plan);journal.preflight=preflight;await save(root,journal);
    try {
      await assertStates(repo,plan.before);
      await materialize(repo,journal.after,journal.afterBytes,root,plan.before);
      await assertStates(repo,journal.after);
      journal.status='applied-unverified';await save(root,journal);
      journal.checks=await checks(repo,plan.spec);
      await assertStates(repo,journal.after);
      const after=await inventoryProject(repo,{profile:plan.spec.profile});
      const untouched=before.files.filter(f=>!Object.hasOwn(plan.before,f.path));
      for(const file of untouched) if(!after.files.some(f=>f.path===file.path && f.hash===file.hash && f.mode===file.mode)) throw new Error(`unexpected verification delta: ${file.path}`);
      const expected=new Set([...before.files.map(f=>f.path).filter(p=>!Object.hasOwn(plan.before,p)),...Object.keys(journal.after).filter(p=>journal.after[p])]);
      if(after.files.some(f=>!expected.has(f.path)))throw new Error('unexpected new file after verification');
      const remainingOmissions=after.omissions.filter(item=>!(journal.after[item.path]===null && item.reason==='tracked-file-missing'));
      if(!same(before.omissions,remainingOmissions))throw new Error('unverified file boundary changed');
      journal.status='applied';await save(root,journal);
      return {id:plan.id,status:'applied',verification:journal.checks,claim:plan.verificationClaim};
    } catch(error) {
      try{await rollbackKnown(repo,root,journal);}catch(recovery){throw new Error(`${error.message}; ${recovery.message}`);}
      throw new Error(`${error.message}; migration rolled back; inspect any verification-side effects`);
    }
  });
}
export async function rollbackAdaptation(repo,id,options={}) {
  if(!/^[a-f0-9]{64}$/.test(id||''))throw new Error('invalid transaction id');
  if(options.reviewedPlan!==id)throw new Error('exact reviewed plan digest required');
  const current=await identity(repo);
  return locked(repo,async root=>{
    const journal=await loadJournal(root,id);
    if(!journal)throw new Error('transaction missing');
    if(!same(current,journal.plan.repository))throw new Error('repository identity changed');
    if(journal.status==='rolled-back'){await assertStates(repo,journal.plan.before);return {id,status:'already-rolled-back'};}
    await rollbackKnown(repo,root,journal);return {id,status:journal.status};
  });
}
