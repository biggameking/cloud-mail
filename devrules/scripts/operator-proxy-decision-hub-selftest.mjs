#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...segments) => fs.readFile(path.join(root, ...segments), 'utf8');

const [entrySource, ruleSource, workflowSource, rootRoutingText, domainText, systemMapSource] = await Promise.all([
  read('always-readme.md'),
  read('rules', 'operator-proxy-decision-authority.md'),
  read('workflows', 'operator-proxy-decision-hub.md'),
  read('routing', 'root.json'),
  read('routing', 'domains', 'long-horizon-coordination.json'),
  read('system-map.md'),
]);

// These assertions protect prose, independently of Markdown line wrapping.
const [entry, rule, workflow, systemMap] = [entrySource, ruleSource, workflowSource, systemMapSource]
  .map((source) => source.replace(/\s+/g, ' '));
const rootRouting = JSON.parse(rootRoutingText);
const domain = JSON.parse(domainText);
const node = domain.nodes.find(({ id }) => id === 'operator-proxy-decision-hub');
const rootDomain = rootRouting.domains.find(({ id }) => id === 'long-horizon-coordination');

assert.ok(node, 'operator proxy routing node must exist');
assert.ok(rootDomain, 'long-horizon root domain must exist');
assert.ok(Number.isInteger(node.order) && node.order >= 0);
const catalogNodes = (await Promise.all(
  (await fs.readdir(path.join(root, 'routing', 'domains')))
    .filter((file) => file.endsWith('.json'))
    .map(async (file) => JSON.parse(await read('routing', 'domains', file)).nodes),
)).flat();
assert.equal(catalogNodes.filter((candidate) => candidate.order === node.order).length, 1,
  'operator proxy order must be unique across the complete routing catalog');
assert.equal(node.routingPriority, 780);
assert.equal(node.activation, 'conditional');
assert.equal(node.enforcement, 'gate');
assert.equal(node.decision_owner, 'user');
assert.equal(node.side_effects, 'none');
assert.equal(node.workflows.find(({ primary }) => primary)?.target, 'operator-proxy-decision-hub.md');
assert.ok(
  domain.defaults.verification.includes('scripts/operator-proxy-decision-hub-selftest.mjs'),
  'domain verification must include the focused selftest',
);
assert.ok(
  rootDomain.signals.pathPatterns.includes('**/workflows/operator-proxy-decision-hub.md'),
  'root routing must discover the workflow path',
);
assert.ok(
  rootDomain.signals.pathPatterns.includes('**/rules/operator-proxy-decision-authority.md'),
  'root routing must discover the authority rule path',
);

assert.match(entry, /Internal role names never create external authority or required human review/i);
assert.match(rule, /Bounded project-internal judgment[\s\S]*may decide and authorize execution/i);
assert.match(rule, /inherits scope; it cannot enlarge it/i);
assert.match(rule, /never create a document solely to simulate an organization that does not exist/i);
assert.match(rule, /cannot create, simulate, or attest/i);
assert.match(rule, /legal signature[\s\S]*contract acceptance[\s\S]*identity verification[\s\S]*payment/i);
assert.match(rule, /zero children[\s\S]*one child[\s\S]*multiple independent children/i);
assert.match(rule, /must not open a child Agent for every question/i);
assert.match(rule, /operator proxy owns[\s\S]*final synthesis/i);
assert.match(rule, /minimum useful record/i);
assert.match(rule, /Ask once with a compact packet/i);

assert.match(workflow, /semantic role\s+`operator-proxy`/i);
assert.match(workflow, /strongest available trusted reasoning tier/i);
assert.match(workflow, /strongest practical reasoning effort/i);
assert.match(workflow, /Keep these details local to the device:[\s\S]*concrete model ID[\s\S]*reasoning-effort[\s\S]*conversation\/thread handle/i);
assert.match(workflow, /free-form context[\s\S]*do not reject the handoff because a template field is missing/i);
assert.match(workflow, /Choose topology from expected decision value, not from a fixed panel ritual/i);
assert.match(workflow, /do not create another orchestration runtime/i);
assert.match(workflow, /does not outsource final judgment to majority vote/i);
assert.match(workflow, /Human act or decision required:/i);
assert.match(workflow, /pause only the protected action/i);
assert.match(workflow, /A device-local primary conversation is a convenience, not the sole source of truth/i);
assert.doesNotMatch(`${rule}\n${workflow}`, /GPT-?5(?:\.\d+)?|Claude(?:\s+\w+)?|Gemini(?:\s+\w+)?/i);

assert.match(systemMap, /Operator Proxy Decision Hub[\s\S]*workflows\/operator-proxy-decision-hub\.md/i);
assert.match(workflow, /`rules\/operator-proxy-decision-authority\.md` owns the inherited authority boundary/i);
assert.match(workflow, /The hub reads inherited user\/project scope/i);
assert.match(workflow, /grants no legal, financial, identity, credential, third-party, destructive, or irreversible external authority/i);

const positiveCases = [
  '把这个问题的前因后果交给操作者代理决策中枢，让它代我判断，并决定是否需要开多个子代理复核。',
  '每台设备维护一个主对话作为用户代理，跨设备汇总意见并替我做项目内决策。',
  '将方案和证据发送给主脑对话，由它批准可逆的内部实现并决定要不要再找专家。',
  'Use the operator proxy decision hub to decide on my behalf and synthesize independent subagent reviews.',
  'Keep a persistent decision thread on each device as my user proxy for cross-device project decisions.',
  '让操作者代理判断这个真实合同和付款请求是否必须升级给我本人。',
];

for (const prompt of positiveCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 12 }).routes.map(({ id }) => id);
  assert.ok(ids.includes('operator-proxy-decision-hub'), `${prompt}: got ${ids.join(', ')}`);
}

const negativeCases = [
  '修复这个按钮颜色并运行现有测试。',
  '请解释什么是公司董事会授权。',
  '这个真实合同和付款请求是否必须升级给我本人？',
  'Summarize this log and identify the first failing test.',
  '比较两个普通实现方案的性能，不需要跨设备或代理决策。',
];

for (const prompt of negativeCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 12 }).routes.map(({ id }) => id);
  assert.ok(!ids.includes('operator-proxy-decision-hub'), `${prompt}: got ${ids.join(', ')}`);
}

console.log('operator proxy decision hub selftest: PASS');
