import fs from 'node:fs/promises';
import path from 'node:path';

import { resolveRepositoryChild } from './repository-path.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const FILES = {
  'docs/prd/README.md': '# PRD\n\nDefine users, jobs, scenarios, scope, exclusions, success criteria, and product risks.\n',
  'docs/execution-plan/README.md': '# Execution Plan\n\nMap PRD outcomes to architecture, milestones, dependencies, verification, and acceptance criteria.\n',
  'docs/acceptance/README.md': '# Product Acceptance\n\nKeep the PRD-to-release matrix, critical journeys, findings, and candidate-bound acceptance evidence here.\n',
  'docs/audit/README.md': '# Engineering Audit\n\nKeep the full-repository inventory, finding ledger, verification evidence, and local audit handoff here.\n',
  'docs/testflight/README.md': '# TestFlight And Device Evidence\n\n`state.json` is the release-control authority. Store redacted device-session receipts below this directory.\n',
  'docs/app-store/aso/README.md': '# ASO\n\nKeep reusable positioning research, locale intent maps, hypotheses, and experiments here. Release fields remain in each launch plan.\n',
  'docs/app-store/releases/README.md': '# App Store Release Candidates\n\nEach candidate owns one launch plan, assurance plans/receipts, review-risk package, and generated submission review pack.\n',
};

export async function runAppleProjectInitCommand(options = {}) {
  if (!options.repo) throw new Error('apple project init requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const files = { ...FILES };
  if (options['with-design-materials'] === true) {
    files['docs/design-materials/README.md'] = '# Design Materials\n\nStore product-owned visual authority, assets, references, and design decisions here.\n';
  }
  const actions = [];
  for (const [relative, content] of Object.entries(files)) {
    const resolved = await resolveRepositoryChild(repo, relative, { label: 'project documentation scaffold' });
    const exists = await fs.stat(resolved.target).then(() => true).catch(() => false);
    if (exists) {
      actions.push({ action: 'skip', path: resolved.normalized, reason: 'existing project-owned file is preserved' });
    } else {
      if (options.apply === true) await atomicWriteFile(resolved.target, content);
      actions.push({ action: options.apply ? 'write' : 'plan-write', path: resolved.normalized });
    }
  }
  return {
    schemaVersion: 1,
    command: 'apple project init',
    status: options.apply ? 'applied' : 'dry-run',
    repo,
    applied: options.apply === true,
    actions,
  };
}

export function renderAppleProjectInitResult(result) {
  return [
    `Apple project init: ${result.status}`,
    ...result.actions.map((action) => `- ${action.action}: ${action.path}${action.reason ? ` (${action.reason})` : ''}`),
  ].join('\n');
}
