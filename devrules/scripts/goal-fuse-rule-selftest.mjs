#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
const index=process.argv.indexOf('--baseline-root');const root=index>=0?process.argv[index+1]:'.';
const card=await fs.readFile(path.join(root,'rules/goal-first-autonomous-continuation.md'),'utf8');
const continuity=await fs.readFile(path.join(root,'workflows/long-horizon-goal-continuity.md'),'utf8');
assert.match(card,/default is `shadow`/,'Goal fuse must default to observation, not global enforcement');
assert.match(card,/more than 40 compactions/,'thread rotation checkpoint must be explicit');
assert.match(card,/human or supervisor screenshot/,'visual acceptance must include human review');
assert.match(card,/verified plan items do not reset or replenish/,'plan evidence cannot replenish the budget');
assert.match(continuity,/at most\s+twice/,'Stop must bound enforcement attempts');
assert.match(continuity,/hook cannot terminate the Goal/,'runtime capability limit must be truthful');
assert.match(card,/goalFuse\.probeLimits/,'normative budget must expose category configuration');
assert.match(card,/after a WAIT/,'normal exploration is not wall polling');
assert.doesNotMatch(card+'\n'+continuity,/explicit standing pause instruction|under that standing user instruction/,'rules must not put presumed user words into hook instructions');
console.log('Goal fuse rule selftest: PASS');
