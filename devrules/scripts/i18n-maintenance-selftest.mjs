#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  invoke,
  ok,
  writeJson,
  fixture,
  writeBaseConfig,
  writeWebHappyPath,
  cli,
} from './i18n-maintenance-test-support.mjs';
import {
  testResourceParsers,
  testJsoncAndGettext,
  testResourceParseFailures,
  testFormatContracts,
  testFrameworkCalls,
} from './i18n-maintenance-parser-tests.mjs';

await fixture('devrules-i18n-lifecycle-', async (repo) => {
  await writeWebHappyPath(repo);

  const dryScan = ok(repo, ['scan']);
  assert.equal(dryScan.mode, 'dry-run');
  assert.equal(dryScan.units.fromSourceScan, 0, 'localized calls must not be reported as hardcoded copy');
  await assert.rejects(fs.access(path.join(repo, 'devrules', 'reports', 'i18n', 'source-units.json')));

  const scan = ok(repo, ['scan', '--apply']);
  assert.equal(scan.surfaceTree.surfaces, 1);
  const validation = ok(repo, ['validate', '--apply']);
  assert.equal(validation.summary.errors, 0);
  const approval = ok(repo, ['approve', '--apply']);
  assert.equal(approval.inventoryDigest, scan.inventoryDigest);

  await fs.appendFile(path.join(repo, 'src', 'app.tsx'), 'export const farewell = { label: "See you next time" };\n');
  const diff = ok(repo, ['diff']);
  assert(diff.summary.added > 0, 'new hardcoded copy must enter the content diff');
  const plan = ok(repo, ['plan', '--apply']);
  assert(plan.jobs.implementationRequired > 0, 'hardcoded copy must create implementation-required jobs');
  const implementationJob = plan.samples.find((job) => job.requiresSourceImplementation);
  assert.equal(implementationJob.operation, 'extract_source_copy_and_upsert_resource');
  assert.equal(implementationJob.targetResourcePath, 'locales/zh/common.json');
  assert.match(implementationJob.suggestedKey, /\.message\.[a-f0-9]{8}$/);
  const blocked = invoke(repo, ['validate']);
  assert.equal(blocked.status, 2);
  assert(blocked.value.errors.some((item) => item.code === 'hardcoded_user_facing_copy'));

  await fs.writeFile(
    path.join(repo, 'src', 'app.tsx'),
    'export const title = t("app.title");\nexport const cta = localizedText("app.cta");\nexport const farewell = t("app.farewell");\n',
  );
  const enPath = path.join(repo, 'locales', 'en', 'common.json');
  const zhPath = path.join(repo, 'locales', 'zh', 'common.json');
  await writeJson(enPath, { app: { title: 'Welcome to the dashboard', cta: 'Start your free trial now', farewell: 'See you next time' } });
  await writeJson(zhPath, { app: { title: '欢迎来到控制台', cta: '立即开始免费试用', farewell: '下次见' } });
  ok(repo, ['scan', '--apply']);
  ok(repo, ['validate']);
  ok(repo, ['approve', '--apply']);
  ok(repo, ['audit', '--stage', 'static']);

  const surfaceTree = JSON.parse(await fs.readFile(
    path.join(repo, 'devrules', 'reports', 'i18n', 'product-surface-tree.json'),
    'utf8',
  ));
  const implementationSurface = surfaceTree.surfaces.find((surface) => surface.id !== 'product.root');
  assert(implementationSurface);
  assert.equal(implementationSurface.runtimeEvidenceRequired, false);

  const missingRuntime = invoke(repo, ['audit']);
  assert.equal(missingRuntime.status, 2);
  assert(missingRuntime.value.errors.some((item) => item.code === 'missing_runtime_evidence'));

  const evidenceInput = path.join(repo, 'evidence-input.json');
  await writeJson(evidenceInput, {
    observations: ['en', 'zh'].map((locale) => ({
      platform: 'web',
      locale,
      checks: ['localized-render', 'formatting', 'locale-selection', 'route-preservation', 'document-language'],
      surfaceIds: [implementationSurface.id],
      command: `npm test -- --locale=${locale}`,
      result: 'pass',
    })),
  });
  ok(repo, ['evidence', '--input', 'evidence-input.json', '--apply']);
  ok(repo, ['audit']);

  await writeJson(evidenceInput, {
    observations: ['en', 'zh'].map((locale) => ({
      platform: 'web',
      locale,
      checks: ['localized-render', 'formatting', 'locale-selection', 'route-preservation', 'document-language'],
      surfaceIds: ['*'],
      command: `npm test -- --locale=${locale}`,
      result: 'pass',
    })),
  });
  const wildcard = invoke(repo, ['evidence', '--input', 'evidence-input.json', '--apply']);
  assert.equal(wildcard.status, 2);
  assert(wildcard.value.errors.some((item) => item.code === 'wildcard_runtime_surface'));

  const cliValidation = ok(repo, ['i18n', 'validate'], cli);
  assert.equal(cliValidation.command, 'validate', 'main devrules CLI must dispatch i18n commands');
});

await fixture('devrules-i18n-runtime-observability-', async (repo) => {
  await writeWebHappyPath(repo);
  await fs.mkdir(path.join(repo, 'src', 'pages'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'pages', 'home.tsx'),
    'export const title = t("app.title");\n',
  );
  ok(repo, ['scan', '--apply']);
  ok(repo, ['validate']);
  ok(repo, ['approve', '--apply']);

  const surfacePath = path.join(repo, 'devrules', 'reports', 'i18n', 'product-surface-tree.json');
  const initialTree = JSON.parse(await fs.readFile(surfacePath, 'utf8'));
  const route = initialTree.surfaces.find((surface) => surface.route === '/home');
  const implementation = initialTree.surfaces.find((surface) => surface.kind === 'module');
  assert(route && implementation);
  assert.equal(route.runtimeEvidenceRequired, true);
  assert.equal(implementation.runtimeEvidenceRequired, false);
  const evidenceInput = path.join(repo, 'runtime-evidence-input.json');
  const checks = ['localized-render', 'formatting', 'locale-selection', 'route-preservation', 'document-language'];
  await writeJson(evidenceInput, {
    observations: ['en', 'zh'].map((locale) => ({
      platform: 'web',
      locale,
      checks,
      surfaceIds: [route.id],
      command: `npm test -- --locale=${locale} --surface=${route.id}`,
      result: 'pass',
    })),
  });
  ok(repo, ['evidence', '--input', 'runtime-evidence-input.json', '--apply']);
  ok(repo, ['audit']);

  await writeJson(evidenceInput, {
    observations: ['en', 'zh'].map((locale) => ({
      platform: 'web',
      locale,
      checks,
      surfaceIds: ['surface.route.fabricated'],
      command: `npm test -- --locale=${locale}`,
      result: 'pass',
    })),
  });
  const fabricated = invoke(repo, ['evidence', '--input', 'runtime-evidence-input.json', '--apply']);
  assert.equal(fabricated.status, 2);
  assert(fabricated.value.errors.some((item) => item.code === 'unknown_runtime_surface'));

  const configPath = path.join(repo, 'devrules', 'config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.i18n.surfaceOverrides = [{ id: route.id, runtimeEvidenceRequired: false }];
  await writeJson(configPath, config);
  const stale = invoke(repo, ['audit']);
  assert.equal(stale.status, 2);
  assert(stale.value.errors.some((item) => item.code === 'stale_surface_evidence'));
});

await fixture('devrules-i18n-source-selection-', async (repo) => {
  await writeBaseConfig(repo, { requiredLocales: ['en', 'de', 'zh'] });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const title = t("menu.title");\n');
  await writeJson(path.join(repo, 'locales', 'de', 'common.json'), { menu: { title: 'Willkommen' } });
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { menu: { title: 'Welcome' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { menu: { title: '欢迎' } });
  ok(repo, ['scan', '--apply']);
  const inventory = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'reports', 'i18n', 'source-units.json'), 'utf8'));
  const title = inventory.units.find((unit) => unit.id === 'menu.title');
  assert.equal(title.text, 'Welcome', 'configured source locale must win regardless of directory order');
  assert.equal(title.sourcePath, 'locales/en/common.json');
  assert(inventory.modules.some((module) => module.id === 'menu' && module.locales.length === 3));
  ok(repo, ['validate']);
});

await fixture('devrules-i18n-partial-translation-', async (repo) => {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'app.tsx'),
    'export const scenario = t("scenario.ambient");\nexport const pro = t("format.pro");\n',
  );
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), {
    scenario: { ambient: 'Ambient • Candle Pulse' },
    format: { pro: 'Animated image · Pro' },
  });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    scenario: { ambient: '氛围 · Candle Pulse' },
    format: { pro: '动态图 · Pro' },
  });

  const partial = ok(repo, ['validate']);
  const finding = partial.warnings.find((item) => item.code === 'possibly_partially_untranslated_value');
  assert(finding, 'a source-equal descriptor after a visual separator must remain visible for review');
  assert.equal(finding.key, 'locales/*/common.json:scenario.ambient');
  assert.equal(finding.locale, 'zh');
  assert.equal(finding.segment, 'Candle Pulse');
  assert(!partial.warnings.some((item) => item.key.endsWith(':format.pro')), 'short product tiers such as Pro must not create noise');

  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    scenario: { ambient: '氛围 · 烛光脉冲' },
    format: { pro: '动态图 · Pro' },
  });
  const repaired = ok(repo, ['validate']);
  assert(!repaired.warnings.some((item) => item.code === 'possibly_partially_untranslated_value'));
});

await fixture('devrules-i18n-android-', async (repo) => {
  await writeBaseConfig(repo, {
    sourceRoots: ['app/src/main/java'],
    resourceFiles: ['app/src/main/res/values*/strings.xml'],
  });
  await fs.mkdir(path.join(repo, 'app', 'src', 'main', 'java'), { recursive: true });
  await fs.writeFile(path.join(repo, 'app', 'src', 'main', 'java', 'Main.kt'), 'val title = stringResource(R.string.greeting)\n');
  await fs.mkdir(path.join(repo, 'app', 'src', 'main', 'res', 'values'), { recursive: true });
  await fs.mkdir(path.join(repo, 'app', 'src', 'main', 'res', 'values-zh'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'app', 'src', 'main', 'res', 'values', 'strings.xml'),
    '<resources><string name="greeting">Hello</string><plurals name="files"><item quantity="one">%d file</item><item quantity="other">%d files</item></plurals></resources>',
  );
  await fs.writeFile(
    path.join(repo, 'app', 'src', 'main', 'res', 'values-zh', 'strings.xml'),
    '<resources><string name="greeting">你好</string><plurals name="files"><item quantity="other">%d 个文件</item></plurals></resources>',
  );
  const validation = ok(repo, ['validate']);
  assert.equal(validation.summary.resourceGroups, 2, 'Android values variants must form shared resource families');
});

await fixture('devrules-i18n-stale-approval-', async (repo) => {
  await writeWebHappyPath(repo);
  ok(repo, ['scan', '--apply']);
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), {
    app: { title: 'A changed source title', cta: 'Start your free trial now' },
  });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    app: { title: '已变化的标题', cta: '立即开始免费试用' },
  });
  const approval = invoke(repo, ['approve', '--apply']);
  assert.equal(approval.status, 2);
  assert(approval.value.errors.some((item) => item.code === 'stale_generated_inventory'));
});

await fixture('devrules-i18n-resource-capacity-', async (repo) => {
  await writeBaseConfig(repo, { maxKeysPerResourceFile: 1 });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const noop = 1;\n');
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { app: { title: 'Hello', cta: 'Continue' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { app: { title: '你好', cta: '继续' } });
  const validation = invoke(repo, ['validate']);
  assert.equal(validation.status, 2);
  assert(validation.value.errors.some((item) => item.code === 'resource_catalog_capacity_exceeded'));
  assert.equal(validation.value.summary.resourceFilesOverCapacity, 2);
});

await fixture('devrules-i18n-hardcoded-', async (repo) => {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'page.tsx'), 'export const hero = { title: "A hardcoded hero heading" };\n');
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { unrelated: 'Other copy' });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { unrelated: '其他文案' });
  const validation = invoke(repo, ['validate']);
  assert.equal(validation.status, 2);
  assert(validation.value.errors.some((item) => item.code === 'hardcoded_user_facing_copy'));
});

await fixture('devrules-i18n-markdown-', async (repo) => {
  await writeBaseConfig(repo, { sourceRoots: ['docs'] });
  await fs.mkdir(path.join(repo, 'docs'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'docs', 'example.md'),
    '---\ntitle: Internal fixture\n---\n```ts\nconst internal = "Developer-only example text";\n```\n',
  );
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { app: { title: 'Hello' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { app: { title: '你好' } });
  const scan = ok(repo, ['scan']);
  assert.equal(scan.units.fromSourceScan, 0, 'Markdown frontmatter and fenced code must not become product copy');
  ok(repo, ['validate']);
});

await fixture('devrules-i18n-source-regressions-', async (repo) => {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'Mixed.tsx'),
    'export const row = <div>{t("app.title")} Hello {userName}</div>; const item = { label: "Same-line hardcoded action" };\n'
      + '// const ignored = { label: "Commented product-looking copy" };\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'Native.swift'),
    '// Text("commented.key")\nlet localized = Text("app.title")\nlet raw = Text(verbatim: "A deliberately verbatim notice")\nlet dynamic = Text("\\(L10n.string("app.title"))")\nlet mixed = Text("Hello \\(userName)")\nlabel.text = "A UIKit status message"\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'layout.xml'),
    '<LinearLayout><TextView android:text="@string/app_title"/><TextView android:contentDescription="Open account options"/></LinearLayout>',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'Ignored.test.tsx'),
    'export const fixture = <button>A test-only visible-looking string</button>;\n',
  );
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { app: { title: 'Dashboard' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { app: { title: '控制台' } });
  ok(repo, ['scan', '--apply']);
  const inventory = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'reports', 'i18n', 'source-units.json'), 'utf8'));
  const texts = inventory.units.filter((unit) => unit.origin === 'source_scan').map((unit) => unit.text);
  assert(texts.includes('Hello'));
  assert(texts.includes('Same-line hardcoded action'));
  assert(!texts.includes('A deliberately verbatim notice'));
  assert(texts.includes('Hello'));
  assert(texts.includes('A UIKit status message'));
  assert(texts.includes('Open account options'));
  assert(!texts.some((text) => text.includes('L10n.string')));
  assert(!texts.some((text) => text.includes('Commented') || text.includes('test-only')));
  assert(!inventory.keyReferences.some((reference) => reference.key === 'commented.key'));
  assert(!inventory.keyReferences.some((reference) => reference.key.includes('L10n.string')));
});

await fixture('devrules-i18n-no-resources-', async (repo) => {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const title = t("app.title");\n');
  const validation = invoke(repo, ['validate']);
  assert.equal(validation.status, 2);
  assert(validation.value.errors.some((item) => item.code === 'missing_locale_resources'));
  assert(validation.value.errors.some((item) => item.code === 'referenced_key_missing_from_resources'));
  const plan = ok(repo, ['plan']);
  assert(plan.samples.some((job) => job.reason === 'missing_resource_key'));
});

await fixture('devrules-i18n-path-safety-', async (repo) => {
  const escapeName = `escape-${path.basename(repo)}`;
  await writeBaseConfig(repo, { reportDir: `../${escapeName}` });
  const scan = invoke(repo, ['scan', '--apply']);
  assert.equal(scan.status, 1);
  assert.match(scan.stderr, /repository-relative|escapes|malformed/);
  await assert.rejects(fs.access(path.join(path.dirname(repo), escapeName)));
});

await fixture('devrules-i18n-evidence-path-safety-', async (repo) => {
  await writeWebHappyPath(repo);
  const evidence = invoke(repo, ['evidence', '--input', '../outside-evidence.json', '--apply']);
  assert.equal(evidence.status, 1);
  assert.match(evidence.stderr, /repository-relative|escapes|malformed/);
});

await fixture('devrules-i18n-parsers-', testResourceParsers);

await fixture('devrules-i18n-jsonc-gettext-', testJsoncAndGettext);

await fixture('devrules-i18n-resource-parse-failures-', testResourceParseFailures);

await fixture('devrules-i18n-format-contracts-', testFormatContracts);

await fixture('devrules-i18n-framework-calls-', testFrameworkCalls);

await fixture('devrules-i18n-init-', async (repo) => {
  await writeJson(path.join(repo, 'package.json'), {
    private: true,
    dependencies: { react: 'test-fixture' },
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const title = t("app.title");\n');
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { app: { title: 'Hello' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { app: { title: '你好' } });

  const discovery = ok(repo, ['discover']);
  assert.deepEqual(discovery.platforms, ['web']);
  assert(discovery.detectedLocales.includes('en') && discovery.detectedLocales.includes('zh'));
  const dryInit = ok(repo, ['init']);
  assert.equal(dryInit.readyToApply, true);
  await assert.rejects(fs.access(path.join(repo, 'devrules', 'config.json')));
  const applied = ok(repo, ['init', '--apply']);
  assert(applied.bootstrap.inventoryDigest);
  const configPath = path.join(repo, 'devrules', 'config.json');
  const firstConfig = await fs.readFile(configPath, 'utf8');
  ok(repo, ['init', '--apply']);
  assert.equal(await fs.readFile(configPath, 'utf8'), firstConfig, 'init must be idempotent for project configuration');
});

await fixture('devrules-i18n-init-decisions-', async (repo) => {
  await writeJson(path.join(repo, 'package.json'), { private: true });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  const discovery = ok(repo, ['discover']);
  assert.deepEqual(discovery.platforms, ['service'], 'a package manifest alone must not be misclassified as a web UI');
  const blocked = invoke(repo, ['init']);
  assert.equal(blocked.status, 2);
  assert(blocked.value.issues.some((item) => item.code === 'missing_source_locale_decision'));
  assert(blocked.value.issues.some((item) => item.code === 'missing_target_locale_decision'));
  ok(repo, ['init', '--source-locale', 'en', '--locale', 'zh', '--apply']);
});

await fixture('devrules-i18n-surface-tree-', async (repo) => {
  await writeBaseConfig(repo, { sourceRoots: ['pages'] });
  await fs.mkdir(path.join(repo, 'pages', 'settings'), { recursive: true });
  await fs.writeFile(path.join(repo, 'pages', 'settings.tsx'), 'export const title = t("settings.title");\n');
  await fs.writeFile(path.join(repo, 'pages', 'settings', 'account.tsx'), 'export const title = t("settings.account.title");\n');
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), {
    settings: { title: 'Settings', account: { title: 'Account' } },
  });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    settings: { title: '设置', account: { title: '账户' } },
  });
  const unconfirmed = invoke(repo, ['surface']);
  assert.equal(unconfirmed.status, 2);
  assert(unconfirmed.value.unresolved.some((item) => item.code === 'navigation_hierarchy_requires_confirmation'));
  const routes = unconfirmed.value.surfaces.filter((surface) => surface.route);
  const parent = routes.find((surface) => surface.route === '/settings');
  const child = routes.find((surface) => surface.route === '/settings/account');
  const configPath = path.join(repo, 'devrules', 'config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  config.i18n.surfaceOverrides = [{ id: child.id, parentId: parent.id }];
  await writeJson(configPath, config);
  const confirmed = ok(repo, ['surface']);
  assert.equal(confirmed.surfaces.find((surface) => surface.id === child.id).parentId, parent.id);
  config.i18n.surfaceOverrides = [
    { id: parent.id, parentId: child.id },
    { id: child.id, parentId: parent.id },
  ];
  await writeJson(configPath, config);
  const cycle = invoke(repo, ['surface']);
  assert.equal(cycle.status, 2);
  assert(cycle.value.unresolved.some((item) => item.code === 'surface_parent_cycle'));
});

console.log('i18n maintenance selftest: PASS');
