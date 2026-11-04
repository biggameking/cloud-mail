#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relativePath => fs.readFile(path.join(root, relativePath), 'utf8');
const readJson = async relativePath => JSON.parse(await read(relativePath));

const workflowPath = 'workflows/android-cross-platform-app-development.md';
const briefPath = 'templates/mobile/android-cross-platform-app-brief.md';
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
  'fastest truthful lane for the changed boundary',
  'Kotlin Multiplatform shared logic + native UI',
  'desktop JVM Compose Hot Reload as a sandbox',
  'Live Edit on API 30+ debug target',
  'Apply Code Changes or Apply Changes on API 26+',
  'Flutter Dart UI/domain',
  'React Native/Expo JS/TS UI/domain',
  'Same source',
  'independent Android and Apple implementation evidence',
  'external or credential-bound mutations',
]) {
  assert(workflow.includes(phrase), `workflow must preserve ${phrase}`);
}

for (const phrase of [
  'Stack And Sharing Decision',
  'Target And Evidence Matrix',
  'Generated platform directory authority',
  'Fast-Feedback Contract',
  'Hot-state reset command',
  'Platform Capability Contract',
  'Cold-start/process-death/restoration scenarios',
  'Cross-platform parity',
  'External provider/device',
]) {
  assert(brief.includes(phrase), `brief must preserve ${phrase}`);
}

const route = routing.nodes.find(({ id }) => id === 'android-cross-platform-app-development');
assert(route, 'android-cross-platform-app-development route must exist');
assert.equal(route.order, 68);
assert.equal(route.routingPriority, 490);
assert(route.requires.includes('architecture-change-review'));
assert(route.pathPatterns.includes('**/AndroidManifest.xml'));
assert(route.pathPatterns.includes('**/{commonMain,commonTest,androidMain,iosMain}/**'));
assert(!route.pathPatterns.includes('**/pubspec.yaml'));
assert.equal(route.workflows.find(({ primary }) => primary)?.target, 'android-cross-platform-app-development.md');
assert.equal(
  route.read.find(({ target }) => target.endsWith('android-cross-platform-app-brief.md'))?.activation,
  'conditional',
);

const positiveCases = [
  'Build a native Android app with Jetpack Compose Live Edit and connect it to iOS through Kotlin Multiplatform with independent platform acceptance.',
  'Create a Flutter app workflow for Android and iOS with Hot Reload, native rebuild boundaries, and candidate gates.',
  '建立安卓和苹果串联的全平台 App 开发、热更新、共享架构和双端验收工作流。',
  '给 React Native Expo 应用建立 Fast Refresh、原生开发构建和 Android/iOS 平台一致性门禁。',
];
for (const prompt of positiveCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  assert(ids.includes('android-cross-platform-app-development'), `${prompt} must route to the mobile workflow; got ${ids}`);
}

const negativeCases = [
  'Fix the Kotlin transaction handler in this backend service.',
  'Improve HMR for this ordinary React Web dashboard.',
  '只修改 iPhone 上一个 SwiftUI 按钮的颜色。',
  'Use Android Chrome to inspect a website without changing app code.',
  'Build a Flutter desktop application for Linux only with hot reload.',
];
for (const prompt of negativeCases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  assert(!ids.includes('android-cross-platform-app-development'), `${prompt} must not route to the mobile workflow; got ${ids}`);
}

const androidPathIds = routeFractalContext(root, {
  relPaths: ['android/app/src/main/AndroidManifest.xml'],
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(androidPathIds.includes('android-cross-platform-app-development'));

const genericDartPathIds = routeFractalContext(root, {
  relPaths: ['pubspec.yaml'],
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(!genericDartPathIds.includes('android-cross-platform-app-development'));

console.log('android and cross-platform app development selftest: PASS');
