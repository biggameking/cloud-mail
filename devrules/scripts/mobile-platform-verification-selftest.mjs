#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'verification-plan.mjs');

function writeFixture(repo, fixtures) {
  execFileSync('git', ['init', '--quiet', repo]);
  for (const [relativePath, contents] of Object.entries(fixtures)) {
    const filePath = path.join(repo, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
  execFileSync('git', ['-C', repo, 'add', '.']);
  execFileSync('git', [
    '-C', repo,
    '-c', 'user.name=devrules-selftest',
    '-c', 'user.email=devrules-selftest@example.invalid',
    'commit', '--quiet', '-m', 'fixture',
  ]);
}

function profile(repo, flag) {
  return JSON.parse(execFileSync(process.execPath, [script, '--repo', repo, flag, '--json'], { encoding: 'utf8' }));
}

const mobileRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-mobile-app-profile-'));
try {
  writeFixture(mobileRepo, {
    'settings.gradle.kts': 'pluginManagement { repositories { gradlePluginPortal() } }\n',
    'build.gradle.kts': `
      plugins {
        id("org.jetbrains.kotlin.multiplatform") version "2.2.0"
        id("org.jetbrains.compose") version "1.8.2"
      }
    `,
    'composeApp/src/commonMain/kotlin/App.kt': 'fun sharedGreeting() = "hello"\n',
    'composeApp/src/commonMain/kotlin/presentation/HomeScreen.kt': 'fun homeScreen() = Unit\n',
    'androidApp/src/main/AndroidManifest.xml': '<manifest package="example.mobile" />\n',
    'androidApp/src/main/kotlin/HomeActivity.kt': 'class HomeActivity\n',
    'iosApp/iosApp/ContentView.swift': 'struct ContentView {}\n',
    'shared/src/commonMain/kotlin/data/Store.kt': 'class Store\n',
  });
  const plan = profile(mobileRepo, '--mobile-app-profile');
  assert.equal(plan.mobileApp.enabled, true);
  assert.equal(plan.mobileApp.scope, 'tracked-repository-signals');
  assert(plan.mobileApp.toolchains.includes('kotlin-multiplatform'));
  assert(plan.mobileApp.toolchains.includes('compose-multiplatform'));
  assert.deepEqual(plan.mobileApp.targets.sort(), ['android', 'ios']);
  for (const boundary of ['shared-domain-data', 'portable-ui-presentation', 'android-host-ui', 'apple-host-ui', 'build-distribution']) {
    assert(plan.mobileApp.boundaries.some(({ id }) => id === boundary), `mobile profile must detect ${boundary}`);
  }
  assert(plan.mobileApp.feedbackLanes.some(({ id }) => id === 'compose-desktop-hot-reload'));
  assert(plan.gates.includes('affected mobile platform host and target-matrix evidence'));
  assert(plan.gates.includes('independent Android and Apple platform evidence for shared changes'));
} finally {
  fs.rmSync(mobileRepo, { recursive: true, force: true });
}

const expoRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-expo-app-profile-'));
try {
  writeFixture(expoRepo, {
    'package.json': JSON.stringify({
      private: true,
      dependencies: { expo: '55.0.0', 'expo-dev-client': '6.0.0', 'react-native': '0.85.0' },
    }),
    'src/screens/HomeScreen.tsx': 'export const HomeScreen = () => null;\n',
    'android/app/src/main/AndroidManifest.xml': '<manifest package="example.expo" />\n',
    'ios/FixtureApp/ContentView.swift': 'struct ContentView {}\n',
    'app.json': JSON.stringify({ expo: { name: 'Fixture', slug: 'fixture' } }),
  });
  const plan = profile(expoRepo, '--mobile-app-profile');
  assert(plan.mobileApp.toolchains.includes('react-native'));
  assert(plan.mobileApp.toolchains.includes('expo-development-build'));
  assert(plan.mobileApp.feedbackLanes.some(({ id }) => id === 'react-native-fast-refresh'));
  assert(plan.mobileApp.feedbackLanes.some(({ id }) => id === 'native-development-build'));
} finally {
  fs.rmSync(expoRepo, { recursive: true, force: true });
}

const miniProgramRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-wechat-mini-program-profile-'));
try {
  writeFixture(miniProgramRepo, {
    'package.json': JSON.stringify({
      private: true,
      dependencies: { '@tarojs/taro': '4.1.0' },
      devDependencies: { 'miniprogram-ci': '2.1.31' },
    }),
    'project.config.json': JSON.stringify({
      appid: 'touristappid',
      compileType: 'miniprogram',
      miniprogramRoot: 'dist/',
      setting: { enableHotReload: true },
    }),
    'src/app.config.ts': 'export default defineAppConfig({ pages: ["pages/index/index"] });\n',
    'src/pages/index/index.tsx': 'export default function Index() { return null; }\n',
    'src/platform/wechat/payment.ts': 'export const pay = () => undefined;\n',
    'src/storage/session.ts': 'export const session = {};\n',
    'cloudfunctions/login/index.js': 'exports.main = async () => ({});\n',
    'dist/app.json': JSON.stringify({ pages: ['pages/index/index'], subPackages: [{ root: 'feature' }] }),
    'dist/pages/index/index.wxml': '<view>fixture</view>\n',
    'dist/pages/index/index.wxss': 'view { color: black; }\n',
  });
  const plan = profile(miniProgramRepo, '--wechat-mini-program-profile');
  assert.equal(plan.wechatMiniProgram.enabled, true);
  assert.equal(plan.wechatMiniProgram.scope, 'tracked-repository-signals');
  assert.deepEqual(plan.wechatMiniProgram.toolchains, ['wechat-native', 'taro', 'miniprogram-ci']);
  assert.deepEqual(plan.wechatMiniProgram.projectConfigs, ['project.config.json']);
  assert.deepEqual(plan.wechatMiniProgram.miniprogramRoots, ['dist/']);
  assert.deepEqual(plan.wechatMiniProgram.hotReloadSettings, [{ file: 'project.config.json', enabled: true }]);
  for (const boundary of [
    'page-ui-navigation',
    'app-lifecycle-config',
    'wechat-api-permissions',
    'data-storage-lifecycle',
    'server-cloud-boundary',
    'toolchain-package',
    'generated-output',
  ]) {
    assert(plan.wechatMiniProgram.boundaries.some(({ id }) => id === boundary), `Mini Program profile must detect ${boundary}`);
  }
  assert(plan.wechatMiniProgram.feedbackLanes.some(({ id }) => id === 'source-watch'));
  assert(plan.wechatMiniProgram.feedbackLanes.some(({ id }) => id === 'devtools-full-compile'));
  assert(plan.gates.includes('affected WeChat DevTools simulator route and explicit device/account boundary evidence'));
  assert(plan.gates.includes('full Mini Program compile plus production config and package/subpackage audit'));
} finally {
  fs.rmSync(miniProgramRepo, { recursive: true, force: true });
}

const ordinaryRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-non-mobile-profile-'));
try {
  writeFixture(ordinaryRepo, {
    'package.json': JSON.stringify({ private: true, dependencies: { react: '19.0.0' } }),
    'src/App.tsx': 'export const App = () => null;\n',
    'design/project.config.json': JSON.stringify({ schemaVersion: 1 }),
    'design/app.json': JSON.stringify({ name: 'Design asset' }),
  });
  const mobile = profile(ordinaryRepo, '--mobile-app-profile');
  const miniProgram = profile(ordinaryRepo, '--wechat-mini-program-profile');
  assert.equal(mobile.mobileApp.enabled, false);
  assert.equal(miniProgram.wechatMiniProgram.enabled, false);
  fs.writeFileSync(
    path.join(ordinaryRepo, 'design/project.config.json'),
    JSON.stringify({ schemaVersion: 2 }),
  );
  const changedPlan = JSON.parse(execFileSync(
    process.execPath,
    [script, '--repo', ordinaryRepo, '--json'],
    { encoding: 'utf8' },
  ));
  assert(!changedPlan.feedbackCandidates.some((candidate) => candidate.startsWith('wechat-mini-program:')));
} finally {
  fs.rmSync(ordinaryRepo, { recursive: true, force: true });
}

const miniGameRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-wechat-mini-game-profile-'));
try {
  writeFixture(miniGameRepo, {
    'package.json': JSON.stringify({
      private: true,
      scripts: { 'build:weapp': 'taro build --type weapp' },
      dependencies: { '@tarojs/taro': '4.1.0' },
    }),
    'project.config.json': JSON.stringify({
      appid: 'wx1234567890abcdef',
      compileType: 'game',
      gameRoot: './',
    }),
    'game.js': 'GameGlobal.fixture = true;\n',
  });
  const miniGame = profile(miniGameRepo, '--wechat-mini-program-profile');
  assert.equal(miniGame.wechatMiniProgram.enabled, false);
} finally {
  fs.rmSync(miniGameRepo, { recursive: true, force: true });
}

const nonWechatCompilerRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-non-wechat-compiler-profile-'));
try {
  writeFixture(nonWechatCompilerRepo, {
    'package.json': JSON.stringify({
      private: true,
      scripts: { 'build:h5': 'taro build --type h5' },
      dependencies: { '@tarojs/taro': '4.1.0' },
    }),
    'src/app.config.ts': 'export default defineAppConfig({ pages: ["pages/index/index"] });\n',
    'src/pages/index/index.tsx': 'export default function Index() { return null; }\n',
  });
  const taroWeb = profile(nonWechatCompilerRepo, '--wechat-mini-program-profile');
  assert.equal(taroWeb.wechatMiniProgram.enabled, false);
} finally {
  fs.rmSync(nonWechatCompilerRepo, { recursive: true, force: true });
}

console.log('mobile platform verification selftest: PASS');
