#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync(new URL('../workflows/devrules-retrospective-absorption.md', import.meta.url), 'utf8');
const prompt = fs.readFileSync(new URL('../templates/devrules/retrospective-semantic-heartbeat.prompt.md', import.meta.url), 'utf8');
const owner = fs.readFileSync(new URL('../workflows/devrules-retrospective.md', import.meta.url), 'utf8');
const compact = (value) => value.replace(/\s+/g, ' ');

for (const required of [
  'Run the model-capable catch-up lane daily',
  'unreflected=0',
  'partial=0',
  'changed=0',
  'fails to decrease across three completed invocations',
  'oldest remaining readable backlog',
  'correct owner but missed routing or activation',
  'already prevented by the current system',
  'missing or stale OS-generated semantic request is a handoff fault',
  'One completed or partial item never satisfies a 20-item batch',
  'selected must equal attempted plus unattempted',
  'Prioritize readable substantive items',
]) assert.ok(compact(workflow).includes(required), `missing backlog contract: ${required}`);

assert.match(workflow, /implementation is\s+not effectiveness proof/);

for (const required of [
  'Run this model-capable lane daily while actionable backlog remains',
  'does not decrease across three completed runs',
  'Do not re-propose a problem the current system already prevents',
  'OS tick refreshes this request every day',
  'A successful batch has new validated formal or provisional reflection history',
  'never return a healthy `DONT_NOTIFY`',
  'Treat each trigger as a 20-item work loop',
  'if fewer than 20 are attempted',
  'prioritize the substantive queue',
]) assert.ok(compact(prompt).includes(required), `missing installed prompt contract: ${required}`);

assert.match(prompt, /daily\s+run stays quiet/);

assert.ok(compact(owner).includes('section 6 of `workflows/devrules-retrospective-absorption.md`'));
assert.ok(compact(workflow).includes('## 6. Backlog catch-up'));
assert.ok(!fs.existsSync(new URL('../workflows/devrules-retrospective-backlog.md', import.meta.url)), 'the backlog lane lives in the absorption workflow');
assert.ok(owner.includes('weekly batch limit is not a completion'));
assert.ok(compact(owner).includes('refreshes an opaque semantic-review request on every daily tick'));
assert.ok(compact(owner).includes('shared-template update does not itself prove that another device installed'));

console.log('retrospective backlog contract selftest passed');
