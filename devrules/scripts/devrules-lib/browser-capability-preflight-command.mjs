import fs from 'node:fs/promises';
import path from 'node:path';

import {
  browserCapabilityPreflightStatus,
  consumeBrowserCapabilityPreflight,
  initializeBrowserCapabilityPreflight,
  observeBrowserCapabilityPreflight,
} from '../../hooks/browser-capability-preflight.mjs';

async function input(options, label) {
  if (!options.input) throw new Error(`${label} requires --input <json>`);
  return JSON.parse(await fs.readFile(path.resolve(String(options.input)), 'utf8'));
}

export async function runBrowserCapabilityPreflightCli(action, options = {}) {
  const shared = {
    repo: options.repo ? path.resolve(String(options.repo)) : '',
    dataRoot: options['data-root'] ? path.resolve(String(options['data-root'])) : undefined,
    authorizationDataRoot: options['authorization-data-root'] ? path.resolve(String(options['authorization-data-root'])) : undefined,
    operationId: String(options.operation || ''),
    apply: options.apply === true,
  };
  if (action === 'init') return initializeBrowserCapabilityPreflight(await input(options, 'browser preflight init'), shared);
  if (action === 'observe') return observeBrowserCapabilityPreflight(await input(options, 'browser preflight observe'), shared);
  if (action === 'consume') return consumeBrowserCapabilityPreflight(String(options['action-ref'] || ''), shared);
  if (action === 'status') return browserCapabilityPreflightStatus(shared);
  throw new Error(`unknown browser preflight action: ${action}`);
}

export function renderBrowserCapabilityPreflight(result) {
  return `${result.command}: ${result.status}${result.reason ? ` (${result.reason})` : ''}`;
}

export function browserCapabilityPreflightFailed(result) {
  return result.blocked === true;
}
