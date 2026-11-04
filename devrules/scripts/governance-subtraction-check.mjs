#!/usr/bin/env node
// CLI: node scripts/governance-subtraction-check.mjs [--base <ref>] [--head <ref>]
//        [--allow-net-add <reason>] [--json]
//
// Subtraction-ritual guard for the governance corpus (rules/ + workflows/).
// The 2026-09 analysis found the corpus only ever grows: 223 assets added
// across history vs 1 retired, with zero deprecations. This check makes net
// growth a deliberate, justified act instead of the default:
//
//   net additions (added - removed) > 0  →  FAIL unless --allow-net-add
//   <reason> is given (the reason is echoed into the report for review).
//   Retirements and balanced changes pass unconditionally.
//
// Also reports maturity-metadata coverage (files lacking review_after) as an
// advisory — the decay mechanism cannot work on documents without dates.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GOVERNANCE_AREAS = ['rules/', 'workflows/'];

function parseArgs(argv) {
  const args = { base: 'origin/main', head: 'HEAD', json: false, allowNetAdd: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--head') args.head = argv[++i];
    else if (a === '--allow-net-add') args.allowNetAdd = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(64);
    }
  }
  return args;
}

export function gitDiffNameStatus(repo, base, head) {
  const output = execFileSync(
    'git',
    ['-C', repo, 'diff', '--name-status', '--find-renames', `${base}...${head}`, '--', ...GOVERNANCE_AREAS],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  return output.trim().split('\n').filter(Boolean).map((line) => {
    const [status, ...paths] = line.split('\t');
    return { status: status[0], path: paths.at(-1) };
  });
}

export function evaluateSubtraction(changes, allowNetAdd) {
  const added = changes.filter((c) => c.status === 'A').map((c) => c.path);
  const removed = changes.filter((c) => c.status === 'D').map((c) => c.path);
  const modified = changes.filter((c) => !['A', 'D'].includes(c.status)).map((c) => c.path);
  const netAdd = added.length - removed.length;
  const allowed = netAdd <= 0 || typeof allowNetAdd === 'string';
  return {
    pass: allowed,
    added,
    removed,
    modified,
    netAdd,
    overrideReason: typeof allowNetAdd === 'string' ? allowNetAdd : null,
    rule: netAdd <= 0
      ? 'balanced-or-subtractive: pass unconditionally'
      : allowed
        ? 'net-growth justified by explicit override (reviewable in output)'
        : 'net-growth requires --allow-net-add <reason> or an equal number of retirements',
  };
}

function maturityCoverage(repo, head) {
  const listing = execFileSync(
    'git',
    ['-C', repo, 'ls-tree', '-r', '--name-only', head, '--', ...GOVERNANCE_AREAS],
    { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
  );
  const docs = listing.trim().split('\n').filter((p) => p.endsWith('.md') && !p.endsWith('README.md'));
  let withReviewAfter = 0;
  for (const doc of docs) {
    const content = execFileSync('git', ['-C', repo, 'show', `${head}:${doc}`], {
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
    });
    if (/^review_after:\s*\S+/m.test(content)) withReviewAfter += 1;
  }
  return { documents: docs.length, withReviewAfter, missingReviewAfter: docs.length - withReviewAfter };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('node scripts/governance-subtraction-check.mjs [--base <ref>] [--head <ref>] [--allow-net-add <reason>] [--json]');
    process.exit(0);
  }
  const repo = process.cwd();
  const changes = gitDiffNameStatus(repo, args.base, args.head);
  const result = evaluateSubtraction(changes, args.allowNetAdd);
  const coverage = maturityCoverage(repo, args.head);
  const report = { ...result, maturityCoverage: coverage };
  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`# Governance Subtraction Check: ${result.pass ? 'PASS' : 'FAIL'}`);
    console.log(`added=${result.added.length} removed=${result.removed.length} modified=${result.modified.length} net=${result.netAdd > 0 ? '+' : ''}${result.netAdd}`);
    console.log(`rule: ${result.rule}`);
    if (result.overrideReason) console.log(`override reason: ${result.overrideReason}`);
    for (const p of result.added) console.log(`  + ${p}`);
    for (const p of result.removed) console.log(`  - ${p}`);
    console.log(
      `maturity coverage: ${coverage.withReviewAfter}/${coverage.documents} governance docs carry review_after (${coverage.missingReviewAfter} missing — decay mechanism cannot act on them)`,
    );
  }
  if (!result.pass) process.exit(1);
}

const isDirectRun = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(new URL(import.meta.url)));
if (isDirectRun) main();
