#!/usr/bin/env node
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const query = path.join(here, 'routing-query.mjs');

const prompts = [
  '这个 GitHub 开源仓库不错，帮我吸收到 devrules 的设计模板库和设计引擎里',
  'Learn from this Agent UI repository and turn the useful patterns into reusable templates.',
  '创建一个 Experience Pack，并组合已有 Design Pack 验证六种状态。',
  '把 Codrops 上优秀的设计案例吸收到 devrules 模板库里。',
];

for (const prompt of prompts) {
  const result = spawnSync(process.execPath, [query, '--repo', '.', '--prompt', prompt, '--max-routes', '5', '--json'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert(result.status === 0, `routing query failed for ${JSON.stringify(prompt)}\n${result.stdout}\n${result.stderr}`);
  const payload = JSON.parse(result.stdout);
  const route = payload.routes?.find((candidate) => candidate.id === 'design-experience-system');
  assert(route, `design-experience-system was not selected for ${JSON.stringify(prompt)}`);
  assert(route.domain === 'product-design', 'experience route left the product-design domain');
  assert(route.target === 'workflows/design-experience-system.md', 'experience route selected the wrong workflow');
  assert(route.requiredReads?.includes('devrules/design-hub/experience-packs/README.md'), 'experience route omitted the reusable template catalog');
  assert(route.suggestedAssets?.includes('devrules/templates/ui/experience-patterns/README.md'), 'experience route omitted the on-demand lightweight pattern catalog');
}

const imageStylePrompts = [
  '给你一个图片目录，拆解艺术风格和构图，反推提示词，命名后保存到 devrules 风格模板库，后续生图和生成 UI 都要复用。',
  '分析这组参考图的色彩、线条和材质，把它沉淀成可复用的命名风格。',
  'Reverse-engineer the visual language from these images and save image and UI prompts as a named Design Pack.',
];

for (const prompt of imageStylePrompts) {
  const result = spawnSync(process.execPath, [query, '--repo', '.', '--prompt', prompt, '--max-routes', '5', '--json'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert(result.status === 0, `image style routing query failed for ${JSON.stringify(prompt)}\n${result.stdout}\n${result.stderr}`);
  const payload = JSON.parse(result.stdout);
  const route = payload.routes?.find((candidate) => candidate.id === 'design-reconstruct-image-style');
  assert(route, `design-reconstruct-image-style was not selected for ${JSON.stringify(prompt)}`);
  assert(route.domain === 'product-design', 'image style route left the product-design domain');
  assert(route.target === 'workflows/design-reconstruct-image-style.md', 'image style route selected the wrong workflow');
  assert(route.suggestedAssets?.includes('devrules/design-hub/styles/README.md'), 'image style route omitted the named style contract');
  assert(route.suggestedAssets?.includes('devrules/templates/devrules/image-style-analysis.schema.json'), 'image style route omitted the observation schema');
}

process.stdout.write('[design-experience-routing-selftest] OK — external design absorption and image-to-named-style prompts select their governed reusable design routes\n');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
