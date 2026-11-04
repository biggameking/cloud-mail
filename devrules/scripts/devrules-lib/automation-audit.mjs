import os from 'node:os';
import path from 'node:path';

import { mapWithConcurrency } from './fs-actions.mjs';
import { assessAutomationLayers, buildRemediationPlan, findingPriority } from './automation-audit-layers.mjs';
import { inspectAutomationInventory, projectLayout } from './automation-audit-inventory.mjs';
import { auditProjectTruth } from './project-truth.mjs';
import { findGitRepos, isGitRepo } from './repo-discovery.mjs';
import { buildRetrospectiveProjectContext } from './retrospective-project-context.mjs';
import {
  assertNoKnownSecrets,
  redactRetrospectiveText,
  stableRef,
} from './retrospective-privacy.mjs';
import {
  readRetrospectiveState,
  retrospectivePaths,
} from './retrospective-storage.mjs';
import { queryWorkReceipts } from './work-receipts.mjs';

const AUTOMATION_AUDIT_CONCURRENCY = 8;
const MODEL_EVIDENCE_MAX_CHARS = 240;
const LAYER_NAMES = [
  'discovery',
  'standardization',
  'execution',
  'verification',
  'recovery',
  'observability',
];

function safeEvidenceRef(value) {
  const candidate = String(value || '').trim();
  if (
    candidate
    && candidate.length <= 128
    && /^[a-z0-9._:-]+$/i.test(candidate)
    && assertNoKnownSecrets(candidate).length === 0
  ) {
    return candidate;
  }
  return stableRef('evidence', candidate || 'unknown');
}

function safeObservedAt(value) {
  const candidate = String(value || '').trim();
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(candidate)
    ? candidate
    : '';
}

function automationAuditPrivacy(options, homeDir) {
  const analysisMode = String(options.analysisMode || options['analysis-mode'] || 'local').trim();
  if (!['local', 'model'].includes(analysisMode)) {
    throw new Error('--analysis-mode must be local or model');
  }
  const userOptIn = options.userOptIn === true
    || options['user-opt-in'] === true
    || options.userOptIn === 'true'
    || options['user-opt-in'] === 'true';
  if (analysisMode === 'model' && !userOptIn) {
    throw new Error('--analysis-mode model requires explicit --user-opt-in');
  }
  const modelEgressAuthorized = analysisMode === 'model' && userOptIn;
  return {
    analysisMode,
    modelEgressAuthorized,
    evidenceDisclosure: modelEgressAuthorized ? 'redacted-bounded' : 'references-only',
    maxEvidenceChars: modelEgressAuthorized ? MODEL_EVIDENCE_MAX_CHARS : 0,
    homeDir,
  };
}

function repeatedManualEvidence(context, privacy) {
  const accepted = [];
  let privacyFilteredCount = 0;
  const evidenceByRef = new Map((Array.isArray(context?.evidence) ? context.evidence : [])
    .map((row) => [row?.evidenceRef, row]));
  for (const candidate of Array.isArray(context?.automationCandidates) ? context.automationCandidates : []) {
    if (candidate?.category !== 'repeated-manual-work') continue;
    for (const evidenceRef of candidate.evidenceRefs || []) {
      const row = evidenceByRef.get(evidenceRef);
      if (!row) continue;
      const evidence = {
        evidenceRef: safeEvidenceRef(row.evidenceRef),
        observedAt: safeObservedAt(row.timestamp),
        candidateId: safeEvidenceRef(candidate.candidateId),
      };
      if (privacy.modelEgressAuthorized) {
        const redacted = redactRetrospectiveText(row.text, {
          homeDir: privacy.homeDir,
          maxChars: privacy.maxEvidenceChars,
        });
        evidence.text = redacted.text;
        evidence.contentRedacted = redacted.redactionCount > 0;
        evidence.contentTruncated = redacted.truncated;
      }
      if (assertNoKnownSecrets(JSON.stringify(evidence)).length > 0) {
        privacyFilteredCount += 1;
        continue;
      }
      accepted.push(evidence);
    }
  }
  return { evidence: accepted, privacyFilteredCount };
}

function safeHistoricalContext() {
  return {
    status: 'unavailable',
    lastCompletedRunAt: null,
    summary: {},
    evidence: [],
  };
}

function safeReceiptEvidence() {
  return { status: 'unavailable', count: 0 };
}

function publicScriptContract(script) {
  return {
    name: script.name,
    command: script.command,
    truncated: script.truncated,
    capabilities: script.capabilities,
    effect: script.effect,
    operationalCandidate: script.operationalCandidate,
    signals: script.signals,
    recoveryObserved: script.recoveryObserved,
    observabilityObserved: script.observabilityObserved,
  };
}

async function inspectProjectAutomation(repoPath, contextProvider, receiptProvider, privacy) {
  const layout = await projectLayout(repoPath);
  const [truth, inventory, historicalContext, receiptEvidence] = await Promise.all([
    auditProjectTruth(repoPath),
    inspectAutomationInventory(repoPath, layout),
    Promise.resolve()
      .then(() => contextProvider(repoPath))
      .catch(() => safeHistoricalContext()),
    Promise.resolve()
      .then(() => receiptProvider(repoPath))
      .catch(() => safeReceiptEvidence()),
  ]);
  const repeated = repeatedManualEvidence(historicalContext, privacy);
  const { findings, layers } = assessAutomationLayers({
    layout,
    truth,
    inventory,
    historicalContext,
    repeated,
    receiptEvidence,
  });
  const status = findings.some((item) => item.severity === 'error')
    ? 'blocked'
    : findings.some((item) => item.severity === 'warning')
      ? 'needs-attention'
      : 'pass';
  return {
    repo: repoPath,
    name: path.basename(repoPath),
    status,
    sharedTemplate: layout.sharedTemplate,
    devrulesAdopted: layout.adopted,
    projectTruth: {
      status: truth.issues.length ? 'invalid' : 'pass',
      entryCount: truth.entries.length,
      issueCount: truth.issues.length,
      warningCount: truth.warnings.length,
    },
    layers,
    commandCatalog: {
      profilePath: inventory.profilePath,
      recorded: inventory.profile.recorded,
      explicitlyNotApplicable: inventory.profile.notApplicable,
      missing: inventory.profile.missing,
      candidates: inventory.commandCandidates,
      candidateCounts: inventory.commandCandidateCounts,
      candidatesTruncated: inventory.commandCandidatesTruncated,
    },
    automation: {
      entrypoints: inventory.entrypoints,
      packageScriptCount: Object.keys(inventory.packageAutomation.scripts).length,
      projectScriptCount: inventory.scripts.length,
      verificationCapabilities: inventory.verificationCapabilities,
      scripts: inventory.scripts
        .filter((script) => script.operationalCandidate)
        .slice(0, 50)
        .map(publicScriptContract),
      operationalScriptCount: inventory.scripts.filter((script) => script.operationalCandidate).length,
      operationalScriptsTruncated: inventory.scripts
        .filter((script) => script.operationalCandidate).length > 50,
    },
    recovery: inventory.recovery,
    observability: inventory.observability,
    historicalSignals: {
      status: historicalContext.status,
      lastCompletedRunAt: historicalContext.lastCompletedRunAt || null,
      repeatedManualWorkCount: repeated.evidence.length,
      privacyFilteredCount: repeated.privacyFilteredCount,
    },
    workReceipts: {
      status: receiptEvidence.status,
      count: receiptEvidence.count,
    },
    findings,
  };
}

async function auditRepositories(options) {
  if (options.repo) {
    const repo = path.resolve(String(options.repo));
    if (!(await isGitRepo(repo))) throw new Error(`automation audit target is not a Git repository: ${repo}`);
    return { scope: 'repo', root: repo, repos: [repo] };
  }
  const root = path.resolve(String(options.root || '.'));
  const repos = new Set(await findGitRepos(root, options.recursive === true));
  if (await isGitRepo(root)) repos.add(root);
  return {
    scope: 'workspace',
    root,
    repos: [...repos].sort((left, right) => left.localeCompare(right)),
  };
}

function layerSummary(repositories) {
  return Object.fromEntries(LAYER_NAMES.map((name) => {
    const counts = {};
    for (const repo of repositories) {
      const status = repo.layers[name].status;
      counts[status] = (counts[status] || 0) + 1;
    }
    return [name, counts];
  }));
}

export async function runAutomationAudit(options = {}, dependencies = {}) {
  const discovered = await auditRepositories(options);
  const homeDir = path.resolve(String(options.homeDir || options['home-dir'] || os.homedir()));
  const privacy = automationAuditPrivacy(options, homeDir);
  let contextProvider = dependencies.projectContextProvider;
  let retrospectiveState = dependencies.retrospectiveState;
  if (!contextProvider) {
    if (!retrospectiveState) {
      const paths = retrospectivePaths({
        homeDir,
        dataRoot: options.dataRoot || options['data-root'],
        configRoot: options.configRoot || options['config-root'],
      });
      retrospectiveState = await readRetrospectiveState(paths);
    }
    contextProvider = (repo) => buildRetrospectiveProjectContext(retrospectiveState, {
      repo,
      limit: 100,
    });
  }
  const receiptProvider = dependencies.receiptProvider || (async (repo) => {
    const result = await queryWorkReceipts({
      repo,
      homeDir,
      dataRoot: options.receiptDataRoot || options['receipt-data-root'],
      limit: 200,
    });
    return { status: result.status, count: result.count };
  });
  const repositories = await mapWithConcurrency(
    discovered.repos,
    AUTOMATION_AUDIT_CONCURRENCY,
    (repo) => inspectProjectAutomation(repo, contextProvider, receiptProvider, privacy),
  );
  const findings = repositories.flatMap((repo) => (
    repo.findings.map((item) => ({
      repo: repo.repo,
      repoName: repo.name,
      ...item,
    }))
  )).sort((left, right) => (
    findingPriority(left) - findingPriority(right)
    || left.repo.localeCompare(right.repo)
    || left.id.localeCompare(right.id)
  ));
  const errorCount = findings.filter((item) => item.severity === 'error').length;
  const warningCount = findings.filter((item) => item.severity === 'warning').length;
  const status = errorCount > 0 ? 'blocked' : warningCount > 0 ? 'needs-attention' : 'pass';
  const remediationPlan = buildRemediationPlan(findings);
  const result = {
    schemaVersion: 2,
    command: 'automation audit',
    status,
    writeAttempted: false,
    scope: discovered.scope,
    root: discovered.root,
    privacy: {
      analysisMode: privacy.analysisMode,
      modelEgressAuthorized: privacy.modelEgressAuthorized,
      evidenceDisclosure: privacy.evidenceDisclosure,
      maxEvidenceChars: privacy.maxEvidenceChars,
    },
    acceptance: {
      readOnly: true,
      allRepositoriesAccounted: repositories.length === discovered.repos.length,
      projectTruthReady: repositories.every((item) => item.projectTruth.status === 'pass'),
      sixLayerCoverage: repositories.every((item) => (
        LAYER_NAMES.every((name) => Boolean(item.layers[name]?.status))
      )),
      privacyGate: 'pass',
    },
    summary: {
      repositoryCount: repositories.length,
      adoptedCount: repositories.filter((item) => item.devrulesAdopted).length,
      projectTruthReadyCount: repositories.filter((item) => item.projectTruth.status === 'pass').length,
      blockedCount: repositories.filter((item) => item.status === 'blocked').length,
      needsAttentionCount: repositories.filter((item) => item.status === 'needs-attention').length,
      repeatedManualWorkCount: repositories.reduce(
        (total, item) => total + item.historicalSignals.repeatedManualWorkCount,
        0,
      ),
      workReceiptCount: repositories.reduce((total, item) => total + item.workReceipts.count, 0),
      errorCount,
      warningCount,
      infoCount: findings.filter((item) => item.severity === 'info').length,
    },
    layerSummary: layerSummary(repositories),
    remediationPlan,
    repositories,
    findings,
  };
  const privacyIssues = assertNoKnownSecrets(JSON.stringify(result))
    .filter((issue) => !['absolute-posix-path', 'absolute-windows-path'].includes(issue));
  if (privacyIssues.length > 0) {
    throw new Error(`automation audit privacy gate rejected output: ${privacyIssues.join(', ')}`);
  }
  return result;
}
