#!/usr/bin/env node
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cases = [
  ['吸收 https://github.com/example/example ，对比 devrules，分析场景价值与系统机制，非必要不调整。', ['devrules-experience-intake'], ['cloud-github-development']],
  ['吸收 https://github.com/example/example', ['devrules-experience-intake'], ['cloud-github-development', 'long-horizon-goal-continuity']],
  ['仅研究这个 GitHub 仓库并对比 devrules，不修改代码、不创建 PR。', ['devrules-experience-intake'], ['cloud-github-development']],
  ['把外部仓库研究、对比分析、实施和验收分阶段跨会话推进直到完成；每阶段结束报告下一阶段。', ['long-horizon-goal-continuity'], []],
  ['通过 ChatGPT 网页端云开发修改 devrules 并创建 Draft PR。', ['cloud-github-development'], []],
  ['在 ChatGPT 网页端分阶段吸收 GitHub 仓库，仅研究不改代码。', ['cloud-github-development', 'devrules-experience-intake'], []],
  ['Use ChatGPT web for cloud development and deliver a Draft PR.', ['cloud-github-development'], []],
  ['Cloud GitHub development: resume the current phase and read back the PR.', ['cloud-github-development'], []],
  ['不要使用 ChatGPT 网页端云开发；只在本地修复这个函数。', [], ['cloud-github-development']],
  ['Do not use cloud GitHub development. Fix this function locally.', [], ['cloud-github-development']],
  ['只在本轮研究这个仓库，不需要跨会话或分阶段推进。', [], ['long-horizon-goal-continuity']],
  ['只实现一个有界模块，直到完成，不需要跨会话或分阶段推进。', [], ['long-horizon-goal-continuity']],
  ['https://github.com/example/example', [], ['devrules-experience-intake', 'cloud-github-development']],
  ['优化本地仓库的 GitHub 登录错误处理，吸收本次故障经验。', [], ['devrules-experience-intake', 'cloud-github-development']],
];
for (const [prompt, included, excluded] of cases) {
  const ids = routeFractalContext(root, { prompt, maxRoutes: 8 }).routes.map(({ id }) => id);
  for (const id of included) assert.ok(ids.includes(id), `${prompt}: missing ${id}; got ${ids}`);
  for (const id of excluded) assert.ok(!ids.includes(id), `${prompt}: unexpected ${id}; got ${ids}`);
}
console.log('cloud development routing selftest: PASS');
