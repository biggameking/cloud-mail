#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SECURITY_PATH = '/usr/bin/security';

function usage() {
  return `Usage: node scripts/macos-keychain-search-list.mjs [--apply] [--json]

Audits the macOS user Keychain search list without reading credential values.
The default is read-only. --apply places the canonical login keychain first,
normalizes the known malformed login-keychain alias, preserves every other
unique entry, and restores the login keychain as the user default.
`;
}

function parseArgs(argv) {
  const options = { apply: false, json: false, help: false };
  for (const arg of argv) {
    if (arg === '--apply') options.apply = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

function decodeSecurityLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

export function parseKeychainList(output) {
  return String(output)
    .split(/\r?\n/)
    .map(decodeSecurityLine)
    .filter(Boolean);
}

export function normalizeLoginAlias(entry, loginPath) {
  if (entry === loginPath || entry === `${loginPath} -db`) return loginPath;
  return entry;
}

export function buildRepairedSearchList(entries, loginPath) {
  const repaired = [loginPath];
  const seen = new Set(repaired);
  for (const entry of entries) {
    const normalized = normalizeLoginAlias(entry, loginPath);
    if (normalized === loginPath || seen.has(normalized)) continue;
    seen.add(normalized);
    repaired.push(normalized);
  }
  return repaired;
}

export function assessSearchList(entries, defaultKeychain, loginPath) {
  const normalized = entries.map((entry) => normalizeLoginAlias(entry, loginPath));
  const malformedLoginEntries = entries.filter((entry) => entry === `${loginPath} -db`);
  const duplicateEntries = normalized.filter((entry, index) => normalized.indexOf(entry) !== index);
  const issues = [];

  if (!normalized.includes(loginPath)) issues.push('login-keychain-missing');
  if (normalized[0] !== loginPath) issues.push('login-keychain-not-first');
  if (defaultKeychain !== loginPath) issues.push('login-keychain-not-default');
  if (malformedLoginEntries.length > 0) issues.push('malformed-login-keychain-alias');
  if (duplicateEntries.length > 0) issues.push('duplicate-keychain-entry');

  return {
    status: issues.length === 0 ? 'pass' : 'repair-needed',
    issues,
    loginPath,
    defaultKeychain,
    searchList: entries,
    proposedSearchList: buildRepairedSearchList(entries, loginPath),
  };
}

function runSecurity(args) {
  const result = spawnSync(SECURITY_PATH, args, {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || '').trim();
    throw new Error(`security ${args[0]} failed with status ${result.status}${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout;
}

function inspect(loginPath) {
  const entries = parseKeychainList(runSecurity(['list-keychains', '-d', 'user']));
  const defaults = parseKeychainList(runSecurity(['default-keychain', '-d', 'user']));
  return assessSearchList(entries, defaults[0] || '', loginPath);
}

function applyRepair(report) {
  runSecurity(['list-keychains', '-d', 'user', '-s', ...report.proposedSearchList]);
  runSecurity(['default-keychain', '-d', 'user', '-s', report.loginPath]);
}

function printHuman(report) {
  process.stdout.write(`macOS user Keychain search list: ${report.status}\n`);
  process.stdout.write(`default: ${report.defaultKeychain || '(none)'}\n`);
  process.stdout.write(`search list:\n${report.searchList.map((entry) => `  - ${entry}`).join('\n')}\n`);
  if (report.issues.length > 0) {
    process.stdout.write(`issues:\n${report.issues.map((issue) => `  - ${issue}`).join('\n')}\n`);
    process.stdout.write(`proposed search list:\n${report.proposedSearchList.map((entry) => `  - ${entry}`).join('\n')}\n`);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage());
    return;
  }
  if (process.platform !== 'darwin') {
    const report = { status: 'unsupported', platform: process.platform, apply: options.apply };
    if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else process.stdout.write(`macOS user Keychain search list: unsupported on ${process.platform}\n`);
    process.exitCode = 2;
    return;
  }

  const loginPath = path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db');
  const before = inspect(loginPath);
  if (!options.apply) {
    const report = { ...before, apply: false, changed: false };
    if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else printHuman(report);
    process.exitCode = report.status === 'pass' ? 0 : 1;
    return;
  }

  if (before.status !== 'pass') applyRepair(before);
  const after = inspect(loginPath);
  const report = {
    ...after,
    apply: true,
    changed: before.status !== 'pass',
    before: {
      status: before.status,
      issues: before.issues,
      defaultKeychain: before.defaultKeychain,
      searchList: before.searchList,
    },
  };
  if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printHuman(report);
  process.exitCode = report.status === 'pass' ? 0 : 1;
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    process.stderr.write(`macos-keychain-search-list: ${error.message}\n`);
    process.exitCode = 1;
  });
}
