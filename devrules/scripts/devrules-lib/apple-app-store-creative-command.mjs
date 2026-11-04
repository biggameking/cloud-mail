import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { auditCreativePlan, renderCreativeAuditMarkdown } from './apple-app-store-creative-plan.mjs';
import { canonicalJson, inspectRepositorySnapshot, resolveRepoPath } from './apple-app-store-launch.mjs';
import { atomicWriteFile } from './safe-files.mjs';

const CAMPAIGN_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

function optionString(options, ...keys) {
  for (const key of keys) if (typeof options[key] === 'string' && options[key]) return options[key];
  return '';
}

function planPath(campaignId) {
  return `docs/app-store/creative/${campaignId}/creative-plan.json`;
}

async function pathKind(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  if (!stat) return 'missing';
  if (stat.isDirectory()) return 'directory';
  if (stat.isFile()) return 'file';
  return 'other';
}

async function loadPlan(repo, options) {
  const campaign = optionString(options, 'campaign', 'campaign-id');
  if (campaign && !CAMPAIGN_PATTERN.test(campaign)) throw new Error('apple creative campaign ID is invalid');
  const requested = optionString(options, 'plan') || (campaign ? planPath(campaign) : '');
  if (!requested) throw new Error('apple creative requires --plan <path> or --campaign <id>');
  const resolved = await resolveRepoPath(repo, requested, { label: 'creative plan', mustExist: true, file: true });
  const plan = JSON.parse(await fs.readFile(resolved.target, 'utf8'));
  if (campaign && plan.campaign?.id !== campaign) throw new Error(`creative plan campaign ${plan.campaign?.id || 'unknown'} does not match --campaign ${campaign}`);
  return { plan, relative: resolved.normalized, absolute: resolved.target };
}

async function commandInit(repo, options) {
  const campaign = optionString(options, 'campaign', 'campaign-id');
  if (!CAMPAIGN_PATTERN.test(campaign)) throw new Error('apple creative init requires a valid --campaign <id>');
  const requested = optionString(options, 'plan') || planPath(campaign);
  const resolved = await resolveRepoPath(repo, requested, { label: 'creative plan' });
  if (await pathKind(resolved.target) !== 'missing') {
    return { schemaVersion: 1, command: 'apple creative init', status: 'exists', repo, plan: resolved.normalized, actions: [{ action: 'skip', path: resolved.normalized, reason: 'plan already exists; never overwritten' }] };
  }
  const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
  const templateRoot = path.resolve(path.join(moduleDirectory, '..', '..'));
  const templatePath = path.join(templateRoot, 'templates', 'ops', 'apple-app-store-product-page-creative', 'creative-plan.template.json');
  const plan = JSON.parse(await fs.readFile(templatePath, 'utf8'));
  const displayName = optionString(options, 'display-name') || path.basename(repo);
  plan.project.id = optionString(options, 'project-id') || displayName.toLowerCase().replace(/[^a-z0-9._:-]+/g, '-');
  plan.project.displayName = displayName;
  plan.campaign.id = campaign;
  plan.campaign.locale = optionString(options, 'locale') || 'en-US';
  plan.campaign.deviceClass = optionString(options, 'device-class') || 'iphone-6.9';
  const snapshot = await inspectRepositorySnapshot(repo, { planPath: resolved.normalized });
  plan.campaign.baseline.sourceCommit = snapshot.head || '';
  if (options.apply) await atomicWriteFile(resolved.target, canonicalJson(plan));
  return { schemaVersion: 1, command: 'apple creative init', status: options.apply ? 'applied' : 'dry-run', repo, plan: resolved.normalized, actions: [{ action: options.apply ? 'write' : 'plan-write', path: resolved.normalized }] };
}

async function commandAudit(repo, options) {
  const loaded = await loadPlan(repo, options);
  const stage = optionString(options, 'stage') || 'preflight';
  const audit = await auditCreativePlan(loaded.plan, { repo, stage });
  return { schemaVersion: 1, command: 'apple creative audit', status: audit.status, repo, plan: loaded.relative, audit };
}

async function commandRender(repo, options) {
  const loaded = await loadPlan(repo, options);
  const stage = optionString(options, 'stage') || 'preflight';
  const audit = await auditCreativePlan(loaded.plan, { repo, stage });
  const prefix = `docs/app-store/creative/${loaded.plan.campaign.id}/generated`;
  const jsonPath = await resolveRepoPath(repo, `${prefix}/creative-audit.json`, { label: 'creative audit JSON' });
  const markdownPath = await resolveRepoPath(repo, `${prefix}/creative-audit.md`, { label: 'creative audit Markdown' });
  if (options.apply) {
    await atomicWriteFile(jsonPath.target, canonicalJson(audit));
    await atomicWriteFile(markdownPath.target, renderCreativeAuditMarkdown(loaded.plan, audit));
  }
  return {
    schemaVersion: 1,
    command: 'apple creative render',
    status: options.apply ? audit.status : `dry-run-${audit.status}`,
    repo,
    plan: loaded.relative,
    audit,
    actions: [jsonPath.normalized, markdownPath.normalized].map((entry) => ({ action: options.apply ? 'write' : 'plan-write', path: entry })),
  };
}

export async function runAppleAppStoreCreativeCommand(action, options = {}) {
  if (!options.repo) throw new Error(`apple creative ${action} requires --repo <dir>`);
  const repo = await fs.realpath(path.resolve(String(options.repo)));
  if (await pathKind(repo) !== 'directory') throw new Error(`apple creative repo is not a directory: ${repo}`);
  if (action === 'init') return commandInit(repo, options);
  if (action === 'audit') return commandAudit(repo, options);
  if (action === 'render') return commandRender(repo, options);
  throw new Error(`unknown apple creative action: ${action}`);
}

export function appleAppStoreCreativeCommandFailed(action, result) {
  const capturePending = result.audit?.stage === 'capture'
    && ['capture-needed', 'dry-run-capture-needed'].includes(result.status);
  return ['audit', 'render'].includes(action)
    && !['passed', 'dry-run-passed'].includes(result.status)
    && !capturePending;
}

export function renderAppleAppStoreCreativeResult(result) {
  const lines = [
    `Apple creative ${result.command.split(' ').at(-1)}: ${result.status}`,
    `Repository: ${result.repo}`,
    `Plan: ${result.plan}`,
  ];
  if (result.audit) lines.push(`Findings: ${result.audit.summary.errors} error(s), ${result.audit.summary.warnings} warning(s)`);
  for (const action of result.actions || []) lines.push(`- ${action.action}: ${action.path}${action.reason ? ` (${action.reason})` : ''}`);
  return lines.join('\n');
}
