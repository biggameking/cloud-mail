import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { applyTestEvidenceContinuity, readTestContinuityIdentity } from './test-evidence-continuity.mjs';

import {
  TEST_EVIDENCE_SCHEMA_VERSION,
  TestEvidenceManifestError,
  auditProjectTestEvidence,
  formatTestEvidenceAudit,
  normalizeProjectRelativePath,
} from './test-evidence-audit.mjs';

export function parseTestingArgs(argv) {
  const values = [...argv];
  const subcommand = values[0] && !values[0].startsWith('-') ? values.shift() : 'audit';
  const args = {
    subcommand,
    repo: process.cwd(),
    manifestPath: null,
    base: null,
    changedPaths: [],
    allAsChanged: false,
    strict: false,
    json: false,
    help: false,
  };
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--repo') args.repo = values.shift();
    else if (token === '--manifest') args.manifestPath = values.shift();
    else if (token === '--base') {
      args.base = values.shift();
      if (!args.base) throw new Error('--base requires a Git revision');
    }
    else if (token === '--changed') args.changedPaths.push(values.shift());
    else if (token === '--all-as-changed') args.allAsChanged = true;
    else if (token === '--strict') args.strict = true;
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (args.subcommand !== 'audit') throw new Error(`Unknown testing subcommand: ${args.subcommand}`);
  if (!args.repo) throw new Error('--repo requires a path');
  if (args.changedPaths.some((value) => !value)) throw new Error('--changed requires a relative path');
  args.changedPaths = args.changedPaths.map((value) => {
    const normalized = normalizeProjectRelativePath(value);
    if (!normalized) throw new Error(`--changed requires a canonical repository-relative path: ${value}`);
    return normalized;
  });
  if (args.manifestPath === '') throw new Error('--manifest requires a relative path');
  if (args.manifestPath) {
    const normalized = normalizeProjectRelativePath(args.manifestPath);
    if (!normalized) throw new Error(`--manifest requires a canonical repository-relative path: ${args.manifestPath}`);
    args.manifestPath = normalized;
  }
  if (args.base && (args.base.startsWith('-') || /[\0\r\n]/u.test(args.base))) {
    throw new Error('--base requires a safe Git revision');
  }
  args.repo = path.resolve(args.repo);
  return args;
}

export function testingUsage(command = 'devrules testing audit') {
  return `${command}

Usage:
  ${command} --repo <dir> [--base <git-ref>] [--changed <relative-path>]... [--all-as-changed] [--manifest <relative-path>] [--strict] [--json]

Audits whether project tests carry meaningful, implementation-independent
evidence: a behavior claim, target failure, oracle, observation boundary and,
for high-risk behavior, a challenge or fault injection. Existing tests without
evidence remain legacy-unreviewed and are preserved. New or modified tests can
be supplied with --changed, discovered from Git with --base, or treated as
changed with --all-as-changed. --strict exits non-zero when blocking evidence
issues are present. --base also compares deleted tests and previously recorded
evidence with the unique merge base, without accepting a free-form waiver.
Unique byte-identical or clean staged Git-blob-identical moves still require
runner/behavior review. Config/fixture/golden changes remain visible; unrelated legacy warnings remain non-blocking. Without
--base, this command makes no baseline-continuity claim. Invalid or future
manifest schemas and unreadable requested baselines fail closed.`;
}

function gitLines(repo, args, options = {}) {
  try {
    return execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' },
    })
      .split(options.nul ? '\0' : '\n')
      .map((line) => options.nul ? line : line.trim())
      .filter(Boolean);
  } catch (error) {
    if (!options.required) return [];
    const detail = String(error?.stderr || error?.message || 'unknown Git error').trim().split('\n')[0];
    throw new Error(`${options.label || 'Git changed-path discovery failed'}: ${detail}`);
  }
}

export function discoverChangedPaths(repo, base = null) {
  const paths = [];
  if (base) {
    gitLines(repo, ['rev-parse', '--verify', `${base}^{commit}`], {
      required: true,
      label: `cannot resolve --base ${base}`,
    });
    paths.push(...gitLines(repo, ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '-z', `${base}...HEAD`, '--'], {
      required: true,
      label: `cannot compare --base ${base} with HEAD`,
      nul: true,
    }));
  }
  paths.push(...gitLines(repo, ['diff', '--no-ext-diff', '--no-textconv', '--name-only', '-z', 'HEAD', '--'], { nul: true, required: Boolean(base) }));
  paths.push(...gitLines(repo, ['ls-files', '--others', '--exclude-standard', '-z'], { nul: true, required: Boolean(base) }));
  return [...new Set(paths)].sort();
}

function manifestFailurePayload(repo, error) {
  return {
    schemaVersion: TEST_EVIDENCE_SCHEMA_VERSION,
    recordType: 'devrules-test-evidence-audit',
    generatedAt: new Date().toISOString(),
    repo,
    status: 'blocked',
    inventory: null,
    manifest: null,
    tests: [],
    issues: [{
      severity: 'error',
      code: error.code || 'invalid-test-evidence-manifest',
      message: error.message,
    }],
    summary: {
      assetCount: 0,
      testCount: 0,
      configCount: 0,
      fixtureCount: 0,
      snapshotCount: 0,
      goldenCount: 0,
      evidenceManifestCount: 0,
      classifications: {
        'legacy-unreviewed': 0,
        'partially-qualified': 0,
        'behavior-qualified': 0,
        challenged: 0,
      },
      changedTestCount: 0,
      errorCount: 1,
      warningCount: 0,
    },
  };
}

export async function executeTestingAudit(args) {
  let identity;
  try {
    identity = args.base ? readTestContinuityIdentity(args.repo, args.base) : null;
  } catch (error) {
    if (!(error instanceof TestEvidenceManifestError)) throw error;
    return { audit: manifestFailurePayload(args.repo, error), exitCode: 1 };
  }
  const discovered = args.base || args.changedPaths.length === 0
    ? discoverChangedPaths(args.repo, identity?.requestedBase || null)
    : [];
  let changedPaths = [...new Set([...discovered, ...args.changedPaths])];
  let audit;
  try {
    audit = await auditProjectTestEvidence(args.repo, {
      ...(args.manifestPath ? { manifestPath: args.manifestPath } : {}),
      changedPaths,
    });
  } catch (error) {
    if (!(error instanceof TestEvidenceManifestError)) throw error;
    return { audit: manifestFailurePayload(args.repo, error), exitCode: 1 };
  }
  if (args.allAsChanged) {
    changedPaths = audit.inventory.assets
      .filter((asset) => asset.category === 'test')
      .map((asset) => asset.path);
    audit = await auditProjectTestEvidence(args.repo, {
      inventory: audit.inventory,
      ...(args.manifestPath ? { manifestPath: args.manifestPath } : {}),
      changedPaths,
    });
  }
  try {
    audit = await applyTestEvidenceContinuity(audit, { base: args.base, identity });
  } catch (error) {
    if (!(error instanceof TestEvidenceManifestError)) throw error;
    return { audit: manifestFailurePayload(args.repo, error), exitCode: 1 };
  }
  return {
    audit,
    exitCode: args.strict && audit.status === 'blocked' ? 1 : 0,
  };
}

export async function runTestingCli(argv, options = {}) {
  const args = parseTestingArgs(argv);
  const command = options.command || 'devrules testing audit';
  const stdout = options.stdout || ((value) => process.stdout.write(value));
  if (args.help) {
    stdout(`${testingUsage(command)}\n`);
    return { audit: null, exitCode: 0 };
  }
  const result = await executeTestingAudit(args);
  stdout(args.json
    ? `${JSON.stringify(result.audit, null, 2)}\n`
    : `${formatTestEvidenceAudit(result.audit)}\n`);
  return result;
}
