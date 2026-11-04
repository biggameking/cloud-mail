// Synthetic prompt routing through the existing hook; no provider or credential operations.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

export async function verifyAppleServicePromptRoutes({ TEMPLATE_ROOT, CODEX_HOOK_PATH }) {
  function hookContext(prompt) {
    const result = spawnSync(process.execPath, [CODEX_HOOK_PATH], {
      cwd: TEMPLATE_ROOT,
      input: JSON.stringify({
        hook_event_name: 'UserPromptSubmit',
        cwd: TEMPLATE_ROOT,
        prompt,
      }),
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const output = result.stdout.trim() ? JSON.parse(result.stdout) : {};
    return output.hookSpecificOutput?.additionalContext || '';
  }

  function assertHookRoute(context, routeId) {
    assert.match(context, new RegExp(`${routeId} -> .*${routeId}\\.md`));
  }

  const bundleIdContext = hookContext('创建 Bundle ID com.example.product');
  assertHookRoute(bundleIdContext, 'apple-developer-api-automation');

  const apnsContext = hookContext('创建 APNs key 并记录 Key ID');
  assertHookRoute(apnsContext, 'apple-developer-api-automation');

  const provisioningContext = hookContext(
    '创建 Apple Developer provisioning profile 和 distribution certificate',
  );
  assertHookRoute(provisioningContext, 'apple-developer-api-automation');

  const testFlightPrompt = '上传一个 TestFlight build 并分配测试组';
  const testFlightRouting = routeFractalContext(TEMPLATE_ROOT, { prompt: testFlightPrompt });
  assert.equal(testFlightRouting.receipt.selectedNodes[0]?.id, 'apple-testflight-release-control',
    'TestFlight control must remain the primary direct selection independently of prerequisite execution order');
  assert.deepEqual(testFlightRouting.routes.map(({ id }) => id), [
    'developer-service-configuration-governance',
    'apple-developer-api-automation',
    'apple-testflight-release-control',
  ], 'TestFlight execution must retain governance and provider prerequisites before the coordinator');
  const testFlightContext = hookContext(testFlightPrompt);
  assert.match(testFlightContext, /Workflow: apple-testflight-release-control actions=resolve-apple-testflight-target/,
    'the coordinator must retain concrete target/readback obligations; prerequisite order is checked below');
  assertHookRoute(testFlightContext, 'apple-testflight-release-control');
  assertHookRoute(testFlightContext, 'apple-developer-api-automation');
  assert.match(
    testFlightContext,
    /Matched routes: developer-service-configuration-governance -> [^;]+; apple-developer-api-automation -> [^;]+; apple-testflight-release-control ->/,
    'the Codex adapter must present the shared dependency-first route order',
  );
  assert.doesNotMatch(
    testFlightContext,
    /apple-app-store-launch ->/,
    'ordinary TestFlight Build iteration must not start Apple Launch',
  );
  assert.doesNotMatch(
    testFlightContext,
    /Route receipt:[^\n]*\bselected=/,
    'the compact receipt must not duplicate the already visible selected-route list',
  );
  assert.doesNotMatch(
    testFlightContext,
    /before-edit-route ->/,
    'TestFlight build used as a package noun must not activate the code-edit workflow',
  );

  const revenueCatContext = hookContext('在 RevenueCat 配置 Apple IAP .p8 credential');
  for (const route of [
    'revenuecat-integration ->',
    'apple-app-store-launch ->',
    'apple-developer-api-automation ->',
  ]) {
    assert.match(revenueCatContext, new RegExp(route));
  }
  assert.ok(
    revenueCatContext.indexOf('revenuecat-integration ->')
      < revenueCatContext.indexOf('apple-app-store-launch ->'),
    'the RevenueCat coordinator must not be displaced by generic Apple support routes',
  );

  const newAppleAppContext = hookContext('评估这个 iOS 应用的订阅内购是否适合采用 RevenueCat');
  assert.match(
    newAppleAppContext,
    /revenuecat-apple-suitability-decision -> .*revenuecat-integration\.md/,
  );
  assert.doesNotMatch(
    newAppleAppContext,
    /developer-service-configuration-governance ->/,
    'a suitability-only decision must not activate external-service governance',
  );

  const appStoreSubscriptionContext = hookContext(
    '在 App Store Connect 创建 subscription 并配置价格',
  );
  assert.match(
    appStoreSubscriptionContext,
    /apple-app-store-launch -> .*apple-app-store-launch\.md/,
  );
  assert.match(
    appStoreSubscriptionContext,
    /apple-developer-api-automation -> .*apple-developer-api-automation\.md/,
  );
  assert.doesNotMatch(
    appStoreSubscriptionContext,
    /revenuecat-integration ->/,
    'Apple-native subscription work must not be claimed by RevenueCat without RevenueCat context',
  );

  const signingFailureContext = hookContext('修复 Xcode provisioning profile signing error');
  assert.match(signingFailureContext, /ios-build-error-triage -> .*ios-build-error-triage\.md/);
  assert.ok(
    signingFailureContext.indexOf('ios-build-error-triage ->')
      < signingFailureContext.indexOf('apple-developer-api-automation ->'),
    'local signing triage must precede any provider-side Apple operation',
  );

  const apiKeyContext = hookContext('创建 App Store Connect API key');
  assertHookRoute(apiKeyContext, 'apple-developer-api-automation');
  assert.doesNotMatch(apiKeyContext, /apple-app-store-launch ->/);

  const genericCredentialContext = hookContext(
    '使用浏览器获取 Cloudflare API token 并加密保存，随后通过 API 自动化',
  );
  assert.match(
    genericCredentialContext,
    /developer-service-configuration-governance -> .*developer-service-configuration-governance\.md/,
  );
  assert.match(
    genericCredentialContext,
    /cloudflare-project-operations -> .*cloudflare-project-operations\.md/,
  );

  const notarizationContext = hookContext('使用 notarytool 完成 macOS notarization');
  assertHookRoute(notarizationContext, 'apple-developer-api-automation');
  assert.doesNotMatch(
    notarizationContext,
    /macos-credential-prompts ->/,
    'routine notarization must not be misclassified as a credential-prompt failure',
  );

  const codeSignFailureContext = hookContext('修复 Xcode CodeSign error');
  assertHookRoute(codeSignFailureContext, 'ios-build-error-triage');
  assert.doesNotMatch(
    codeSignFailureContext,
    /macos-credential-prompts ->/,
    'a generic codesign error must not be misclassified as a credential prompt',
  );

  const codeReviewContext = hookContext('请审核一下这段代码并修复问题');
  assert.doesNotMatch(
    codeReviewContext,
    /apple-app-store-launch ->/,
    'generic Chinese code review language must not trigger App Store review',
  );

  const genericAeoContext = hookContext('为网站做 AEO 优化');
  assert.doesNotMatch(
    genericAeoContext,
    /apple-app-store-launch ->/,
    'generic answer-engine optimization must not trigger App Store launch',
  );

  const appStoreAsoContext = hookContext('为 iOS App Store 做 ASO 优化');
  assert.match(
    appStoreAsoContext,
    /apple-app-store-launch -> .*apple-app-store-launch\.md/,
  );

  const appStoreNaturalSearchContext = hookContext(
    '为苹果应用商店梳理名称、副标题、关键词和自然搜索流量优化',
  );
  assert.match(
    appStoreNaturalSearchContext,
    /apple-app-store-launch -> .*apple-app-store-launch\.md/,
    'natural-language App Store search requests must route without requiring the ASO acronym',
  );

}
