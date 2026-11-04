#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildWorkflowActivationPlan,
  evaluateWorkflowCompletionGate,
  formatActivationClosure,
  mergeWorkflowActivationPlans,
  validateActivationContract,
  verifyWorkflowActivationPlan,
} from '../hooks/workflow-activation-core.mjs';
import {
  validateWorkflowHostProfile,
  validateWorkflowHostProfiles,
  workflowHostProfile,
  workflowHostProfiles,
} from '../hooks/workflow-host-adapters.mjs';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { runWorkflowCli } from './devrules-lib/workflow-command.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'devrules-workflow-activation-'));

function route(prompt) {
  return routeFractalContext(root, { prompt, maxRoutes: 6 });
}

function requiredEvidence(plan, { decisionOutcome = 'not-public' } = {}) {
  return {
    schemaVersion: 1,
    planId: plan.planId,
    observations: plan.obligations
      .filter((item) => item.requirement === 'required' && item.requiredAt !== 'pre_release')
      .map((item) => ({
        obligationId: item.obligationId,
        status: 'satisfied',
        proofKind: item.proofKinds[0],
        reference: `receipt:${item.routeId}.${item.id}`,
        ...(item.kind === 'decision' ? { outcome: decisionOutcome } : {}),
      })),
  };
}

try {
  const config = JSON.parse(await fs.readFile(path.join(root, 'config.json'), 'utf8'));
  assert.deepEqual(validateWorkflowHostProfiles(config.agentSurfaces.supported), []);
  assert.match(validateWorkflowHostProfile({
    id: 'broken-fixture', adapterStatus: 'integrated', limitations: [],
    capabilities: ['path-routing'], events: ['onPrompt'],
  })[0], /path-routing lacks one of its required events/);
  // Project configs may deliberately expose a smaller host subset than the
  // shared adapter catalog. The validator above owns unknown-host rejection;
  // do not make every project opt into every future adapter just to run this
  // shared self-test.
  const availableHostIds = new Set(
    workflowHostProfiles().filter(({ id }) => id !== 'generic').map(({ id }) => id),
  );
  assert([...config.agentSurfaces.supported].every((id) => availableHostIds.has(id)));
  assert.equal(workflowHostProfile('windsurf').adapterStatus, 'entry-only');
  assert(workflowHostProfile('windsurf').limitations.includes('no-completion-gate'));
  assert.deepEqual(validateActivationContract({
    schemaVersion: 1,
    requiredSkills: [{ id: 'frontend-design', requiredAt: 'activation' }],
  }), []);
  assert.match(validateActivationContract({
    schemaVersion: 1,
    requiredEvidence: [{ id: 'Bad ID' }],
  })[0], /stable lowercase id/);

  const unmatchedPlan = buildWorkflowActivationPlan([], {
    routingReceipt: { assessment: { status: 'unresolved', reason: 'no-route', advisory: true } },
    hostProfile: workflowHostProfile('codex'),
  });
  assert.equal(unmatchedPlan.status, 'no-match');
  assert.equal(unmatchedPlan.enforcement, 'unprotected');
  assert.equal(unmatchedPlan.host.guarantees.endToEndEnforced, false);
  assert.equal(unmatchedPlan.host.guarantees.enforcementLevel, 'unprotected');

  const localFix = route('把这个函数返回文案里的一个错别字修正，并运行最近的现有检查。');
  const localFixRoute = localFix.routes.find(({ id }) => id === 'before-edit-route');
  assert(localFixRoute, localFix.routes.map(({ id }) => id).join(', '));
  assert.deepEqual(localFixRoute.activationContract.requiredActions, []);
  assert.deepEqual(
    localFixRoute.activationContract.requiredEvidence.map(({ id }) => id),
    ['closest-change-proof'],
  );
  assert.equal(localFixRoute.governance.completionGateMode, 'advisory');
  const localFixPlan = buildWorkflowActivationPlan(localFix.routes, {
    routingReceipt: localFix.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  const localFixStopEvidence = {
    schemaVersion: 1,
    planId: localFixPlan.planId,
    observations: [],
    observedAt: '2026-08-16T05:00:00.000Z',
    routingReceiptDigest: localFixPlan.routing.receiptDigest,
  };
  assert.equal(evaluateWorkflowCompletionGate(localFixPlan, localFixStopEvidence, {
    now: Date.parse('2026-08-16T05:05:00.000Z'),
    completionScope: 'risk-scoped',
  }).reason, 'no-enforced-machine-obligations');

  const securityReview = route('审计隐私清单、签名权限和敏感凭据，区分本地代码与外部平台风险。');
  const securityRoute = securityReview.routes.find(({ id }) => id === 'security-privacy-review');
  assert(securityRoute, securityReview.routes.map(({ id }) => id).join(', '));
  assert.equal(securityRoute.governance.completionGateMode, 'advisory');
  // Keep the host-enforcement matrix under an explicitly protected fixture.
  // The production advisory review route is tested separately by the critical
  // contracts suite; changing it must not remove hard-gate coverage here.
  const protectedReview = { ...securityReview, routes: securityReview.routes.map((entry) => (
    entry.id === securityRoute.id ? { ...entry, governance: {
      ...entry.governance, enforcement: 'gate', completionGateMode: 'enforced',
    } } : entry
  )) };
  const securityPlan = buildWorkflowActivationPlan(protectedReview.routes, {
    routingReceipt: securityReview.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  assert.equal(securityPlan.host.evidenceScope, 'registry-only');
  assert.equal(securityPlan.host.guarantees.endToEndEnforced, false);
  assert.equal(securityPlan.host.guarantees.enforcementLevel, 'registry-only');
  assert.equal(securityPlan.host.guarantees.completionGate, true, 'declared gate remains usable by its real hook');
  assert.equal(verifyWorkflowActivationPlan(securityPlan, requiredEvidence(securityPlan)).guarantee.endToEndEnforcement, 'unobserved');
  const sessionObservation = {
    sessionRef: 'activation-session-fixture', host: 'codex', source: 'test:exact-session-events',
    events: ['onPrompt', 'onAfterTool', 'onTurnEnd', 'injectContext'],
    availableCapabilities: ['routing.prompt', 'routing.path', 'routing.context-injection', 'receipt.verification', 'completion.gate'],
  };
  const observedHost = (observation = sessionObservation) => workflowHostProfile('codex', {
    sessionRef: 'activation-session-fixture', sessionObservation: observation,
  });
  const observedPlan = buildWorkflowActivationPlan(protectedReview.routes, { hostProfile: observedHost() });
  assert.equal(observedPlan.host.guarantees.endToEndEnforced, true);
  assert.equal(observedPlan.host.evidenceScope, 'session-constrained-registry');
  assert(!JSON.stringify(observedPlan).includes('activation-session-fixture'), 'raw session identity is not exported');
  assert.equal(mergeWorkflowActivationPlans([observedPlan, observedPlan]).host.guarantees.endToEndEnforced, true);
  assert.throws(() => mergeWorkflowActivationPlans([observedPlan, securityPlan]), /one host adapter identity/);
  for (const observation of [
    { ...sessionObservation, events: [] },
    { ...sessionObservation, events: sessionObservation.events.filter((event) => event !== 'onTurnEnd') },
    { ...sessionObservation, availableCapabilities: [] },
  ]) {
    const missingPlan = buildWorkflowActivationPlan(protectedReview.routes, { hostProfile: observedHost(observation) });
    assert.equal(missingPlan.host.guarantees.endToEndEnforced, false);
    assert.equal(evaluateWorkflowCompletionGate(missingPlan, requiredEvidence(missingPlan)).blocked, true);
  }
  assert.throws(() => observedHost({ ...sessionObservation, sessionRef: 'another-session' }), /exact session/);
  assert.throws(() => observedHost({ ...sessionObservation, host: 'pi' }), /exact session/);
  const entryOnlyPlan = buildWorkflowActivationPlan(protectedReview.routes, { hostProfile: workflowHostProfile('windsurf', {
    sessionRef: sessionObservation.sessionRef,
    sessionObservation: { ...sessionObservation, host: 'windsurf' },
  }) });
  assert.equal(entryOnlyPlan.host.guarantees.endToEndEnforced, false, 'observations cannot upgrade registry support');
  const canonicalRoute = { ...securityRoute, activationContract: {
    ...securityRoute.activationContract,
    requiredCapabilities: [{ id: 'goal.persistence', version: 1, requirement: 'required', minimumEvidenceLevel: 'E1' }],
  } };
  const canonicalGap = buildWorkflowActivationPlan([canonicalRoute], { hostProfile: observedHost() });
  assert(canonicalGap.host.degradedCanonicalCapabilities.includes('goal.persistence@1'));
  assert.equal(canonicalGap.host.guarantees.endToEndEnforced, false);
  const securityStopEvidence = {
    schemaVersion: 1,
    planId: securityPlan.planId,
    observations: [],
    observedAt: '2026-08-16T05:00:00.000Z',
    routingReceiptDigest: securityPlan.routing.receiptDigest,
  };
  const missingSecurity = evaluateWorkflowCompletionGate(securityPlan, securityStopEvidence, {
    now: Date.parse('2026-08-16T05:05:00.000Z'),
    completionScope: 'risk-scoped',
  });
  assert.equal(missingSecurity.status, 'blocked');
  assert.deepEqual(
    missingSecurity.verification.missing.map(({ obligationId }) => obligationId),
    ['security-privacy-review:security-privacy-verification'],
  );
  const weakSecurityEvidence = structuredClone(securityStopEvidence);
  weakSecurityEvidence.observations.push({
    obligationId: 'security-privacy-review:security-privacy-verification',
    status: 'satisfied',
    proofKind: 'observation',
    reference: 'receipt:security-review-agent-claim',
  });
  assert.equal(evaluateWorkflowCompletionGate(securityPlan, weakSecurityEvidence, {
    now: Date.parse('2026-08-16T05:05:00.000Z'),
    completionScope: 'risk-scoped',
  }).verification.missing[0].reason, 'machine-observable-proof-required');
  weakSecurityEvidence.observations[0].proofKind = 'test-receipt';
  weakSecurityEvidence.observations[0].reference = 'test:security-review-current';
  assert.equal(evaluateWorkflowCompletionGate(securityPlan, weakSecurityEvidence, {
    now: Date.parse('2026-08-16T05:05:00.000Z'),
    completionScope: 'risk-scoped',
  }).status, 'pass');

  const testFlight = route('Create the next internal TestFlight build, send it to the existing internal tester group, and verify the invitation readback.');
  const testFlightIds = testFlight.routes.map(({ id }) => id);
  assert(testFlightIds.includes('apple-testflight-release-control'), testFlightIds.join(', '));
  assert(testFlightIds.includes('apple-developer-api-automation'), testFlightIds.join(', '));
  const testFlightRoute = testFlight.routes.find(({ id }) => id === 'apple-testflight-release-control');
  const testFlightProvider = testFlight.routes.find(({ id }) => id === 'apple-developer-api-automation');
  assert.equal(testFlightProvider.dependency, true);
  assert.deepEqual(
    testFlightRoute.activationContract.requiredActions.map(({ id }) => id),
    [
      'resolve-apple-testflight-target',
      'reconcile-internal-testflight-access',
      'readback-testflight-invitation',
    ],
  );
  assert.deepEqual(
    testFlightRoute.activationContract.requiredEvidence.map(({ id }) => id),
    [
      'apple-testflight-target-readback',
      'internal-group-build-readback',
      'internal-tester-invitation-readback',
    ],
  );
  assert(testFlightRoute.requiredReads.includes('devrules/workflows/apple-developer-api-automation.md'));
  assert.equal(testFlightRoute.governance.sideEffects, 'external');

  assert(!route('请深入规划如何调整 devrules 代码修改规则，暂不修改。')
    .routes.some(({ id }) => id === 'before-edit-route'));
  assert(!route('维护 devrules 代码规则，禁止无证据的兜底，同时保留真实崩溃防护。')
    .routes.some(({ id }) => id === 'failure-root-cause'));

  const launchCopy = route('为这个 AI 产品写发布宣传文案和社交媒体帖子，只写文案，不执行发布。');
  const launchCopyIds = launchCopy.routes.map(({ id }) => id);
  assert(launchCopyIds.includes('outbound-product-copy'), launchCopyIds.join(', '));
  assert(!launchCopyIds.includes('release-readiness'), launchCopyIds.join(', '));
  const completedFeatureCopy = route('为已完成的产品功能写一组发布宣传文案和社媒帖子，但不要执行发布。');
  const completedFeatureCopyIds = completedFeatureCopy.routes.map(({ id }) => id);
  assert(completedFeatureCopyIds.includes('outbound-product-copy'), completedFeatureCopyIds.join(', '));
  assert(!completedFeatureCopyIds.includes('release-readiness'), completedFeatureCopyIds.join(', '));
  const englishLaunchCopy = route('Write launch copy and social posts for this product, but do not publish anything.');
  const englishLaunchCopyIds = englishLaunchCopy.routes.map(({ id }) => id);
  assert(englishLaunchCopyIds.includes('outbound-product-copy'), englishLaunchCopyIds.join(', '));
  assert(!englishLaunchCopyIds.includes('release-readiness'), englishLaunchCopyIds.join(', '));
  assert(route('Build the release candidate and publish the package.')
    .routes.some(({ id }) => id === 'release-readiness'));

  const personalVoice = route('根据我的历史文章校准我的文风，再用我的口吻改写这篇内容。');
  const personalVoiceRoute = personalVoice.routes.find(({ id }) => id === 'personal-voice-writing');
  assert(personalVoiceRoute, personalVoice.routes.map(({ id }) => id).join(', '));
  assert.deepEqual(
    personalVoiceRoute.activationContract.requiredSkills.map(({ id }) => id),
    ['personal-voice-writing'],
  );
  assert(!route('去除这段文字的 AI 味，让它更自然。')
    .routes.some(({ id }) => id === 'personal-voice-writing'));
  assert(!route('模仿某位名人的口吻写一封公开信。')
    .routes.some(({ id }) => id === 'personal-voice-writing'));
  assert(route('Calibrate my writing style from my authorized articles and rewrite this draft.')
    .routes.some(({ id }) => id === 'personal-voice-writing'));
  assert(!route("Imitate another person's voice for this public letter.")
    .routes.some(({ id }) => id === 'personal-voice-writing'));

  const reference = route('根据这个线上网址 https://example.com 完整复刻网页前端，保证桌面和移动端视觉一致');
  assert(reference.routes.some(({ id }) => id === 'reference-ui-reproduction'));
  const referenceRoute = reference.routes.find(({ id }) => id === 'reference-ui-reproduction');
  assert.deepEqual(
    referenceRoute.activationContract.requiredSkills.map(({ id }) => id),
    ['ui-visual-quality'],
  );
  assert.deepEqual(
    referenceRoute.activationContract.requiredEvidence.map(({ id }) => id),
    [
      'exact-viewport-captures',
      'reference-current-comparison',
      'cross-validated-visual-verdict',
      'responsive-interaction-check',
    ],
  );
  assert(route('Please reproduce https://example.com exactly on desktop and mobile')
    .routes.some(({ id }) => id === 'reference-ui-reproduction'));

  const visualReconstruction = route('请分析这组参考图，反推出可复用视觉风格和提示词，命名保存后用于 UI 与游戏美术。');
  const visualReconstructionRoute = visualReconstruction.routes.find(({ id }) => id === 'design-reconstruct-image-style');
  assert(visualReconstructionRoute, visualReconstruction.routes.map(({ id }) => id).join(', '));
  assert.deepEqual(
    visualReconstructionRoute.activationContract.requiredSkills.map(({ id }) => id),
    ['visual-style-reconstruction'],
  );
  assert.deepEqual(
    visualReconstructionRoute.activationContract.requiredActions.map(({ id }) => id),
    ['content-identity-style-separation', 'attach-reviewed-design-pack', 'compile-separate-target-adapters'],
  );
  assert.deepEqual(
    visualReconstructionRoute.activationContract.requiredEvidence.map(({ id }) => id),
    ['multi-image-consensus-or-provisional-status', 'fresh-image-ui-game-art-round-trip'],
  );
  assert(route('Reverse-engineer this game-art reference into named reusable style prompts and production asset guidance.')
    .routes.some(({ id }) => id === 'design-reconstruct-image-style'));

  const website = route('开发一个新的 SaaS 网站和前端页面');
  const websiteIds = website.routes.map(({ id }) => id);
  assert(websiteIds.includes('web-application-development'), websiteIds.join(', '));
  assert(websiteIds.includes('ui-design-standards'), websiteIds.join(', '));
  assert(websiteIds.includes('web-search-discoverability'), websiteIds.join(', '));
  for (const courteousPrompt of [
    '请帮我开发一个新的 SaaS 网站和前端页面',
    '麻烦看下，开发一个仅公司内部使用的管理后台和前端页面',
    'Could you help: Build a new SaaS website and frontend pages',
    'Could you help: 开发一个新的 SaaS 网站和前端页面',
    '请帮我Build a new SaaS website and frontend pages',
  ]) {
    const courteousIds = route(courteousPrompt).routes.map(({ id }) => id);
    assert(courteousIds.includes('web-application-development'), `${courteousPrompt}: ${courteousIds.join(', ')}`);
    assert(courteousIds.includes('ui-design-standards'), `${courteousPrompt}: ${courteousIds.join(', ')}`);
  }

  for (const ordinaryUiPrompt of [
    '新增一个删除确认弹窗，保持现有交互。',
    '在详情页添加一张状态卡片。',
    'Add a confirmation dialog for deleting a workspace.',
    'Implement the settings sidebar and notification form.',
  ]) {
    const ordinaryIds = route(ordinaryUiPrompt).routes.map(({ id }) => id);
    assert(ordinaryIds.includes('ui-design-standards'), `${ordinaryUiPrompt}: ${ordinaryIds.join(', ')}`);
  }
  const uiRoute = website.routes.find(({ id }) => id === 'ui-design-standards');
  assert.equal(uiRoute.governance.completionGateMode, 'enforced');
  assert.deepEqual(
    uiRoute.activationContract.requiredActions.map(({ id }) => id),
    [
      'compile-ui-task-contract',
      'resolve-ui-standard',
      'activate-ui-authority-and-skill',
      'reuse-ui-owner',
      'reconcile-ui-drift',
      'recheck-active-ui-feedback',
    ],
  );
  assert.deepEqual(
    uiRoute.activationContract.requiredArtifacts.map(({ id }) => id),
    ['ui-task-contract', 'ui-activation-receipt', 'ui-standard-owner-registry'],
  );
  assert.deepEqual(
    uiRoute.activationContract.requiredEvidence.map(({ id }) => id),
    [
      'ui-hard-constraint-regression',
      'ui-runtime-identity-and-full-range',
      'ui-standard-conformance',
      'fresh-ui-render-critique',
      'ui-interaction-accessibility',
      'ui-motion-and-variant-perception',
      'ui-independent-quality-gate',
    ],
  );
  const uiClosure = formatActivationClosure([uiRoute], { maxChars: 220 });
  assert.match(uiClosure, /actions=compile-ui-task-contract/);
  assert.match(uiClosure, /artifacts=ui-task-contract/);

  const motionUi = route('请为底部导航设计三个一眼可见明显不同的动效方案，并在正常速度下验证。');
  assert(motionUi.routes.some(({ id }) => id === 'ui-design-standards'));

  const pathUi = routeFractalContext(root, {
    relPaths: ['src/features/settings/NotificationDialog.tsx'],
    maxRoutes: 6,
  });
  assert(pathUi.routes.some(({ id }) => id === 'ui-design-standards'));
  const logicOnly = route('修复保存逻辑并运行最近的现有检查。');
  assert(!logicOnly.routes.some(({ id }) => id === 'ui-design-standards'));
  const logicPlan = buildWorkflowActivationPlan(logicOnly.routes, {
    routingReceipt: logicOnly.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  const pathPlan = buildWorkflowActivationPlan(pathUi.routes, {
    routingReceipt: pathUi.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  const mergedPlan = mergeWorkflowActivationPlans([logicPlan, pathPlan]);
  assert(mergedPlan.routing.selectedRoutes.includes('ui-design-standards'));
  assert(mergedPlan.routing.selectedRoutes.includes('before-edit-route'));
  assert(mergedPlan.obligations.some(({ obligationId }) => (
    obligationId === 'ui-design-standards:ui-standard-owner-registry'
  )));
  assert.equal(mergeWorkflowActivationPlans([mergedPlan, pathPlan]).planId, mergedPlan.planId);

  const codexPlan = buildWorkflowActivationPlan(reference.routes, {
    routingReceipt: reference.receipt,
    hostProfile: workflowHostProfile('codex'),
  });
  assert.equal(codexPlan.status, 'degraded');
  assert.equal(codexPlan.enforcement, 'degraded');
  assert.deepEqual(codexPlan.host.missingCapabilities, ['skill-dispatch']);
  assert.equal(codexPlan.host.verificationPath[0].capability, 'skill-dispatch');
  assert.match(codexPlan.host.verificationPath[0].instruction, /skills dispatch resolve/);
  assert(codexPlan.summary.requiredSkills.includes('ui-visual-quality'));
  const piPlan = buildWorkflowActivationPlan(reference.routes, {
    routingReceipt: reference.receipt,
    hostProfile: workflowHostProfile('pi'),
  });
  assert.equal(piPlan.status, 'active');
  assert.equal(piPlan.enforcement, 'instrumented');
  assert.deepEqual(piPlan.routing.selectedRoutes, codexPlan.routing.selectedRoutes);

  const incomplete = verifyWorkflowActivationPlan(piPlan, {
    schemaVersion: 1,
    planId: piPlan.planId,
    observations: [],
  });
  assert.equal(incomplete.status, 'incomplete');
  assert(incomplete.missing.some(({ obligationId }) => obligationId.endsWith(':reference-current-comparison')));

  const passing = verifyWorkflowActivationPlan(piPlan, requiredEvidence(piPlan));
  assert.equal(passing.status, 'pass', JSON.stringify(passing));
  assert.equal(passing.hostGuarantee, 'partial');
  assert.deepEqual(passing.guarantee, {
    obligationCapabilities: 'satisfied',
    endToEndEnforcement: 'not-required',
    obligationRecords: 'satisfied',
    productOutcomeProof: 'not-evaluated',
  });
  assert.equal(piPlan.host.guarantees.obligationCapabilitiesSatisfied, true);
  assert.equal(piPlan.host.guarantees.endToEndEnforced, false);
  const completionHostPlan = buildWorkflowActivationPlan(protectedReview.routes, {
    routingReceipt: securityReview.receipt,
    hostProfile: {
      ...workflowHostProfile('pi'),
      id: 'completion-fixture',
      capabilities: [...workflowHostProfile('pi').capabilities, 'completion-gate'],
      limitations: [],
    },
  });
  const currentCompletionEvidence = {
    ...requiredEvidence(completionHostPlan),
    observedAt: '2026-08-16T05:00:00.000Z',
    routingReceiptDigest: completionHostPlan.routing.receiptDigest,
  };
  assert.equal(completionHostPlan.enforcement, 'enforced');
  assert.equal(evaluateWorkflowCompletionGate(completionHostPlan, currentCompletionEvidence, {
    now: Date.parse('2026-08-16T05:05:00.000Z'),
  }).status, 'pass');
  assert.equal(evaluateWorkflowCompletionGate(completionHostPlan, currentCompletionEvidence, {
    now: Date.parse('2026-08-16T06:00:00.000Z'),
  }).status, 'blocked');
  assert.equal(evaluateWorkflowCompletionGate(completionHostPlan, {
    ...currentCompletionEvidence, routingReceiptDigest: `sha256:${'0'.repeat(64)}`,
  }, { now: Date.parse('2026-08-16T05:05:00.000Z') }).status, 'blocked');
  assert.equal(evaluateWorkflowCompletionGate(piPlan, requiredEvidence(piPlan)).status, 'degraded');
  const unsafe = requiredEvidence(piPlan);
  unsafe.observations[0].reference = '/Users/example/private/path';
  const invalid = verifyWorkflowActivationPlan(piPlan, unsafe);
  assert.equal(invalid.status, 'invalid');
  assert(invalid.issues.some((issue) => /privacy-safe reference/.test(issue)));
  const prefixedUnsafe = requiredEvidence(piPlan);
  prefixedUnsafe.observations[0].reference = 'repo:/Users/example/private/path';
  assert.equal(verifyWorkflowActivationPlan(piPlan, prefixedUnsafe).status, 'invalid');

  const mismatched = requiredEvidence(piPlan);
  mismatched.planId = 'sha256:' + '0'.repeat(64);
  assert.equal(verifyWorkflowActivationPlan(piPlan, mismatched).status, 'invalid');

  const tamperedPlan = structuredClone(piPlan);
  tamperedPlan.obligations.pop();
  const tampered = verifyWorkflowActivationPlan(tamperedPlan, {
    schemaVersion: 1,
    planId: tamperedPlan.planId,
    observations: [],
  });
  assert.equal(tampered.status, 'invalid');
  assert(tampered.issues.some((issue) => /plan digest/.test(issue)));

  const disallowedSkip = requiredEvidence(piPlan);
  const requiredVisual = disallowedSkip.observations.find(({ obligationId }) => obligationId.endsWith(':reference-current-comparison'));
  Object.assign(requiredVisual, { status: 'skipped', reasonCode: 'not_applicable' });
  delete requiredVisual.proofKind;
  delete requiredVisual.reference;
  assert(verifyWorkflowActivationPlan(piPlan, disallowedSkip).missing
    .some(({ obligationId, reason }) => obligationId.endsWith(':reference-current-comparison') && reason === 'skip-not-allowed'));

  const privateWeb = route('Build a private web application');
  assert(!privateWeb.routes.some(({ id }) => id === 'web-search-discoverability'));
  const privatePlan = buildWorkflowActivationPlan(privateWeb.routes, {
    routingReceipt: privateWeb.receipt,
    hostProfile: workflowHostProfile('pi'),
  });
  const followup = verifyWorkflowActivationPlan(privatePlan, requiredEvidence(privatePlan, { decisionOutcome: 'applicable' }));
  assert.equal(followup.status, 'incomplete');
  assert(followup.requiredFollowupRoutes.some(({ routeId }) => routeId === 'web-search-discoverability'));

  let output = '';
  const transitioned = await runWorkflowCli([
    'evaluate', '--repo', root, '--prompt', 'Build a private web application',
    '--fact', 'public-discoverability=applicable', '--host', 'generic', '--json',
  ], { stdout(text) { output += text; } });
  assert.equal(transitioned.exitCode, 0);
  const transitionedPlan = JSON.parse(output);
  assert(transitionedPlan.routing.selectedRoutes.includes('web-search-discoverability'));
  assert(transitionedPlan.obligations
    .filter(({ kind }) => kind === 'read')
    .every(({ target }) => !target.startsWith('devrules/')));

  output = '';
  const blockedCompletion = await runWorkflowCli([
    'evaluate', '--repo', root,
    '--prompt', '修复多主题设置页面的锚点菜单，并在目标运行时完成交互验收。',
    '--host', 'generic', '--stage', 'before_completion', '--json',
  ], { stdout(text) { output += text; } });
  assert.equal(blockedCompletion.exitCode, 2);
  const blockedCompletionPlan = JSON.parse(output);
  assert.equal(blockedCompletionPlan.host.guarantees.completionGateRequested, true);
  assert.equal(blockedCompletionPlan.host.guarantees.endToEndEnforced, false);

  const adoptedRepo = path.join(tempRoot, 'adopted-repo');
  await fs.mkdir(adoptedRepo, { recursive: true });
  await fs.symlink(root, path.join(adoptedRepo, 'devrules'), 'dir');
  output = '';
  await runWorkflowCli([
    'evaluate', '--repo', adoptedRepo,
    '--prompt', 'Please reproduce https://example.com exactly on desktop and mobile',
    '--host', 'generic', '--json',
  ], { stdout(text) { output += text; } });
  const adoptedPlan = JSON.parse(output);
  assert(adoptedPlan.obligations
    .filter(({ kind, target }) => kind === 'read' && /^devrules\/(?:rules|workflows)\//.test(target))
    .length >= 2);

  const planPath = path.join(tempRoot, 'plan.json');
  const evidencePath = path.join(tempRoot, 'evidence.json');
  await fs.writeFile(planPath, `${JSON.stringify(piPlan, null, 2)}\n`);
  await fs.writeFile(evidencePath, `${JSON.stringify(requiredEvidence(piPlan), null, 2)}\n`);
  output = '';
  const verified = await runWorkflowCli([
    'verify', '--plan', planPath, '--evidence', evidencePath, '--json',
  ], { stdout(text) { output += text; } });
  assert.equal(verified.exitCode, 0);
  assert.equal(JSON.parse(output).status, 'pass');

  console.log('workflow activation selftest: PASS');
} finally {
  await fs.rm(tempRoot, { recursive: true, force: true });
}
