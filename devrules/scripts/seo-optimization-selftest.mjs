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

const workflow = await read('workflows/seo-optimization.md');
const templateReadme = await read('templates/seo/README.md');
const brief = await read('templates/seo/seo-execution-brief.md');
const recordTemplate = await read('templates/seo/seo-execution-record.template.json');
const recordSchema = await read('templates/seo/seo-execution-record.schema.json');
const productRouting = JSON.parse(await read('routing/domains/product-design.json'));

for (const [relativePath, body] of [
  ['workflows/seo-optimization.md', workflow],
  ['templates/seo/README.md', templateReadme],
  ['templates/seo/seo-execution-brief.md', brief],
]) {
  assert.match(body, /^---\n/, `${relativePath} must have governance frontmatter`);
  assert.match(body, /ownership:/, `${relativePath} must declare ownership`);
  assert.match(body, /decision_owner:/, `${relativePath} must declare a decision owner`);
}

assert.match(brief, /ownership: seed/);
assert.match(workflow, /official engine\/property data[\s\S]*product-owned analytics[\s\S]*third-party[\s\S]*sampled generative-answer/i);
assert.match(workflow, /`queued`, `running`, `completed`,[\s\S]*`partial`, `failed`, `blocked`/i);
assert.match(workflow, /Preserve valid phase and page results/i);
assert.match(workflow, /not evidence that[\s\S]*SEO defect/i);
assert.match(workflow, /project owns prioritization formulas and weights/i);
assert.match(workflow, /stable prompt portfolio/i);
assert.match(workflow, /do not automatically replay paid calls/i);
assert.match(workflow, /exact URL,[\s\S]*bounded[\s\S]*path subtree,[\s\S]*one host,[\s\S]*host plus its subdomains/i);
assert.match(workflow, /`\/blog` does not include `\/blogging`/i);
assert.match(workflow, /post-filtered to[\s\S]*approved normalized scope/i);
assert.match(workflow, /There is no[\s\S]*universal 30-day reuse rule/i);
assert.match(workflow, /bind approval to[\s\S]*cost ceiling,[\s\S]*re-estimate[\s\S]*exceeds that[\s\S]*ceiling/i);
assert.match(workflow, /failed[\s\S]*result is not evidence[\s\S]*no credits were charged/i);
assert.match(workflow, /intent and overlap among ranking pages/i);
assert.match(workflow, /SEO[\s\S]*competitors distinct from business[\s\S]*competitors/i);
assert.match(workflow, /organic results distinct from[\s\S]*maps\/local-pack surfaces/i);
assert.match(workflow, /fake reviews,[\s\S]*review gating,[\s\S]*keyword-stuffed business names/i);
assert.match(workflow, /provider- or server-native wait\/long-poll/i);
assert.match(workflow, /wait expiry leaves the run queued or running/i);
assert.match(workflow, /External Discovery Placements And Directory Submissions/);
assert.match(workflow, /placement quality gate covering[\s\S]*audience relevance[\s\S]*terms compatibility[\s\S]*reciprocal-link requirements/i);
assert.match(workflow, /exact scoped authorization receipt[\s\S]*attempt ID[\s\S]*action\s+time/i);
assert.match(workflow, /`outcome_unknown`[\s\S]*backend[\s\S]*mailbox[\s\S]*public page/i);
assert.match(workflow, /actual anchor and href[\s\S]*`rel` tokens[\s\S]*relationship/i);
assert.match(workflow, /does not turn a tool's default thresholds[\s\S]*universal pass\/fail gates/i);
assert.match(workflow, /`readOnly`, `destructive`, `openWorld`, `paid`/);
assert.match(workflow, /stable reconciliation key and retry policy/i);
assert.match(workflow, /Do not require `llms\.txt`/i);
assert.match(brief, /Capability And Tool Map/);
assert.match(brief, /First-Party Opportunity Join/);
assert.match(brief, /GEO Prompt And Citation Portfolio/);
assert.match(brief, /External Mutations, Spend, And Authority/);
assert.match(brief, /Research Scope And Evidence Reuse/);
assert.match(brief, /Competitor And Local-Surface Map/);
assert.match(workflow, /seo-execution-audit\.mjs/);
assert.equal(JSON.parse(recordTemplate).recordType, 'seo-execution-record');
const parsedRecordSchema = JSON.parse(recordSchema);
assert.equal(parsedRecordSchema.properties.recordType.const, 'seo-execution-record');
assert(parsedRecordSchema.properties.capabilities.items.required.includes('annotations'));
assert(parsedRecordSchema.properties.capabilities.items.required.includes('outputModes'));
assert(parsedRecordSchema.properties.auditRuns.items.required.includes('reconciliationKey'));
assert(parsedRecordSchema.properties.externalActions.items.required.includes('capabilityId'));
for (const field of ['authorizationReceiptId', 'attemptId', 'performedAt', 'outcomeStatus', 'placementQuality', 'reconciliation', 'publicPlacement']) {
  assert(Object.hasOwn(parsedRecordSchema.properties.externalActions.items.properties, field), `missing external action field ${field}`);
}
for (const field of ['costEstimateCheckedAt', 'approvedCostCeiling', 'actualCost', 'costReconciliation', 'costReconciledAt']) {
  assert(Object.hasOwn(parsedRecordSchema.properties.externalActions.items.properties, field), `missing paid-read cost field ${field}`);
}
assert.doesNotMatch(workflow, /DataForSEO|required OpenSEO|must use OpenSEO/i);
assert.doesNotMatch(brief, /DataForSEO|required OpenSEO|must use OpenSEO/i);

const route = productRouting.nodes.find(({ id }) => id === 'web-search-discoverability');
assert(route, 'web-search-discoverability route must exist');
assert.equal(route.workflows.filter(({ primary }) => primary).length, 1);
assert.equal(route.workflows.find(({ primary }) => primary)?.target, 'seo-optimization.md');
const suggestedBrief = route.read.find(({ target }) => target === 'devrules/templates/seo/seo-execution-brief.md');
assert.equal(suggestedBrief?.invocation_policy, 'suggested_asset');
const suggestedRecord = route.read.find(({ target }) => target === 'devrules/templates/seo/seo-execution-record.template.json');
assert.equal(suggestedRecord?.invocation_policy, 'suggested_asset');
assert(route.run.some((command) => command.includes('seo-execution-audit.mjs')));

const routeCases = [
  {
    prompt: 'Run a technical site audit with crawl and rendering evidence for this public website.',
    include: ['web-search-discoverability'],
    exclude: ['apple-app-store-launch'],
  },
  {
    prompt: '建立稳定的 GEO 提示词组合，监测 AI 可见性、品牌提及和引用 URL。',
    include: ['web-search-discoverability'],
    exclude: ['apple-app-store-launch'],
  },
  {
    prompt: 'Combine Search Console and GA4 conversion data to prioritize organic opportunities.',
    include: ['web-search-discoverability'],
    exclude: ['web-payment-integration'],
  },
  {
    prompt: '优化 iOS App Store 的应用名称、关键词和商店自然搜索。',
    include: ['apple-app-store-launch'],
    exclude: ['web-search-discoverability'],
  },
];

for (const fixture of routeCases) {
  const result = routeFractalContext(root, { prompt: fixture.prompt, maxRoutes: 8 });
  const ids = result.routes.map(({ id }) => id);
  for (const expected of fixture.include) {
    assert(ids.includes(expected), `${fixture.prompt} must include ${expected}; got ${ids.join(', ')}`);
  }
  for (const excluded of fixture.exclude) {
    assert(!ids.includes(excluded), `${fixture.prompt} must exclude ${excluded}; got ${ids.join(', ')}`);
  }
  if (fixture.include.includes('web-search-discoverability')) {
    assert(
      result.receipt.suggestedAssets.some(({ target }) => target === 'devrules/templates/seo/seo-execution-brief.md'),
      `${fixture.prompt} must suggest the SEO execution brief`,
    );
    assert(
      result.receipt.suggestedAssets.some(({ target }) => target === 'devrules/templates/seo/seo-execution-record.template.json'),
      `${fixture.prompt} must suggest the SEO execution record`,
    );
  }
}

console.log('seo optimization selftest: PASS');
