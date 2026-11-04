#!/usr/bin/env node
import { inspectCodexRollout } from './devrules-lib/context-evaluation/codex-rollout.mjs';
import {pathToFileURL} from 'node:url';
export async function runRolloutObserveCli(files,{stdout=console.log}={}) {
  if (!files.length || files.length > 64 || files.some(file=>file.startsWith('--'))) throw new Error('Usage: context-rollout-observe.mjs <explicit-rollout.jsonl>... (up to 64)');
  for (const file of files) stdout(JSON.stringify(await inspectCodexRollout(file)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await runRolloutObserveCli(process.argv.slice(2));
