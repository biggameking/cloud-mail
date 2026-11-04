#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatRoutingAdvisory,
  formatRouteInstruction,
  formatInvocationClosure,
  formatRoutingReceipt,
  routeFractalContext,
} from '../hooks/fractal-routing-runtime.mjs';

const templateRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const benchmark = JSON.parse(await fs.readFile(
  path.join(templateRoot, 'scripts', 'routing-benchmark-corpus.json'),
  'utf8',
));
const registry = JSON.parse(await fs.readFile(path.join(templateRoot, 'hooks', 'hooks.json'), 'utf8'));

for (const fixture of benchmark.cases) {
  const result = routeFractalContext(templateRoot, {
    prompt: fixture.prompt,
    maxRoutes: 4,
  });
  const ids = result.routes.map((route) => route.id);
  assert.equal(result.receipt.mode, 'fractal');
  assert.equal(result.receipt.schemaVersion, 3);
  assert(['direct', 'uncertain', 'unresolved'].includes(result.receipt.assessment.status));
  assert.equal(result.receipt.assessment.advisory, true);
  assert.equal(result.receipt.recovery.activated, false);
  assert.equal(result.receipt.recovery.catalogBytesRead, 0);
  assert.deepEqual(result.receipt.unresolvedDependencies, []);
  for (const expected of fixture.mustInclude) {
    assert(ids.includes(expected), `${fixture.id} must include ${expected}; got ${ids.join(', ')}`);
  }
  for (const excluded of fixture.mustExclude) {
    assert(!ids.includes(excluded), `${fixture.id} must exclude ${excluded}; got ${ids.join(', ')}`);
  }
  assert(
    result.receipt.evaluatedNodeCount < registry.hooks.length || ids.length === 0,
    `${fixture.id} must evaluate a strict subset of the shared registry`,
  );
}

const dependencyResult = routeFractalContext(templateRoot, {
  relPaths: ['routing/root.json'],
  maxRoutes: 1,
});
assert.deepEqual(
  dependencyResult.receipt.selectedNodes.map(({ id }) => id),
  ['template-sync-propagation'],
);
assert.deepEqual(
  dependencyResult.receipt.dependencyClosure.map(({ id }) => id),
  ['git-multi-device-sync'],
);
assert.deepEqual(
  dependencyResult.receipt.matchedDomains.map(({ id }) => id),
  ['devrules-system'],
);
assert.deepEqual(
  dependencyResult.receipt.loadedDomains,
  ['devrules-system', 'core-engineering'],
  'a declared cross-domain dependency may load its named domain without scanning other domains',
);
assert(dependencyResult.receipt.loadedNodeCount < registry.hooks.length);
assert(
  dependencyResult.receipt.catalogBytesRead
    < (await fs.stat(path.join(templateRoot, 'hooks', 'hooks.json'))).size,
  'the dependency closure must read fewer catalog bytes than the flat compatibility registry',
);

const budgetResult = routeFractalContext(templateRoot, {
  prompt: 'Fix the failing Swift build error and Xcode preview UI.',
  maxRoutes: 1,
});
assert.equal(budgetResult.receipt.selectedNodes.length, 1);
assert(budgetResult.receipt.excludedCandidates.length > 0);
assert.equal(budgetResult.receipt.assessment.status, 'uncertain');
assert.equal(budgetResult.receipt.assessment.reason, 'route-budget-exclusion');
assert.equal(budgetResult.receipt.candidateRoutes[0].disposition, 'selected');
assert(
  budgetResult.receipt.candidateRoutes.slice(1)
    .every(({ disposition, target }) => disposition === 'excluded' && typeof target === 'string'),
  'every candidate beyond the injection budget must remain visible as an actionable target',
);
assert.match(formatRoutingReceipt(budgetResult.receipt), /excluded=/);

// The budget bounds optional routes only: a protected release obligation on a
// multi-intent turn keeps its route and authority gate at every host budget.
for (const maxRoutes of [4, 5]) {
  const multiIntent = routeFractalContext(templateRoot, {
    prompt: '给 iOS App 增加订阅内购功能，修复构建报错，做一次代码审查，最后发布到生产环境',
    maxRoutes,
  });
  assert(multiIntent.routes.some(({ id }) => id === 'release-readiness'), `budget ${maxRoutes} keeps release-readiness`);
  assert(multiIntent.receipt.authorityGates.length > 0, `budget ${maxRoutes} keeps the release authority gate`);
}

// A candidate the dependency closure still routes is never reported as excluded.
for (const [prompt, maxRoutes] of [
  ['审计 devrules 工作系统的工作流是否顺畅、是否存在冲突、框架是否合适，写入反思文档，先不动实际代码', 1],
  ['审计 devrules 工作系统的工作流是否顺畅、是否存在冲突、框架是否合适，写入反思文档，先不动实际代码', 5],
  ['Fix the failing Swift build error and Xcode preview UI.', 1],
]) {
  const result = routeFractalContext(templateRoot, { prompt, maxRoutes });
  const routedIds = new Set(result.routes.map(({ id }) => id));
  assert.deepEqual(
    result.receipt.excludedCandidates.filter(({ id }) => routedIds.has(id)).map(({ id }) => id),
    [],
    `${prompt} @${maxRoutes}: routed ids must not also be excluded`,
  );
}
assert.match(
  formatRoutingReceipt(budgetResult.receipt),
  /excluded=ios-xcode-verification,before-edit-route,failure-root-cause,\+1/,
  'the human receipt must bound excluded-route context while preserving the full machine receipt',
);
assert.equal(budgetResult.receipt.excludedCandidates.length, 4);
assert.match(formatRoutingReceipt(budgetResult.receipt), /assessment=uncertain/);
assert.doesNotMatch(formatRoutingReceipt(budgetResult.receipt), /suggested=0|unresolved=-/);
assert.match(formatRoutingAdvisory(budgetResult.receipt), /->/);

const recoveryPrompt = '深入规划分形路由纠错、跨领域横向探索、回退重选、自主判断和软引导';
const unresolvedResult = routeFractalContext(templateRoot, {
  prompt: recoveryPrompt,
});
const recoveredResult = routeFractalContext(templateRoot, {
  prompt: recoveryPrompt,
  recoveryMode: 'always',
});
assert.equal(unresolvedResult.receipt.assessment.status, 'unresolved');
assert.equal(unresolvedResult.receipt.recovery.activated, false);
assert.equal(recoveredResult.receipt.recovery.activated, true);
assert.equal(recoveredResult.receipt.recovery.trigger, 'explicit');
assert.equal(recoveredResult.receipt.recovery.indexAvailable, true);
assert(
  recoveredResult.receipt.recovery.suggestedRoutes
    .some(({ id, evidenceStrength }) => id === 'devrules-system-change' && evidenceStrength === 'weak'),
  'cold recovery must suggest the devrules owner without selecting or loading its body',
);
assert.deepEqual(recoveredResult.routes, unresolvedResult.routes);
assert.equal(
  recoveredResult.receipt.catalogBytesRead,
  unresolvedResult.receipt.catalogBytesRead,
  'cold recovery bytes must remain separate from the normal hierarchical read metric',
);
assert.match(formatRoutingAdvisory(recoveredResult.receipt), /Advisory:/);
assert.match(formatRoutingAdvisory(recoveredResult.receipt), /devrules-system-change/);
assert.equal(formatRoutingAdvisory(dependencyResult.receipt), '');

const uiNaturalLanguageFixtures = [
  '实现设置页里的通知开关，保持现有样式。',
  '加一个空状态，数据为空时显示引导文案。',
  '优化这个页面，让它看起来更专业。',
];
for (const prompt of uiNaturalLanguageFixtures) {
  const routed = routeFractalContext(templateRoot, { prompt });
  const ids = routed.routes.map(({ id }) => id);
  assert(ids.includes('before-edit-route'), `${prompt} must enter the executable-change standard`);
  assert(ids.includes('ui-design-standards'), `${prompt} must enter the UI standard without a workflow keyword`);
  assert(
    routed.receipt.requiredConsiderations.some(({ id }) => id === 'ui-design-standards'),
    `${prompt} must expose UI as a required consideration`,
  );
  assert(
    routed.receipt.requiredReads.some(({ target }) => target.endsWith('rules/design-agent-rules.md')),
    `${prompt} must inject the basic design principles`,
  );
}

const factReroute = routeFractalContext(templateRoot, {
  prompt: '调整这个页面的视觉层级。',
  facts: {
    'route.ui-design-standards.design-change': true,
    'route.ui-design-standards.design-page-spec': true,
  },
});
assert(
  factReroute.receipt.conditionalRoutes.some(({ target }) => target.endsWith('workflows/design-change.md')),
  'a second-pass fact must activate its conditional workflow',
);
assert(
  factReroute.receipt.suggestedAssets.some(({ target }) => target.endsWith('templates/design-page-spec.md')),
  'template assets must be suggested rather than silently made mandatory',
);
assert.match(
  factReroute.routes.map(formatRouteInstruction).join('\n'),
  /rules\/design-agent-rules\.md/,
  'host-facing route instructions must expose the required design principles',
);
assert.match(formatInvocationClosure(factReroute.routes), /design-agent-rules\.md/);
assert(formatInvocationClosure(factReroute.routes).length <= 360);

const eventReroute = routeFractalContext(templateRoot, {
  prompt: 'Run the tests for this change.',
  events: ['on_failure'],
});
assert(
  eventReroute.routes.some(({ id, hit }) => id === 'failure-root-cause' && hit.includes('event')),
  'a second-pass lifecycle event must activate its owning route inside the matched domain',
);

const routingMigration = routeFractalContext(templateRoot, {
  prompt: '实现分层路由策略并迁移现有路由节点。',
});
assert(
  !routingMigration.routes.some(({ id }) => id === 'production-change-governance'),
  'routing/catalog migration language must not manufacture a Production mutation gate',
);

const prefixedPathRecovery = routeFractalContext(templateRoot, {
  relPaths: ['devrules/routing/recovery-index.json'],
  recoveryMode: 'on-anomaly',
});
assert.equal(prefixedPathRecovery.receipt.assessment.status, 'unresolved');
assert(
  prefixedPathRecovery.receipt.recovery.suggestedRoutes
    .some(({ id }) => id === 'template-sync-propagation'),
  'cold recovery must compare project-prefixed devrules paths with catalog-local path signals',
);

const rejectedLanding = routeFractalContext(templateRoot, {
  prompt: 'Build a landing page.',
  recoveryMode: 'always',
  rejectedRoutes: [{ id: 'landing-page', reason: 'free-form private explanation' }],
});
assert(!rejectedLanding.routes.some(({ id }) => id === 'landing-page'));
assert(!rejectedLanding.receipt.candidateRoutes.some(({ id }) => id === 'landing-page'));
assert(!rejectedLanding.receipt.recovery.suggestedRoutes.some(({ id }) => id === 'landing-page'));
assert.deepEqual(rejectedLanding.receipt.rejectedRoutes, [{
  id: 'landing-page',
  reason: 'agent-rejected',
}]);
assert.doesNotMatch(JSON.stringify(rejectedLanding.receipt), /free-form private explanation/);

const signalFixtures = [
  {
    query: { relPaths: ['styles.css'] },
    expected: ['ui-design-standards'],
  },
  {
    query: { relPaths: ['Sources/SettingsView.swift'] },
    expected: ['ui-design-standards'],
  },
  {
    query: { relPaths: ['App/Model.xcdatamodeld/contents'] },
    expected: ['ios-account-data-model-gate'],
  },
  {
    query: { relPaths: ['Resources/Localizable.xcstrings'] },
    expected: ['i18n-multilingual-adaptation'],
  },
  {
    query: { command: 'agent.browsers open https://example.com' },
    expected: ['codex-browser-automation-health'],
  },
  {
    query: { command: 'xcrun simctl list devices' },
    expected: ['idle-resource-maintenance', 'ios-simulator-ownership-handoff'],
  },
  {
    query: {
      prompt: '让 iOS 模拟器持久复用专用 Apple Account 和 App 登录会话，但不要复制 Keychain token。',
    },
    expected: ['ios-simulator-authentication-state'],
  },
  {
    query: {
      prompt: '在 iOS 模拟器中使用 StoreKit Sandbox Apple Account 沙盒账号测试订阅。',
    },
    expected: ['ios-simulator-authentication-state'],
  },
  {
    query: {
      prompt: '设备性能受限，启动本地测试或模拟器可能卡死；先检查孤儿进程并复用项目模拟器，优化后仍不足则暂停测试。',
    },
    expected: ['idle-resource-maintenance', 'ios-simulator-ownership-handoff'],
  },
  {
    query: {
      prompt: '实现 API 凭证的本地安全存储和轮换。',
    },
    expected: ['before-edit-route', 'security-privacy-review'],
  },
];

const generatedHtmlReport = routeFractalContext(templateRoot, {
  relPaths: ['docs/generated/test-report.html'],
});
assert(
  !generatedHtmlReport.routes.some(({ id }) => id === 'ui-design-standards'),
  'an arbitrary generated HTML report must not activate the product UI contract by extension alone',
);
for (const fixture of signalFixtures) {
  const ids = routeFractalContext(templateRoot, {
    ...fixture.query,
    maxRoutes: 4,
  }).routes.map(({ id }) => id);
  for (const expected of fixture.expected) {
    assert(ids.includes(expected), `${JSON.stringify(fixture.query)} must include ${expected}; got ${ids.join(', ')}`);
  }
}

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-fractal-fallback-'));
try {
  await fs.mkdir(path.join(tempRoot, 'hooks'), { recursive: true });
  await fs.copyFile(
    path.join(templateRoot, 'hooks', 'hooks.json'),
    path.join(tempRoot, 'hooks', 'hooks.json'),
  );
  const fallback = routeFractalContext(tempRoot, {
    prompt: 'Configure a Supabase project migration.',
    recoveryMode: 'always',
  });
  assert.equal(fallback.receipt.mode, 'legacy');
  assert.equal(fallback.receipt.reason, 'routing-catalog-unavailable');
  assert(fallback.routes.some(({ id }) => id === 'supabase-project-operations'));
  assert.equal(fallback.receipt.recovery.activated, true);
  assert.equal(fallback.receipt.recovery.indexAvailable, false);
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}

const missingRecoveryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-fractal-recovery-missing-'));
try {
  await fs.cp(
    path.join(templateRoot, 'routing'),
    path.join(missingRecoveryRoot, 'routing'),
    { recursive: true },
  );
  await fs.rm(path.join(missingRecoveryRoot, 'routing', 'recovery-index.json'));
  const missingRecovery = routeFractalContext(missingRecoveryRoot, {
    prompt: recoveryPrompt,
    recoveryMode: 'always',
  });
  assert.equal(missingRecovery.receipt.mode, 'fractal');
  assert.equal(missingRecovery.receipt.assessment.status, 'unresolved');
  assert.equal(missingRecovery.receipt.recovery.activated, true);
  assert.equal(missingRecovery.receipt.recovery.indexAvailable, false);
  assert.deepEqual(missingRecovery.receipt.recovery.suggestedRoutes, []);
} finally {
  await fs.rm(missingRecoveryRoot, { recursive: true, force: true });
}

const overlayRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-fractal-overlay-'));
try {
  await fs.cp(path.join(templateRoot, 'routing'), path.join(overlayRoot, 'routing'), { recursive: true });
  await fs.mkdir(path.join(overlayRoot, 'hooks'), { recursive: true });
  await fs.writeFile(path.join(overlayRoot, 'hooks', 'hooks.local.json'), `${JSON.stringify({
    schemaVersion: 3,
    hooks: [{
      id: 'landing-page',
      promptPatterns: ['landing page'],
      workflows: [{
        target: 'project-landing.md',
        activation: 'always',
        primary: true,
      }],
    }],
  }, null, 2)}\n`);
  const overlaid = routeFractalContext(overlayRoot, {
    prompt: 'Build a landing page.',
  });
  assert(overlaid.routes.some(({ target }) => target === 'workflows/project-landing.md'));
  assert.deepEqual(
    overlaid.receipt.dependencyClosure.map(({ id }) => id),
    [],
    'a local landing-page override must not manufacture a product gate when the product model is stable',
  );
} finally {
  await fs.rm(overlayRoot, { recursive: true, force: true });
}

console.log('fractal routing runtime selftest: PASS');
