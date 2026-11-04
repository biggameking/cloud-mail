#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import { builtinRouteHints, explicitOnlySkill, renderSkillDispatchContext, routeSkillDispatch, skillQueryDigest } from '../hooks/skill-dispatch.mjs';
import { splitRouteAlternations } from './devrules-lib/skills-dispatch-command.mjs';

const descriptions = {
  'agent-reach': 'Search and research anything on the internet. 中文触发包括全网调研、搜索和联网查资料。',
  'article-internalizer': 'Read, summarize, analyze, or absorb webpage articles and public URLs, including 公众号文章。',
  'code-reviewer': 'Review local code, diffs, commits, and pull requests.',
  'find-skills': 'Discover and install skills when users ask whether a capability exists.',
  'jax-skill-index': 'Manage the live skill catalog, index, profiles, manifest, consistency, deduplication, and on-demand loading.',
  'mcp-management': 'Manage Model Context Protocol servers and MCP tools.',
  'reference-ui-reproduction': 'Reproduce a screenshot or structured UI reference with high visual fidelity.',
  'long-novel-framework': 'Plan Chinese long-form novels from an idea into worldbuilding, characters, and chapter outlines.',
  'jax-novel-creation': 'Resume and produce chapters for an existing Chinese long-form novel project.',
  'novel-package-workflow': 'Package a Chinese novel project for fiction-editor delivery.',
  'short-story-writing': 'Create and revise market-first Chinese short web fiction for platforms such as 番茄 and 知乎.',
  'jax-ai-short-story-writer': 'Route and create literary-first or ambiguous Chinese short fiction.',
  'ui-visual-quality': 'Design and implement product-specific interfaces with deliberate visual direction and fresh rendered evidence.',
  'visual-style-reconstruction': 'Reverse-engineer authorized images, screenshots, Web/App UI, or game art into named reusable Style DNA, image prompts, runnable-UI specifications, and production game-art recipes. Use for 图片提示词反推、风格拆解命名保存复用、UI 逆向复刻、游戏美术风格借鉴与提示词逆向。',
  'backend-development': 'Build backend APIs, authentication, databases, and production services.',
  'plan-game-production': 'Plan a complete risk-driven, stage-gated game production system.',
  'run-game-production': 'Operate and resume accepted game-production packages through a durable queue and return candidate evidence.',
  'integrate-game-production-tools': 'Assess and absorb external game-production repositories as governed Capability Packs or adapters.',
  'develop-game': 'Implement or repair one accepted game execution package and return candidate evidence.',
  'investment-research': 'Research investment opportunities and company fundamentals.',
  'industry-research': 'Research industries and industrial value chains.',
  'portfolio-review': 'Review and manage an investment portfolio.',
  'media-processing': 'Process video, audio, and images with FFmpeg and ImageMagick.',
  'ai-multimodal': 'Analyze images, audio, video, and PDF documents.',
  'video-downloader': 'Download videos from YouTube and other platforms.',
  'humanizer-zh': 'Make Chinese text more natural and remove AI writing traces.',
};

const coldSkills = new Set(Object.keys(descriptions).filter((skillId) => ![
  'agent-reach', 'article-internalizer', 'code-reviewer', 'find-skills',
  'jax-skill-index', 'mcp-management', 'reference-ui-reproduction',
].includes(skillId)));

const index = {
  schemaVersion: 1,
  status: 'ready',
  catalogDigest: 'sha256:catalog',
  sealedCatalogDigest: 'sha256:sealed-catalog',
  profileDigest: 'sha256:profile',
  activeProfiles: ['core', 'ui-reproduction'],
  skills: Object.entries(descriptions).map(([skillId, description]) => ({
    skillId,
    name: skillId,
    description,
    instructionPath: `/authority/${skillId}/SKILL.md`,
    trust: { status: 'review' },
    activation: coldSkills.has(skillId) ? 'cold' : 'hot',
    profiles: coldSkills.has(skillId) ? ['cold-test'] : ['core'],
    ...(skillId === 'visual-style-reconstruction' ? {
      route: {
        positive: [
          '(?=[\\s\\S]*(?:图片|图像|截图|参考图))(?=[\\s\\S]*(?:反推|逆向|拆解|提取))(?=[\\s\\S]*(?:提示词|风格|样式|模板))',
          '(?=[\\s\\S]*(?:网页|网站|Web|App|UI|界面|产品截图))(?=[\\s\\S]*(?:逆向|反推|复刻|还原))(?=[\\s\\S]*(?:视觉(?:风格|样式|语言)|设计语言|风格|样式))',
          '(?=[\\s\\S]*(?:游戏美术|游戏原画|游戏资产|game[- ]art|game[- ]asset))(?=[\\s\\S]*(?:反推|逆向|借鉴|提取|reverse|extract|prompt|提示词|风格|style))',
          '(?=[\\s\\S]*(?:image|images|screenshot|image directory))(?=[\\s\\S]*(?:reverse prompt|reverse-engineer|decompose|extract))(?=[\\s\\S]*(?:prompt|style|visual language|Style DNA))',
        ],
        fallback: ['图片提示词反推', 'UI 视觉逆向', '游戏美术风格提取', 'visual Style DNA'],
      },
    } : {}),
  })),
};

const selectedCases = [
  ['搜索一下 Pi 官方文档', 'agent-reach'],
  ['请联网调研这个开源项目', 'agent-reach'],
  ['我需要获取一些互联网资料', 'agent-reach'],
  ['look up the latest information about Pi agent', 'agent-reach'],
  ['查一下这个库怎么使用', 'agent-reach'],
  ['看看小红书上大家怎么评价', 'agent-reach'],
  ['看看这个 GitHub 项目 https://github.com/example/repo', 'agent-reach'],
  ['总结并吸收这篇公众号文章', 'article-internalizer'],
  ['分析这个网页链接的主要观点', 'article-internalizer'],
  ['summarize this article URL', 'article-internalizer'],
  ['内化这篇网页文章并提炼案例', 'article-internalizer'],
  ['打开这个网址看看内容 https://pi.dev/docs/latest', 'article-internalizer'],
  ['review the code diff before merge', 'code-reviewer'],
  ['审查这次代码变更', 'code-reviewer'],
  ['code review this commit', 'code-reviewer'],
  ['review the PR patch for regressions', 'code-reviewer'],
  ['有没有能处理 PDF 的 skill？', 'find-skills'],
  ['安装一个适合数据分析的 skill', 'find-skills'],
  ['find a skill for spreadsheet work', 'find-skills'],
  ['帮我发现适合视频处理的技能', 'find-skills'],
  ['审计 Pi 默认加载的 skills 和 manifest', 'jax-skill-index'],
  ['优化技能目录、profile 和按需加载成本', 'jax-skill-index'],
  ['manage the skill catalog and profiles', 'jax-skill-index'],
  ['检查技能一致性和封印状态', 'jax-skill-index'],
  ['配置 MCP server 并检查工具列表', 'mcp-management'],
  ['manage the Model Context Protocol servers', 'mcp-management'],
  ['检查 MCP tools 是否可用', 'mcp-management'],
  ['新增一个 mcp 服务', 'mcp-management'],
  ['根据截图高保真复刻这个 UI', 'reference-ui-reproduction'],
  ['reproduce this screenshot pixel-perfectly', 'reference-ui-reproduction'],
  ['按照截图还原这个界面', 'reference-ui-reproduction'],
  ['clone the UI from this screenshot', 'reference-ui-reproduction'],
  ['规划一部长篇小说的总纲、卷纲和章纲', 'long-novel-framework'],
  ['继续已有长篇项目，从检查点恢复章节生产', 'jax-novel-creation'],
  ['把小说整理成通用小说编辑器素材包交付', 'novel-package-workflow'],
  ['写一篇文学性心理恐怖短篇', 'jax-ai-short-story-writer'],
  ['写一篇番茄短篇网文并审校交付', 'short-story-writing'],
  ['做一个高质量 React 网站界面', 'ui-visual-quality'],
  ['分析这组参考图，反推出提示词和风格并保存到模板库', 'visual-style-reconstruction'],
  ['把产品截图的 UI 视觉风格逆向出来并命名复用', 'visual-style-reconstruction'],
  ['提取这批游戏美术的风格并生成生产资产提示词', 'visual-style-reconstruction'],
  ['reverse-engineer this image directory into reusable visual Style DNA', 'visual-style-reconstruction'],
  ['实现后端 API、认证和数据库', 'backend-development'],
  ['规划一个完整的游戏制作项目', 'plan-game-production'],
  ['运行并接续一批已接受的游戏生产工作包，恢复中断的生产队列', 'run-game-production'],
  ['resume the accepted game production queue and reconcile candidate evidence', 'run-game-production'],
  ['评估并吸收一个用于 3D 游戏制作的 GitHub 开源仓库', 'integrate-game-production-tools'],
  ['实现已接受的游戏执行包并修复玩法问题', 'develop-game'],
  ['按照已接受的工作包实现战斗功能并返回候选证据，不要推进阶段门', 'develop-game'],
  ['实现已接受的战斗游戏工作包并返回证据，不要改变规划或批准阶段门', 'develop-game'],
  ['integrate a 3D game repository as a governed pipeline', 'integrate-game-production-tools'],
  ['implement the accepted gameplay package and return evidence', 'develop-game'],
  ['研究一家公司的股票投资价值', 'investment-research'],
  ['分析半导体行业和产业链', 'industry-research'],
  ['复盘我的投资组合', 'portfolio-review'],
  ['把这批视频转码压缩并生成缩略图', 'media-processing'],
  ['分析这个视频里的内容', 'ai-multimodal'],
  ['下载这个 YouTube 视频', 'video-downloader'],
  ['让这篇中文文章更自然更有人味', 'humanizer-zh'],
];

for (const [query, expected] of selectedCases) {
  const receipt = routeSkillDispatch(index, query);
  assert.ok(receipt, `expected a route for: ${query}`);
  assert.equal(receipt.selected[0].skillId, expected, `wrong route for: ${query}`);
  assert.ok(['selected', 'ambiguous'].includes(receipt.status), `expected a high-confidence route for: ${query}`);
  assert.ok(receipt.selected.length <= 2);
  assert.equal(receipt.selected[0].activation, coldSkills.has(expected) ? 'cold' : 'hot');
  assert.match(receipt.receiptId, /^sha256:[a-f0-9]{16}$/);
}

const candidateCases = [
  ['最近有什么新消息', 'agent-reach'],
  ['跟进一下最新进展', 'agent-reach'],
  ['帮我看看这篇页面', 'article-internalizer'],
  ['please open and inspect this URL', 'article-internalizer'],
  ['帮我看看这段代码', 'code-reviewer'],
  ['检查一下这次改动', 'code-reviewer'],
  ['inspect this patch', 'code-reviewer'],
  ['有没有专门的工具可以完成这个流程', 'find-skills'],
  ['我需要一个专门的工作流来处理表格', 'find-skills'],
  ['skills 要怎么优化', 'jax-skill-index'],
  ['技能应该如何整理', 'jax-skill-index'],
  ['照着这个页面做一版', 'reference-ui-reproduction'],
  ['做得跟这个界面一样', 'reference-ui-reproduction'],
];

for (const [query, expected] of candidateCases) {
  const receipt = routeSkillDispatch(index, query);
  assert.ok(receipt, `expected candidates for: ${query}`);
  assert.equal(receipt.status, 'candidates', `expected low-confidence candidates for: ${query}`);
  assert.equal(receipt.selected[0].skillId, expected, `wrong first candidate for: ${query}`);
  assert.ok(receipt.selected.length <= 2);
}

const negativeCases = [
  '写一个 Python 排序函数',
  '用 rg 搜索本地代码库里的 TODO',
  '把这段中文改得更自然',
  '找一下这个函数在哪里定义',
  '打开本地 README',
  '检查数据库连接是否正常',
  '计算两个日期之间相差多少天',
  '总结这段会议记录',
  '配置普通 HTTP server',
  '制作一份普通产品发布说明',
];

for (const query of negativeCases) {
  assert.equal(routeSkillDispatch(index, query), null, `unexpected route for: ${query}`);
}

const variationSeed = 20260814;
let variationState = variationSeed;
const random = () => {
  variationState = (variationState * 1664525 + 1013904223) >>> 0;
  return variationState / 0x100000000;
};
const wrappers = [
  (query) => `请帮我处理：${query}。`,
  (query) => `  ${query}  `,
  (query) => `任务如下——${query}`,
  (query) => `${query}，请直接开始`,
];
const generatedCases = selectedCases.slice(0, 20).map(([query, expected]) => {
  const wrapper = wrappers[Math.floor(random() * wrappers.length)];
  return [wrapper(query), expected];
});
for (const [query, expected] of generatedCases) {
  const generated = routeSkillDispatch(index, query);
  assert.ok(generated, `generated variation missed: ${query}`);
  assert.equal(generated.selected[0].skillId, expected, `generated variation misrouted: ${query}`);
}

const builtinHints = builtinRouteHints();
const migratedIndex = {
  ...index,
  skills: index.skills.map((skill) => {
    const builtin = builtinHints[skill.skillId];
    if (!builtin) return skill;
    const route = {};
    for (const field of ['positive', 'fallback', 'negative']) {
      if (builtin[field]) route[field] = splitRouteAlternations(builtin[field]);
    }
    return { ...skill, route };
  }),
};
function comparableReceipt(receipt) {
  if (!receipt) return null;
  const copy = structuredClone(receipt);
  delete copy.receiptId;
  for (const skill of copy.selected) delete skill.hintsSource;
  return copy;
}
const equivalenceQueries = [
  ...selectedCases.map(([query]) => query),
  ...candidateCases.map(([query]) => query),
  ...negativeCases,
  ...generatedCases.map(([query]) => query),
];
for (const query of equivalenceQueries) {
  assert.deepEqual(
    comparableReceipt(routeSkillDispatch(migratedIndex, query)),
    comparableReceipt(routeSkillDispatch(index, query)),
    `frontmatter migration changed routing semantics: ${query}`,
  );
}

const receipt = routeSkillDispatch(index, '审计 skill catalog');
const rendered = renderSkillDispatchContext(receipt);
assert.match(rendered, /SELECT jax-skill-index/);
assert.match(rendered, /Read the selected SKILL\.md/);
assert.doesNotMatch(rendered, /Query token security audit/);

const candidateReceipt = routeSkillDispatch(index, '最近有什么新消息');
const candidateRendered = renderSkillDispatchContext(candidateReceipt);
assert.match(candidateRendered, /CANDIDATE agent-reach/);
assert.match(candidateRendered, /low-confidence candidates/);
assert.match(candidateRendered, /Summary:/);
assert.doesNotMatch(candidateRendered, /Read the selected SKILL\.md before acting/);

// Explicit-only skills: description self-restricts them to explicit invocation,
// so a vague or lexical-overlap query must never auto-route them; naming the
// skill exactly still routes it.
const explicitIndex = {
  ...index,
  skills: [...index.skills, {
    skillId: 'guarded-eval',
    name: 'guarded-eval',
    description: 'Run the guarded evaluation suite. 仅在用户明确调用 guarded-eval 时启用。',
    instructionPath: '/authority/guarded-eval/SKILL.md',
    trust: { status: 'review' },
    activation: 'cold',
    profiles: ['cold-test'],
  }],
};
assert.ok(explicitOnlySkill('仅在用户明确调用 eval 时启用'), 'shared explicit-only predicate matches the zh marker');
assert.equal(routeSkillDispatch(explicitIndex, '执行一次 guarded 评估'), null, 'explicit-only skills must not be auto-routed by lexical overlap');
assert.equal(routeSkillDispatch(explicitIndex, '对这次结果做一般性评估'), null, 'explicit-only skills must not be auto-routed by a vague query');
const explicitReceipt = routeSkillDispatch(explicitIndex, '用 guarded-eval 跑一次评估');
assert.ok(explicitReceipt, 'naming the skill explicitly must still route it');
assert.equal(explicitReceipt.selected[0].skillId, 'guarded-eval');
assert.equal(explicitReceipt.queryDigest, skillQueryDigest('用 guarded-eval 跑一次评估'), 'receipt query digest must equal the shared canonical digest');

const dormantIndex = {
  ...index,
  skills: [...index.skills, {
    skillId: 'dormant-specialist',
    name: 'dormant-specialist',
    description: 'Specialized dormant capability with generic evaluation terminology.',
    instructionPath: '/authority/dormant-specialist/SKILL.md',
    trust: { status: 'review' },
    activation: 'cold',
    activationPolicy: 'explicit-only',
    profiles: [],
  }],
};
assert.equal(
  routeSkillDispatch(dormantIndex, 'evaluate this general result'),
  null,
  'an explicit-only dormant skill must stay silent for lexical overlap',
);
const dormantExplicit = routeSkillDispatch(dormantIndex, 'use dormant-specialist for this task');
assert.equal(dormantExplicit.selected[0].skillId, 'dormant-specialist');
assert.equal(dormantExplicit.selected[0].activationPolicy, 'explicit-only');

// M1 Phase 0: frontmatter route hints take precedence over the builtin table,
// receipt exposes hintsSource, and invalid frontmatter patterns fail closed to
// no-hints (builtin is not silently resurrected).
const overridden = {
  ...index,
  skills: index.skills.map((skill) => skill.skillId === 'code-reviewer'
    ? { ...skill, route: { positive: ['审计这次代码变更的完整流程'], negative: [] } }
    : skill),
};
const overriddenReceipt = routeSkillDispatch(overridden, '审计这次代码变更的完整流程');
assert.ok(overriddenReceipt, 'frontmatter hints must route');
assert.equal(overriddenReceipt.selected[0].skillId, 'code-reviewer');
assert.equal(overriddenReceipt.selected[0].hintsSource, 'frontmatter', 'a frontmatter-routed skill is observable as such');
const builtinReceipt = routeSkillDispatch(index, 'review the code diff before merge');
assert.equal(builtinReceipt.selected[0].hintsSource, 'builtin', 'an unchanged catalog skill still reports builtin hints');
assert.ok(!('hintsSource' in builtinReceipt.selected[0]) === false);
const invalidRoute = {
  ...index,
  skills: index.skills.map((skill) => skill.skillId === 'code-reviewer'
    ? { ...skill, route: { positive: ['([unclosed'] } }
    : skill),
};
const invalidReceipt = routeSkillDispatch(invalidRoute, 'review the code diff before merge');
if (invalidReceipt) {
  const entry = invalidReceipt.selected.find((skill) => skill.skillId === 'code-reviewer');
  assert.equal(entry?.hintsSource, 'none', 'invalid frontmatter patterns must not resurrect builtin hints');
  assert.ok(!entry?.reasons?.some((reason) => reason === 'intent-pattern'), 'invalid patterns must not score as intent matches');
}

const gameProductionSkills = await Promise.all([
  ['plan-game-production', 'Plan or reconcile a risk-driven game production system and accepted execution packages.'],
  ['develop-game', 'Implement exactly one already-accepted bounded game execution package and return a v3 receipt.'],
  ['run-game-production', 'Operate an accepted durable game production queue toward player-visible convergence.'],
].map(async ([skillId, description]) => ({
  skillId,
  name: skillId,
  description,
  instructionPath: `/authority/${skillId}/SKILL.md`,
  trust: { status: 'review' },
  activation: 'cold',
  profiles: ['game-production-test'],
  route: JSON.parse(await fs.readFile(
    new URL(`../templates/global-skills/${skillId}/route-hints.json`, import.meta.url),
    'utf8',
  )),
})));
const gameProductionIndex = {
  ...index,
  skills: [
    ...index.skills.filter((skill) => !gameProductionSkills.some(({ skillId }) => skill.skillId === skillId)),
    ...gameProductionSkills,
  ],
};
for (const [query, expected] of [
  ['两个游戏都尚无原型 demo，请先梳理并设立目标、验收和阶段门', 'plan-game-production'],
  ['实现一个已接受的游戏工作包，修复玩法并返回执行回执', 'develop-game'],
  ['接管已接受的游戏生产执行队列，跨会话恢复工作包并持续推进里程碑', 'run-game-production'],
  ['规划完整游戏生产系统和阶段门', 'plan-game-production'],
  ['修复一个已接受游戏工作包里的玩法', 'develop-game'],
]) {
  const gameReceipt = routeSkillDispatch(gameProductionIndex, query);
  assert.ok(gameReceipt, `expected a game-production route for: ${query}`);
  assert.equal(gameReceipt.selected[0].skillId, expected, `wrong game-production boundary for: ${query}`);
  assert.equal(gameReceipt.selected[0].hintsSource, 'frontmatter');
}
const convergenceReceipt = routeSkillDispatch(
  gameProductionIndex,
  '逐阶段推进游戏生产，直至可玩 demo，并按工作包持续验收与恢复',
);
assert.ok(convergenceReceipt?.selected.some(({ skillId }) => skillId === 'run-game-production'));

process.stdout.write(`Skill dispatch selftest: PASS (${selectedCases.length + candidateCases.length + negativeCases.length} anchors + ${generatedCases.length} generated, seed=${variationSeed})\n`);
