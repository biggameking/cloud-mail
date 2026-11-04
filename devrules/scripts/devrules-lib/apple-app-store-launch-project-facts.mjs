import fs from 'node:fs/promises';
import path from 'node:path';

import { inspectRepositorySnapshot } from './apple-app-store-launch.mjs';

const SKIP_DIRECTORIES = new Set([
  '.git',
  '.build',
  '.swiftpm',
  'DerivedData',
  'Pods',
  'Carthage',
  'node_modules',
  'build',
  'artifacts',
]);
const GENERATED_BUNDLE_DIRECTORY_PATTERN = /\.(?:app|dSYM|xcarchive|xcresult)$/i;

function isMetadataDebrisName(name) {
  return name.startsWith('._') || name === '.DS_Store' || name === 'Thumbs.db';
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function walkFiles(root, options = {}) {
  const limit = Number.isInteger(options.limit) ? options.limit : 25000;
  const state = { files: [], truncated: false, readErrors: [] };
  async function visit(current) {
    if (current !== root) {
      try {
        await fs.lstat(path.join(current, '.git'));
        return;
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          state.readErrors.push({
            path: path.relative(root, current).replace(/\\/g, '/') || '.',
            code: error?.code || 'READ_ERROR',
          });
          return;
        }
      }
    }
    if (state.files.length >= limit) {
      state.truncated = true;
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch (error) {
      state.readErrors.push({
        path: path.relative(root, current).replace(/\\/g, '/') || '.',
        code: error?.code || 'READ_ERROR',
      });
      return;
    }
    for (const entry of entries) {
      if (state.files.length >= limit) {
        state.truncated = true;
        break;
      }
      if (isMetadataDebrisName(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.lproj' && entry.isDirectory()) continue;
      if (
        entry.isDirectory()
        && (SKIP_DIRECTORIES.has(entry.name) || GENERATED_BUNDLE_DIRECTORY_PATTERN.test(entry.name))
      ) continue;
      const absolute = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile()) state.files.push(path.relative(root, absolute).replace(/\\/g, '/'));
    }
  }
  await visit(root);
  return state;
}

async function walkProjectDefinitions(root, options = {}) {
  const directoryLimit = Number.isInteger(options.directoryLimit)
    ? options.directoryLimit
    : 25000;
  const state = {
    files: [],
    directories: 0,
    truncated: false,
    readErrors: [],
  };
  async function visit(current) {
    if (state.directories >= directoryLimit) {
      state.truncated = true;
      return;
    }
    if (current !== root) {
      try {
        await fs.lstat(path.join(current, '.git'));
        return;
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          state.readErrors.push({
            path: path.relative(root, current).replace(/\\/g, '/') || '.',
            code: error?.code || 'READ_ERROR',
          });
          return;
        }
      }
    }
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
      state.directories += 1;
    } catch (error) {
      state.readErrors.push({
        path: path.relative(root, current).replace(/\\/g, '/') || '.',
        code: error?.code || 'READ_ERROR',
      });
      return;
    }
    for (const entry of entries) {
      if (isMetadataDebrisName(entry.name)) continue;
      if (!entry.isFile() || !/^project\.ya?ml$/i.test(entry.name)) continue;
      state.files.push(
        path.relative(root, path.join(current, entry.name)).replace(/\\/g, '/'),
      );
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (
        entry.name.startsWith('.')
        || SKIP_DIRECTORIES.has(entry.name)
        || GENERATED_BUNDLE_DIRECTORY_PATTERN.test(entry.name)
      ) continue;
      await visit(path.join(current, entry.name));
      if (state.truncated) break;
    }
  }
  await visit(root);
  return state;
}

function allMatches(content, key) {
  const pattern = new RegExp(`\\b${key}\\b\\s*[:=]\\s*["']?([^"'\\n#]+)`, 'gm');
  return [...String(content || '').matchAll(pattern)]
    .map((match) => match[1]?.trim())
    .filter(Boolean);
}

function concreteBuildSetting(value) {
  return typeof value === 'string'
    && Boolean(value.trim())
    && !/\$\(|\$\{/.test(value);
}

function yamlBlockAtIndent(content, key, indent) {
  const lines = String(content || '').split(/\r?\n/);
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefix = ' '.repeat(indent);
  const startPattern = new RegExp(`^${prefix}${escaped}:\\s*(?:#.*)?$`);
  const start = lines.findIndex((line) => startPattern.test(line));
  if (start < 0) return '';
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const indentation = line.length - line.trimStart().length;
    if (indentation <= indent) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

function yamlScalarValuesAtIndent(content, key, indent) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^${' '.repeat(indent)}${escaped}:\\s*["']?([^"'\\n#]+)`, 'gm');
  return [...String(content || '').matchAll(pattern)]
    .map((match) => match[1]?.trim())
    .filter(Boolean);
}

function xcodegenTargetBlock(content, target) {
  if (!target) return '';
  const lines = String(content || '').split(/\r?\n/);
  const targetsIndex = lines.findIndex((line) => /^targets:\s*(?:#.*)?$/.test(line));
  if (targetsIndex < 0) return '';
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const targetPattern = new RegExp(`^  ${escaped}:\\s*(?:#.*)?$`);
  const start = lines.findIndex((line, index) => index > targetsIndex && targetPattern.test(line));
  if (start < 0) return '';
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_.-]+:\s*(?:#.*)?$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

async function collectXcstringsLocales(repo, files) {
  const locales = new Set();
  for (const relative of files.filter((file) => file.endsWith('.xcstrings'))) {
    const parsed = await readJson(path.join(repo, relative)).catch(() => null);
    if (!parsed) continue;
    if (parsed.sourceLanguage) locales.add(parsed.sourceLanguage);
    for (const entry of Object.values(parsed.strings || {})) {
      for (const locale of Object.keys(entry?.localizations || {})) locales.add(locale);
    }
  }
  for (const relative of files) {
    const match = /(?:^|\/)([^/]+)\.lproj\//.exec(relative);
    if (match) locales.add(match[1]);
  }
  return [...locales].sort();
}

export async function scanAppleProjectFacts(repo, options = {}) {
  const generated = String(options.generatedPrefix || '').replace(/\\/g, '/').replace(/\/$/, '');
  const planPath = String(options.planPath || '').replace(/\\/g, '/');
  const walked = await walkFiles(repo, { limit: options.fileLimit });
  const files = walked.files.filter((file) => (
    file !== planPath
    && !(generated && (file === generated || file.startsWith(`${generated}/`)))
  ));
  const projectDefinitions = await walkProjectDefinitions(repo, {
    directoryLimit: options.projectDirectoryLimit,
  });
  const projectYmlCandidates = projectDefinitions.files.sort();
  const target = String(options.target || '');
  const configuration = String(options.configuration || '');
  const projectYmlContents = new Map();
  const projectYmlReadErrors = [];
  for (const candidate of projectYmlCandidates) {
    try {
      projectYmlContents.set(candidate, await fs.readFile(path.join(repo, candidate), 'utf8'));
    } catch (error) {
      projectYmlReadErrors.push({
        path: candidate,
        code: error?.code || 'READ_ERROR',
      });
    }
  }
  const targetCandidates = target
    ? projectYmlCandidates.filter((candidate) => xcodegenTargetBlock(projectYmlContents.get(candidate), target))
    : projectYmlCandidates;
  const projectYmlPath = targetCandidates.length === 1 ? targetCandidates[0] : '';
  const projectYml = projectYmlPath ? projectYmlContents.get(projectYmlPath) || '' : '';
  const targetBlock = xcodegenTargetBlock(projectYml, target);
  const globalSettings = yamlBlockAtIndent(projectYml, 'settings', 0);
  const globalBase = yamlBlockAtIndent(globalSettings, 'base', 2) || globalSettings;
  const globalConfigs = yamlBlockAtIndent(globalSettings, 'configs', 2);
  const globalConfiguration = configuration
    ? yamlBlockAtIndent(globalConfigs, configuration, 4)
    : '';
  const targetSettings = yamlBlockAtIndent(targetBlock, 'settings', 4);
  const targetBase = yamlBlockAtIndent(targetSettings, 'base', 6) || targetSettings;
  const targetConfigs = yamlBlockAtIndent(targetSettings, 'configs', 6);
  const targetConfiguration = configuration
    ? yamlBlockAtIndent(targetConfigs, configuration, 8)
    : '';
  const ambiguousSettings = [];
  const setting = (key) => {
    for (const scope of [targetConfiguration, targetBase, globalConfiguration, globalBase]) {
      const values = [...new Set(allMatches(scope, key))];
      if (!values.length) continue;
      if (values.length > 1) ambiguousSettings.push(key);
      return values.length === 1 ? values[0] : null;
    }
    return null;
  };
  const platformValues = [...new Set(yamlScalarValuesAtIndent(targetBlock, 'platform', 4))];
  if (platformValues.length > 1) ambiguousSettings.push('platform');
  const buildSettings = {
    platform: platformValues.length === 1 ? platformValues[0] : null,
    marketingVersion: setting('MARKETING_VERSION'),
    buildNumber: setting('CURRENT_PROJECT_VERSION'),
    bundleId: setting('PRODUCT_BUNDLE_IDENTIFIER'),
    teamId: setting('DEVELOPMENT_TEAM'),
    targetedDeviceFamily: setting('TARGETED_DEVICE_FAMILY'),
    revenueCatEnabled: setting('REVENUECAT_ENABLED'),
  };
  const targetFound = !target || Boolean(targetBlock);
  const criticalFacts = [
    buildSettings.platform,
    buildSettings.marketingVersion,
    buildSettings.buildNumber,
    buildSettings.bundleId,
    buildSettings.teamId,
  ];
  const unresolvedSettings = [];
  for (const [key, value] of [
    ['platform', buildSettings.platform],
    ['MARKETING_VERSION', buildSettings.marketingVersion],
    ['CURRENT_PROJECT_VERSION', buildSettings.buildNumber],
    ['PRODUCT_BUNDLE_IDENTIFIER', buildSettings.bundleId],
    ['DEVELOPMENT_TEAM', buildSettings.teamId],
  ]) {
    if (value && !concreteBuildSetting(value)) unresolvedSettings.push(key);
  }
  if (String(buildSettings.platform || '').toLowerCase() === 'ios') {
    criticalFacts.push(buildSettings.targetedDeviceFamily);
    if (
      buildSettings.targetedDeviceFamily
      && !/^(?:1|2)(?:\s*,\s*(?:1|2))*$/.test(buildSettings.targetedDeviceFamily)
    ) {
      unresolvedSettings.push('TARGETED_DEVICE_FAMILY');
    }
  }
  const criticalFactsPresent = criticalFacts.every(concreteBuildSetting);
  const supportedAdapter = targetCandidates.length === 1
    && targetFound
    && projectYmlReadErrors.length === 0
    && projectDefinitions.readErrors.length === 0
    && !projectDefinitions.truncated;
  const source = await inspectRepositorySnapshot(repo, {
    planPath: options.planPath || '',
    generatedPrefix: options.generatedPrefix || '',
  });
  const screenshotFiles = files.filter((file) => (
    file.startsWith('docs/app-store/')
    && /\.(?:png|jpe?g)$/i.test(file)
  ));
  return {
    schemaVersion: 1,
    recordType: 'apple-app-store-project-facts',
    source,
    generatorSource: projectYmlPath || null,
    discovery: {
      adapter: supportedAdapter ? 'xcodegen-project-yml-v1' : 'unsupported',
      source: projectYmlPath || null,
      sourceCandidates: projectYmlCandidates,
      targetCandidates,
      target: target || null,
      configuration: configuration || null,
      targetFound,
      confidence: supportedAdapter
        && criticalFactsPresent
        && !unresolvedSettings.length
        ? 'high'
        : 'unconfirmed',
      truncated: projectDefinitions.truncated,
      readErrors: [...projectDefinitions.readErrors, ...projectYmlReadErrors],
      ...(walked.truncated ? { inventoryTruncated: true } : {}),
      ...(walked.readErrors.length ? { inventoryReadErrors: walked.readErrors } : {}),
      ambiguousSettings,
      unresolvedSettings: [...new Set(unresolvedSettings)],
      fileCount: files.length,
    },
    buildSettings,
    schemes: files
      .filter((file) => file.endsWith('.xcscheme'))
      .map((file) => path.basename(file, '.xcscheme'))
      .sort(),
    localizations: await collectXcstringsLocales(repo, files),
    entitlements: files.filter((file) => file.endsWith('.entitlements')).sort(),
    privacyManifests: files.filter((file) => path.basename(file) === 'PrivacyInfo.xcprivacy').sort(),
    developerServicesInventories: files
      .filter((file) => /developer-services-inventory\.(?:json|md)$/.test(file))
      .sort(),
    appStoreAssets: {
      screenshots: screenshotFiles.sort(),
      screenshotCount: screenshotFiles.length,
    },
    legalSources: files
      .filter((file) => /(?:^|\/)(?:privacy|terms|support)(?:[./-]|$)/i.test(file))
      .sort(),
    unknownsAreUnconfirmed: true,
  };
}
