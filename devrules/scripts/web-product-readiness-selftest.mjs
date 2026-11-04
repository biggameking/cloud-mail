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

const documents = Object.fromEntries(await Promise.all([
  'workflows/web-product-readiness.md',
  'templates/web/web-product-readiness-brief.md',
  'workflows/web-application-development.md',
  'templates/web/web-application-reference-brief.md',
  'workflows/seo-optimization.md',
  'workflows/web-payment-integration.md',
  'rules/external-evidence-governance.md',
  'workflows/devrules-experience-intake.md',
  'templates/devrules/experience-intake-report.md',
].map(async (relativePath) => [relativePath, await read(relativePath)])));
const productRouting = JSON.parse(await read('routing/domains/product-design.json'));

for (const [relativePath, body] of Object.entries(documents)) {
  assert.match(body, /^---\n/, `${relativePath} must have governance frontmatter`);
  assert.match(body, /ownership:/, `${relativePath} must declare ownership`);
  assert.match(body, /decision_owner:/, `${relativePath} must declare a decision owner`);
}

assert.match(documents['workflows/web-product-readiness.md'], /ready \| conditionally-ready \| not-ready/);
assert.match(documents['workflows/web-product-readiness.md'], /Do not activate this coordinator for an isolated bug fix/i);
assert.match(documents['workflows/web-product-readiness.md'], /verification-plan\.mjs/);
assert.match(documents['workflows/web-product-readiness.md'], /--web-profile/);
assert.match(documents['workflows/web-product-readiness.md'], /The profile, not the product label, decides/i);
assert.match(documents['workflows/web-product-readiness.md'], /first public\/commercial launch/i);
assert.match(documents['workflows/web-product-readiness.md'], /missing`, `stale`, or `failed`/i);
assert.match(documents['workflows/web-product-readiness.md'], /HMR, Fast Refresh/i);
assert.match(documents['workflows/web-product-readiness.md'], /i18n-multilingual-adaptation\.md/);
assert.match(documents['workflows/web-product-readiness.md'], /web-payment-integration\.md/);
assert.match(documents['workflows/web-product-readiness.md'], /web-application-development\.md/);
assert.match(documents['templates/web/web-product-readiness-brief.md'], /Capability Profile/);
assert.match(documents['templates/web/web-product-readiness-brief.md'], /Checks deliberately not selected and why/);
assert.match(documents['templates/web/web-product-readiness-brief.md'], /Backend, Identity, Data, And Admin/);
assert.match(documents['workflows/web-application-development.md'], /Four Evidence Layers|fast local/i);
assert.match(documents['workflows/web-application-development.md'], /reference-implementation/);
assert.match(documents['workflows/web-application-development.md'], /clean-target rehearsal/i);
assert.match(documents['workflows/web-application-development.md'], /cross-user or cross-tenant denial tests/i);
assert.match(documents['workflows/web-application-development.md'], /CSRF/);
assert.match(documents['workflows/web-application-development.md'], /service-role credentials/i);
assert.match(documents['workflows/web-application-development.md'], /Delivery does not\s+require a devrules brief, module manifest, clean-target rehearsal, learning\s+ledger/i);
assert.match(documents['workflows/web-application-development.md'], /Phase 0-6 is the specialist phase profile only in `Reference` mode/i);
assert.match(documents['templates/web/web-application-reference-brief.md'], /Learning Ledger/);
assert.match(documents['workflows/seo-optimization.md'], /scaled\s+content abuse/i);
assert.match(documents['workflows/seo-optimization.md'], /IndexNow/);
assert.match(documents['workflows/web-payment-integration.md'], /return URL is a user experience signal, not proof/i);
assert.match(documents['workflows/web-payment-integration.md'], /duplicate or concealed accounts/i);
assert.match(documents['rules/external-evidence-governance.md'], /observed -> corroborated -> reported/);
assert.match(documents['rules/external-evidence-governance.md'], /success \| failure \| contrast \| boundary \| opportunity/);
assert.match(documents['rules/external-evidence-governance.md'], /trigger, decision, action\/artifact,\s+verification, and operation\/recovery/i);
assert.match(documents['rules/external-evidence-governance.md'], /add.*strengthen.*merge.*split.*remove.*downgrade.*reroute/s);
assert.match(documents['workflows/devrules-experience-intake.md'], /pre-existing changes/i);
assert.match(documents['templates/devrules/experience-intake-report.md'], /Capability And Execution-Chain Audit/);
assert.match(documents['templates/devrules/experience-intake-report.md'], /Executive Adjustment Plan/);

const readinessRoute = productRouting.nodes.find(({ id }) => id === 'web-product-readiness');
assert(readinessRoute, 'web-product-readiness route must exist');
assert.equal(readinessRoute.requires.length, 0, 'Web readiness must not force architecture review for every task');
for (const [specialist, fact] of [
  ['devrules/workflows/web-application-development.md', 'route.web-product-readiness.engineering'],
  ['devrules/workflows/security-privacy-review.md', 'route.web-product-readiness.security-privacy'],
  ['devrules/workflows/seo-optimization.md', 'route.web-product-readiness.public-discoverability'],
  ['devrules/workflows/i18n-multilingual-adaptation.md', 'route.web-product-readiness.localization'],
  ['devrules/workflows/web-payment-integration.md', 'route.web-product-readiness.payment'],
  ['devrules/workflows/full-repository-audit.md', 'route.web-product-readiness.full-repository-audit'],
  ['devrules/workflows/release.md', 'route.web-product-readiness.release'],
]) {
  const entry = readinessRoute.read.find(({ target }) => target === specialist);
  assert.equal(entry?.activation, 'conditional', `${specialist} must be capability/stage conditional`);
  assert.equal(entry?.condition?.fact, fact, `${specialist} must use its explicit applicability fact`);
}

const routeCases = [
  {
    prompt: '把现有网页应用的管理后台、AI 网关、提示词、数据与发布流程整理成可复用标准化母版。',
    include: ['web-application-development'],
    exclude: ['web-product-readiness', 'codex-browser-automation-health'],
  },
  {
    prompt: 'Fix a small button bug in this web app.',
    include: ['before-edit-route'],
    exclude: ['web-application-development', 'web-product-readiness'],
  },
  {
    prompt: '帮我构建一个面向海外市场的 AI Web 应用，规划阶段考虑 SEO、GEO、多语言、支付和上线验收。',
    include: ['web-product-readiness', 'web-search-discoverability', 'i18n-multilingual-adaptation'],
    exclude: ['revenuecat-integration'],
  },
  {
    prompt: '为一个纯静态内部 Web 工具规划完整开发流程和上线验收，只需本地文件和内部访问。',
    include: ['web-product-readiness'],
    exclude: ['web-search-discoverability', 'web-payment-integration'],
  },
  {
    prompt: '准备 Web SaaS 候选版本上线前检查，覆盖后端数据库安全、管理后台、支付、SEO/GEO 和发布证据。',
    include: ['web-product-readiness', 'security-privacy-review', 'web-search-discoverability'],
    exclude: ['apple-app-store-launch'],
  },
  {
    prompt: '优化这个网站的 SEO 和 GEO，并验证 Bing IndexNow 与 Google 收录。',
    include: ['web-search-discoverability'],
    exclude: ['codex-browser-automation-health', 'apple-app-store-launch'],
  },
  {
    prompt: '给这个 SaaS 网站接入 Stripe 支付、订阅、退款和 webhook。',
    include: ['web-payment-integration'],
    exclude: ['revenuecat-integration'],
  },
  {
    prompt: 'Implement RevenueCat subscriptions for an iOS app.',
    include: ['revenuecat-integration'],
    exclude: ['web-payment-integration'],
  },
  {
    prompt: '总结这个外部文章链接对 devrules 有用的经验，先给整合规划。',
    include: ['devrules-experience-intake'],
    exclude: [],
  },
];

for (const fixture of routeCases) {
  const ids = routeFractalContext(root, {
    prompt: fixture.prompt,
    maxRoutes: 5,
  }).routes.map(({ id }) => id);
  for (const expected of fixture.include) {
    assert(ids.includes(expected), `${fixture.prompt} must include ${expected}; got ${ids.join(', ')}`);
  }
  for (const excluded of fixture.exclude) {
    assert(!ids.includes(excluded), `${fixture.prompt} must exclude ${excluded}; got ${ids.join(', ')}`);
  }
}

console.log('web product readiness selftest: PASS');
