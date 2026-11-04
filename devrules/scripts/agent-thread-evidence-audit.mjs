#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  defaultAgentBridgeStateFile,
  readAgentBridgeState,
} from './devrules-lib/agent-bridge-orchestration.mjs';
import {
  defaultAgentThreadStateFile,
  readAgentThreadRegistry,
} from './devrules-lib/agent-thread-orchestration.mjs';
import {
  DEFAULT_AGENT_THREAD_AUDIT_DETAIL_LIMIT,
  MAX_AGENT_THREAD_AUDIT_DETAIL_LIMIT,
  buildAgentThreadEvidenceAudit,
  renderAgentThreadEvidenceAudit,
  validatePreviousAgentThreadEvidenceAudit,
} from './devrules-lib/agent-thread-evidence-audit.mjs';

const EMPTY_THREAD_REGISTRY = Object.freeze({ schemaVersion: 1, updatedAt: '', initiatives: [] });
const EMPTY_BRIDGE_STATE = Object.freeze({ schemaVersion: 1, updatedAt: '', nextSequence: 1, agents: [], deliveries: [], history: [] });

function usage() {
  return `Agent thread evidence audit\n\n`
    + `Usage:\n`
    + `  node scripts/agent-thread-evidence-audit.mjs [options]\n\n`
    + `Options:\n`
    + `  --thread-state <path>  Agent thread registry (default: device-local registry)\n`
    + `  --bridge-state <path>  Agent Bridge registry (default: device-local registry)\n`
    + `  --previous <path>      Previous audit JSON for recurrence comparison\n`
    + `  --at <iso-time>        Exact observation time (default: current time)\n`
    + `  --detail-limit <0-100> Maximum identifier-bearing detail rows (default: 20)\n`
    + `  --json                 Emit the complete JSON contract\n`
    + `  --help                 Show this help\n\n`
    + `The audit is read-only. It performs no registry writes, host actions, network calls,\n`
    + `repository reads, repository writes, retries, cancellation, or acceptance transitions.\n`;
}

export function parseAgentThreadEvidenceAuditArguments(argv) {
  const options = {};
  const valueOptions = new Set(['thread-state', 'bridge-state', 'previous', 'at', 'detail-limit']);
  const booleanOptions = new Set(['json', 'help']);
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '-h') {
      if (Object.hasOwn(options, 'help')) throw new Error('Duplicate option: --help');
      options.help = true;
      continue;
    }
    if (!argument.startsWith('--')) throw new Error(`Unexpected positional argument: ${argument}`);
    const name = argument.slice(2);
    if (Object.hasOwn(options, name)) throw new Error(`Duplicate option: --${name}`);
    if (booleanOptions.has(name)) {
      options[name] = true;
      continue;
    }
    if (!valueOptions.has(name)) throw new Error(`Unsupported option: --${name}`);
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`Option --${name} requires a value`);
    options[name] = value;
    index += 1;
  }
  return options;
}

function exactObservationTime(value) {
  if (value === undefined) return new Date().toISOString();
  let normalized = '';
  try {
    normalized = new Date(String(value)).toISOString();
  } catch {
    normalized = '';
  }
  if (!normalized || normalized !== value) throw new Error('--at must be an exact ISO timestamp');
  return normalized;
}

function detailLimit(value) {
  if (value === undefined) return DEFAULT_AGENT_THREAD_AUDIT_DETAIL_LIMIT;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_AGENT_THREAD_AUDIT_DETAIL_LIMIT) {
    throw new Error(`--detail-limit must be an integer from 0 to ${MAX_AGENT_THREAD_AUDIT_DETAIL_LIMIT}`);
  }
  return parsed;
}

function errorCode(error) {
  const text = String(error || '').toLowerCase();
  if (!text) return '';
  if (text.includes('permission')) return 'unsafe_permissions';
  if (text.includes('schema')) return 'invalid_schema';
  if (text.includes('regular file') || text.includes('symbolic')) return 'unsafe_file_type';
  if (text.includes('json')) return 'invalid_json';
  return 'read_failed';
}

async function inspectFileBoundary(filePath) {
  try {
    const stat = await fs.lstat(filePath);
    const regular = stat.isFile() && !stat.isSymbolicLink();
    const privatePermissions = process.platform === 'win32' || (stat.mode & 0o077) === 0;
    return {
      exists: true,
      safeToRead: regular && privatePermissions,
      privatePermissions,
      mode: process.platform === 'win32' ? null : (stat.mode & 0o777).toString(8).padStart(4, '0'),
      issue: !regular ? 'unsafe_file_type' : privatePermissions ? '' : 'unsafe_permissions',
    };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { exists: false, safeToRead: true, privatePermissions: true, mode: null, issue: '' };
    }
    return { exists: false, safeToRead: false, privatePermissions: false, mode: null, issue: 'read_failed' };
  }
}

async function readPreviousAudit(filePath) {
  if (!filePath) return { provided: false, available: true, issue: '', audit: null };
  const boundary = await inspectFileBoundary(filePath);
  if (!boundary.safeToRead) return { provided: true, available: false, issue: boundary.issue, audit: null };
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    return {
      provided: true,
      available: true,
      issue: '',
      audit: validatePreviousAgentThreadEvidenceAudit(parsed),
    };
  } catch (error) {
    return { provided: true, available: false, issue: errorCode(error), audit: null };
  }
}

function sourceResult(readResult, boundary, stateKey) {
  const available = Boolean(readResult?.available) && boundary.safeToRead;
  return {
    available,
    exists: boundary.exists,
    privatePermissions: boundary.privatePermissions,
    mode: boundary.mode,
    issue: boundary.issue || errorCode(readResult?.error),
    value: available ? readResult[stateKey] : null,
  };
}

export async function runAgentThreadEvidenceAudit({
  threadStateFile = defaultAgentThreadStateFile(),
  bridgeStateFile = defaultAgentBridgeStateFile(),
  previousAuditFile = '',
  observedAt = new Date().toISOString(),
  maximumDetails = DEFAULT_AGENT_THREAD_AUDIT_DETAIL_LIMIT,
} = {}) {
  const [threadBoundary, bridgeBoundary, previousSource] = await Promise.all([
    inspectFileBoundary(threadStateFile),
    inspectFileBoundary(bridgeStateFile),
    readPreviousAudit(previousAuditFile),
  ]);
  const [threadRead, bridgeRead] = await Promise.all([
    threadBoundary.safeToRead
      ? readAgentThreadRegistry({ filePath: threadStateFile })
      : Promise.resolve({ available: false, registry: EMPTY_THREAD_REGISTRY, error: threadBoundary.issue }),
    bridgeBoundary.safeToRead
      ? readAgentBridgeState({ filePath: bridgeStateFile })
      : Promise.resolve({ available: false, state: EMPTY_BRIDGE_STATE, error: bridgeBoundary.issue }),
  ]);
  const threadSource = sourceResult(threadRead, threadBoundary, 'registry');
  const bridgeSource = sourceResult(bridgeRead, bridgeBoundary, 'state');
  return buildAgentThreadEvidenceAudit({
    threadRegistry: threadSource.value || EMPTY_THREAD_REGISTRY,
    bridgeState: bridgeSource.value || EMPTY_BRIDGE_STATE,
    observedAt,
    detailLimit: maximumDetails,
    threadSource,
    bridgeSource,
    previousSource,
  });
}

async function main(argv) {
  const options = parseAgentThreadEvidenceAuditArguments(argv);
  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }
  const result = await runAgentThreadEvidenceAudit({
    threadStateFile: options['thread-state'] ? path.resolve(options['thread-state']) : defaultAgentThreadStateFile(os.homedir()),
    bridgeStateFile: options['bridge-state'] ? path.resolve(options['bridge-state']) : defaultAgentBridgeStateFile(os.homedir()),
    previousAuditFile: options.previous ? path.resolve(options.previous) : '',
    observedAt: exactObservationTime(options.at),
    maximumDetails: detailLimit(options['detail-limit']),
  });
  process.stdout.write(options.json
    ? `${JSON.stringify(result, null, 2)}\n`
    : `${renderAgentThreadEvidenceAudit(result)}\n`);
  return result.status === 'report' ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  }).catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`);
    process.exitCode = 1;
  });
}
