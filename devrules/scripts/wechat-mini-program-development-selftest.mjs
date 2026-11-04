#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relativePath => fs.readFile(path.join(root, relativePath), 'utf8');
const readJson = async relativePath => JSON.parse(await read(relativePath));

const workflowPath = 'workflows/wechat-mini-program-development.md';
const briefPath = 'templates/wechat-mini-program/wechat-mini-program-brief.md';
const [workflow, brief, routing] = await Promise.all([
  read(workflowPath),
  read(briefPath),
  readJson('routing/domains/core-engineering.json'),
]);

for (const [relativePath, body] of [[workflowPath, workflow], [briefPath, brief]]) {
  assert.match(body, /^---\n/, `${relativePath} must have governance frontmatter`);
  assert.match(body, /ownership:/, `${relativePath} must declare ownership`);
  assert.match(body, /decision_owner:/, `${relativePath} must declare decision owner`);
}

for (const phrase of [
  'DevTools simulator hot reload, full compile, preview upload, real-device debugging',
  'generated output is hand-edited',
  'preview/auto-preview/miniprogram-ci upload',
  'Taro or uni-app',
  'hot reload for saved WXML/WXSS/page JS',
  'JSON, `app.js`, unused JS',
  'partial compile only with an explicit page allowlist',
  'preview, auto-preview, login, upload',
  'Real-device debugging 2.0',
  'A preview QR code is sensitive task output',
]) {
  assert(workflow.includes(phrase), `workflow must preserve ${phrase}`);
}

for (const phrase of [
  'Source And Generated-Output Contract',
  '`project.private.config.json` local-only policy',
  'Page, Package, And Runtime Matrix',
  'Partial-compile page allowlist',
  'Simulator, Preview, Device, And Account',
  '`miniprogram-ci` preview',
  'Upload private-key canonical path/handle without content',
  'Full compile/cold lifecycle',
  'Account/provider/release',
]) {
  assert(brief.includes(phrase), `brief must preserve ${phrase}`);
}

const route = routing.nodes.find(({ id }) => id === 'wechat-mini-program-development');
assert(route, 'wechat-mini-program-development route must exist');
assert.equal(route.order, 69);
assert.equal(route.routingPriority, 492);
assert(route.requires.includes('architecture-change-review'));
assert(route.pathPatterns.includes('**/project.private.config.json'));
assert(!route.pathPatterns.includes('**/project.config.json'));
assert(route.pathPatterns.includes('**/*.{wxml,wxss,wxs}'));
assert.equal(route.workflows.find(({ primary }) => primary)?.target, 'wechat-mini-program-development.md');
assert.equal(
  route.read.find(({ target }) => target.endsWith('wechat-mini-program-brief.md'))?.activation,
  'conditional',
);

const positiveCases = [
  'Create a WeChat Mini Program with Taro watch, DevTools hot reload, partial compile, and real-device verification.',
  'Standardize the native WeChat Mini Program compile, simulator, miniprogram-ci preview, and upload gates.',
  '给微信小程序建立 WXML/WXSS 热重载、完整编译、局部编译和真机验收工作流。',
  '用 uni-app 开发微信小程序，梳理源码监听、开发者工具、预览和上传门禁。',
];
for (const prompt of positiveCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  assert(ids.includes('wechat-mini-program-development'), `${prompt} must route to the Mini Program workflow; got ${ids}`);
}

const negativeCases = [
  'Use WeChat to send a message to a friend.',
  'Build a generic React Web app with Vite HMR.',
  '开发一个支付宝小程序，不包含微信目标。',
  'Read a WeChat article in the browser without changing code.',
  'Build a WeChat Mini Game with Canvas rendering and game subpackages.',
];
for (const prompt of negativeCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  assert(!ids.includes('wechat-mini-program-development'), `${prompt} must not route to the Mini Program workflow; got ${ids}`);
}

const miniProgramPathIds = routeFractalContext(root, {
  relPaths: ['miniprogram/pages/index/index.wxml'],
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(miniProgramPathIds.includes('wechat-mini-program-development'));

const genericConfigPathIds = routeFractalContext(root, {
  relPaths: ['tooling/project.config.json'],
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(!genericConfigPathIds.includes('wechat-mini-program-development'));

console.log('WeChat Mini Program development selftest: PASS');
