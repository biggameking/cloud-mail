import fs from 'node:fs/promises';
import path from 'node:path';

import {
  auditReviewRiskPlan,
  buildReviewRiskArtifacts,
  createReviewRiskPlan,
  publicReviewRiskReceipt,
  scanReviewRiskFacts,
  validateReviewRiskPlan,
} from './apple-app-review-risk.mjs';
import {
  canonicalJson,
  inspectRepositorySnapshot,
  resolveRepoPath,
  sha256,
} from './apple-app-store-launch.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const CANDIDATE_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

function optionString(options, ...keys) {
  for (const key of keys) {
    if (typeof options[key] === 'string' && options[key]) return options[key];
  }
  return '';
}

function planPath(candidateId) {
  return `docs/app-store/releases/${candidateId}/review-risk-plan.json`;
}

function generatedPrefix(candidateId) {
  return `docs/app-store/releases/${candidateId}/review-risk/generated`;
}

async function pathKind(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  if (!stat) return 'missing';
  if (stat.isDirectory()) return 'directory';
  if (stat.isFile()) return 'file';
  if (stat.isSymbolicLink()) return 'symlink';
  return 'other';
}

async function loadPlan(repo, options) {
  const candidate = optionString(options, 'candidate', 'candidate-id');
  if (candidate && !CANDIDATE_PATTERN.test(candidate)) throw new Error('review-risk candidate ID is invalid');
  const requested = optionString(options, 'plan') || (candidate ? planPath(candidate) : '');
  if (!requested) throw new Error('apple review-risk requires --plan <path> or --candidate <id>');
  const resolved = await resolveRepoPath(repo, requested, {
    label: 'review-risk plan',
    mustExist: true,
    file: true,
  });
  const plan = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
  await validateReviewRiskPlan(plan);
  if (candidate && plan.release.candidateId !== candidate) {
    throw new Error(`review-risk plan candidate ${plan.release.candidateId} does not match --candidate ${candidate}`);
  }
  return { plan, relative: resolved.normalized, absolute: resolved.target };
}

async function writeArtifacts(repo, candidate, artifacts, apply, artifactSet) {
  const prefix = generatedPrefix(candidate);
  const actions = [];
  const hashes = {};
  for (const [relative, content] of artifacts) {
    const resolved = await resolveRepoPath(repo, `${prefix}/${relative}`, {
      label: 'review-risk generated artifact',
    });
    if (apply) await atomicWriteFile(resolved.target, content);
    hashes[relative] = sha256(content);
    actions.push({ action: apply ? 'write' : 'plan-write', path: resolved.normalized });
  }
  const stateRelative = `${prefix}/.devrules-review-risk-generated.json`;
  const stateResolved = await resolveRepoPath(repo, stateRelative, {
    label: 'review-risk generated state',
  });
  const state = canonicalJson({
    schemaVersion: 1,
    recordType: 'apple-app-review-risk-generated-state',
    artifactSet,
    candidateId: candidate,
    files: hashes,
  });
  if (apply) await atomicWriteFile(stateResolved.target, state);
  actions.push({ action: apply ? 'write' : 'plan-write', path: stateResolved.normalized });
  return { status: apply ? 'applied' : 'dry-run', prefix, actions };
}

async function commandInit(repo, options) {
  const candidate = optionString(options, 'candidate', 'candidate-id');
  if (!CANDIDATE_PATTERN.test(candidate)) throw new Error('apple review-risk init requires a valid --candidate <id>');
  const requested = optionString(options, 'plan') || planPath(candidate);
  const resolved = await resolveRepoPath(repo, requested, { label: 'review-risk plan' });
  if (await pathKind(resolved.target) !== 'missing') {
    return {
      schemaVersion: 1,
      command: 'apple review-risk init',
      status: 'exists',
      repo,
      plan: resolved.normalized,
      actions: [{ action: 'skip', path: resolved.normalized, reason: 'plan already exists; never overwritten' }],
    };
  }
  const displayName = optionString(options, 'display-name') || path.basename(repo);
  const projectId = optionString(options, 'project-id')
    || displayName.toLowerCase().replace(/[^a-z0-9._:-]+/g, '-');
  const snapshot = await inspectRepositorySnapshot(repo, { planPath: resolved.normalized });
  const plan = await createReviewRiskPlan({
    projectId,
    displayName,
    candidateId: candidate,
    sourceCommit: snapshot.head || '',
  });
  if (options.apply) await atomicWriteFile(resolved.target, canonicalJson(plan));
  return {
    schemaVersion: 1,
    command: 'apple review-risk init',
    status: options.apply ? 'applied' : 'dry-run',
    repo,
    plan: resolved.normalized,
    actions: [{ action: options.apply ? 'write' : 'plan-write', path: resolved.normalized }],
  };
}

async function commandScan(repo, options) {
  const loaded = await loadPlan(repo, options);
  const scan = await scanReviewRiskFacts(repo);
  const artifacts = new Map([
    ['discovered-facts.json', canonicalJson(scan)],
    ['sdk-inventory.json', canonicalJson(scan.inventory.sdk)],
  ]);
  const write = await writeArtifacts(
    repo,
    loaded.plan.release.candidateId,
    artifacts,
    options.apply === true,
    'scan',
  );
  return {
    schemaVersion: 1,
    command: 'apple review-risk scan',
    status: write.status,
    repo,
    plan: loaded.relative,
    scan,
    write,
  };
}

async function runAudit(repo, options) {
  const loaded = await loadPlan(repo, options);
  const stage = optionString(options, 'stage') || 'baseline';
  const scan = await scanReviewRiskFacts(repo);
  const audit = await auditReviewRiskPlan(loaded.plan, {
    repo,
    stage,
    scan,
    planPath: loaded.relative,
  });
  return { loaded, audit };
}

async function commandRender(repo, options) {
  const { loaded, audit } = await runAudit(repo, options);
  const artifacts = buildReviewRiskArtifacts(audit);
  const write = await writeArtifacts(
    repo,
    loaded.plan.release.candidateId,
    artifacts,
    options.apply === true,
    'render',
  );
  return {
    schemaVersion: 1,
    command: 'apple review-risk render',
    status: write.status === 'applied' ? audit.status : `dry-run-${audit.status}`,
    repo,
    plan: loaded.relative,
    audit,
    receipt: publicReviewRiskReceipt(audit),
    write,
  };
}

async function commandAudit(repo, options) {
  const { loaded, audit } = await runAudit(repo, options);
  return {
    schemaVersion: 1,
    command: 'apple review-risk audit',
    status: audit.status,
    repo,
    plan: loaded.relative,
    audit,
    receipt: publicReviewRiskReceipt(audit),
  };
}

export async function runAppleAppReviewRiskCommand(action, options = {}) {
  if (!options.repo) throw new Error(`apple review-risk ${action} requires --repo <dir>`);
  if (Object.hasOwn(options, 'today')) throw new Error('apple review-risk --today is not supported');
  const repo = path.resolve(String(options.repo));
  if (await pathKind(repo) !== 'directory') throw new Error(`apple review-risk repo is not a directory: ${repo}`);
  const realRepo = await fs.realpath(repo);
  if (action === 'init') return commandInit(realRepo, options);
  if (action === 'scan') return commandScan(realRepo, options);
  if (action === 'render') return commandRender(realRepo, options);
  if (action === 'audit') return commandAudit(realRepo, options);
  throw new Error(`unknown apple review-risk action: ${action}`);
}

export function appleAppReviewRiskCommandFailed(action, result) {
  return action === 'audit' && result.status !== 'passed';
}

export function renderAppleAppReviewRiskResult(result) {
  const lines = [
    `Apple review-risk ${result.command.split(' ').at(-1)}: ${result.status}`,
    `Repository: ${result.repo}`,
  ];
  if (result.plan) lines.push(`Plan: ${result.plan}`);
  if (result.audit) {
    lines.push(`Stage: ${result.audit.stage}`);
    lines.push(`Fingerprint: ${result.audit.fingerprint}`);
    lines.push(
      `Controls: ${result.audit.summary.passed} passed, ${result.audit.summary.blocked} blocked, `
      + `${result.audit.summary.unresolved} unresolved, ${result.audit.summary.notApplicable} N/A`,
    );
    for (const finding of result.audit.findings.slice(0, 20)) {
      lines.push(`- ${finding.controlId} ${finding.status}: ${finding.title}`);
    }
    if (result.audit.findings.length > 20) {
      lines.push(`- ... ${result.audit.findings.length - 20} more findings in JSON/receipt`);
    }
  }
  for (const action of result.actions || result.write?.actions || []) {
    lines.push(`- ${action.action}: ${action.path}${action.reason ? ` (${action.reason})` : ''}`);
  }
  return lines.join('\n');
}
