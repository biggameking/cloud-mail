#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

const documents = Object.fromEntries(await Promise.all([
  'workflows/code-change.md',
  'rules/modularity-and-dependencies.md',
  'rules/code-quality.md',
  'workflows/code-review.md',
  'workflows/devrules-evolution-review.md',
].map(async (relativePath) => [relativePath, await read(relativePath)])));

const codeChange = documents['workflows/code-change.md'];
const modularity = documents['rules/modularity-and-dependencies.md'];
const codeQuality = documents['rules/code-quality.md'];
const codeReview = documents['workflows/code-review.md'];
const evolution = documents['workflows/devrules-evolution-review.md'];

assert.match(codeChange, /## Repository-Bound Delegation And Review/);
assert.match(codeChange, /canonical\s+absolute repository root/);
assert.match(codeChange, /git -C <absolute-root> rev-parse --show-toplevel/);
assert.match(codeChange, /before any other\s+repository-relative read, listing, status, or write/);
assert.match(codeChange, /one exact artifact set and one verdict scope/);
assert.match(codeChange, /missing evidence blocks only the action that consumes it/);
assert.match(codeChange, /current package definition and its bound receipts/);
assert.match(codeChange, /Verify the exact path and\s+revision before execution/);
assert.match(codeChange, /Bind each review and validation to that revision.s input hashes/);
assert.match(codeChange, /check the binding before execution and when recording the result/);
assert.match(codeChange, /preserve the earlier receipts, register a new\s+package revision for the new bytes/);
assert.match(codeChange, /rerun only checks that consume changed\s+inputs/);
assert.match(codeChange, /keep per-test progress visible/);
assert.match(codeChange, /JSON\s+mode may suppress that stream/);
assert.match(codeChange, /inspect the owning runner and process once before/);
assert.match(codeChange, /Preserve timeout evidence and narrow to the/);

assert.match(codeChange, /## Solution Sufficiency Ladder/);
const ladder = [
  '**No new implementation:**',
  '**Existing repository owner:**',
  '**Standard library or native platform:**',
  '**Already-installed dependency:**',
  '**Minimum new code:**',
];
let previousIndex = -1;
for (const rung of ladder) {
  const index = codeChange.indexOf(rung);
  assert(index > previousIndex, `solution sufficiency rung is missing or out of order: ${rung}`);
  previousIndex = index;
}
assert.match(codeChange, /first sufficient layer/);
assert.match(codeChange, /distributes policy across callers/);
assert.match(codeChange, /Line count remains a review signal, never the selection oracle/);
assert.match(codeChange, /safety,[\s\S]*authorization,[\s\S]*data integrity,[\s\S]*accessibility/);
assert.doesNotMatch(codeChange, /shortest working diff wins/i);

assert.match(modularity, /## Contain Necessary Complexity/);
assert.match(modularity, /Minimize distributed reasoning rather than local line count/);
assert.match(modularity, /one explicit home and one boring public contract/);
assert.match(modularity, /moves them into callers/);
assert.match(modularity, /hidden I\/O/);

assert.match(codeQuality, /known operating ceiling/);
assert.match(codeQuality, /observable revisit trigger or upgrade path/);
assert.match(codeQuality, /Keep a local constraint near the code/);
assert.match(codeQuality, /do\s+not create a project-branded marker or debt ledger/);

assert.match(codeReview, /`complexity-containment`/);
assert.match(codeReview, /exact reviewed revision/);
assert.match(codeReview, /tests, fixtures, configuration, generated\s+registries/);
assert.match(codeReview, /dynamic or string references/);
assert.match(codeReview, /re-verify the claim against\s+current HEAD/);
assert.match(codeReview, /Estimated line reduction[\s\S]*is never the verdict/);
assert.match(codeReview, /required validation,[\s\S]*authorization,[\s\S]*accessibility/);

assert.match(evolution, /## Behavioral Evaluation For Agent-Facing Changes/);
assert.match(evolution, /source-text selftest proves that guidance is present; it does not prove\s+that an Agent follows it/);
assert.match(evolution, /Pin the Agent host and client version,[\s\S]*selected model/);
assert.match(evolution, /baseline without the candidate[\s\S]*candidate arm/);
assert.match(evolution, /concise-control or ablation arm/);
assert.match(evolution, /fresh process,[\s\S]*context,[\s\S]*isolated worktree/);
assert.match(evolution, /disable or\s+select global and project hooks, plugins, Skills, and settings/);
assert.match(evolution, /observed startup\s+and injection events/);
assert.match(evolution, /actual repository artifact, diff, command result, or user-visible\s+postcondition/);
assert.match(evolution, /deterministic executable oracles and registered\s+invariants/);
assert.match(evolution, /one-time injection\/cache-write cost[\s\S]*per-call and per-turn cache-read slope/);
assert.match(evolution, /failed\s+cells,[\s\S]*contamination checks,[\s\S]*null results/);
assert.match(evolution, /Negative or null evidence may narrow,\s+remove, or leave the candidate unpromoted/);

for (const [relativePath, body] of Object.entries(documents)) {
  assert.doesNotMatch(body, /ponytail/i, `${relativePath} must keep the absorbed mechanism source-agnostic`);
}

console.log('solution sufficiency selftest: PASS');
