#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relativePath => fs.readFile(path.join(root, relativePath), 'utf8');
const readJson = async relativePath => JSON.parse(await read(relativePath));

const workflowPath = 'workflows/browser-extension-development.md';
const briefPath = 'templates/browser-extension/browser-extension-brief.md';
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
  'The goal is not to call every rebuild HMR',
  '`web-ext` as an explicit development dependency',
  'task- or project-owned browser data directory',
  'DISABLE_UNSUPPORTED_DEVELOPER_EXTENSION',
  'framework log says `Reloaded`',
  'rebuild plus full extension reload',
  'Temporary Extension',
  'embedded extension identifier',
  'missing manifest icons',
  'data_collection_permissions',
  'Playwright extension automation is Chromium-bound',
  'external mutations',
]) {
  assert.match(workflow, new RegExp(phrase), `workflow must preserve ${phrase}`);
}

for (const phrase of [
  'Browser And Manifest Matrix',
  'Entrypoint And Ownership Map',
  'Fast-Feedback Contract',
  'Developer mode preflight',
  'Production manifest authority',
  'Firefox extension ID/data-collection declaration',
  'Safari macOS temporary extension',
  'Host/extension bundle IDs and manifest icons',
  'Store/provider readback',
]) {
  assert.match(brief, new RegExp(phrase), `brief must preserve ${phrase}`);
}

const route = routing.nodes.find(({ id }) => id === 'browser-extension-development');
assert(route, 'browser-extension-development route must exist');
assert.equal(route.order, 74);
assert.equal(route.routingPriority, 485);
assert(route.requires.includes('architecture-change-review'));
assert(route.pathPatterns.includes('**/wxt.config.*'));
assert(route.pathPatterns.includes('**/web-ext.config.*'));
assert(route.pathPatterns.includes('**/entrypoints/background.*'));
assert(route.pathPatterns.includes('**/entrypoints/content.*'));
assert.equal(route.workflows.find(({ primary }) => primary)?.target, 'browser-extension-development.md');
assert.equal(
  route.read.find(({ target }) => target.endsWith('browser-extension-brief.md'))?.activation,
  'conditional',
);

const positiveCases = [
  'Build a Chrome browser extension with WXT, HMR, content scripts, a Manifest V3 service worker, and cross-browser verification.',
  'Debug the background reload and live feedback workflow for our Firefox and Chrome extension.',
  '给 Chrome、Firefox、Edge 和 Safari 浏览器插件建立 HMR 热更新、内容脚本和后台脚本开发工作流。',
  '调试这个谷歌浏览器扩展的 Manifest V3 服务工作线程和实时重载。',
];
for (const prompt of positiveCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 6 }).routes.map(({ id }) => id);
  assert(ids.includes('browser-extension-development'), `${prompt} must route to browser-extension-development; got ${ids}`);
}

const negativeCases = [
  'Use Chrome browser automation to click the login button and read the visible page.',
  'Fix HMR for the settings page in this ordinary Web application.',
  '只用浏览器打开网页，检查登录表单，不要修改代码。',
];
for (const prompt of negativeCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 6 }).routes.map(({ id }) => id);
  assert(!ids.includes('browser-extension-development'), `${prompt} must not route to browser-extension-development; got ${ids}`);
}

console.log('browser extension development selftest: PASS');
