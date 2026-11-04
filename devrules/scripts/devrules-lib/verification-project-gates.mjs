import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expandPatterns, globToRegExp, normalizeRelPath } from './i18n/support.mjs';

export function i18nVerification(repo, files) {
  let projectConfig;
  try {
    projectConfig = JSON.parse(readFileSync(path.join(repo, 'devrules', 'config.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { enabled: false, required: false, reasons: [], commands: [] };
    return {
      enabled: false,
      required: true,
      reasons: [`i18n configuration cannot be read: ${error.message}`],
      commands: [],
      configurationError: true,
    };
  }
  const config = projectConfig?.i18n;
  if (config?.enabled !== true) return { enabled: false, required: false, reasons: [], commands: [] };
  const normalizedFiles = files.map(normalizeRelPath);
  const resourcePatterns = Array.isArray(config.resourceFiles) ? config.resourceFiles : [];
  const sourcePatterns = Array.isArray(config.sourceGlobs) ? config.sourceGlobs : [];
  const resourceRegexes = resourcePatterns.length
    ? expandPatterns(resourcePatterns, 'i18n resource verification pattern').map(globToRegExp)
    : [];
  const sourceRegexes = sourcePatterns.length
    ? expandPatterns(sourcePatterns, 'i18n source verification pattern').map(globToRegExp)
    : [];
  const sourceRoots = (Array.isArray(config.sourceRoots) ? config.sourceRoots : [])
    .map(normalizeRelPath)
    .map((root) => root.replace(/\/+$/, ''));
  const configChanged = normalizedFiles.includes('devrules/config.json');
  const resourceChanged = normalizedFiles.some((file) => (
    resourceRegexes.some((regex) => regex.test(file))
    || /\.(?:xcstrings|strings|stringsdict|arb|po|pot)$/i.test(file)
    || /(^|\/)values(?:-[^/]+)?\/(?:strings|plurals)\.xml$/i.test(file)
    || /(^|\/)(?:locales?|i18n|l10n|translations?)\/.*\.(?:jsonc?|ya?ml)$/i.test(file)
  ));
  const sourceChanged = normalizedFiles.some((file) => (
    sourceRoots.some((root) => file === root || file.startsWith(`${root}/`))
    || sourceRegexes.some((regex) => regex.test(file))
  ));
  const required = configChanged || resourceChanged || sourceChanged;
  const reasons = [
    ...(configChanged ? ['i18n project configuration changed'] : []),
    ...(resourceChanged ? ['localization resources changed'] : []),
    ...(sourceChanged ? ['configured product source changed'] : []),
  ];
  return {
    enabled: true,
    required,
    reasons,
    commands: required ? [
      { command: 'devrules', args: ['i18n', 'diff', '--repo', repo, '--json'] },
      { command: 'devrules', args: ['i18n', 'validate', '--repo', repo, '--json'] },
    ] : [],
  };
}

export function uiVerification(repo, files) {
  let projectConfig;
  try {
    projectConfig = JSON.parse(readFileSync(path.join(repo, 'devrules', 'config.json'), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {
        enabled: false,
        required: false,
        blocking: false,
        reasons: [],
        commands: [],
        gateCommands: [],
      };
    }
    return {
      enabled: false,
      required: true,
      blocking: true,
      reasons: [`UI configuration cannot be read: ${error.message}`],
      commands: [],
      gateCommands: [],
      configurationError: true,
    };
  }
  const config = projectConfig?.ui;
  if (config?.enabled !== true) {
    return {
      enabled: false,
      required: false,
      blocking: false,
      reasons: [],
      commands: [],
      gateCommands: [],
    };
  }
  try {
    const normalizedFiles = files.map(normalizeRelPath);
    const sourcePatterns = Array.isArray(config.sourceGlobs) ? config.sourceGlobs : [];
    const sourceRegexes = sourcePatterns.length
      ? expandPatterns(sourcePatterns, 'ui source verification pattern').map(globToRegExp)
      : [];
    const sourceRoots = (Array.isArray(config.sourceRoots) ? config.sourceRoots : [])
      .map(normalizeRelPath)
      .map((root) => root.replace(/\/+$/, ''));
    const authorityPaths = (Array.isArray(config.authorityPaths) ? config.authorityPaths : [])
      .map(normalizeRelPath)
      .map((authorityPath) => authorityPath.replace(/\/+$/, ''));
    const configChanged = normalizedFiles.includes('devrules/config.json');
    const sourceChanged = normalizedFiles.some((file) => (
      sourceRoots.some((root) => file === root || file.startsWith(`${root}/`))
      || sourceRegexes.some((regex) => regex.test(file))
    ));
    const authorityChanged = normalizedFiles.some((file) => authorityPaths.some((authorityPath) => (
      file === authorityPath || file.startsWith(`${authorityPath}/`)
    )));
    const required = configChanged || sourceChanged || authorityChanged;
    const explicitBlockingRules = Array.isArray(config.blockingRules)
      ? config.blockingRules.filter((item) => String(item).trim())
      : [];
    const blocking = required && explicitBlockingRules.length > 0;
    const reasons = [
      ...(configChanged ? ['UI project configuration changed'] : []),
      ...(sourceChanged ? ['configured product UI source changed'] : []),
      ...(authorityChanged ? ['project-native design authority changed'] : []),
      ...(blocking ? [`project explicitly promotes UI rules to blocking: ${explicitBlockingRules.join(', ')}`] : []),
    ];
    return {
      enabled: true,
      required,
      blocking,
      reasons,
      commands: required
        ? [{ command: 'devrules', args: ['ui', 'plan', '--repo', repo, '--json'] }]
        : [],
      gateCommands: blocking
        ? [{ command: 'devrules', args: ['ui', 'validate', '--repo', repo, '--json'] }]
        : [],
    };
  } catch (error) {
    return {
      enabled: true,
      required: true,
      blocking: true,
      reasons: [`UI verification configuration is invalid: ${error.message}`],
      commands: [],
      gateCommands: [],
      configurationError: true,
    };
  }
}
