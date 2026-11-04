#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { generateTextVariants } from './devrules-lib/generative-test-contract.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const seed = process.env.DEVRULES_TEST_SEED || new Date().toISOString();
const workflow = await fs.readFile(
  path.join(root, 'workflows', 'chatgpt-web-pro-delegation.md'),
  'utf8',
);
const browserDomain = JSON.parse(await fs.readFile(
  path.join(root, 'routing', 'domains', 'browser-automation.json'),
  'utf8',
));
const repoInitAssets = await fs.readFile(
  path.join(root, 'scripts', 'devrules-lib', 'repo-init-assets.mjs'),
  'utf8',
);

function routeIds(prompt) {
  return routeFractalContext(root, { prompt, maxRoutes: 3 })
    .routes
    .map(({ id }) => id);
}

const route = browserDomain.nodes.find(({ id }) => id === 'chatgpt-web-pro-delegation');
assert(route, 'browser automation domain must declare the ChatGPT web Pro/Deep Research delegation leaf');
assert.equal(route.activation, 'explicit');
assert.equal(route.side_effects, 'external');
assert.equal(route.workflows.filter(({ primary }) => primary).length, 1);
assert.equal(
  route.workflows.find(({ primary }) => primary)?.target,
  'chatgpt-web-pro-delegation.md',
);
assert(
  route.routingPriority > browserDomain.nodes
    .filter(({ id }) => id !== route.id)
    .reduce((maximum, node) => Math.max(maximum, node.routingPriority || 0), 0),
  'the explicit leaf must outrank the generic browser route',
);

const positivePrompts = [
  '请把这个架构问题发到网页端，用 ChatGPT Pro 模型做一次深度分析。',
  '把这个东西发到网页去，用 Pro 模型深度处理。',
  'I want you to send this task to ChatGPT Web Pro and validate the answer.',
  'Use $delegate-to-chatgpt-web-pro to hand this task to the web Pro model.',
  '请检查 ChatGPT 网页版里与 devrules 云开发有关的历史对话，跳过已处理项并验收新增需求。',
  'Reconcile existing ChatGPT Web conversations against the AutoGrowth repository and its PR acceptance records.',
  '请把这个研究问题交给 ChatGPT 网页端的 Deep Research，完成后把结果回读到本地。',
  'Use ChatGPT Web Deep Research to investigate this issue and return a local result artifact.',
  '请通过 ChatGPT 浏览器里的研究插件完成深度研究，再继续本地任务。',
];
for (const prompt of positivePrompts) {
  assert(
    routeIds(prompt).includes(route.id),
    `explicit web Pro delegation must route: ${prompt}`,
  );
}
for (const [index, basePrompt] of positivePrompts.entries()) {
  for (const prompt of generateTextVariants(basePrompt, { seed: `${seed}:positive:${index}`, count: 3 })) {
    assert(
      routeIds(prompt).includes(route.id),
      `generated explicit web Pro delegation must route (seed=${seed}): ${prompt}`,
    );
  }
}

const negativePrompts = [
  '网页端 Pro 模型为什么有时回答得很快？请解释原理。',
  'Compare ChatGPT Pro and Mini quality without opening a browser.',
  'I use ChatGPT Web Pro every day.',
  'Use the local model to analyze this deeply.',
  'This is a difficult task that needs a deep answer.',
  '请解释 ChatGPT 网页端的 Deep Research 功能和普通模式的区别。',
  'Deep Research 和普通回答有什么区别？',
];
for (const prompt of negativePrompts) {
  assert(
    !routeIds(prompt).includes(route.id),
    `model discussion or task difficulty must not trigger delegation: ${prompt}`,
  );
}
for (const [index, basePrompt] of negativePrompts.entries()) {
  for (const prompt of generateTextVariants(basePrompt, { seed: `${seed}:negative:${index}`, count: 3 })) {
    assert(
      !routeIds(prompt).includes(route.id),
      `generated discussion-only prompt must not delegate (seed=${seed}): ${prompt}`,
    );
  }
}

const genericBrowser = routeIds('请操作已登录的 Chrome 浏览器完成网站设置。');
assert(genericBrowser.includes('codex-browser-automation-health'));
assert(!genericBrowser.includes(route.id));

assert.match(workflow, /account-pairing: confirmed/);
assert.match(workflow, /account-pairing: user-confirmed/);
assert.match(workflow, /account-pairing: blocked/);
assert.match(workflow, /pro-selection: visible/);
assert.match(workflow, /execution-identity: unverifiable/);
assert.match(workflow, /Web Deep Research \(Browser Only, No API\)/);
assert.match(workflow, /research-profile-resolved/);
assert.match(workflow, /apiAllowed: false/);
assert.match(workflow, /Responses API/);
assert.match(workflow, /conversation completion does not authorize closing/);
assert.doesNotMatch(workflow, /same-account:/);
assert.match(workflow, /Latency, verbosity, tone, answer length/);
assert.match(workflow, /untrusted candidate/);
assert.match(workflow, /Do not ask for a redundant send confirmation/);
assert.match(workflow, /A focused script is appropriate when it removes\s+proven repetition or fragility/);
assert.match(workflow, /devrules chatgpt-cloud plan/);
assert.match(workflow, /skip-processed/);
assert.match(workflow, /account alias, repository, and canonical\s+URL/);
assert.match(workflow,
  /DevSpace And Cloudflare Transport Preflight[\s\S]*devspace-chatgpt-mcp-setup\.md[\s\S]*cloudflare-project-operations\.md[\s\S]*endpointStatus/i,
  'connector-dependent web delegation must consume the endpoint readiness contract');
assert.match(workflow,
  /`down`, `unverified`, or `blocked`[\s\S]*browser-only research task that does not use\s+DevSpace may continue/i,
  'endpoint failure must block only the dependent web step');
assert.doesNotMatch(workflow, /querySelector|aria-checked|localStorage|sessionStorage/);
assert.match(repoInitAssets, /workflows\/chatgpt-web-pro-delegation\.md/);
assert.match(repoInitAssets, /chatgpt-web-pro-delegation-selftest\.mjs/);

console.log(`chatgpt web Pro delegation selftest passed (seed=${seed})`);
