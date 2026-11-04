#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  scoreSkillForQuery,
  selectRecommendationCandidates,
} from './devrules-lib/skills-registry.mjs';

const commercialQuery = '为番茄小说创作一篇高留存、强反转的商业短篇';
const commercialStoryScore = scoreSkillForQuery({
  name: 'short-story-writing',
  description: '创作番茄、知乎商业短篇，优化留存、反转和平台投稿。',
  keywords: ['content', 'story'],
  categories: ['content'],
  surface: 'claude',
  surfaces: ['claude'],
}, commercialQuery);
const broadContentScore = scoreSkillForQuery({
  name: 'general-content-helper',
  description: 'Search and summarize general content.',
  keywords: ['content'],
  categories: ['content'],
  surface: 'claude',
  surfaces: ['claude'],
}, commercialQuery);

assert.ok(commercialStoryScore.score > broadContentScore.score);
assert.ok(commercialStoryScore.reasons.includes('text:番茄'));
assert.ok(commercialStoryScore.reasons.includes('text:留存'));

const gameQuery = '规划游戏垂直切片和生产里程碑';
const gamePlannerScore = scoreSkillForQuery({
  name: 'game-production-planner',
  description: 'Plan game prototypes, vertical slices, milestones, and handoff.',
  keywords: ['game', 'planning'],
  categories: ['automation', 'design', 'game'],
  surface: 'claude',
  surfaces: ['claude'],
}, gameQuery);
const genericPlannerScore = scoreSkillForQuery({
  name: 'generic-production-planner',
  description: 'Plan generic milestones and handoff.',
  keywords: ['planning'],
  categories: ['automation', 'design'],
  surface: 'claude',
  surfaces: ['claude'],
}, gameQuery);

assert.ok(gamePlannerScore.score > genericPlannerScore.score);
assert.ok(gamePlannerScore.reasons.includes('category:game'));

const governedGamePlanningQuery = '规划一个完整的3D动作游戏制作项目，建立阶段门和工作包';
const governedGamePlannerScore = scoreSkillForQuery({
  name: 'plan-game-production',
  description: 'Plan a complete stage-gated game production system.',
  keywords: ['game', 'planning'],
  categories: ['automation', 'design', 'game'],
  route: {
    positive: ['(?:规划|策划).{0,24}(?:游戏|玩法|战斗)'],
  },
  surface: 'claude',
  surfaces: ['claude'],
}, governedGamePlanningQuery);
const governedGameDeveloperScore = scoreSkillForQuery({
  name: 'develop-game',
  description: 'Implement one accepted game work package.',
  keywords: ['game', 'implementation'],
  categories: ['game'],
  route: {
    positive: ['(?:实现|修复).{0,24}(?:游戏|玩法|战斗)'],
    negative: ['(?:规划|策划|阶段门|完整方案)'],
  },
  surface: 'claude',
  surfaces: ['claude'],
}, governedGamePlanningQuery);

assert.ok(governedGamePlannerScore.score > 0);
assert.ok(governedGamePlannerScore.reasons.includes('route:positive'));
assert.equal(governedGameDeveloperScore.score, 0);
assert.equal(governedGameDeveloperScore.excludedBy, 'negative-scope:route-hint');

const negatedPlanningBoundaryScore = scoreSkillForQuery({
  name: 'develop-game',
  description: 'Implement one accepted game work package.',
  keywords: ['game', 'implementation'],
  categories: ['game'],
  route: {
    positive: ['(?:实现|修复).{0,24}(?:游戏|玩法|战斗)'],
    negative: ['(?:规划|策划|阶段门|完整方案)'],
  },
  surface: 'claude',
  surfaces: ['claude'],
}, '实现已接受的战斗游戏工作包并返回证据，不要改变规划或批准阶段门');
assert.ok(negatedPlanningBoundaryScore.score > 0);
assert.ok(negatedPlanningBoundaryScore.reasons.includes('route:positive'));
assert.equal(negatedPlanningBoundaryScore.excludedBy, '');

const lexicalBuIsNotNegationScore = scoreSkillForQuery({
  name: 'investment-research',
  description: 'Research one investment target.',
  keywords: ['investment'],
  categories: ['data'],
  route: { negative: ['行业'] },
  surface: 'claude',
  surfaces: ['claude'],
}, '研究不同行业的投资机会');
assert.equal(lexicalBuIsNotNegationScore.score, 0);
assert.equal(lexicalBuIsNotNegationScore.excludedBy, 'negative-scope:route-hint');

const explicitGameDeveloperScore = scoreSkillForQuery({
  name: 'develop-game',
  description: 'Implement one accepted game work package.',
  keywords: ['game', 'implementation'],
  categories: ['game'],
  route: { negative: ['(?:规划|策划|阶段门|完整方案)'] },
  surface: 'claude',
  surfaces: ['claude'],
}, '请明确使用 $develop-game 检查这个规划');
assert.ok(explicitGameDeveloperScore.score > 0);
assert.equal(explicitGameDeveloperScore.excludedBy, '');

const unrelatedCodexScore = scoreSkillForQuery({
  name: 'code-reviewer',
  description: 'Review source code for correctness and maintainability.',
  keywords: ['code', 'review'],
  categories: ['development'],
  surface: 'codex',
  surfaces: ['codex'],
}, '文学短篇');

assert.equal(unrelatedCodexScore.score, 0);
assert.deepEqual(unrelatedCodexScore.reasons, []);
assert.ok(commercialStoryScore.reasons.includes('category:content'));

const lexicalCandidates = selectRecommendationCandidates([
  { name: 'literary-writer', reasons: ['category:content', 'text:文学'] },
  { name: 'generic-content-tool', reasons: ['category:content'] },
]);
assert.deepEqual(lexicalCandidates.map((item) => item.name), ['literary-writer']);

const categoryFallback = selectRecommendationCandidates([
  { name: 'game-planner', reasons: ['category:game'] },
]);
assert.deepEqual(categoryFallback.map((item) => item.name), ['game-planner']);

const devopsQuery = '彻底检查 DevOps Agent 规则、工作流、脚本和架构，按阶段实现并运行测试';
const humanizerForDevops = scoreSkillForQuery({
  name: 'humanizer-zh',
  description: '改写中文 AI 文本，去除机器味并改善文章语气。',
  keywords: ['ai', 'content', '文本'],
  categories: ['ai', 'content'],
  surface: 'claude',
  surfaces: ['claude'],
}, devopsQuery);
assert.equal(humanizerForDevops.score, 0);
assert.equal(humanizerForDevops.excludedBy, 'negative-scope:content');

const uiPolishForDevops = scoreSkillForQuery({
  name: 'impeccable',
  description: 'Audit and polish UI design, visual hierarchy, and frontend interfaces.',
  keywords: ['audit', 'design', 'ui'],
  categories: ['design', 'web'],
  surface: 'claude',
  surfaces: ['claude'],
}, devopsQuery);
assert.equal(uiPolishForDevops.score, 0);
assert.equal(uiPolishForDevops.excludedBy, 'negative-scope:design');

const humanizerForCopy = scoreSkillForQuery({
  name: 'humanizer-zh',
  description: '改写中文 AI 文本，去除机器味并改善文章语气。',
  keywords: ['ai', 'content', '文本'],
  categories: ['ai', 'content'],
  surface: 'claude',
  surfaces: ['claude'],
}, '请把这段 AI 文本改写得更自然，去除机器味');
assert.ok(humanizerForCopy.score > 0);
assert.equal(humanizerForCopy.excludedBy, '');

const uiPolishForApp = scoreSkillForQuery({
  name: 'impeccable',
  description: 'Audit and polish UI design, visual hierarchy, and frontend interfaces.',
  keywords: ['audit', 'design', 'ui'],
  categories: ['design', 'web'],
  surface: 'claude',
  surfaces: ['claude'],
}, '让 Agent 开发一个 iOS app 并完善所有页面');
assert.ok(uiPolishForApp.score > 0);
assert.equal(uiPolishForApp.excludedBy, '');

const genericUseHumanizer = scoreSkillForQuery({
  name: 'humanizer-zh',
  description: '去除文本中的 AI 生成痕迹。适用于编辑或审阅文本，使其听起来更自然。',
  keywords: ['ai', 'content', 'data', '使用'],
  categories: ['ai', 'content', 'data'],
  surface: 'claude',
  surfaces: ['claude'],
}, '使用 Figma 设计并实现 SwiftUI iPhone 应用界面');
assert.equal(
  genericUseHumanizer.score,
  0,
  'generic request words must not make an unrelated skill applicable',
);

const figmaSwiftUiScore = scoreSkillForQuery({
  name: 'figma-swiftui',
  namespace: 'figma',
  description: 'Translate between Figma designs and SwiftUI screens.',
  keywords: ['figma', 'swiftui', 'ios', 'design'],
  categories: ['design', 'ios'],
  surface: 'codex-host-plugin',
  surfaces: ['codex-host-plugin'],
}, '使用 Figma 设计并实现 SwiftUI iPhone 应用界面');
assert.ok(figmaSwiftUiScore.score > 0);
assert.ok(figmaSwiftUiScore.reasons.includes('name:figma'));
assert.ok(figmaSwiftUiScore.reasons.includes('name:swiftui'));

const explicitOnlySkill = {
  name: 'delegate-to-chatgpt-web-pro',
  description: 'Use only when the user invokes $delegate-to-chatgpt-web-pro.',
  keywords: ['agent', 'ai'],
  categories: ['ai', 'web'],
  surface: 'claude',
  surfaces: ['claude'],
};
assert.equal(
  scoreSkillForQuery(explicitOnlySkill, devopsQuery).excludedBy,
  'negative-scope:explicit-invocation',
);
assert.ok(
  scoreSkillForQuery(explicitOnlySkill, '请使用 $delegate-to-chatgpt-web-pro 处理').score > 0,
);

const cloudflareHostSkill = {
  name: 'cloudflare',
  namespace: 'cloudflare',
  invocation: '$cloudflare:cloudflare',
  description: 'Cloudflare Workers, Pages, D1, R2, and Agents SDK development.',
  keywords: ['agent', 'workers'],
  categories: ['ai', 'security'],
  surface: 'codex-plugin',
  surfaces: ['codex-plugin'],
};
assert.equal(
  scoreSkillForQuery(cloudflareHostSkill, devopsQuery).excludedBy,
  'negative-scope:cloudflare',
);
assert.ok(
  scoreSkillForQuery(cloudflareHostSkill, '开发 Cloudflare Workers Agent').score > 0,
);

const delegatedReviewSkill = {
  name: 'review-agent',
  description: 'Use when another agent delegates review of a diff, commit, or code change.',
  keywords: ['agent', 'review'],
  categories: ['ai'],
  surface: 'codex-system',
  surfaces: ['codex-system'],
};
assert.equal(
  scoreSkillForQuery(delegatedReviewSkill, devopsQuery).excludedBy,
  'negative-scope:delegated-review',
);
assert.ok(
  scoreSkillForQuery(delegatedReviewSkill, '请让另一个 agent 审查代码变更').score > 0,
);

const reviewerScore = scoreSkillForQuery({
  name: 'code-reviewer',
  description: 'Review code changes for correctness.',
  keywords: ['code', 'review'],
  categories: ['ai'],
  surface: 'codex',
  surfaces: ['codex'],
}, 'review this code for security regressions');
const broadScore = scoreSkillForQuery({
  name: 'agent-reach',
  description: 'Search GitHub code and research the web.',
  keywords: ['code', 'for'],
  categories: ['ai', 'web'],
  surface: 'codex',
  surfaces: ['codex'],
}, 'review this code for security regressions');
assert.ok(reviewerScore.score > broadScore.score);
process.stdout.write('skills ranking selftest: PASS\n');
