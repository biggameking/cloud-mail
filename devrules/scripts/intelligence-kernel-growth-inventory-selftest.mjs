#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditSelfGrowthAssetInventory } from './devrules-lib/intelligence-kernel/index.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audit = await auditSelfGrowthAssetInventory(root);
assert.equal(audit.status, 'pass', audit.issues.join('\n'));
assert.ok(audit.entryCount >= 8);
assert.match(audit.inventoryDigest, /^sha256:[a-f0-9]{64}$/);
assert.equal(audit.localValidationRequired, true);

// Untrusted inventory paths must stay within the selected repository.
const fsp=await import('node:fs/promises');const os=await import('node:os');
const sandbox=await fsp.mkdtemp(path.join(os.tmpdir(),'growth-inventory-confinement-'));
const outside=await fsp.mkdtemp(path.join(os.tmpdir(),'growth-inventory-outside-'));
try {
  const base=JSON.parse(await fsp.readFile(path.join(root,'docs/intelligence-kernel/self-growth-asset-inventory.json'),'utf8'));
  const writer={...base.entries.find((entry)=>entry.migrationDisposition==='delegate-to-kernel'),path:'writer.mjs'};
  const input={...base,entries:[writer],singleWriterTarget:'writer.mjs'};
  await fsp.writeFile(path.join(sandbox,'writer.mjs'),'export const fixture=true;\n');
  await fsp.writeFile(path.join(outside,'inventory.json'),JSON.stringify(input));
  await fsp.symlink(outside,path.join(sandbox,'external'));
  await assert.rejects(()=>auditSelfGrowthAssetInventory(sandbox,{inventoryPath:'external/inventory.json'}),/escape|confined/);
  await fsp.writeFile(path.join(outside,'writer.mjs'),'export const external=true;\n');
  input.entries[0].path='external/writer.mjs';input.singleWriterTarget='external/writer.mjs';
  await fsp.writeFile(path.join(sandbox,'inventory.json'),JSON.stringify(input));
  const escaped=await auditSelfGrowthAssetInventory(sandbox,{inventoryPath:'inventory.json'});
  assert.equal(escaped.status,'error');assert.ok(escaped.issues.some((issue)=>/escape|confined/.test(issue)));
} finally {await fsp.rm(sandbox,{recursive:true,force:true});await fsp.rm(outside,{recursive:true,force:true});}
process.stdout.write('intelligence-kernel growth inventory selftest: PASS\n');
