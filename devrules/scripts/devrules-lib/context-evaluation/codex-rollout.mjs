import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createHash } from 'node:crypto';

const MAX_LINE = 8 * 1024 * 1024;
const finite = value => Number.isSafeInteger(value) && value >= 0;
const quantile = (values, p) => values.length ? [...values].sort((a,b)=>a-b)[Math.floor((values.length-1)*p)] : null;

async function* boundedLines(source,digest) {
  let chunks=[],length=0,oversized=false;
  for await(const chunk of source){
    digest.update(chunk);let offset=0;
    while(offset<chunk.length){
      const newline=chunk.indexOf(10,offset),end=newline<0?chunk.length:newline;
      const part=chunk.subarray(offset,end);length+=part.length;
      if(length>MAX_LINE){oversized=true;chunks=[];}else if(!oversized)chunks.push(part);
      if(newline<0)break;
      yield oversized?null:Buffer.concat(chunks).toString('utf8');chunks=[];length=0;oversized=false;offset=newline+1;
    }
  }
  if(length)yield oversized?null:Buffer.concat(chunks).toString('utf8');
}

// Explicit files only. Neither transcript text nor private reasoning is emitted.
export async function inspectCodexRollout(file, { maxBytes = 1024 * 1024 * 1024 } = {}) {
  const stat = await fsp.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) throw new Error('rollout must be a bounded regular file');
  const handle=await fsp.open(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW??0));
  const opened=await handle.stat();
  if(!opened.isFile()||opened.ino!==stat.ino||opened.dev!==stat.dev||opened.size!==stat.size){await handle.close();throw new Error('rollout identity changed before snapshot read');}
  const source = handle.createReadStream({ start: 0, end: Math.max(0, stat.size - 1),autoClose:true });
  const digest = createHash('sha256');
  const contexts = [], cacheRates = [], models = new Set(), compactions = [];
  let lastUsage = null, previousTotal = null, uniqueUsageEvents = 0, duplicateUsageEvents = 0;
  let malformedLines = 0, oversizedLines = 0, counterResets = 0, userMessages = 0, completedTurns = 0;
  for await (const line of boundedLines(source,digest)) {
    if (line === null) { oversizedLines++; continue; }
    let row;
    try { row = JSON.parse(line); } catch { malformedLines++; continue; }
    const payload = row.payload || {};
    if (row.type === 'turn_context' && typeof payload.model === 'string') models.add(payload.model);
    if (row.type === 'compacted') compactions.push({ beforeInputTokens: contexts.at(-1) ?? null, atUsageEvent: uniqueUsageEvents });
    if (row.type === 'response_item' && payload.type === 'message' && payload.role === 'user') userMessages++;
    if (row.type !== 'event_msg') continue;
    if (payload.type === 'task_complete') completedTurns++;
    const info = payload.type === 'token_count' ? payload.info : null;
    if (!info?.total_token_usage || !info.last_token_usage) continue;
    const total = info.total_token_usage.total_tokens;
    if (!finite(total)) { malformedLines++; continue; }
    if (total === previousTotal) { duplicateUsageEvents++; continue; }
    if (previousTotal !== null && total < previousTotal) counterResets++;
    previousTotal = total; uniqueUsageEvents++;
    const usage = info.last_token_usage;
    if (finite(usage.input_tokens)) contexts.push(usage.input_tokens);
    if (finite(usage.input_tokens) && usage.input_tokens > 0 && finite(usage.cached_input_tokens) && usage.cached_input_tokens <= usage.input_tokens) cacheRates.push(usage.cached_input_tokens / usage.input_tokens);
    lastUsage = { total: info.total_token_usage, last: info.last_token_usage, windowTokens: info.model_context_window ?? null };
  }
  const after=await fsp.lstat(file);
  const changedDuringRead = after.size !== stat.size || after.ino!==stat.ino || after.dev!==stat.dev;
  return {
    schemaVersion: 1, recordType: 'codex-context-observation',
    status: counterResets || malformedLines || oversizedLines || changedDuringRead ? 'partial' : 'observed',
    sourceDigest: `sha256:${digest.digest('hex')}`, snapshotBytes: stat.size, changedDuringRead,
    models: [...models], userMessages, completedTurns, compactionCount: compactions.length,
    uniqueUsageEvents, duplicateUsageEvents, malformedLines, oversizedLines, counterResets,
    effectiveInputTokens: { min: contexts.length ? contexts.reduce((a,b)=>Math.min(a,b)) : null, median: quantile(contexts,.5), p90: quantile(contexts,.9), max: contexts.length ? contexts.reduce((a,b)=>Math.max(a,b)) : null, latest: contexts.at(-1) ?? null },
    cacheFraction: { median: quantile(cacheRates,.5), latest: cacheRates.at(-1) ?? null },
    compactions, lastUsage,
    rawContentEmitted: false, automaticActivation: false,
    limitations: ['Input usage includes harness/tool overhead; it is not an attention-quality measure.', 'Archive bytes and cumulative input are not effective context.', 'Observed usage does not establish causal savings or an optimal threshold.', 'Read is a bounded byte snapshot; a concurrently appended partial line remains visible.'],
  };
}
