import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { constants } from 'node:fs';
import { sensitiveRelativePath } from '../../../hooks/safeguard-safe-io.mjs';
import { intelligenceDigest } from './contract-core.mjs';
import { assertOutcomeVerification, assertVerificationBinding, outcomeClaim } from './outcome-contract.mjs';

const MAX_ARTIFACT_BYTES=1024*1024;
// Existing observation owners provide immutable public-safe receipts. This
// reader verifies bytes and bindings, not the truthfulness/identity of an actor.
export async function readOutcomeArtifact(root, ref) {
  if(typeof ref!=='string'||!ref.startsWith('file:'))throw new Error('outcome evidence requires a project-relative file: reference');
  const relative=ref.slice(5),parts=relative.split('/');
  if(!relative||relative.includes('\\')||parts.some(p=>!p||p==='.'||p==='..')||relative.startsWith('/')||relative.includes(':'))throw new Error('unsafe outcome artifact reference');
  if(sensitiveRelativePath(relative))throw new Error('outcome evidence cannot read credential or sensitive files');
  if(parts[0]==='.git'||relative.startsWith('.devrules/intelligence-kernel/growth/'))throw new Error('outcome source cannot be Git metadata or its own candidate state');
  const canonical=await fs.realpath(root);let target=canonical;
  for(const [index,part] of parts.entries()) {
    target=path.join(target,part);const s=await fs.lstat(target);
    if(s.isSymbolicLink()|| (index===parts.length-1 ? !s.isFile() : !s.isDirectory()))throw new Error('outcome artifact may not traverse symlinks or nonregular files');
  }
  const handle=await fs.open(target,constants.O_RDONLY|constants.O_NOFOLLOW);
  try {
    const before=await handle.stat();if(!before.isFile()||before.size>MAX_ARTIFACT_BYTES)throw new Error('outcome artifact exceeds size limit or is not regular');
    const bytes=Buffer.alloc(before.size+1);const {bytesRead}=await handle.read(bytes,0,bytes.length,0);const after=await handle.stat();
    if(bytesRead!==before.size||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw new Error('outcome artifact changed during read');
    const canonicalAfter=await fs.realpath(target);if(canonicalAfter!==target)throw new Error('outcome artifact path changed during read');
    const current=await fs.lstat(target);if(current.dev!==after.dev||current.ino!==after.ino)throw new Error('outcome artifact identity changed during read');
    const content=bytes.subarray(0,bytesRead);
    return {bytes:content,digest:`sha256:${crypto.createHash('sha256').update(content).digest('hex')}`};
  } finally { await handle.close(); }
}
export async function loadOutcomeVerification(root,ref,claim,cycle,now) {
  if(!ref)return null;
  const artifact=await readOutcomeArtifact(root,ref);
  const receipt=assertOutcomeVerification(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(artifact.bytes)));
  const verification={receiptRef:ref,receiptDigest:intelligenceDigest(receipt),receipt};
  assertVerificationBinding(verification,claim,cycle,now);
  for(const source of receipt.sourceFiles) {
    if(source.ref===ref)throw new Error('outcome verification cannot attest itself');
    if((await readOutcomeArtifact(root,source.ref)).digest!==source.digest)throw new Error('outcome source artifact digest mismatch');
  }
  return verification;
}
export async function revalidateOutcomeArtifacts(root,observation,cycle) {
  const original=observation.verification;
  if(!original)return false;
  const current=await loadOutcomeVerification(root,original.receiptRef,outcomeClaim(observation),cycle,observation.createdAt);
  return intelligenceDigest(current)===intelligenceDigest(original);
}
