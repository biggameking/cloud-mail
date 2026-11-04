#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'verification-plan.mjs');

function plan(files, repo = null, extraArgs = []) {
  const args = [script, '--json'];
  if (repo) args.push('--repo', repo);
  for (const file of files) args.push('--file', file);
  args.push(...extraArgs);
  return JSON.parse(execFileSync(process.execPath, args, { encoding: 'utf8' }));
}

assert.equal(plan(['docs/setup.md']).tier, 'low');
assert.equal(plan(['Sources/Feature.swift', 'Tests/FeatureTests.swift']).tier, 'focused');
assert.equal(plan(['Sources/Auth/Session.swift']).tier, 'broad');
assert.equal(plan(['Sources/Core/Persistence.swift']).tier, 'broad');
assert.equal(plan(['Sources/Core/AppDataModel.swift']).tier, 'broad');
assert.equal(plan(['App/App.entitlements']).tier, 'broad');
assert.equal(plan(['package-lock.json']).tier, 'broad');
const mirrorOnly = plan(['core-skills/library/example/SECURITY.md']);
assert.equal(mirrorOnly.tier, 'none');
assert.deepEqual(mirrorOnly.files, []);
assert.deepEqual(mirrorOnly.ignoredMirrorFiles, ['core-skills/library/example/SECURITY.md']);
const mirrorAndImplementation = plan([
  'core-skills/library/example/templates/capture/App.swift',
  'scripts/devrules-lib/skills-core-library.mjs',
]);
assert.equal(mirrorAndImplementation.tier, 'focused');
assert.deepEqual(mirrorAndImplementation.files, ['scripts/devrules-lib/skills-core-library.mjs']);
const mechanicalBreadth = plan(Array.from({ length: 13 }, (_, index) => `src/file-${index}.js`));
assert.equal(mechanicalBreadth.tier, 'focused');
assert.equal(mechanicalBreadth.reviewSignals.length, 1);
assert.match(mechanicalBreadth.reviewSignals[0], /mechanical boundary or several behavioral boundaries/);

const webUi = plan(['src/components/SettingsButton.tsx', 'src/styles/settings.css']);
assert.equal(webUi.tier, 'focused');
assert(webUi.feedbackCandidates.some((candidate) => candidate.startsWith('web:')));
assert.equal(webUi.web.enabled, true);
assert.deepEqual(webUi.web.boundaries.map(({ id }) => id), ['experience']);

const webAdmin = plan(['src/admin/users/AdminUserActions.ts']);
assert.equal(webAdmin.tier, 'broad');
assert(webAdmin.web.boundaries.some(({ id }) => id === 'admin-control-plane'));

const webMigration = plan(['backend/database/migrations/004_add_tenant.sql']);
assert.equal(webMigration.tier, 'broad');
assert(webMigration.web.boundaries.some(({ id }) => id === 'backend-api'));
assert(webMigration.web.boundaries.some(({ id }) => id === 'data-recovery'));

const paymentWebhook = plan(['server/webhooks/payments/stripe.ts']);
assert.equal(paymentWebhook.tier, 'broad');
assert(paymentWebhook.web.boundaries.some(({ id }) => id === 'commerce'));
assert(paymentWebhook.web.boundaries.some(({ id }) => id === 'durable-external-work'));

const seoMetadata = plan(['app/seo/sitemap.ts']);
assert(seoMetadata.web.boundaries.some(({ id }) => id === 'public-discoverability'));

const webProfileRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-web-profile-'));
try {
  execFileSync('git', ['init', '--quiet', webProfileRepo]);
  for (const relativePath of [
    'src/components/App.tsx',
    'server/api/users.ts',
    'server/admin/users.ts',
    'database/migrations/001.sql',
    'server/payments/checkout.ts',
    'app/seo/sitemap.ts',
  ]) {
    const filePath = path.join(webProfileRepo, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'fixture\n');
  }
  execFileSync('git', ['-C', webProfileRepo, 'add', '.']);
  execFileSync('git', [
    '-C', webProfileRepo,
    '-c', 'user.name=devrules-selftest',
    '-c', 'user.email=devrules-selftest@example.invalid',
    'commit', '--quiet', '-m', 'fixture',
  ]);
  const profile = plan([], webProfileRepo, ['--web-profile']);
  assert.equal(profile.web.scope, 'tracked-repository-signals');
  for (const boundary of [
    'experience',
    'public-discoverability',
    'backend-api',
    'data-recovery',
    'admin-control-plane',
    'commerce',
  ]) {
    assert(profile.web.boundaries.some(({ id }) => id === boundary), `profile must detect ${boundary}`);
  }
  assert(profile.web.boundaries.every(({ signals }) => signals.length > 0 && signals.length <= 5));
} finally {
  fs.rmSync(webProfileRepo, { recursive: true, force: true });
}

const extensionUi = plan(['entrypoints/popup/main.ts', 'entrypoints/popup/style.css', 'wxt.config.ts']);
assert.equal(extensionUi.browserExtension.enabled, true);
assert.deepEqual(extensionUi.browserExtension.toolchains, ['wxt']);
assert(extensionUi.feedbackCandidates.some((candidate) => candidate.startsWith('browser-extension:')));
assert(!extensionUi.feedbackCandidates.some((candidate) => candidate.startsWith('web:')));
assert(!extensionUi.feedbackCandidates.some((candidate) => candidate.startsWith('javascript:')));
assert.deepEqual(
  extensionUi.browserExtension.boundaries.map(({ id }) => id),
  ['extension-page-ui', 'manifest-permissions'],
);
assert(extensionUi.gates.includes('production extension manifest, permission, CSP, and development-only diff'));

const extensionRuntime = plan(['entrypoints/content.ts', 'entrypoints/background.ts']);
assert.equal(extensionRuntime.browserExtension.enabled, true);
assert.deepEqual(
  extensionRuntime.browserExtension.boundaries.map(({ id }) => id),
  ['content-script', 'background-lifecycle'],
);
assert.deepEqual(
  extensionRuntime.browserExtension.feedbackLanes.map(({ id }) => id),
  ['ui-hmr', 'content-reload', 'background-reload', 'manifest-restart'],
);

const browserExtensionProfileRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-browser-extension-profile-'));
try {
  execFileSync('git', ['init', '--quiet', browserExtensionProfileRepo]);
  const fixtures = {
    'package.json': JSON.stringify({
      private: true,
      devDependencies: { wxt: '0.21.3', 'web-ext': '10.6.0' },
    }),
    'wxt.config.ts': 'export default {}\n',
    'entrypoints/popup/main.ts': 'console.log("popup")\n',
    'entrypoints/content.ts': 'console.log("content")\n',
    'entrypoints/background.ts': 'console.log("background")\n',
    'design/dist/manifest.json': JSON.stringify({ schemaVersion: 1 }),
    'extension/manifest.json': JSON.stringify({
      manifest_version: 3,
      name: 'Fixture',
      version: '1.0.0',
      permissions: ['storage'],
      background: { service_worker: 'background.js' },
    }),
  };
  for (const [relativePath, contents] of Object.entries(fixtures)) {
    const filePath = path.join(browserExtensionProfileRepo, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
  execFileSync('git', ['-C', browserExtensionProfileRepo, 'add', '.']);
  execFileSync('git', [
    '-C', browserExtensionProfileRepo,
    '-c', 'user.name=devrules-selftest',
    '-c', 'user.email=devrules-selftest@example.invalid',
    'commit', '--quiet', '-m', 'fixture',
  ]);
  const profile = plan([], browserExtensionProfileRepo, ['--browser-extension-profile']);
  assert.equal(profile.browserExtension.scope, 'tracked-repository-signals');
  assert.equal(profile.browserExtension.enabled, true);
  assert.deepEqual(profile.browserExtension.toolchains, ['wxt', 'web-ext']);
  assert.deepEqual(profile.browserExtension.manifests, ['extension/manifest.json']);
  assert(
    !profile.browserExtension.boundaries
      .find(({ id }) => id === 'manifest-permissions')
      ?.signals.includes('design/dist/manifest.json'),
    'ordinary asset manifests must not be classified as WebExtension manifests',
  );
  for (const boundary of [
    'extension-page-ui',
    'content-script',
    'background-lifecycle',
    'manifest-permissions',
    'toolchain-package',
  ]) {
    assert(
      profile.browserExtension.boundaries.some(({ id }) => id === boundary),
      `browser extension profile must detect ${boundary}`,
    );
  }
} finally {
  fs.rmSync(browserExtensionProfileRepo, { recursive: true, force: true });
}

const appleUi = plan(['Sources/Settings/SettingsView.swift']);
assert.equal(appleUi.tier, 'focused');
assert(appleUi.feedbackCandidates.some((candidate) => candidate.startsWith('apple-ui:')));
assert(!appleUi.feedbackCandidates.some((candidate) => candidate.startsWith('web:')));

const applePersistence = plan(['Sources/Persistence/Persistence.swift']);
assert.equal(applePersistence.tier, 'broad');
assert(applePersistence.feedbackCandidates.some((candidate) => candidate.startsWith('apple:')));
assert(!applePersistence.feedbackCandidates.some((candidate) => candidate.startsWith('apple-ui:')));
assert(applePersistence.feedbackCandidates.some((candidate) => candidate.startsWith('data:')));

const flutterUi = plan(['lib/settings_view.dart']);
assert.equal(flutterUi.tier, 'focused');
assert(flutterUi.feedbackCandidates.some((candidate) => candidate.startsWith('flutter:')));

const androidUi = plan(['android/app/src/main/java/com/example/SettingsScreen.kt']);
assert.equal(androidUi.tier, 'focused');
assert(androidUi.feedbackCandidates.some((candidate) => candidate.startsWith('android-ui:')));

const serviceChange = plan(['backend/handlers/profile.go']);
assert.equal(serviceChange.tier, 'focused');
assert(serviceChange.feedbackCandidates.some((candidate) => candidate.startsWith('service:')));

const javascriptChange = plan(['scripts/format-result.mjs']);
assert.equal(javascriptChange.tier, 'focused');
assert(javascriptChange.feedbackCandidates.some((candidate) => candidate.startsWith('javascript:')));

const legacyWithoutMultiPlatform = plan(['docs/setup.md']);
assert.equal(Object.hasOwn(legacyWithoutMultiPlatform, 'multiPlatform'), false);

const multiPlatformRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-multi-platform-'));
try {
  const fixtures = {
    'devrules/config.json': JSON.stringify({
      product: {
        platforms: ['desktop', 'android', 'ios'],
        sharedContracts: ['profile-v2'],
        syncRemoteCommand: true,
        commerceEntitlement: true,
        uiAdaptation: true,
      },
    }),
    'shared/domain/ProfileContract.ts': 'export type Profile = { id: string };\n',
    'desktop/src/main.ts': 'export const desktop = true;\n',
    'android/app/src/main/java/example/SettingsScreen.kt': 'class SettingsScreen\n',
    'ios/App/SettingsView.swift': 'struct SettingsView {}\n',
    'src/commands/remote-sync.ts': 'export function sync() {}\n',
    'src/commerce/entitlements.ts': 'export function entitlement() {}\n',
    'src/ui/adaptive/Layout.tsx': 'export function Layout() { return null; }\n',
  };
  for (const [relativePath, contents] of Object.entries(fixtures)) {
    const filePath = path.join(multiPlatformRepo, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }
  execFileSync('git', ['init', '--quiet', multiPlatformRepo]);
  execFileSync('git', ['-C', multiPlatformRepo, 'add', '.']);
  execFileSync('git', [
    '-C', multiPlatformRepo,
    '-c', 'user.name=devrules-selftest',
    '-c', 'user.email=devrules-selftest@example.invalid',
    'commit', '--quiet', '-m', 'multi-platform fixture',
  ]);

  const multiPlatform = plan([], multiPlatformRepo, ['--multi-platform-profile']);
  assert.equal(multiPlatform.multiPlatform.scope, 'tracked-repository-signals');
  assert.equal(multiPlatform.multiPlatform.enabled, true);
  assert.equal(multiPlatform.multiPlatform.mode, 'plan-only');
  assert.equal(multiPlatform.multiPlatform.evidenceStatus, 'not-run');
  assert.match(multiPlatform.multiPlatform.note, /does not run or claim product builds/i);
  assert.deepEqual(multiPlatform.multiPlatform.targets, ['desktop', 'android', 'ios']);
  assert(multiPlatform.multiPlatform.productContract.sources.includes('devrules/config.json'));
  assert.equal(multiPlatform.multiPlatform.repository.workingTree, 'clean');
  assert.equal(multiPlatform.multiPlatform.repository.trackedFileCount, Object.keys(fixtures).length);

  const expectedLayers = [
    'shared-domain-contracts',
    'desktop',
    'android',
    'ios',
    'sync-remote-command',
    'commerce-entitlement',
    'ui-adaptation',
  ];
  const layerById = new Map(multiPlatform.multiPlatform.layers.map((layer) => [layer.id, layer]));
  for (const id of expectedLayers) {
    const layer = layerById.get(id);
    assert(layer, `multi-platform profile must expose ${id}`);
    assert.equal(layer.applicable, true, `${id} should be applicable for the fixture`);
    assert.equal(layer.status, 'not-run');
    assert(layer.suggestions.length > 0);
    assert(layer.gates.length > 0);
    assert.notEqual(layer.status, 'passed');
  }
  assert(multiPlatform.gates.some((gate) => gate.startsWith('sync/remote command:')));
  assert(multiPlatform.gates.some((gate) => gate.startsWith('commerce/entitlement:')));
  assert(multiPlatform.reviewSignals.some((signal) => /one host/i.test(signal)));
} finally {
  fs.rmSync(multiPlatformRepo, { recursive: true, force: true });
}

const nonApplicableMultiPlatformRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-multi-platform-negative-'));
try {
  const nonApplicable = plan(['docs/setup.md'], nonApplicableMultiPlatformRepo, ['--multi-platform-profile']);
  assert.equal(nonApplicable.multiPlatform.enabled, false);
  assert.deepEqual(nonApplicable.multiPlatform.applicableLayers, []);
  assert.equal(nonApplicable.multiPlatform.layers.length, 7);
  assert(nonApplicable.multiPlatform.layers.every((layer) => layer.status === 'not-applicable'));
  assert(!nonApplicable.gates.some((gate) => gate.includes('Android') || gate.includes('iOS')));

  const androidOnly = plan(['android/app/src/main/SettingsScreen.kt'], nonApplicableMultiPlatformRepo, ['--multi-platform-profile']);
  assert.equal(androidOnly.multiPlatform.enabled, true);
  assert.deepEqual(androidOnly.multiPlatform.targets, ['android']);
  assert.equal(androidOnly.multiPlatform.layers.find(({ id }) => id === 'android').applicable, true);
  assert.equal(androidOnly.multiPlatform.layers.find(({ id }) => id === 'desktop').applicable, false);
  assert.equal(androidOnly.multiPlatform.layers.find(({ id }) => id === 'ios').applicable, false);
} finally {
  fs.rmSync(nonApplicableMultiPlatformRepo, { recursive: true, force: true });
}

const i18nRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-i18n-'));
try {
  fs.mkdirSync(path.join(i18nRepo, 'devrules'), { recursive: true });
  fs.writeFileSync(path.join(i18nRepo, 'devrules', 'config.json'), JSON.stringify({
    i18n: {
      enabled: true,
      sourceRoots: ['src'],
      resourceFiles: ['locales/**/*.json'],
    },
  }));
  const localizedSource = plan(['src/components/Profile.tsx'], i18nRepo);
  assert.equal(localizedSource.i18n.enabled, true);
  assert.equal(localizedSource.i18n.required, true);
  assert.equal(localizedSource.i18n.commands.length, 2);
  assert(localizedSource.gates.includes('i18n content diff and strict validation'));

  const localeResource = plan(['locales/zh/profile.json'], i18nRepo);
  assert.equal(localeResource.i18n.required, true);
  assert(localeResource.i18n.reasons.includes('localization resources changed'));

  const unrelatedDoc = plan(['docs/internal-runbook.md'], i18nRepo);
  assert.equal(unrelatedDoc.i18n.required, false);
} finally {
  fs.rmSync(i18nRepo, { recursive: true, force: true });
}

const uiRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'devrules-verification-ui-'));
try {
  fs.mkdirSync(path.join(uiRepo, 'devrules'), { recursive: true });
  fs.writeFileSync(path.join(uiRepo, 'devrules', 'config.json'), JSON.stringify({
    ui: {
      enabled: true,
      sourceRoots: ['src'],
      authorityPaths: ['docs/design-materials'],
      blockingRules: [],
    },
  }));
  const uiSource = plan(['src/components/Profile.tsx'], uiRepo);
  assert.equal(uiSource.ui.enabled, true);
  assert.equal(uiSource.ui.required, true);
  assert.equal(uiSource.ui.blocking, false);
  assert.equal(uiSource.ui.commands.length, 1);
  assert.equal(uiSource.ui.gateCommands.length, 0);
  assert(uiSource.reviewSignals.includes('review UI execution guidance for the affected product surface'));
  assert(!uiSource.gates.includes('project-selected UI blocking rules'));

  const authorityChange = plan(['docs/design-materials/tokens.md'], uiRepo);
  assert.equal(authorityChange.ui.required, true);
  assert(authorityChange.ui.reasons.includes('project-native design authority changed'));

  const unrelatedUiDoc = plan(['docs/internal-runbook.md'], uiRepo);
  assert.equal(unrelatedUiDoc.ui.required, false);

  const configured = JSON.parse(fs.readFileSync(path.join(uiRepo, 'devrules', 'config.json'), 'utf8'));
  configured.ui.blockingRules = ['decorative-gradient'];
  fs.writeFileSync(path.join(uiRepo, 'devrules', 'config.json'), JSON.stringify(configured));
  const explicitlyBlocking = plan(['src/components/Profile.tsx'], uiRepo);
  assert.equal(explicitlyBlocking.ui.blocking, true);
  assert.equal(explicitlyBlocking.ui.gateCommands.length, 1);
  assert(explicitlyBlocking.gates.includes('project-selected UI blocking rules'));
} finally {
  fs.rmSync(uiRepo, { recursive: true, force: true });
}

console.log('verification plan selftest: PASS');
