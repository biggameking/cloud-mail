#!/usr/bin/env node

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(ROOT, relative), 'utf8'));
const readText = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

const root = readJson('routing/root.json');
const domain = readJson('routing/domains/product-design.json');
const corpus = readJson('scripts/routing-benchmark-corpus.json');
const workflow = readText('workflows/visual-explainer.md');
const brief = readText('templates/design/visual-explanation-brief.md');

const rootDomain = root.domains.find((entry) => entry.id === 'product-design');
assert(rootDomain, 'product-design root domain must exist');
const node = domain.nodes.find((entry) => entry.id === 'visual-explainer');
assert(node, 'visual-explainer route node must exist');
assert.equal(node.kind, 'workflow');
assert.equal(node.impactScope, 'cross-domain');
assert.match(node.impactRationale, /presentation layer/i);
assert.equal(node.enforcement, 'advisory');
assert.equal(node.maturity, 'experimental');
assert.deepEqual(node.requires, []);

const skillRequirements = node.activationContract?.requiredSkills ?? [];
assert.deepEqual(skillRequirements.map((entry) => entry.id), ['visual-explainer']);
assert.equal(skillRequirements[0].alternatives, undefined, 'bundle Skill must not be replaced by a weaker alternate');

const positivePrompts = [
  '/eli5 how does DNS work',
  '/visual-explainer 解释任务队列',
  '请帮我/visual-explainer 解释任务队列',
  '用一张大图少字的方式解释这个模块',
  '把这段架构做成 HTML 图解',
  'Create a picture explainer for this tradeoff',
];
const negativePrompts = [
  'Explain this function in two short prose paragraphs.',
  '把设置页按钮颜色改成蓝色并修复对齐。',
  'Investigate why DNS requests time out in production.',
];

const leafPatterns = node.promptPatterns.map((pattern) => new RegExp(pattern, 'i'));
const rootPatterns = rootDomain.signals.promptPatterns.map((pattern) => new RegExp(pattern, 'i'));
for (const prompt of positivePrompts) {
  assert(rootPatterns.some((pattern) => pattern.test(prompt)), `root missed: ${prompt}`);
  assert(leafPatterns.some((pattern) => pattern.test(prompt)), `leaf missed: ${prompt}`);
}
for (const prompt of negativePrompts) {
  assert(!leafPatterns.some((pattern) => pattern.test(prompt)), `false positive: ${prompt}`);
}

for (const prompt of positivePrompts.slice(0, 3)) {
  const output = execFileSync(
    process.execPath,
    [path.join(ROOT, 'scripts/routing-query.mjs'), '--repo', ROOT, '--prompt', prompt, '--json'],
    { encoding: 'utf8' },
  );
  const result = JSON.parse(output);
  assert(result.routes.some((route) => route.id === 'visual-explainer'), `runtime route missed: ${prompt}`);
}
for (const prompt of negativePrompts) {
  const output = execFileSync(
    process.execPath,
    [path.join(ROOT, 'scripts/routing-query.mjs'), '--repo', ROOT, '--prompt', prompt, '--json'],
    { encoding: 'utf8' },
  );
  const result = JSON.parse(output);
  assert(!result.routes.some((route) => route.id === 'visual-explainer'), `runtime false positive: ${prompt}`);
}

const corpusCases = new Map(corpus.cases.map((entry) => [entry.id, entry]));
for (const id of [
  'visual-explainer-command-concept-en',
  'visual-explainer-module-html-zh',
  'visual-explainer-grounded-incident-zh',
  'visual-explainer-negative-ordinary-prose-en',
  'visual-explainer-negative-ui-edit-zh',
]) {
  assert(corpusCases.has(id), `missing benchmark case: ${id}`);
}
assert(
  corpusCases.get('visual-explainer-command-concept-en').mustExclude.includes('network-troubleshooting'),
  'conceptual /eli5 prompts must stay outside network troubleshooting',
);

assert.match(workflow, /facts,\s*diagnosis,\s*decisions, and final source authority/i);
assert.match(workflow, /source fidelity,\s*structural\/offline safety, and rendered comprehension/i);
assert.match(workflow, /rules\/browser-execution-lane\.md/);
assert.match(brief, /Skill owns the HTML artifact contract and validator/);

console.log('visual-explainer selftest: PASS');
