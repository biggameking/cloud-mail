import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  auditAppleLaunchPlan,
  buildLaunchArtifacts,
  canonicalJson,
  createAppleLaunchPlan,
  inspectRepositorySnapshot,
  resolveRepoPath,
  sha256,
} from './apple-app-store-launch.mjs';
import {
  expectedLaunchRenderFiles,
  inspectGeneratedPackage,
  launchInputFingerprint,
  writeGeneratedArtifacts,
} from './apple-app-store-launch-generated.mjs';
import { scanAppleProjectFacts } from './apple-app-store-launch-project-facts.mjs';
import { validateLaunchPlanSchema } from './apple-app-store-launch-schema.mjs';
import {
  TEMPLATE_SYNC_DIRS,
  TEMPLATE_SYNC_ROOT_FILES,
} from './repo-init-audit.mjs';
import { atomicWriteFile } from './safe-files.mjs';
import { syncTemplateRepository } from './template-sync.mjs';
import { inspectLaunchAssurance } from './apple-app-store-launch-assurance.mjs';
import { buildAppleLaunchExecutionResult } from './apple-app-store-launch-execution.mjs';

const CANDIDATE_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const DEFAULT_LAUNCH_TEMPLATE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

async function pathKind(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  if (!stat) return 'missing';
  if (stat.isSymbolicLink()) return 'symlink';
  if (stat.isFile()) return 'file';
  if (stat.isDirectory()) return 'directory';
  return 'other';
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function inspectReviewRiskReceipt(repo, candidateId) {
  const prefix = `docs/app-store/releases/${candidateId}/review-risk/generated`;
  const receiptRelative = `${prefix}/review-risk-receipt.json`;
  const stateRelative = `${prefix}/.devrules-review-risk-generated.json`;
  const receiptResolved = await resolveRepoPath(repo, receiptRelative, {
    label: 'review-risk receipt',
  });
  const stateResolved = await resolveRepoPath(repo, stateRelative, {
    label: 'review-risk generated state',
  });
  const receiptKind = await pathKind(receiptResolved.target);
  const stateKind = await pathKind(stateResolved.target);
  if (receiptKind === 'missing' || stateKind === 'missing') {
    return {
      status: 'missing',
      receipt: null,
      path: receiptRelative,
      issues: ['rendered review-risk receipt and provenance state are required'],
    };
  }
  if (receiptKind !== 'file' || stateKind !== 'file') {
    return {
      status: 'invalid',
      receipt: null,
      path: receiptRelative,
      issues: [`review-risk receipt/state must be files (receipt=${receiptKind}, state=${stateKind})`],
    };
  }
  try {
    const [receiptBytes, state] = await Promise.all([
      fs.readFile(receiptResolved.target),
      readJson(stateResolved.target),
    ]);
    const receipt = JSON.parse(receiptBytes.toString('utf8'));
    const expectedHash = state?.files?.['review-risk-receipt.json'];
    const issues = [];
    if (
      state?.schemaVersion !== 1
      || state?.recordType !== 'apple-app-review-risk-generated-state'
      || state?.artifactSet !== 'render'
      || state?.candidateId !== candidateId
    ) {
      issues.push('review-risk generated state is not a complete render for this candidate');
    }
    if (!expectedHash || sha256(receiptBytes) !== expectedHash) {
      issues.push('review-risk receipt changed after generation');
    }
    return {
      status: issues.length ? 'invalid' : 'verified',
      receipt,
      path: receiptRelative,
      issues,
    };
  } catch (error) {
    return {
      status: 'invalid',
      receipt: null,
      path: receiptRelative,
      issues: [error.message],
    };
  }
}

function stableLaunchSyncAction(action) {
  return {
    action: action.action,
    path: action.templatePath ? `devrules/${action.templatePath}` : 'devrules',
    reason: action.reason,
    ...(action.moduleId ? { moduleId: action.moduleId } : {}),
    ...(action.sourceOwnership ? { sourceOwnership: action.sourceOwnership } : {}),
    ...(action.mode ? { mode: action.mode } : {}),
  };
}

function optionString(options, ...keys) {
  for (const key of keys) {
    if (typeof options[key] === 'string' && options[key]) return options[key];
  }
  return '';
}

function generatedPrefix(candidateId) {
  return `docs/app-store/releases/${candidateId}/generated`;
}

function defaultPlanPath(candidateId) {
  return `docs/app-store/releases/${candidateId}/launch-plan.json`;
}

async function loadPlan(repo, options) {
  const requestedCandidate = optionString(options, 'candidate', 'candidate-id');
  if (requestedCandidate && !CANDIDATE_PATTERN.test(requestedCandidate)) {
    throw new Error('apple launch candidate must be a stable lowercase path-safe id');
  }
  const requested = optionString(options, 'plan') || (
    requestedCandidate
      ? defaultPlanPath(requestedCandidate)
      : ''
  );
  if (!requested) throw new Error('apple launch requires --plan <path> or --candidate <id>');
  const resolved = await resolveRepoPath(repo, requested, {
    label: 'launch plan',
    mustExist: true,
    file: true,
  });
  const plan = await readJson(resolved.target);
  await validateLaunchPlanSchema(plan);
  if (requestedCandidate && plan.release?.candidateId !== requestedCandidate) {
    throw new Error(`launch plan candidate ${plan.release?.candidateId || 'missing'} does not match --candidate ${requestedCandidate}`);
  }
  return { plan, planPath: resolved.normalized, absolutePlanPath: resolved.target };
}

async function inspectLaunchControlPlane(repo, templateRoot = DEFAULT_LAUNCH_TEMPLATE_ROOT) {
  try {
    const preflight = await syncTemplateRepository({
      repoPath: repo,
      templateRoot,
      directoryNames: TEMPLATE_SYNC_DIRS,
      rootFiles: TEMPLATE_SYNC_ROOT_FILES,
      apply: false,
    });
    const source = preflight.source || {};
    const pendingActions = (preflight.actions || [])
      .filter((action) => action.action !== 'skip')
      .map(stableLaunchSyncAction);
    const conflicts = (preflight.conflicts || []).map(stableLaunchSyncAction);
    const projectConverged = (
      preflight.blocked !== true
      && pendingActions.length === 0
      && conflicts.length === 0
    );
    const authoritative = source.authoritative === true;
    return {
      schemaVersion: 1,
      recordType: 'apple-app-store-launch-control-plane',
      status: authoritative && projectConverged ? 'verified' : 'blocked',
      template: {
        status: authoritative ? 'verified' : 'blocked',
        authoritative,
        published: source.published === true,
        id: source.templateId || '',
        version: source.version || '',
        revision: source.revision ?? 0,
        commit: source.commit || '',
        tagName: source.tagName || '',
      },
      projectConverged,
      conflicts,
      pendingActions,
      sourceIssues: preflight.transitionErrors || [],
    };
  } catch (error) {
    return {
      schemaVersion: 1,
      recordType: 'apple-app-store-launch-control-plane',
      status: 'blocked',
      template: {
        status: 'blocked',
        authoritative: false,
        published: false,
        id: '',
        version: '',
        revision: 0,
        commit: '',
        tagName: '',
      },
      projectConverged: false,
      conflicts: [{ reason: error.message }],
      pendingActions: [],
      sourceIssues: [error.message],
    };
  }
}

async function commandInit(repo, options) {
  const candidateId = optionString(options, 'candidate', 'candidate-id');
  if (!candidateId) throw new Error('apple launch init requires --candidate <id>');
  if (!CANDIDATE_PATTERN.test(candidateId)) {
    throw new Error('apple launch candidate must be a stable lowercase path-safe id');
  }
  const planRelative = optionString(options, 'plan') || defaultPlanPath(candidateId);
  const resolved = await resolveRepoPath(repo, planRelative, { label: 'launch plan' });
  const existingKind = await pathKind(resolved.target);
  if (existingKind !== 'missing') {
    return {
      schemaVersion: 1,
      command: 'apple launch init',
      status: 'exists',
      apply: options.apply === true,
      repo, candidateId,
      plan: resolved.normalized,
      actions: [{
        action: 'skip',
        path: resolved.normalized,
        reason: 'launch plan already exists; never overwritten',
      }],
    };
  }
  const displayName = optionString(options, 'display-name') || path.basename(repo);
  const projectId = optionString(options, 'project-id')
    || displayName.toLowerCase().replace(/[^a-z0-9._:-]+/g, '-');
  const plan = createAppleLaunchPlan({ projectId, displayName, candidateId });
  const snapshot = await inspectRepositorySnapshot(repo, { planPath: resolved.normalized });
  if (snapshot.available) {
    plan.release.source.commit = snapshot.head;
    plan.release.source.clean = snapshot.clean;
  }
  const content = canonicalJson(plan);
  if (options.apply === true) await atomicWriteFile(resolved.target, content);
  return {
    schemaVersion: 1,
    command: 'apple launch init',
    status: options.apply === true ? 'applied' : 'dry-run',
    apply: options.apply === true,
    repo, candidateId,
    plan: resolved.normalized,
    actions: [{
      action: options.apply === true ? 'write' : 'plan-write',
      path: resolved.normalized,
    }],
  };
}

async function collectLaunchInputs(repo, loaded, templateRoot = DEFAULT_LAUNCH_TEMPLATE_ROOT) {
  const candidateId = loaded.plan.release?.candidateId || '';
  const generated = generatedPrefix(candidateId);
  const facts = await scanAppleProjectFacts(repo, {
    planPath: loaded.planPath,
    generatedPrefix: generated,
    target: loaded.plan.release?.source?.target || '',
    configuration: loaded.plan.release?.source?.configuration || '',
  });
  const controlPlane = await inspectLaunchControlPlane(repo, templateRoot);
  const reviewRisk = await inspectReviewRiskReceipt(repo, candidateId);
  const assurance = await inspectLaunchAssurance(repo, loaded.plan);
  const planHash = sha256(canonicalJson(loaded.plan));
  const now = new Date();
  const asOfDate = [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  const inputFingerprint = launchInputFingerprint(
    planHash,
    facts,
    controlPlane,
    asOfDate,
    reviewRisk,
    assurance,
  );
  return {
    candidateId,
    generated,
    facts,
    controlPlane,
    reviewRisk,
    assurance,
    asOfDate,
    planHash,
    inputFingerprint,
  };
}

async function commandAudit(repo, options, templateRoot) {
  const loaded = await loadPlan(repo, options);
  const inputs = await collectLaunchInputs(repo, loaded, templateRoot);
  const generatedPackage = await inspectGeneratedPackage(
    repo,
    inputs.candidateId,
    inputs.inputFingerprint,
    inputs.asOfDate,
    expectedLaunchRenderFiles(loaded.plan),
  );
  const audit = await auditAppleLaunchPlan(loaded.plan, {
    repo,
    stage: optionString(options, 'stage') || 'materials',
    planPath: loaded.planPath,
    generatedPrefix: inputs.generated,
    projectFacts: inputs.facts,
    controlPlane: inputs.controlPlane,
    generatedPackage,
    reviewRisk: inputs.reviewRisk,
    assurance: inputs.assurance,
    today: inputs.asOfDate,
  });
  return {
    schemaVersion: 1,
    command: 'apple launch audit',
    status: audit.stage.stage === 'preparation'
      ? audit.stage.ready
        ? audit.stage.status
        : 'blocked'
      : audit.stage.ready
        ? 'pass'
        : 'blocked',
    repo, candidateId: inputs.candidateId,
    plan: loaded.planPath,
    facts: inputs.facts,
    controlPlane: inputs.controlPlane,
    generatedPackage,
    reviewRisk: inputs.reviewRisk,
    assurance: inputs.assurance,
    audit,
  };
}

async function commandScan(repo, options, templateRoot) {
  const loaded = await loadPlan(repo, options);
  const inputs = await collectLaunchInputs(repo, loaded, templateRoot);
  const files = new Map([['project-facts.json', canonicalJson(inputs.facts)]]);
  const write = await writeGeneratedArtifacts(
    repo,
    inputs.candidateId,
    inputs.planHash,
    files,
    options.apply === true,
    {
      command: 'scan',
      inputFingerprint: inputs.inputFingerprint,
      asOfDate: inputs.asOfDate,
      pruneOnInputChange: true,
      artifactSet: 'scan',
    },
  );
  return {
    schemaVersion: 1,
    command: 'apple launch scan',
    status: write.status,
    apply: options.apply === true,
    repo, candidateId: inputs.candidateId,
    plan: loaded.planPath,
    facts: inputs.facts,
    controlPlane: inputs.controlPlane,
    reviewRisk: inputs.reviewRisk,
    assurance: inputs.assurance,
    write,
  };
}

async function commandRender(repo, options, templateRoot) {
  const loaded = await loadPlan(repo, options);
  const inputs = await collectLaunchInputs(repo, loaded, templateRoot);
  const audit = await auditAppleLaunchPlan(loaded.plan, {
    repo,
    stage: optionString(options, 'stage') || 'materials',
    planPath: loaded.planPath,
    generatedPrefix: inputs.generated,
    projectFacts: inputs.facts,
    controlPlane: inputs.controlPlane,
    reviewRisk: inputs.reviewRisk,
    assurance: inputs.assurance,
    today: inputs.asOfDate,
  });
  const files = buildLaunchArtifacts(loaded.plan, audit);
  files.set('project-facts.json', canonicalJson(inputs.facts));
  const write = await writeGeneratedArtifacts(
    repo,
    inputs.candidateId,
    inputs.planHash,
    files,
    options.apply === true,
    {
      command: 'render',
      prune: true,
      inputFingerprint: inputs.inputFingerprint,
      asOfDate: inputs.asOfDate,
      artifactSet: 'render',
    },
  );
  return {
    schemaVersion: 1,
    command: 'apple launch render',
    status: write.status === 'conflict'
      ? 'conflict'
      : audit.stage.stage === 'preparation'
        ? audit.stage.ready
          ? audit.stage.status
          : 'blocked'
      : audit.stage.ready
        ? 'ready'
        : 'draft-with-gaps',
    apply: options.apply === true,
    repo, candidateId: inputs.candidateId,
    plan: loaded.planPath,
    controlPlane: inputs.controlPlane,
    assurance: inputs.assurance,
    audit,
    write,
  };
}

export async function runAppleAppStoreLaunchCommand(action, options = {}) {
  const repo = path.resolve(String(options.repo || ''));
  if (!options.repo) throw new Error(`apple launch ${action} requires --repo <dir>`);
  if (Object.hasOwn(options, 'today')) {
    throw new Error('apple launch --today is not supported; readiness always uses the current system date');
  }
  const repoKind = await pathKind(repo);
  if (repoKind !== 'directory') throw new Error(`apple launch repo is not a directory: ${repo}`);
  const realRepo = await fs.realpath(repo);
  const templateRoot = options.templateRoot
    ? path.resolve(String(options.templateRoot))
    : DEFAULT_LAUNCH_TEMPLATE_ROOT;

  let result;
  if (action === 'init') result = await commandInit(realRepo, options);
  else if (action === 'scan') result = await commandScan(realRepo, options, templateRoot);
  else if (action === 'render') result = await commandRender(realRepo, options, templateRoot);
  else if (action === 'audit') result = await commandAudit(realRepo, options, templateRoot);
  else throw new Error(`unknown apple launch action: ${action}`);
  return {
    ...result,
    execution: buildAppleLaunchExecutionResult(result),
  };
}

export function appleAppStoreLaunchCommandFailed(action, result) {
  return (
    (action === 'audit' && result.audit?.stage?.ready !== true)
    || result.status === 'conflict'
    || result.write?.status === 'conflict'
  );
}

export function renderAppleAppStoreLaunchResult(result) {
  const lines = [
    `Apple launch ${result.command.split(' ').at(-1)}: ${result.status}`,
    `Repository: ${result.repo}`,
  ];
  if (result.plan) lines.push(`Plan: ${result.plan}`);
  if (result.audit) {
    lines.push(`Stage: ${result.audit.stage.stage} (${result.audit.stage.status || (result.audit.stage.ready ? 'ready' : 'blocked')})`);
    lines.push(`Release fingerprint: ${result.audit.releaseFingerprint}`);
    for (const gate of result.audit.gates) {
      lines.push(`- ${gate.id} ${gate.name}: ${gate.status} (${gate.issueCount})`);
    }
  }
  for (const conflict of result.write?.conflicts || []) {
    lines.push(`- CONFLICT ${conflict.path}: ${conflict.reason}`);
  }
  for (const action of result.actions || result.write?.actions || []) {
    lines.push(`- ${action.action}: ${action.path}${action.reason ? ` (${action.reason})` : ''}`);
  }
  return lines.join('\n');
}

export { scanAppleProjectFacts };
