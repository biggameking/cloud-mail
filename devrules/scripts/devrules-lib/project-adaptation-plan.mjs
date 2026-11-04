import fs from 'node:fs/promises';
import path from 'node:path';
import { digest, fileState, inventoryProject, relative, safePath } from './project-adaptation-inventory.mjs';
import { guardProjectDirectoryPath } from './project-directory-contract.mjs';

function exact(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!keys.includes(k))) throw new Error(`invalid ${label}`);
}
function text(value, label) { if (typeof value !== 'string' || !value.trim()) throw new Error(`missing ${label}`); return value; }
export function validateSpec(spec) {
  exact(spec, ['moves','edits','checks','invariants','rationale','profile'], 'adaptation specification');
  text(spec.rationale, 'rationale');
  if (!Array.isArray(spec.invariants) || !spec.invariants.length) throw new Error('protected invariants required');
  spec.invariants.forEach(v=>text(v,'invariant'));
  for (const key of ['moves','edits','checks']) if (!Array.isArray(spec[key]) || spec[key].length > 200) throw new Error(`bounded ${key} array required`);
  if (!spec.checks.length) throw new Error('at least one project-native verification command required');
  if (!spec.moves.length && !spec.edits.length) throw new Error('empty migration: retain inventory as no-change review');
  const sources = new Set(), destinations = new Set(), edits = new Set();
  for (const move of spec.moves) {
    exact(move, ['from','to','reason','intent'], 'move'); relative(move.from); relative(move.to); text(move.reason,'move reason');text(move.intent,'move intent');
    if (move.from === move.to || sources.has(move.from) || destinations.has(move.to)) throw new Error('duplicate or no-op move');
    sources.add(move.from); destinations.add(move.to);
  }
  for (const source of sources) if (destinations.has(source)) throw new Error('cyclic/chained moves require separate batches');
  for (const edit of spec.edits) {
    exact(edit, ['path','replacements','reason'], 'reference edit'); relative(edit.path); text(edit.reason,'reference reason');
    if (edits.has(edit.path) || destinations.has(edit.path)) throw new Error('edits use each original path once');
    edits.add(edit.path);
    if (!Array.isArray(edit.replacements) || !edit.replacements.length) throw new Error('explicit mechanical replacements required');
    for (const change of edit.replacements) {
      exact(change, ['before','after','count'], 'replacement'); text(change.before,'reference before'); text(change.after,'reference after');
      if (change.before === change.after || !Number.isSafeInteger(change.count) || change.count < 1) throw new Error('invalid replacement count');
    }
  }
  for (const check of spec.checks) {
    exact(check, ['argv','purpose'], 'check'); text(check.purpose,'check purpose');
    if (!Array.isArray(check.argv) || !check.argv.length || check.argv.some(v=>typeof v!=='string' || v.includes('\0'))) throw new Error('check argv required');
    text(check.argv[0],'check executable');
  }
  return spec;
}
export function rewrite(bytes, edit) {
  let result = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  for (const {before,after,count} of edit.replacements) {
    const parts = result.split(before);
    if (parts.length - 1 !== count) throw new Error(`reference count mismatch: ${edit.path}`);
    result = parts.join(after);
  }
  return Buffer.from(result);
}
function verifyReferenceMapping(edit, spec, files) {
  const moved = new Map(spec.moves.map(move=>[move.from,move.to]));
  const afterPath=moved.get(edit.path)||edit.path;
  for(const replacement of edit.replacements) {
    const candidates=(value,base)=> {
      if(/[\r\n\0'"`]/.test(value) || path.posix.isAbsolute(value))return [];
      return [path.posix.normalize(value),path.posix.normalize(path.posix.join(path.posix.dirname(base),value))];
    };
    const from=candidates(replacement.before,edit.path),to=candidates(replacement.after,afterPath);
    if(!from.some(original=>files.has(original)&&to.includes(moved.get(original)||original))) {
      throw new Error(`replacement is not a proven file-reference relocation: ${edit.path}`);
    }
  }
}
export async function planAdaptation(repo, spec) {
  validateSpec(spec);
  const inventory = await inventoryProject(repo, {profile:spec.profile});
  const byPath = new Map(inventory.files.map(f=>[f.path,f]));
  const paths = [...new Set([...spec.moves.flatMap(m=>[m.from,m.to]), ...spec.edits.map(e=>e.path)])].sort();
  const before = {};
  for (const rel of paths) before[rel] = await fileState(repo,rel);
  for (const move of spec.moves) {
    const placement=await guardProjectDirectoryPath(repo,move.to,move.intent,{contract:inventory.contract});
    if(!placement.allowed)throw new Error(`destination violates directory contract: ${move.to} (${placement.rule})`);
    if (!byPath.has(move.from) || !before[move.from]) throw new Error(`source not inventoried: ${move.from}`);
    if (before[move.to] || inventory.files.some(f=>f.path.toLowerCase() === move.to.toLowerCase())) throw new Error(`destination collision: ${move.to}`);
  }
  for (const edit of spec.edits) {
    if (!byPath.has(edit.path)) throw new Error(`edit not inventoried: ${edit.path}`);
    verifyReferenceMapping(edit,spec,byPath);
    rewrite(await fs.readFile(await safePath(repo,edit.path)),edit);
  }
  const references = [];
  for (const file of inventory.files) {
    if (file.size > 512000) continue;
    const bytes = await fs.readFile(path.join(repo,file.path));
    if (bytes.includes(0)) continue;
    const content = bytes.toString('utf8');
    for (const move of spec.moves) if (content.includes(move.from) || content.includes(path.posix.basename(move.from))) references.push({path:file.path,source:move.from});
  }
  const payload = {schemaVersion:1,kind:'project-adaptation-plan',repository:inventory.repository,baselineDigest:inventory.baselineDigest,spec,before,references,
    reviewRequired:['Review every move and mechanical reference edit for semantic neutrality.','Review verification argv before executing: commands run with current user permissions.','Literal reference candidates are incomplete: inspect imports, aliases, runtime paths, build manifests and native project metadata.'],
    limits:inventory.omissions,verificationClaim:'Passing selected project checks is bounded behavior evidence, not universal semantic equivalence.'};
  return {...payload,id:digest(payload)};
}
export function validatePlan(plan) {
  if (!plan || plan.kind!=='project-adaptation-plan' || plan.schemaVersion!==1) throw new Error('invalid adaptation plan');
  const {id,...payload}=plan;
  if (id!==digest(payload)) throw new Error('plan digest mismatch');
  validateSpec(plan.spec);
  return plan;
}
