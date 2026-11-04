#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function read(relativePath) {
  return fs.readFile(path.join(root, relativePath), 'utf8');
}

function route(prompt) {
  return routeFractalContext(root, { prompt, maxRoutes: 6 });
}

const launchCopy = route('为这个 AI 产品写发布宣传文案和社交媒体帖子，只写文案，不执行发布。');
const launchIds = launchCopy.routes.map(({ id }) => id);
assert(launchIds.includes('outbound-product-copy'), launchIds.join(', '));
assert(!launchIds.includes('release-readiness'), launchIds.join(', '));

const completedFeatureCopy = route('为已完成的产品功能写一组发布宣传文案和社媒帖子，但不要执行发布。');
const completedFeatureCopyIds = completedFeatureCopy.routes.map(({ id }) => id);
assert(completedFeatureCopyIds.includes('outbound-product-copy'), completedFeatureCopyIds.join(', '));
assert(!completedFeatureCopyIds.includes('release-readiness'), completedFeatureCopyIds.join(', '));

const englishLaunchCopy = route('Write launch copy and social posts for this product, but do not publish anything.');
const englishLaunchCopyIds = englishLaunchCopy.routes.map(({ id }) => id);
assert(englishLaunchCopyIds.includes('outbound-product-copy'), englishLaunchCopyIds.join(', '));
assert(!englishLaunchCopyIds.includes('release-readiness'), englishLaunchCopyIds.join(', '));

const actualRelease = route('构建发布版本并部署到生产环境。').routes.map(({ id }) => id);
assert(actualRelease.includes('release-readiness'), actualRelease.join(', '));

const voice = route('根据我的历史文章校准我的文风，再用我的口吻改写这篇内容。');
const voiceRoute = voice.routes.find(({ id }) => id === 'personal-voice-writing');
assert(voiceRoute, voice.routes.map(({ id }) => id).join(', '));
assert.deepEqual(
  voiceRoute.activationContract.requiredSkills.map(({ id }) => id),
  ['personal-voice-writing'],
);
assert(!route('去除这段文字的 AI 味，让它更自然。').routes
  .some(({ id }) => id === 'personal-voice-writing'));
assert(!route('模仿某位名人的口吻写一封公开信。').routes
  .some(({ id }) => id === 'personal-voice-writing'));
assert(route('Calibrate my writing style from my authorized articles and rewrite this draft.').routes
  .some(({ id }) => id === 'personal-voice-writing'));
assert(!route("Imitate another person's voice for this public letter.").routes
  .some(({ id }) => id === 'personal-voice-writing'));

const [codeChange, documentation, scriptGovernance, release, outbound, personal] = await Promise.all([
  read('workflows/code-change.md'),
  read('workflows/documentation-update.md'),
  read('rules/script-governance.md'),
  read('workflows/release.md'),
  read('workflows/outbound-product-copy.md'),
  read('workflows/personal-voice-writing.md'),
]);

assert.match(codeChange, /Evidence-Triggered Contract Closure/);
assert.match(codeChange, /Do not run a sibling sweep by default/);
assert.match(codeChange, /connected paths that would otherwise leave the same current\s+behavior inconsistent/);
assert.match(documentation, /valid standalone JSON without progress prose on\s+stdout/);
assert.match(documentation, /previous command, path, option, default, example, or promise/);
assert.match(scriptGovernance, /stdout is exactly one valid JSON document/);
assert.match(scriptGovernance, /partial success, blocked targets, and command failure/);
assert.match(release, /shipped, planned, experimental, limited, and\s+unverified/);
assert.match(outbound, /They do not authorize login, scheduling, posting, deployment/);
assert.match(personal, /Raw sample persistence is zero/);
assert.match(personal, /Do not copy them into[\s\S]*route corpora, test/);

console.log('content writing workflow selftest: PASS');
