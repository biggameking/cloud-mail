import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  defaultSelection,
  validateSelection,
} from '../antigravity-model-selection.mjs';

const SCRIPT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PURPOSE_ORDER = Object.freeze(['frontend', 'novel']);
const PURPOSE_ALIASES = new Map([
  ['frontend', 'frontend'],
  ['frontend-development', 'frontend'],
  ['web', 'frontend'],
  ['novel', 'novel'],
  ['novel-creation', 'novel'],
  ['creative-writing', 'novel'],
]);

export const ANTIGRAVITY_BUILD_POLICY = 'explicit-user-request-only';
export const ANTIGRAVITY_INSTANCE_POOL_SCOPE = 'per-device';

export const ANTIGRAVITY_PURPOSES = Object.freeze({
  frontend: Object.freeze({
    id: 'frontend',
    title: 'Frontend development',
    selectionSlot: 'opus',
    defaultModel: 'claude-opus-4-6',
    defaultEffort: 'high',
    executionMode: 'interactive-instance',
    routePolicy: 'explicit-route-per-launch',
    persistentAutomation: false,
  }),
  novel: Object.freeze({
    id: 'novel',
    title: 'Novel creation',
    selectionSlot: 'gemini',
    defaultModel: 'gemini-3.8-flash',
    defaultEffort: 'high',
    executionMode: 'serialized-creative-pool',
    routePolicy: 'bounded-quota-failover',
    persistentAutomation: false,
  }),
});

export function normalizeAntigravityPurposes(values, { requireExplicit = false } = {}) {
  if (!values.length) {
    if (requireExplicit) return { purposes: [], issues: ['ensure-requires-explicit-purpose'] };
    return { purposes: [...PURPOSE_ORDER], issues: [] };
  }
  const requested = values.flatMap((value) => String(value).split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  if (requested.includes('all')) return { purposes: [...PURPOSE_ORDER], issues: [] };
  const purposes = [];
  const issues = [];
  for (const value of requested) {
    const purpose = PURPOSE_ALIASES.get(value);
    if (!purpose) {
      issues.push(`unsupported-purpose:${value}`);
      continue;
    }
    if (!purposes.includes(purpose)) purposes.push(purpose);
  }
  return { purposes, issues };
}

export function resolveAntigravityPaths(options = {}) {
  const configRoot = path.resolve(options.configRoot || path.join(os.homedir(), '.config', 'devrules'));
  const externalRoot = path.join(configRoot, 'external-agents');
  return {
    configRoot,
    externalRoot,
    instanceConfig: path.resolve(options.instanceConfig || path.join(externalRoot, 'antigravity-instances.json')),
    geminiPool: path.resolve(options.geminiPool || path.join(externalRoot, 'gemini', 'creative-pool.json')),
    instanceScript: path.resolve(options.instanceScript || path.join(SCRIPT_DIR, 'antigravity-model-instance.mjs')),
    poolScript: path.resolve(options.poolScript || path.join(SCRIPT_DIR, 'antigravity-gemini-pool.mjs')),
    selectionPath(purpose) {
      return path.join(externalRoot, ANTIGRAVITY_PURPOSES[purpose].selectionSlot, 'model-selection.json');
    },
  };
}

export function antigravityPurposeDefaultSelection(purpose) {
  return validateSelection({
    ...defaultSelection(),
    model: ANTIGRAVITY_PURPOSES[purpose].defaultModel,
    effort: ANTIGRAVITY_PURPOSES[purpose].defaultEffort,
  });
}

export function antigravityPlatformSnapshot(dependencies = {}) {
  const platform = dependencies.platform || process.platform;
  const pathExists = dependencies.pathExists || fs.existsSync;
  const macTerminal = platform === 'darwin' && pathExists('/usr/bin/osascript');
  return {
    id: platform,
    metadataManagement: true,
    inlineSession: true,
    guiLaunch: macTerminal,
    guiLaunchAdapter: macTerminal ? 'macos-terminal-osascript' : null,
    provisioningAdapter: platform === 'darwin'
      ? 'macos-cockpit-existing-session'
      : 'approved-device-specific-existing-session-required',
  };
}
