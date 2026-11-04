import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDesignHubCli } from './devrules-lib/design-hub-command.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
async function invoke(args){let stdout='',stderr='';const result=await runDesignHubCli(args,{stdout:v=>{stdout+=v;},stderr:v=>{stderr+=v;}});return{...result,stdout,stderr};}
let run=await invoke(['knowledge','status','--root',root,'--json']);
assert.equal(run.exitCode,0,run.stderr);const status=JSON.parse(run.stdout);assert.equal(status.status,'ready');assert(status.catalogCount>=6);
const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'design-hub-knowledge-cli-'));
try{
 const query={schemaVersion:1,queryId:'cli-query',query:'information hierarchy',locale:'auto',target:'ui',asOf:'2026-08-27',context:{projectRef:'project-1234567890abcdef',authorityDigest:'sha256:'+'a'.repeat(64),intentDigest:'sha256:'+'b'.repeat(64),surfaceFamily:'productivity',platforms:['web']},desiredMechanisms:['information-hierarchy'],excludedMechanisms:[],includeResearch:false,includeStale:false,maxResults:5};
 const project={schemaVersion:1,projectRef:query.context.projectRef,authorityDigest:query.context.authorityDigest,intentDigest:query.context.intentDigest,mechanisms:[{id:'project-hierarchy',title:'Project hierarchy',description:'Current project authority uses typography-led hierarchy.',fit:['productivity'],notFor:['campaign landing page'],tags:['information hierarchy'],sourcePath:'docs/design-materials/03-ui-system.md',digest:'sha256:'+'c'.repeat(64)}]};
 const q=path.join(tmp,'query.json'),p=path.join(tmp,'project.json');await fs.writeFile(q,JSON.stringify(query));await fs.writeFile(p,JSON.stringify(project));
 run=await invoke(['knowledge','retrieve','--root',root,'--input',q,'--project-input',p,'--json']);assert.equal(run.exitCode,0,run.stderr);const receipt=JSON.parse(run.stdout);assert.equal(receipt.command,'design-hub knowledge retrieve');assert.equal(receipt.results[0].kind,'project-mechanism');assert(!run.stdout.includes(tmp));
 run=await invoke(['validate','--kind','knowledge-query','--input',q,'--json']);assert.equal(run.exitCode,0,run.stderr);
 run=await invoke(['source','freshness','--root',root,'--as-of','2100-01-01','--json']);assert.equal(run.exitCode,0,run.stderr);assert.equal(JSON.parse(run.stdout).networkVerification,'not-performed');
 const observation={schemaVersion:1,observationId:'observation-cli',sourceDigest:'sha256:'+'d'.repeat(64),rightsMode:'reference-only',portableMechanisms:[{id:'direct-layout',axis:'structure',description:'Use direct content layout.',fit:['bounded product content'],notFor:['source reconstruction']}],excludedIdentityTraits:['source-name-url-brand-assets-copy-and-distinctive-subject-matter'],observerLimitations:['Portable mechanisms only.'],status:'observer-reviewed'};const o=path.join(tmp,'observation.json');await fs.writeFile(o,JSON.stringify(observation));run=await invoke(['clean-room','author-brief','--input',o,'--json']);assert.equal(run.exitCode,0,run.stderr);assert.equal(JSON.parse(run.stdout).status,'author-ready');
}finally{await fs.rm(tmp,{recursive:true,force:true});}
console.log('design-hub knowledge cli selftest: PASS');
