#!/usr/bin/env node
import path from 'node:path';

import {
  inspectAuthorityConvergence,
  severityAtLeast,
} from './devrules-lib/authority-convergence.mjs';
import { defaultDeviceCommitLedgerPath } from './devrules-lib/device-commit-intake.mjs';

function parseArgs(argv) {
  const options = {
    repos: [], approvedWorktrees: [], approvedBranches: [],
    json: false, failOn: 'none', ledger: true,
  };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--repo') options.repos.push(path.resolve(String(values.shift() || '')));
    else if (token === '--declared-worktree') options.approvedWorktrees.push(path.resolve(String(values.shift() || '')));
    else if (token === '--declared-branch') options.approvedBranches.push(String(values.shift() || ''));
    else if (token === '--ledger') options.ledgerPath = path.resolve(String(values.shift() || ''));
    else if (token === '--no-ledger') options.ledger = false;
    else if (token === '--fail-on') options.failOn = String(values.shift() || 'none');
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!['none', 'advisory', 'violation', 'blocked'].includes(options.failOn)) {
    throw new Error(`--fail-on must be one of none, advisory, violation, blocked (received ${options.failOn})`);
  }
  if (!options.repos.length) options.repos.push(process.cwd());
  return options;
}

function usage() {
  return `authority-convergence.mjs

Usage:
  node scripts/authority-convergence.mjs [--repo <path>]... [--json]
    [--declared-worktree <path>]... [--declared-branch <name>]...
    [--ledger <path>|--no-ledger] [--fail-on none|advisory|violation|blocked]

Read-only convergence verdict for the mutable authority source: Git topology
against rules/git-topology-minimization.md, committed line-ending debt against
the repository's own .gitattributes declaration, and the deferred-episode
escalation recorded in the device commit ledger.

This command never mutates a repository. It reports; repair stays explicit.
Default exit status is 0 so that it is safe to observe before it is trusted as
a gate.`;
}

function render(report) {
  const lines = [];
  lines.push(`Authority convergence — ${report.repo}`);
  lines.push(`  verdict: ${report.severity}${report.publicationReadiness === 'hold' ? ' (remote publication: hold)' : ''}`);
  lines.push(`  topology: ${report.inventory.worktreeCount} worktree(s), ${report.inventory.branchCount} branch(es), `
    + `${report.inventory.stashCount} stash(es), inventory ${report.inventory.complete ? 'complete' : 'INCOMPLETE'}`);
  lines.push(`  line endings: ${report.lineEndings.files.length} committed file(s) resolved to LF still contain CRLF`
    + `${report.lineEndings.truncated ? ' (truncated)' : ''}`
    + `${report.lineEndings.excludedByAttributeCount ? `; ${report.lineEndings.excludedByAttributeCount} deliberately unnormalized file(s) excluded` : ''}`);
  lines.push(`  deferred authority: ${report.deferredAuthority.available
    ? report.deferredAuthority.publicationGate
    : 'ledger unavailable'}`);
  lines.push('');
  if (!report.findings.length) {
    lines.push('  No findings.');
  } else {
    for (const entry of report.findings) {
      lines.push(`  [${entry.severity}] ${entry.id}`);
      lines.push(`      subject: ${entry.subject}`);
      lines.push(`      reason: ${entry.reason}`);
      if (entry.evidence?.length) lines.push(`      evidence: ${entry.evidence.slice(0, 10).join(', ')}`);
      lines.push(`      action: ${entry.action}`);
    }
  }
  return lines.join('\n');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  const ledgerPath = options.ledger
    ? (options.ledgerPath || defaultDeviceCommitLedgerPath(options))
    : '';
  const reports = [];
  for (const repo of options.repos) {
    reports.push(await inspectAuthorityConvergence(repo, {
      approvedWorktrees: options.approvedWorktrees,
      approvedBranches: options.approvedBranches,
      ledgerPath,
      now: options.now,
    }));
  }
  if (options.json) {
    process.stdout.write(`${JSON.stringify(reports.length === 1 ? reports[0] : { schemaVersion: 1, reports }, null, 2)}\n`);
  } else {
    process.stdout.write(`${reports.map(render).join('\n\n')}\n`);
  }
  const breaching = reports.filter((report) => severityAtLeast(report.severity, options.failOn));
  if (options.failOn !== 'none' && breaching.length) {
    process.stderr.write(`authority convergence: ${breaching.length} repository(ies) at or above ${options.failOn}\n`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  process.stderr.write(`authority convergence: FAIL\n${error.stack || error.message}\n`);
  process.exitCode = 1;
});
