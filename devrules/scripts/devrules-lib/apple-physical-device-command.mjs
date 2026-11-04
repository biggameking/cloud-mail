import fs from 'node:fs/promises';
import path from 'node:path';

import { auditPhysicalDeviceReceipt } from './apple-physical-device-receipt.mjs';
import {
  IosPhysicalDeviceProfileBlocked,
  resolvePreferredIosPhysicalDevice,
} from './ios-physical-device-profile.mjs';
import { resolveRepositoryChild } from './repository-path.mjs';

export async function runApplePhysicalDeviceCommand(action, options = {}) {
  if (!['audit', 'resolve'].includes(action)) throw new Error(`Unknown apple physical-device action: ${action}`);
  if (!options.repo) throw new Error('apple physical-device requires --repo <dir>');
  if (action === 'resolve') {
    try {
      const result = await resolvePreferredIosPhysicalDevice({
        repoPath: options.repo,
        profilePath: options.profile,
        requestedIdentifier: options.udid,
        allowNonPreferredDevice: options['allow-nonpreferred-device'] === true,
        required: true,
      });
      return result || { status: 'not-configured', repo: path.resolve(String(options.repo)) };
    } catch (error) {
      if (error instanceof IosPhysicalDeviceProfileBlocked) {
        return {
          command: 'apple physical-device resolve',
          status: 'blocked',
          repo: path.resolve(String(options.repo)),
          reason: error.message,
          ...(error.details || {}),
        };
      }
      throw error;
    }
  }
  if (!options.receipt) throw new Error('apple physical-device audit requires --receipt <repo-relative-path>');
  const repo = path.resolve(String(options.repo));
  const resolved = await resolveRepositoryChild(repo, String(options.receipt), {
    label: 'physical-device receipt',
    mustExist: true,
    file: true,
  });
  const receipt = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
  return {
    repo,
    receiptPath: resolved.normalized,
    ...auditPhysicalDeviceReceipt(receipt, {
      stage: options.stage,
      receiptRef: resolved.normalized,
    }),
  };
}

export function applePhysicalDeviceCommandFailed(result) {
  return !['passed', 'degraded', 'not-configured'].includes(result.status);
}

export function renderApplePhysicalDeviceResult(data) {
  if (data.command === 'apple physical-device resolve') {
    const lines = [`Apple physical-device resolve: ${data.status}`];
    if (data.model) lines.push(`Device: ${data.model} (${data.logicalRef})`);
    if (data.selectionMode) lines.push(`Selection: ${data.selectionMode}`);
    if (data.fallbackDestination) lines.push(`Fallback destination: ${data.fallbackDestination}`);
    if (data.identifier) lines.push(`Runtime identifier: ${data.identifier}`);
    if (data.fallbackReason) lines.push(`Fallback: ${data.fallbackReason}`);
    if (data.reason) lines.push(`Reason: ${data.reason}`);
    return lines.join('\n');
  }
  const lines = [
    `Apple physical-device ${data.stage}: ${data.status}`,
    `Receipt: ${data.receiptPath}`,
  ];
  for (const error of data.errors ?? []) lines.push(`- [${error.code}] ${error.message}`);
  for (const warning of data.warnings ?? []) lines.push(`- [${warning.code}] ${warning.message}`);
  return lines.join('\n');
}
