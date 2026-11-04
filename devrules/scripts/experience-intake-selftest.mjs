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
  'rules/external-evidence-governance.md',
  'workflows/devrules-experience-intake.md',
  'templates/devrules/experience-intake-report.md',
].map(async (relativePath) => [relativePath, await read(relativePath)])));

const governance = documents['rules/external-evidence-governance.md'];
const workflow = documents['workflows/devrules-experience-intake.md'];
const report = documents['templates/devrules/experience-intake-report.md'];

for (const [relativePath, body] of Object.entries(documents)) {
  assert.match(body, /^---\n/, `${relativePath} must have governance frontmatter`);
  assert.match(body, /decision_owner:\s*user/, `${relativePath} must preserve user review authority`);
}

for (const caseKind of [
  'success',
  'failure',
  'contrast',
  'boundary',
  'opportunity',
  'operating-practice',
]) {
  assert.match(governance, new RegExp(`\\b${caseKind}\\b`), `governance must support ${caseKind} cases`);
  assert.match(report, new RegExp(`\\b${caseKind}\\b`), `report must trace ${caseKind} cases`);
}

for (const adjustment of [
  'add',
  'strengthen',
  'merge',
  'split',
  'remove',
  'downgrade',
  'reroute',
  'defer',
  'reject-risk',
  'no-change',
]) {
  assert.match(governance, new RegExp(`\`${adjustment}\``), `governance must support ${adjustment}`);
  assert.match(report, new RegExp(`\\b${adjustment}\\b`), `report must review ${adjustment}`);
}

for (const dimension of [
  'Trigger',
  'Decision',
  'Action/artifact',
  'Verification',
  'Operation/recovery',
]) {
  assert.match(governance, new RegExp(dimension, 'i'), `governance must audit ${dimension}`);
  assert.match(workflow, new RegExp(dimension, 'i'), `workflow must audit ${dimension}`);
}

assert.match(governance, /does not need to describe a failure/i);
assert.match(governance, /There is no hard candidate-count quota/i);
assert.match(governance, /Do not manufacture an abstract rule/i);
assert.match(governance, /## Question-Driven Source Inspection/i);
assert.match(governance, /exact inspected revision/i);
assert.match(governance, /read the relevant source code[\s\S]*\bdefault\b/i);
assert.match(governance, /checkout is an[\s\S]*inspection aid,[\s\S]*not an evidence requirement/i);
assert.match(governance, /Deep analysis[\s\S]*does not by itself require a checkout,[\s\S]*dependency installation,[\s\S]*or execution/i);
assert.match(governance, /license does not gate[\s\S]*analysis of mechanisms/i);
assert.match(governance, /declaration,[\s\S]*implementation,[\s\S]*existing-test evidence,[\s\S]*fresh command evidence,[\s\S]*counterevidence/i);
assert.match(governance, /existing test proves[\s\S]*not a fresh pass/i);
assert.match(governance, /mechanism absorption and dependency adoption independently/i);
assert.match(governance, /study-only intake must not create an adoption record/i);
assert.match(governance, /multi-Skill or plugin collection[\s\S]*routing boundaries[\s\S]*runtime-loaded revision/i);
assert.match(governance, /Aggregate polish or one[\s\S]*safe leaf[\s\S]*contradictory or unverified sibling/i);
assert.match(governance, /platform-declared default branch[\s\S]*no-common-ancestor histories[\s\S]*separate product lineages/i);
assert.match(governance, /trigger[\s\S]*default branch[\s\S]*rules\/required checks[\s\S]*representative check runs/i);
assert.match(governance, /manifest test command[\s\S]*runner[\s\S]*include globs[\s\S]*tracked matching files[\s\S]*selected CI job/i);
assert.match(governance, /GitHub release\/tag[\s\S]*source manifest version[\s\S]*image digest[\s\S]*Mutable `latest` is not a release identity/i);
assert.match(governance, /test modality and oracle[\s\S]*source-text[\s\S]*cross-process[\s\S]*user-visible-postcondition/i);
assert.match(governance, /effect-bearing turn[\s\S]*independent postcondition validation[\s\S]*accounting\/settlement[\s\S]*effect-to-receipt crash window/i);
assert.match(governance, /licensing or contribution terms changed[\s\S]*current root license[\s\S]*historical license text/i);
assert.match(governance, /never makes metadata collection,[\s\S]*checkout,[\s\S]*installation,[\s\S]*every available test mandatory/i);
assert.match(workflow, /not a topic-summary workflow or a tip collector/i);
assert.match(workflow, /item-level annotations/i);
assert.match(workflow, /optional redundancy optional/i);
assert.match(workflow, /product-development management and automation system/i);
assert.match(workflow, /direct-core-fit/i);
assert.match(workflow, /generic Agent organization,[\s\S]*platform/i);
assert.match(workflow, /Absorb the smallest mechanism[\s\S]*otherwise record `no-change`/i);
assert.match(workflow, /skills manifest status --json/i);
assert.match(workflow, /article-internalizer/i);
assert.match(workflow, /before Jina,[\s\S]*generic Web readers,[\s\S]*browser/i);
assert.match(workflow, /Never silently[\s\S]*generic reader/i);
assert.match(workflow, /one URL is sufficient input/i);
assert.match(workflow, /### Content Source Form/i);
assert.match(workflow, /### Source Repository Form/i);
assert.match(workflow, /Reading source code at the recorded[\s\S]*is the default/i);
assert.match(workflow, /inspected revision\/SHA[\s\S]*does not imply a clone or checkout/i);
assert.match(workflow, /Create a local checkout only when bounded cross-file reading or search/i);
assert.match(workflow, /Deep analysis requires deeper reasoning and code tracing/i);
assert.match(workflow, /advertised-claim[\s\S]*inspected-code[\s\S]*inspected-existing-test[\s\S]*fresh-command-evidence[\s\S]*direct-counterevidence[\s\S]*inference/i);
assert.match(workflow, /declared-only[\s\S]*implemented[\s\S]*test-backed[\s\S]*freshly-verified[\s\S]*contested[\s\S]*not-assessable/i);
assert.match(workflow, /plugin,[\s\S]*MCP server,[\s\S]*telemetry,[\s\S]*credentials,[\s\S]*billing/i);
assert.match(workflow, /study-only source review creates no adoption record/i);
assert.match(workflow, /### Skill And Plugin Collection Form/i);
assert.match(workflow, /positive triggers,[\s\S]*negative triggers,[\s\S]*router\/leaf[\s\S]*sibling handoffs/i);
assert.match(workflow, /scripts present,[\s\S]*tests present,[\s\S]*selected by CI,[\s\S]*fresh execution/i);
assert.match(workflow, /per-skill metadata version[\s\S]*installed bytes\/digest[\s\S]*revision actually loaded[\s\S]*current runtime/i);
assert.match(workflow, /branch,[\s\S]*tag,[\s\S]*version-like ref[\s\S]*not by itself an immutable source identity/i);
assert.match(workflow, /platform-declared default branch[\s\S]*Never[\s\S]*assume[\s\S]*`main` or `master`/i);
assert.match(workflow, /no common ancestor[\s\S]*separate lineages/i);
assert.match(workflow, /workflow trigger[\s\S]*default branch[\s\S]*branch rules or required checks[\s\S]*representative check runs/i);
assert.match(workflow, /manifest[\s\S]*runner configuration\/include globs[\s\S]*actual tracked matching[\s\S]*files[\s\S]*selected CI invocation/i);
assert.match(workflow, /release\/tag[\s\S]*commit lineage[\s\S]*source manifest version[\s\S]*image\s+digest[\s\S]*mutable `latest`/i);
assert.match(workflow, /test modality and oracle[\s\S]*source-text[\s\S]*real-external[\s\S]*user-visible-postcondition/i);
assert.match(workflow, /effect-bearing turn[\s\S]*typed result normalization[\s\S]*durable state writeback[\s\S]*crash after a side effect/i);
assert.match(workflow, /licensing or contribution terms changed[\s\S]*current root license[\s\S]*dual-licensed/i);
assert.match(workflow, /project bridge\/SDK,[\s\S]*native engine,[\s\S]*model or weights,[\s\S]*tokenizer,[\s\S]*adapter\/training/i);
assert.match(workflow, /first acquisition\/update egress[\s\S]*steady-state execution/i);
assert.match(workflow, /platform-named artifact[\s\S]*project bridge[\s\S]*physical-device behavior/i);
assert.match(workflow, /no fixed metadata[\s\S]*checklist,[\s\S]*checkout,[\s\S]*installation,[\s\S]*command suite,[\s\S]*scenario is mandatory/i);
assert.match(workflow, /### Placement-Level Guide/i);
assert.match(workflow, /domain-specific repository defaults to domain-local artifacts and owners/i);
assert.match(workflow, /routing heuristic,[\s\S]*not an exclusion rule or a ceiling/i);
assert.match(workflow, /thinking,[\s\S]*architecture,[\s\S]*verification approach,[\s\S]*technical handling/i);
assert.match(workflow, /source-agnostic misclassification,[\s\S]*safety,[\s\S]*lifecycle defect/i);
assert.match(workflow, /When\s+evidence is ambiguous,[\s\S]*domain-local or[\s\S]*experimental/i);
assert.match(report, /Do not lead with a topic summary/i);
assert.match(report, /## Core Objective Fit/i);
assert.match(report, /## Placement-Level Decision/i);
assert.match(report, /routing guide,[\s\S]*not an[\s\S]*exclusion rule/i);
assert.match(report, /portable thinking,[\s\S]*architecture,[\s\S]*verification approach,[\s\S]*technical handling/i);
assert.match(report, /## Repository Evidence When Applicable/i);
assert.match(report, /runtime checks are conditional,[\s\S]*not standard requirements/i);
assert.match(report, /Inspected existing test[\s\S]*Direct counterevidence[\s\S]*Claim status/i);
assert.match(report, /Mechanism absorption verdict/i);
assert.match(report, /Dependency adoption verdict/i);
assert.match(report, /Composite artifact identities and compatibility/i);
assert.match(report, /First acquisition\/update versus steady-state egress/i);
assert.match(report, /Platform bridge status and physical-device evidence/i);
assert.match(report, /### Skill And Plugin Collection Evidence/i);
assert.match(report, /Script -> checked-in test -> selected CI job -> fresh run/i);
assert.match(report, /Per-skill metadata version[\s\S]*Reviewed repository revision[\s\S]*Installed bytes\/digest[\s\S]*Runtime-loaded revision/i);
assert.match(report, /Development bottleneck or outcome/i);
assert.match(report, /Platform-declared default branch,[\s\S]*lineage\/merge-base notes/i);
assert.match(report, /Test discoverability map[\s\S]*runner config\/include globs[\s\S]*tracked matching files/i);
assert.match(report, /Default-branch verification reachability[\s\S]*branch rules or required\s+checks[\s\S]*representative check runs/i);
assert.match(report, /Release\/publication identity map[\s\S]*source\s+manifest version[\s\S]*image\s+digest[\s\S]*provenance\/attestation/i);
assert.match(report, /Test modality and oracle map[\s\S]*source-text\/shape\/fixture\/mock[\s\S]*independent-readback/i);
assert.match(report, /decision -> effect ->[\s\S]*independent validation -> writeback -> accounting -> projection readback/i);
assert.match(report, /license\/SPDX,[\s\S]*notices\/attribution,[\s\S]*trademark boundary,[\s\S]*contribution terms/i);
for (const [relativePath, body] of Object.entries(documents)) {
  assert.doesNotMatch(body, /\bdocumentary\b/i, `${relativePath} must use content-source terminology`);
}
assert(
  report.indexOf('## Executive Adjustment Plan') < report.indexOf('## Material Case Trace Appendix'),
  'the concise adjustment plan must precede the complete trace appendix',
);

const allowedActions = new Set([
  'add',
  'strengthen',
  'merge',
  'split',
  'remove',
  'downgrade',
  'reroute',
  'defer',
  'reject-risk',
  'no-change',
]);
const allowedCoverage = new Set([
  'complete',
  'partial',
  'missing',
  'duplicated',
  'mis-scoped',
  'obsolete',
]);
const allowedCaseKinds = new Set([
  'success',
  'failure',
  'contrast',
  'boundary',
  'opportunity',
  'operating-practice',
]);

// First real-source validation fixture. It stores only a public fingerprint and
// derived case labels, never the copyrighted article body.
const firstValidation = {
  source: {
    url: 'https://mp.weixin.qq.com/s/zqBGfSL2abCG-al5vZjNZg',
    status: 'acquired',
    bodyChars: 12244,
    bodySha256: 'dfe0cc4932a4bdb71cd40ef175c430c4f328d07c098f4c7838a337bec8016f31',
  },
  capabilities: [
    {
      id: 'P-SEO-ENGINE',
      scope: 'domain',
      owner: 'workflows/seo-optimization.md',
      coverage: 'partial',
      action: 'strengthen',
      gate: 'applicable-project',
    },
    {
      id: 'P-SEO-CONTENT',
      scope: 'domain',
      owner: 'workflows/seo-optimization.md',
      coverage: 'partial',
      action: 'strengthen',
      gate: 'applicable-project',
    },
    {
      id: 'P-PAYMENT-HEALTH',
      scope: 'domain',
      owner: 'workflows/web-payment-integration.md',
      coverage: 'partial',
      action: 'strengthen',
      gate: 'applicable-project',
    },
    {
      id: 'P-PAYMENT-CONTINUITY',
      scope: 'domain',
      owner: 'workflows/web-payment-integration.md',
      coverage: 'partial',
      action: 'strengthen',
      gate: 'optional-risk-driven',
    },
    {
      id: 'P-DATA-RECOVERY',
      scope: 'domain',
      owner: 'workflows/backup-maintenance.md',
      coverage: 'complete',
      action: 'no-change',
      gate: 'applicable-project',
    },
  ],
  cases: [
    { id: 'C-01', kind: 'contrast', capabilityIds: ['P-SEO-ENGINE'], disposition: 'mapped' },
    { id: 'C-02', kind: 'operating-practice', capabilityIds: ['P-SEO-ENGINE'], disposition: 'mapped' },
    { id: 'C-03', kind: 'success', capabilityIds: ['P-SEO-CONTENT'], disposition: 'mapped' },
    { id: 'C-04', kind: 'opportunity', capabilityIds: ['P-SEO-CONTENT'], disposition: 'mapped' },
    { id: 'C-05', kind: 'boundary', capabilityIds: ['P-SEO-CONTENT'], disposition: 'mapped' },
    { id: 'C-06', kind: 'failure', capabilityIds: ['P-PAYMENT-HEALTH'], disposition: 'mapped' },
    { id: 'C-07', kind: 'contrast', capabilityIds: ['P-PAYMENT-HEALTH'], disposition: 'mapped' },
    { id: 'C-08', kind: 'success', capabilityIds: ['P-PAYMENT-HEALTH'], disposition: 'mapped' },
    { id: 'C-09', kind: 'operating-practice', capabilityIds: ['P-PAYMENT-CONTINUITY'], disposition: 'mapped' },
    { id: 'C-10', kind: 'failure', capabilityIds: ['P-DATA-RECOVERY'], disposition: 'no-change' },
    { id: 'C-11', kind: 'boundary', capabilityIds: [], disposition: 'reject-risk' },
  ],
};

assert.equal(firstValidation.source.status, 'acquired');
assert(firstValidation.source.bodyChars >= 200);
assert.match(firstValidation.source.bodySha256, /^[a-f0-9]{64}$/);

const capabilitiesById = new Map(firstValidation.capabilities.map((capability) => [
  capability.id,
  capability,
]));
assert.equal(capabilitiesById.size, firstValidation.capabilities.length);

for (const capability of firstValidation.capabilities) {
  assert.notEqual(
    capability.scope,
    'bottom',
    'the first article must keep Google/Bing and payment guidance in production domain owners',
  );
  assert(allowedCoverage.has(capability.coverage), `unsupported coverage: ${capability.coverage}`);
  assert(allowedActions.has(capability.action), `unsupported action: ${capability.action}`);
}

assert.equal(
  capabilitiesById.get('P-PAYMENT-CONTINUITY').gate,
  'optional-risk-driven',
  'payment redundancy must remain an optional risk-driven capability',
);

for (const sourceCase of firstValidation.cases) {
  assert(allowedCaseKinds.has(sourceCase.kind), `unsupported case kind: ${sourceCase.kind}`);
  assert(
    sourceCase.capabilityIds.length > 0 || ['reject-risk', 'defer', 'experiment'].includes(sourceCase.disposition),
    `${sourceCase.id} must map to a capability or explicit exclusion`,
  );
  for (const capabilityId of sourceCase.capabilityIds) {
    assert(capabilitiesById.has(capabilityId), `${sourceCase.id} references unknown ${capabilityId}`);
  }
}

for (const requiredKind of allowedCaseKinds) {
  assert(
    firstValidation.cases.some((sourceCase) => sourceCase.kind === requiredKind),
    `first validation must exercise ${requiredKind}`,
  );
}

const repositoryCodeReadingValidation = {
  source: {
    url: 'https://github.com/example/repository',
    revision: '0123456789abcdef0123456789abcdef01234567',
    inspectionMethod: 'remote-code',
    checkout: 'not-used',
    metadataChecks: [],
  },
  conclusion: {
    evidence: 'inspected-code',
    runtimeStatus: 'not-run',
  },
};
assert.match(repositoryCodeReadingValidation.source.revision, /^[a-f0-9]{40}$/);
assert.equal(repositoryCodeReadingValidation.source.checkout, 'not-used');
assert.deepEqual(repositoryCodeReadingValidation.source.metadataChecks, []);
assert.equal(repositoryCodeReadingValidation.conclusion.evidence, 'inspected-code');
assert.equal(repositoryCodeReadingValidation.conclusion.runtimeStatus, 'not-run');

const domainPlacementValidation = {
  candidate: 'visual-explanation-contract',
  specificity: 'domain',
  owner: 'workflows/design-experience-system.md',
  landing: ['domain-workflow-template', 'bounded-domain-helper'],
  coreChange: false,
  reason: 'source-specific semantics stay in the product-design domain',
};
assert.equal(domainPlacementValidation.specificity, 'domain');
assert(domainPlacementValidation.landing.includes('domain-workflow-template'));
assert.equal(domainPlacementValidation.coreChange, false);

const specializedCoreContributionValidation = {
  sourceDomain: 'visual-explanation',
  candidate: 'bounded-untrusted-input-normalization',
  portableMechanism: 'separate untrusted source syntax from a normalized semantic model',
  landing: 'shared-evidence-infrastructure',
  coreChange: true,
  broaderBenefit: 'the architecture improves safe intake across independent source forms',
};
assert.equal(specializedCoreContributionValidation.sourceDomain, 'visual-explanation');
assert.equal(specializedCoreContributionValidation.coreChange, true);
assert.match(specializedCoreContributionValidation.broaderBenefit, /across independent source forms/i);

const repositoryRuntimeValidation = {
  source: {
    url: repositoryCodeReadingValidation.source.url,
    revision: repositoryCodeReadingValidation.source.revision,
    checkout: 'task-owned-disposable',
    reason: 'named behavior requires targeted execution',
  },
  surfaces: [
    { id: 'core', evidence: 'fresh-command-evidence', status: 'pass' },
    { id: 'cli', evidence: 'fresh-command-evidence', status: 'partial' },
    { id: 'production-provider', evidence: 'advertised-claim', status: 'not-run', reason: 'requires credentials and external writes' },
  ],
};
assert.match(repositoryRuntimeValidation.source.reason, /named behavior/i);
assert(repositoryRuntimeValidation.surfaces.some(({ status }) => status === 'pass'));
assert(repositoryRuntimeValidation.surfaces.some(({ status }) => status === 'partial'));
assert(
  repositoryRuntimeValidation.surfaces.some(({ status, reason }) => status === 'not-run' && /credentials/.test(reason)),
  'repository analysis must preserve an explicitly unrun unsafe scenario',
);

const ids = routeFractalContext(root, {
  prompt: '读取这篇微信文章，找出对现有 devrules 有用的能力，先给系统调整规划，批准后再整合。',
  maxRoutes: 5,
}).routes.map(({ id }) => id);
assert(ids.includes('devrules-experience-intake'), `experience intake route missing; got ${ids.join(', ')}`);

const naturalWechatIds = routeFractalContext(root, {
  prompt: '梳理下这篇微信文章，你觉得对我们现在 devrules 系统有哪些启发，或者它的逻辑其实还不如我们的 devrules？',
  maxRoutes: 5,
}).routes.map(({ id }) => id);
assert(
  naturalWechatIds.includes('devrules-experience-intake'),
  `natural WeChat experience intake route missing; got ${naturalWechatIds.join(', ')}`,
);

const githubRepositoryIds = routeFractalContext(root, {
  prompt: '看看这个 GitHub 仓库具体代码做了什么，实际测试后分析对 devrules 有无值得吸收的地方。',
  maxRoutes: 5,
}).routes.map(({ id }) => id);
assert(
  githubRepositoryIds.includes('devrules-experience-intake'),
  `GitHub repository experience intake route missing; got ${githubRepositoryIds.join(', ')}`,
);

const continuedGithubCandidateIds = routeFractalContext(root, {
  prompt: 'https://github.com/example/on-device-ai 继续下一个，这个可以放库里；仔细梳理分析有无值得吸收的。',
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(
  continuedGithubCandidateIds.includes('devrules-experience-intake'),
  `continued GitHub candidate intake route missing; got ${continuedGithubCandidateIds.join(', ')}`,
);

const unrelatedGithubEditIds = routeFractalContext(root, {
  prompt: 'https://github.com/example/mobile-app 修复这个仓库里的登录按钮 bug。',
  maxRoutes: 8,
}).routes.map(({ id }) => id);
assert(
  !unrelatedGithubEditIds.includes('devrules-experience-intake'),
  `ordinary GitHub edit must not enter experience intake; got ${unrelatedGithubEditIds.join(', ')}`,
);

console.log('experience intake selftest: PASS');
