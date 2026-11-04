#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..', '..');

async function read(relativePath) {
  return fs.readFile(path.join(ROOT, ...relativePath.split('/')), 'utf8');
}

function requireMatch(text, pattern, message) {
  assert.match(text, pattern, message);
}

const always = await read('always-readme.md');
const contractHeading = '## User-Facing Communication Contract';
const contractStart = always.indexOf(contractHeading);
const operatingStart = always.indexOf('## Operating Contract');
assert.ok(contractStart >= 0, 'always-readme.md must own the user-facing communication contract');
assert.ok(
  operatingStart > contractStart,
  'the communication contract must be in the always-read L0 entry before the operating contract',
);

const requiredContractClauses = [
  [/Use the user's language/, 'use the user language'],
  [/non-technical\s+product decision-maker/, 'default to plain language'],
  [/Lead with the concrete result, problem, or decision/, 'lead with the result'],
  [/\*\*What I did\*\*/, 'cover the concrete outcome'],
  [/\*\*Problems encountered\*\*/, 'cover material problems'],
  [/\*\*What I need from you\*\*/, 'cover necessary user action'],
  [/not mandatory headings; omit empty\s+problem and action sections/, 'do not force empty sections'],
  [/Follow an explicitly requested format and level of detail/, 'preserve explicit user format'],
  [/Do not hide a fact that changes the outcome, safety, scope, risk, or decision/, 'never hide material facts'],
  [/Keep raw logs, exhaustive commands\/file lists, and debugging history in technical\s+artifacts/, 'keep raw technical records out of ordinary replies'],
  [/Internal process labels must never replace a concrete explanation/, 'avoid unexplained internal labels'],
  [/Before every progress update or final answer, replace unexplained technical labels[\s\S]*what actually[\s\S]*happens/, 'translate technical labels into concrete user-facing behavior'],
  [/technical detail when requested or when concise evidence, links, safety, or accuracy\s+help the user assess or use the result/, 'preserve useful detail and evidence'],
];
for (const [pattern, message] of requiredContractClauses) {
  requireMatch(always, pattern, message);
}

requireMatch(always, /concise evidence,[\s\S]*help the user assess or use the result/, 'useful evidence must not be suppressed');
assert.doesNotMatch(always, /uses exactly these three points/, 'plain communication must not force a rigid output template');

const first = always.indexOf('**What I did**');
const second = always.indexOf('**Problems encountered**');
const third = always.indexOf('**What I need from you**');
assert.ok(first < second && second < third, 'completion points must remain in the required order');
assert.doesNotMatch(
  always,
  /report checks, limits, and risk/,
  'the old L0 wording must not direct raw engineering detail into the user report',
);
requireMatch(
  always,
  /Record exact\s+checks, limits, and risk in their technical owners[\s\S]*User-facing communication\s+follows the User-Facing Communication Contract/,
  'L0 must preserve technical evidence while translating the conversational report',
);

const codeChange = await read('workflows/code-change.md');
requireMatch(
  codeChange,
  /Record exact checks and any[\s\S]*repository's technical evidence/,
  'the code-change workflow must keep exact verification in technical evidence',
);
requireMatch(
  codeChange,
  /Follow the User-Facing Communication Contract in `always-readme\.md`/,
  'code-change delegates user reporting to its already-tested canonical entry instead of repeating it',
);
assert.doesNotMatch(
  codeChange,
  /Report exact checks and any\s+material surface that could not run/,
  'the previous conflicting completion instruction must be removed',
);

const entryAdapters = [
  ['AGENTS.md', /always-readme\.md/],
  ['CLAUDE.md', /@AGENTS\.md/],
  ['.cursor/rules/devrules.mdc', /always-readme\.md/],
  ['scripts/devrules-lib/global-managed-entry.mjs', /devrules\/always-readme\.md/],
  ['hooks/claude-code-global-routing-hook.mjs', /always-readme\.md/],
  ['scripts/devrules-lib/global-pi.mjs', /devrules\/always-readme\.md/],
];
for (const [relativePath, routePattern] of entryAdapters) {
  const text = await read(relativePath);
  requireMatch(text, routePattern, `${relativePath} must route to the shared always-read entry`);
  assert.doesNotMatch(
    text,
    /## User-Facing Communication Contract/,
    `${relativePath} must not copy the shared communication rule body`,
  );
}
const globalEntry = await read('scripts/devrules-lib/global-managed-entry.mjs');
requireMatch(globalEntry, /Every DevRules-governed Agent, including child Agents[\s\S]*plain-language User-Facing Communication Contract/, 'global entry must point every governed Agent to the plain-language rule');

const systemMap = await read('system-map.md');
requireMatch(
  systemMap,
  /always-readme\.md[\s\S]*user-facing communication/i,
  'the canonical system map must declare the changed user-facing output responsibility',
);

const localReadme = await read('scripts/repository-self-model/README.md');
requireMatch(
  localReadme,
  /user-communication-contract-selftest\.mjs/,
  'the nearest structural index must list this focused selftest',
);

console.log('user communication contract selftest: PASS');
