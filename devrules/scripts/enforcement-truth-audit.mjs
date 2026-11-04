#!/usr/bin/env node
// CLI: node scripts/enforcement-truth-audit.mjs [--repo <root>] [--json] [--strict]
//
// Reconciles declared frontmatter enforcement with the compiled gate
// registry. --strict exits 1 when any document declares hard/gate but is
// text-only or compiled-empty (the "declared hard ≠ executed hard" gap).

import { auditEnforcementTruth } from './devrules-lib/enforcement-truth.mjs';

function parseArgs(argv) {
  const args = { repo: process.cwd(), json: false, strict: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--strict') args.strict = true;
    else if (a === '--repo') args.repo = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(64);
    }
  }
  return args;
}

function renderText(audit) {
  const lines = [];
  lines.push('# Enforcement Truth Audit');
  lines.push('');
  if (!audit.registryPresent) lines.push('WARNING: hooks/gate-registry.json unreadable — every document evaluates as text-only.');
  lines.push(
    `documents: ${audit.summary.total} | machine-claiming (hard/gate): ${audit.summary.machineClaiming} | gaps: ${audit.summary.gaps}`,
  );
  lines.push(
    `compiled: enforce=${audit.summary.byCompiled['compiled-enforce']} observe=${audit.summary.byCompiled['compiled-observe']} empty=${audit.summary.byCompiled['compiled-empty']} text-only=${audit.summary.byCompiled['text-only']}`,
  );
  lines.push('');
  const gaps = audit.documents.filter((d) => d.finding !== 'consistent');
  if (gaps.length) {
    lines.push('## Gaps (declared machine enforcement ≠ compiled reality)');
    for (const doc of gaps) {
      lines.push(`- ${doc.path}: declared=${doc.declared} compiled=${doc.compiledStatus} (${doc.finding})`);
    }
  } else {
    lines.push('No declared-vs-compiled gaps.');
  }
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('node scripts/enforcement-truth-audit.mjs [--repo <root>] [--json] [--strict]');
    process.exit(0);
  }
  const audit = auditEnforcementTruth({ root: args.repo });
  console.log(args.json ? JSON.stringify(audit, null, 2) : renderText(audit));
  if (args.strict && audit.summary.byFinding['declared-machine-enforced-but-not-compiled'] > 0) {
    process.exit(1);
  }
}

main();
