#!/usr/bin/env node
// CLI: node scripts/release-retention.mjs [--json] [--apply]
//          [--installs-dir PATH] [--runtime-config PATH]
//          [--keep-newest N] [--quarantine-days N] [--releases-only]
//
// Dry-run by default: prints the retention plan and reclaims nothing.
// --apply deletes only after every fail-closed guard passes.

import {
  applyRetentionPlan,
  computeRetentionPlan,
  validatePlanGuards,
  DEFAULT_KEEP_NEWEST,
  DEFAULT_QUARANTINE_DAYS,
  retentionInstallRoot,
} from './devrules-lib/release-retention.mjs';
import { defaultRuntimeConfigPath } from './devrules-lib/runtime-location.mjs';

function parseArgs(argv) {
  const args = {
    json: false,
    apply: false,
    installsDir: null,
    runtimeConfig: null,
    keepNewest: DEFAULT_KEEP_NEWEST,
    quarantineDays: DEFAULT_QUARANTINE_DAYS,
    pruneQuarantine: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--apply') args.apply = true;
    else if (a === '--installs-dir') args.installsDir = argv[++i];
    else if (a === '--runtime-config') args.runtimeConfig = argv[++i];
    else if (a === '--keep-newest') args.keepNewest = Number(argv[++i]);
    else if (a === '--quarantine-days') args.quarantineDays = Number(argv[++i]);
    else if (a === '--releases-only') args.pruneQuarantine = false;
    else if (a === '--help' || a === '-h') args.help = true;
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(64);
    }
  }
  return args;
}

const DEFAULT_INSTALLS_DIR = `${process.env.HOME}/.local/share/devrules`;

function fmtBytes(bytes) {
  if (bytes >= 1 << 30) return `${(bytes / (1 << 30)).toFixed(2)} GB`;
  if (bytes >= 1 << 20) return `${(bytes / (1 << 20)).toFixed(1)} MB`;
  if (bytes >= 1 << 10) return `${(bytes / (1 << 10)).toFixed(1)} KB`;
  return `${bytes} B`;
}

function renderText(plan, applied) {
  const lines = [];
  lines.push(`# Release & Quarantine Retention ${applied ? 'APPLY RESULT' : 'PLAN (dry-run)'}`);
  lines.push('');
  lines.push(`installsDir: ${plan.installsDir}`);
  lines.push(
    `policy: keep newest ${plan.policy.keepNewest} releases + active ` +
      `(${plan.releases.activeRelease ?? 'unknown'}); quarantine ${plan.policy.pruneQuarantine ? `rotation ${plan.policy.quarantineDays} days` : 'preserved'}`,
  );
  if (!plan.releases.activeRelease) lines.push('apply blocked: active release could not be verified from runtime config');
  lines.push('');
  lines.push(`## releases/ — keep ${plan.releases.keep.length}, delete ${plan.releases.delete.length}, skip ${plan.releases.skipped.length}`);
  lines.push(`reclaimable: ${fmtBytes(plan.releases.totalDeleteBytes)}`);
  for (const item of plan.releases.delete.slice(0, 15)) {
    lines.push(`  - ${item.name}  ${fmtBytes(item.sizeBytes)}`);
  }
  if (plan.releases.delete.length > 15) {
    lines.push(`  … and ${plan.releases.delete.length - 15} more`);
  }
  if (plan.releases.skipped.length > 0) {
    lines.push(`skipped (never deleted): ${plan.releases.skipped.map((s) => s.name).join(', ')}`);
  }
  lines.push('');
  if (plan.policy.pruneQuarantine === false) {
    lines.push('## quarantine/ — preserved without scanning');
  } else if (!plan.quarantine.present) {
    lines.push('## quarantine/ — not present');
  } else {
    lines.push(
      `## quarantine/ — keep ${plan.quarantine.keep.length}, delete ${plan.quarantine.delete.length}`,
    );
    lines.push(`reclaimable: ${fmtBytes(plan.quarantine.totalDeleteBytes)}`);
  }
  if (applied) {
    lines.push('');
    if (applied.ok) {
      lines.push(
        `APPLIED: deleted ${applied.deletedReleases.length} releases + ` +
          `${applied.deletedQuarantine.length} quarantine entries; freed ${fmtBytes(applied.freedBytes)}`,
      );
    } else {
      lines.push(`APPLY FAILED: ${applied.reason}`);
      if (applied.violations) {
        for (const v of applied.violations) lines.push(`  guard: ${v.reason} @ ${v.path}`);
      }
      if (applied.deletedReleases.length + applied.deletedQuarantine.length > 0) {
        lines.push(
          `partial deletions before failure: ${[...applied.deletedReleases, ...applied.deletedQuarantine].join(', ')}`,
        );
      }
    }
  } else {
    lines.push('');
    lines.push('dry-run only — re-run with --apply to delete the candidates above.');
  }
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      'node scripts/release-retention.mjs [--json] [--apply] [--installs-dir PATH] ' +
        '[--runtime-config PATH] [--keep-newest N] [--quarantine-days N] [--releases-only]',
    );
    process.exit(0);
  }
  if (!Number.isInteger(args.keepNewest) || args.keepNewest < 1) {
    console.error('--keep-newest must be a positive integer');
    process.exit(64);
  }
  if (!Number.isInteger(args.quarantineDays) || args.quarantineDays < 1) {
    console.error('--quarantine-days must be a positive integer');
    process.exit(64);
  }

  const runtimeConfigPath = args.runtimeConfig ?? defaultRuntimeConfigPath();
  const plan = computeRetentionPlan({
    installsDir: args.installsDir ?? retentionInstallRoot(runtimeConfigPath, DEFAULT_INSTALLS_DIR),
    runtimeConfigPath,
    keepNewest: args.keepNewest,
    quarantineDays: args.quarantineDays,
    pruneQuarantine: args.pruneQuarantine,
  });
  if (!plan.ok) {
    console.error(`cannot compute plan: ${plan.reason}`);
    process.exit(65);
  }

  let applied = null;
  if (args.apply) {
    applied = applyRetentionPlan(plan);
  } else {
    const guards = validatePlanGuards(plan);
    if (!guards.ok && guards.violations.some((v) => v.reason !== 'active-release-unverified')) {
      console.error(`plan violates guards; refusing even to recommend apply: ${JSON.stringify(guards.violations)}`);
      process.exit(65);
    }
  }

  if (args.json) {
    console.log(JSON.stringify({ plan, applied }, null, 2));
  } else {
    console.log(renderText(plan, applied));
  }
  if (applied && !applied.ok) process.exit(1);
}

main();
