// Localization parsers, format contracts and framework source references.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  invoke,
  ok,
  writeJson,
  writeBaseConfig,
} from './i18n-maintenance-test-support.mjs';

export async function testResourceParsers(repo) {
  await writeBaseConfig(repo, {
    resourceFiles: [
      '**/*.xcstrings', '**/*.strings', '**/*.stringsdict',
      'locales/**/*.json', 'translations/**/*.yaml', '**/values*/strings.xml',
    ],
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const noop = 1;\n');
  await writeJson(path.join(repo, 'Catalog.xcstrings'), {
    sourceLanguage: 'en',
    strings: {
      'cart.checkout': {
        comment: 'checkout CTA',
        localizations: {
          en: { stringUnit: { state: 'translated', value: 'Proceed to checkout' } },
          zh: { stringUnit: { state: 'translated', value: '去结账' } },
        },
      },
      'Welcome home': {
        localizations: {
          zh: { stringUnit: { state: 'translated', value: '欢迎回家' } },
        },
      },
    },
  });
  await fs.mkdir(path.join(repo, 'en.lproj'), { recursive: true });
  await fs.writeFile(path.join(repo, 'en.lproj', 'Localizable.strings'), '"greeting.title" = "Hello \\"World\\"";\n');
  await fs.mkdir(path.join(repo, 'zh.lproj'), { recursive: true });
  const stringsdict = (one, other) => `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>files.count</key><dict>
<key>NSStringLocalizedFormatKey</key><string>%#@files@</string>
<key>files</key><dict><key>NSStringFormatSpecTypeKey</key><string>NSStringPluralRuleType</string>
<key>one</key><string>${one}</string><key>other</key><string>${other}</string></dict>
</dict></dict></plist>`;
  await fs.writeFile(path.join(repo, 'en.lproj', 'Localizable.stringsdict'), stringsdict('%d file', '%d files'));
  await fs.writeFile(path.join(repo, 'zh.lproj', 'Localizable.stringsdict'), stringsdict('%d 个文件', '%d 个文件'));
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { menu: { open: 'Open a recent file' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { menu: { open: '打开最近文件' } });
  await fs.mkdir(path.join(repo, 'translations', 'en'), { recursive: true });
  await fs.mkdir(path.join(repo, 'translations', 'zh'), { recursive: true });
  await fs.writeFile(path.join(repo, 'translations', 'en', 'errors.yaml'), 'errors:\n  network: "Check your connection"\n');
  await fs.writeFile(path.join(repo, 'translations', 'zh', 'errors.yaml'), 'errors:\n  network: "请检查网络连接"\n');
  const scan = ok(repo, ['scan', '--apply']);
  assert.equal(scan.resources.parseErrors, 0);
  const inventory = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'reports', 'i18n', 'source-units.json'), 'utf8'));
  const byId = new Map(inventory.units.map((unit) => [unit.id, unit]));
  assert.equal(byId.get('cart.checkout')?.text, 'Proceed to checkout');
  assert.equal(byId.get('Welcome home')?.text, 'Welcome home');
  assert.equal(byId.get('greeting.title')?.text, 'Hello "World"');
  assert.equal(byId.get('menu.open')?.text, 'Open a recent file');
  assert.equal(byId.get('files.count')?.text, 'one: %d file | other: %d files');
  assert.equal(byId.get('errors.network')?.text, 'Check your connection');
}

export async function testJsoncAndGettext(repo) {
  await writeBaseConfig(repo, {
    requiredLocales: ['en', 'zh'],
    resourceFiles: ['locales/**/*.jsonc', 'locale/**/*.po'],
  });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const link = t("links.help");\n');
  await fs.mkdir(path.join(repo, 'locales', 'en'), { recursive: true });
  await fs.mkdir(path.join(repo, 'locales', 'zh'), { recursive: true });
  await fs.writeFile(path.join(repo, 'locales', 'en', 'common.jsonc'), '{\n// comment\n"links": {"help": "Visit https://example.com/help"}\n}\n');
  await fs.writeFile(path.join(repo, 'locales', 'zh', 'common.jsonc'), '{"links": {"help": "访问 https://example.com/help"}}\n');
  await fs.mkdir(path.join(repo, 'locale', 'en'), { recursive: true });
  await fs.mkdir(path.join(repo, 'locale', 'zh'), { recursive: true });
  await fs.writeFile(path.join(repo, 'locale', 'en', 'messages.po'), 'msgctxt "mail.subject"\nmsgid ""\n"Welcome "\n"home"\nmsgstr ""\n');
  await fs.writeFile(path.join(repo, 'locale', 'zh', 'messages.po'), 'msgctxt "mail.subject"\nmsgid ""\n"Welcome "\n"home"\nmsgstr ""\n"欢迎"\n"回家"\n');
  const scan = ok(repo, ['scan', '--apply']);
  assert.equal(scan.resources.parseErrors, 0);
  const inventory = JSON.parse(await fs.readFile(path.join(repo, 'devrules', 'reports', 'i18n', 'source-units.json'), 'utf8'));
  assert.equal(inventory.units.find((unit) => unit.id === 'links.help')?.text, 'Visit https://example.com/help');
  assert.equal(inventory.units.find((unit) => unit.id === 'mail.subject')?.text, 'Welcome home');
}

export async function testResourceParseFailures(repo) {
  await writeBaseConfig(repo, { resourceFiles: ['locales/**/*.json', '**/*.strings'] });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const noop = 1;\n');
  await fs.mkdir(path.join(repo, 'locales', 'en'), { recursive: true });
  await fs.writeFile(path.join(repo, 'locales', 'en', 'duplicate.json'), '{"title":"One","title":"Two"}\n');
  await fs.mkdir(path.join(repo, 'zh.lproj'), { recursive: true });
  await fs.writeFile(path.join(repo, 'zh.lproj', 'Broken.strings'), '"title" = "Missing semicolon"\n');
  const validation = invoke(repo, ['validate']);
  assert.equal(validation.status, 2);
  const parseErrors = validation.value.errors.filter((item) => item.code === 'resource_parse_error');
  assert.equal(parseErrors.length, 2);
  assert(parseErrors.some((item) => /Duplicate JSON localization key/.test(item.message)));
  assert(parseErrors.some((item) => /malformed Apple/.test(item.message)));
}

export async function testFormatContracts(repo) {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(path.join(repo, 'src', 'app.tsx'), 'export const title = t("message.title");\n');
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), { message: { title: '%s invited %s' } });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), { message: { title: '%s 发出了邀请' } });
  const validation = invoke(repo, ['validate']);
  assert.equal(validation.status, 2);
  assert(validation.value.errors.some((item) => item.code === 'placeholders_drift'));
}

export async function testFrameworkCalls(repo) {
  await writeBaseConfig(repo);
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(repo, 'src', 'Settings.swift'),
    'let title = Text("settings.title")\nlet subtitle = String(localized: "settings.subtitle")\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'Settings.tsx'),
    'export const title = <FormattedMessage id="settings.title" />;\nexport const subtitle = intl.formatMessage({ id: "settings.subtitle" });\n',
  );
  await fs.writeFile(
    path.join(repo, 'src', 'settings.dart'),
    'final title = AppLocalizations.of(context)!.settingsTitle;\n',
  );
  await writeJson(path.join(repo, 'locales', 'en', 'common.json'), {
    settings: { title: 'Settings', subtitle: 'Manage your preferences' },
    settingsTitle: 'Settings',
  });
  await writeJson(path.join(repo, 'locales', 'zh', 'common.json'), {
    settings: { title: '设置', subtitle: '管理偏好设置' },
    settingsTitle: '设置',
  });
  const scan = ok(repo, ['scan']);
  assert.equal(scan.units.fromSourceScan, 0, 'supported framework localization calls must not be hardcoded');
  const validation = ok(repo, ['validate']);
  assert.equal(validation.summary.sourceKeyReferences, 5);
}
