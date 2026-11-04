import fs from 'node:fs/promises';
import path from 'node:path';

import {
  ASSURANCE_TRACKS,
  auditAssurancePlan,
  canonicalJson,
  createAssurancePlan,
} from './release-assurance.mjs';
import { resolveRepositoryChild } from './repository-path.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import { resolveGitCommit } from './apple-testflight-control-repository.mjs';

const CANDIDATE_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

export async function runReleaseAssuranceCommand(action, options = {}) {
  if (!['init', 'audit'].includes(action)) throw new Error(`unknown assurance action: ${action}`);
  if (!options.repo) throw new Error('assurance requires --repo <dir>');
  const repo = path.resolve(String(options.repo));
  const track = String(options.track || '');
  if (!ASSURANCE_TRACKS[track]) throw new Error(`assurance requires --track ${Object.keys(ASSURANCE_TRACKS).join('|')}`);
  const candidateId = String(options.candidate || options['candidate-id'] || '');
  if (!CANDIDATE_PATTERN.test(candidateId)) throw new Error('assurance requires a lowercase path-safe --candidate <id>');
  const planPath = String(options.plan || defaultPlanPath(candidateId, track));
  const planResolved = await resolveRepositoryChild(repo, planPath, { label: 'assurance plan' });
  const launchBinding = await readLaunchBinding(repo, candidateId);
  if (action === 'init') {
    const exists = await fs.stat(planResolved.target).then(() => true).catch(() => false);
    if (exists) return commandResult(action, options, repo, track, candidateId, planResolved.normalized, 'exists');
    const plan = createAssurancePlan({
      track,
      candidateId,
      sourceCommit: String(options['source-commit'] || launchBinding?.sourceCommit || resolveGitCommit(repo, 'HEAD')),
      displayName: String(options['display-name'] || path.basename(repo)),
    });
    if (launchBinding) {
      plan.candidate.marketingVersion = launchBinding.marketingVersion;
      plan.candidate.buildNumber = launchBinding.buildNumber;
    }
    if (options.apply === true) await atomicWriteFile(planResolved.target, canonicalJson(plan));
    return commandResult(action, options, repo, track, candidateId, planResolved.normalized, options.apply ? 'applied' : 'dry-run');
  }
  const plan = JSON.parse(await fs.readFile(planResolved.target, 'utf8'));
  if (plan.track !== track || plan.candidate?.candidateId !== candidateId) {
    throw new Error('assurance plan does not match --track and --candidate');
  }
  const audit = await auditAssurancePlan(plan, {
    repo,
    expectedCandidate: launchBinding,
  });
  const receiptPath = defaultReceiptPath(candidateId, track);
  const receiptResolved = await resolveRepositoryChild(repo, receiptPath, { label: 'assurance receipt' });
  if (action === 'audit' && options.apply === true) {
    await atomicWriteFile(receiptResolved.target, canonicalJson(audit.receipt));
  }
  return {
    schemaVersion: 1,
    command: `assurance ${action}`,
    status: audit.ok ? (options.apply ? 'applied' : 'passed') : 'blocked',
    repo,
    track,
    candidateId,
    plan: planResolved.normalized,
    receipt: receiptResolved.normalized,
    applied: options.apply === true,
    ...audit,
  };
}

async function readLaunchBinding(repo, candidateId) {
  const relative = `docs/app-store/releases/${candidateId}/launch-plan.json`;
  try {
    const resolved = await resolveRepositoryChild(repo, relative, {
      label: 'launch plan',
      mustExist: true,
      file: true,
    });
    const plan = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
    return {
      candidateId: plan.release?.candidateId || '',
      sourceCommit: plan.release?.source?.commit || '',
      marketingVersion: String(plan.release?.marketingVersion || ''),
      buildNumber: String(plan.release?.buildNumber || ''),
    };
  } catch (error) {
    if (error?.code === 'ENOENT' || /does not exist|missing/i.test(error.message)) return null;
    throw error;
  }
}

export function releaseAssuranceCommandFailed(action, result) {
  return action === 'audit' && result.ok !== true;
}

export function renderReleaseAssuranceResult(data) {
  const lines = [`Release assurance ${data.track}: ${data.status}`];
  if (data.plan) lines.push(`Plan: ${data.plan}`);
  if (data.receipt) lines.push(`Receipt: ${data.receipt}`);
  for (const error of data.errors || []) lines.push(`- ${error}`);
  return lines.join('\n');
}

function defaultPlanPath(candidateId, track) {
  return `docs/app-store/releases/${candidateId}/assurance/${track}-plan.json`;
}

function defaultReceiptPath(candidateId, track) {
  return `docs/app-store/releases/${candidateId}/assurance/${track}-receipt.json`;
}

function commandResult(action, options, repo, track, candidateId, plan, status) {
  return {
    schemaVersion: 1,
    command: `assurance ${action}`,
    status,
    repo,
    track,
    candidateId,
    plan,
    applied: options.apply === true,
  };
}
