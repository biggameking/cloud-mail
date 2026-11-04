#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const scripts=path.dirname(fileURLToPath(import.meta.url));
const root=fs.mkdtempSync(path.join(os.tmpdir(),'route-files-selftest-'));
const failures=[];
function test(name,fn){try{fn();}catch(error){failures.push({name,message:error.message});}}
function fixture(name){const dir=path.join(root,name);fs.mkdirSync(dir);return {dir,config:path.join(dir,'private/config.json'),wrapper:path.join(dir,'bin',process.platform==='win32'?'wrapper.ps1':'wrapper'),binary:path.join(dir,'fake-agy'),home:path.join(dir,'dedicated')};}
function invoke(script,args){const r=spawnSync(process.execPath,[path.join(scripts,script),...args],{env:{...process.env,HOME:root,USERPROFILE:root},encoding:'utf8',timeout:15000,windowsHide:true});assert.equal(r.error,undefined);return {...r,json:JSON.parse(r.stdout)};}
function init(f,extra=[]){return invoke('antigravity-gemini-route.mjs',['init','--account-label','fixture','--config',f.config,'--wrapper',f.wrapper,'--agy-bin',f.binary,'--dedicated-home',f.home,...extra]);}
function rejected(r){assert.equal(r.status,78,JSON.stringify(r.json));assert.equal(r.json.ok,false);}
try{
  if(process.platform!=='win32') for(const field of ['config','wrapper']) for(const dangling of [false,true]) test(`${field} ${dangling?'dangling':'live'} link`,()=>{
    const f=fixture(`${field}-link-${dangling}`),outside=path.join(f.dir,'outside');
    fs.mkdirSync(path.dirname(f[field]),{recursive:true});if(!dangling)fs.writeFileSync(outside,'owned',{mode:0o644});
    fs.symlinkSync(outside,f[field]);rejected(init(f));assert.equal(fs.lstatSync(f[field]).isSymbolicLink(),true);
    if(dangling)assert.equal(fs.existsSync(outside),false);else {assert.equal(fs.readFileSync(outside,'utf8'),'owned');assert.equal(fs.statSync(outside).mode&0o777,0o644);}
    assert.equal(fs.existsSync(field==='config'?f.wrapper:f.config),false,'validate all destinations before writes');
  });
  for(const field of ['config','wrapper']) test(`${field} linked parent`,()=>{
    const f=fixture(`${field}-parent`),outside=path.join(f.dir,'outside');fs.mkdirSync(outside,{mode:0o755});fs.chmodSync(outside,0o755);
    fs.symlinkSync(outside,path.dirname(f[field]),process.platform==='win32'?'junction':'dir');rejected(init(f));
    assert.deepEqual(fs.readdirSync(outside),[]);if(process.platform!=='win32')assert.equal(fs.statSync(outside).mode&0o777,0o755);
    assert.equal(fs.existsSync(field==='config'?f.wrapper:f.config),false);
  });
  test('hardlinked config is not overwritten',()=>{const f=fixture('hardlink'),outside=path.join(f.dir,'outside');fs.mkdirSync(path.dirname(f.config));fs.writeFileSync(outside,'owned');fs.linkSync(outside,f.config);rejected(init(f,['--force']));assert.equal(fs.readFileSync(outside,'utf8'),'owned');assert.equal(fs.existsSync(f.wrapper),false);});
  for(const extra of [['--force=false'],['--force','false']]) test(`false force ${extra.join(' ')}`,()=>{const f=fixture(`false-${extra.length}`);fs.mkdirSync(path.dirname(f.config));fs.writeFileSync(f.config,'owned');rejected(init(f,extra));assert.equal(fs.readFileSync(f.config,'utf8'),'owned');assert.equal(fs.existsSync(f.wrapper),false);});
  for(const flag of ['force','apply']) for(const value of ['', 'yes','1']) test(`invalid ${flag}=${value}`,()=>{const f=fixture(`${flag}-${value||'empty'}`);rejected(init(f,[`--${flag}=${value}`]));assert.deepEqual(fs.readdirSync(f.dir),[]);});
  test('false apply cannot enter provisioning',()=>{const f=fixture('false-apply');const r=invoke('antigravity-gemini-route.mjs',['provision-cockpit','--config',f.config,'--apply=false']);rejected(r);assert.equal(r.json.reason,'explicit-apply-required');assert.deepEqual(fs.readdirSync(f.dir),[]);});
  for(const mode of ['same','config-parent','wrapper-parent','binary','home']) test(`destination collision ${mode}`,()=>{
    const f=fixture(`collision-${mode}`);
    if(mode==='same')f.config=f.wrapper;
    if(mode==='config-parent')f.config=path.dirname(f.wrapper);
    if(mode==='wrapper-parent')f.config=path.join(f.wrapper,'child.json');
    if(mode==='binary')f.config=f.binary;
    if(mode==='home')f.home=f.config;
    rejected(init(f));assert.deepEqual(fs.readdirSync(f.dir),[]);
  });
  if(process.platform==='darwin' && root.startsWith('/var/')) for(const mode of ['wrapper','binary','home','config-ancestor','wrapper-ancestor']) test(`physical alias collision ${mode}`,()=>{
    const f=fixture(`alias-${mode}`);
    if(mode==='wrapper')f.wrapper=`/private${f.config}`;
    if(mode==='binary')f.binary=`/private${f.wrapper}`;
    if(mode==='home')f.home=`/private${f.config}`;
    if(mode==='config-ancestor')f.wrapper=`/private${f.config}/wrapper`;
    if(mode==='wrapper-ancestor')f.config=`/private${f.wrapper}/config.json`;
    rejected(init(f));assert.deepEqual(fs.readdirSync(f.dir),[],'physical collisions fail before any writes');
  });
  if(process.platform==='darwin' && root.startsWith('/var/')) test('physical home ancestor with separate outputs stays valid',()=>{
    const f=fixture('alias-home-ancestor');f.home=`/private${f.dir}`;
    assert.equal(init(f).status,0);assert.equal(JSON.parse(fs.readFileSync(f.config)).dedicatedHome,f.home);
  });
  test('valid create and explicit force preserve runtime shape',()=>{
    const f=fixture('valid');fs.mkdirSync(path.dirname(f.config),{mode:0o755});fs.chmodSync(path.dirname(f.config),0o755);
    assert.equal(init(f).status,0);const original=JSON.parse(fs.readFileSync(f.config));
    if(process.platform!=='win32')assert.equal(fs.statSync(path.dirname(f.config)).mode&0o777,0o755,'preserve shared parent permissions');
    assert.equal(original.state,'awaiting_provisioning');assert.equal(original.provisioningRequired,true);
    assert.equal(init(f,['--force=true']).status,0);assert.deepEqual(JSON.parse(fs.readFileSync(f.config)),original);
    const status=invoke('antigravity-gemini-route.mjs',['status','--config',f.config]);assert.equal(status.status,0);assert.equal(status.json.accountLabel,'fixture');
    if(process.platform!=='win32'){assert.equal(fs.statSync(f.config).mode&0o777,0o600);assert.equal(fs.statSync(f.wrapper).mode&0o777,0o700);}
    const poolDir=path.join(f.dir,'pool'),poolConfig=path.join(poolDir,'pool.json');
    const pool=invoke('antigravity-gemini-pool.mjs',['init','--config',poolConfig,'--state',path.join(poolDir,'state.json'),'--selection',path.join(poolDir,'selection.json'),'--launcher',path.join(poolDir,'launcher'),'--installed-dir',path.join(poolDir,'installed'),'--route',`fixture=${f.config}`]);
    assert.equal(pool.status,0,JSON.stringify(pool.json));
    const installed=path.join(poolDir,'installed','antigravity-gemini-route.mjs');
    const r=spawnSync(process.execPath,[installed,'status','--config',f.config],{encoding:'utf8',timeout:15000,windowsHide:true});
    assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).accountLabel,'fixture');
  });
  if(process.platform!=='win32') test('dangling config read fails rather than reports missing',()=>{const f=fixture('read-link');fs.mkdirSync(path.dirname(f.config));fs.symlinkSync(path.join(f.dir,'absent'),f.config);rejected(invoke('antigravity-gemini-route.mjs',['status','--config',f.config]));});
}finally{fs.rmSync(root,{recursive:true,force:true});}
if(failures.length){process.stderr.write(JSON.stringify({failures},null,2)+'\n');process.exitCode=1;}else process.stdout.write('Antigravity route file boundary selftest: PASS\n');
