import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PROJECT_MAINTENANCE_STATUSES,
  canonicalRepoPath,
  loadProjectPortfolioSync,
  resolvePortfolioSourceRootSync,
  resolveProjectRecord,
} from '../../../hooks/project-portfolio-core.mjs';
import {
  normalizeRelPath,
  readJsonIfExists,
  stableHash,
  stableJson,
} from './support.mjs';

export const UI_GOVERNANCE_POLICY_VERSION = '2.0.0';
export const DEFAULT_UI_GOVERNANCE_CONTRACT = 'docs/design-materials/ui-governance.json';
const REQUIRED_CATEGORIES = [
  'product-and-content-hierarchy',
  'visual-foundations-and-semantic-tokens',
  'component-pattern-owners-and-states',
  'responsive-platform-and-localization',
  'accessibility-motion-and-performance',
  'enforcement-exceptions-migrations-and-evidence',
];
const NON_ENFORCED_PORTFOLIO_STATUSES = new Set(['paused', 'archived', 'excluded']);

export async function evaluateUiGovernance(repoPath, snapshot, config) {
  const repository = await repositoryIdentity(repoPath);
  const settings = normalizeSettings(config.projectConfig?.uiGovernance, repository);
  const uiObserved = (snapshot.sourceFiles || []).length > 0
    && Boolean(snapshot.graph?.platforms?.length || snapshot.graph?.summary?.surfaces > 0);
  const selectedPolicy = config.governancePolicy || await selectUiGovernancePolicy(repoPath, config.projectConfig || {}, {
    platforms: snapshot.graph?.platforms || [],
    authorityCandidates: snapshot.graph?.authority?.paths || [],
  });
  const controlPlane = selectedPolicy.controlPlane === true;
  const exemption = selectedPolicy.exemption || null;
  const mandatory = uiObserved && selectedPolicy.mandatory === true;
  const portfolioUnresolved = uiObserved && selectedPolicy.unresolved === true;
  const contractPath = settings.contractPath;
  const contract = await readJsonIfExists(path.join(repoPath, contractPath));
  const findings = [];

  let health;
  if (!uiObserved) health = 'not-ui';
  else if (controlPlane || exemption) health = 'exempt';
  else if (portfolioUnresolved) health = 'portfolio-unresolved';
  else if (!mandatory) health = 'project-native';
  else if (!config.enabled) health = 'un-enrolled';
  else if (!contract) health = 'baseline-required';
  else {
    const contractIssues = validateContract(contract, snapshot, settings, repository);
    findings.push(...contractIssues);
    if (contractIssues.some(({ code }) => code === 'ui-policy-version-stale')) health = 'stale-policy';
    else if (contractIssues.some(({ code }) => code === 'ui-authority-drift')) health = 'drifted';
    else if (contractIssues.length) health = 'blocked';
    else health = 'current';
  }

  if (mandatory && health === 'un-enrolled') {
    findings.push(blocker('ui-governance-un-enrolled',
      'This maintained owner UI repository has not enabled the project-local UI execution contract.',
      'Run `devrules ui init --repo <repo> --apply`, then establish the project contract before claiming UI completion.'));
  }
  if (mandatory && health === 'baseline-required') {
    findings.push(blocker('ui-governance-contract-missing',
      `The mandatory project UI contract is missing: ${contractPath}.`,
      'Author the contract from current product evidence; do not copy unexplained template values or mark placeholder coverage complete.'));
  }
  if (mandatory && health === 'stale-policy') {
    findings.push(blocker('ui-governance-policy-stale',
      `The project UI contract does not match policy ${UI_GOVERNANCE_POLICY_VERSION}.`,
      'Review the policy delta, migrate only affected contract fields, and revalidate current surfaces/evidence.'));
  }
  if (mandatory && health === 'drifted') {
    findings.push(blocker('ui-governance-authority-drifted',
      'The accepted project UI contract is no longer bound to the current design authority.',
      'Reconcile the authority change, owner registry, exceptions, and affected evidence before approval.'));
  }
  if (portfolioUnresolved) {
    findings.push(blocker('ui-governance-portfolio-unresolved',
      `The owner UI repository is not bound to a trusted maintained portfolio record (status: ${selectedPolicy.portfolioStatus}; reason: ${selectedPolicy.unresolvedReason || 'unknown'}).`,
      'Repair or register the exact repository in the global project portfolio, then rerun UI governance discovery before claiming completion.'));
  }

  const result = {
    schemaVersion: 1,
    policyVersion: UI_GOVERNANCE_POLICY_VERSION,
    policy: selectedPolicy.policy,
    health,
    mandatory,
    uiObserved,
    repository,
    portfolioStatus: selectedPolicy.portfolioStatus,
    portfolioProjectId: selectedPolicy.portfolioProjectId,
    portfolioMatchBasis: selectedPolicy.portfolioMatchBasis,
    unresolvedReason: selectedPolicy.unresolvedReason,
    contractPath,
    contractPresent: Boolean(contract),
    contractDigest: contract ? `sha256:${stableHash(stableJson(contract))}` : '',
    exemption: exemption || (controlPlane ? {
      status: 'excluded',
      owner: 'devrules',
      reason: 'shared-template control plane',
      scope: 'repository',
      reviewAfter: '2027-02-26',
      rollbackCondition: 'Remove the control-plane exemption when this repository no longer provides the shared template runtime.',
    } : null),
    settings: {
      ownerAccounts: settings.ownerAccounts,
      enforcedPortfolioStatuses: settings.enforcedPortfolioStatuses,
      mandatoryForOwnerUi: settings.mandatoryForOwnerUi,
      antiAiMode: settings.antiAiMode,
    },
    findings,
  };
  result.governanceDigest = `sha256:${stableHash(stableJson({
    policyVersion: result.policyVersion,
    policy: result.policy,
    health: result.health,
    mandatory: result.mandatory,
    repository: result.repository,
    contractDigest: result.contractDigest,
    exemption: result.exemption,
    findings: findings.map(({ code, level, message }) => ({ code, level, message })),
  }))}`;
  return result;
}

export async function selectUiGovernancePolicy(repoPath, projectConfig = {}, discovery = {}) {
  const repository = await repositoryIdentity(repoPath);
  const settings = normalizeSettings(projectConfig?.uiGovernance, repository);
  const uiObserved = Boolean(
    discovery?.uiObserved === true
      || discovery?.platforms?.length
      || discovery?.authorityCandidates?.length
      || discovery?.customScopeObserved === true,
  );
  const controlPlane = await isTemplateControlPlane(repoPath);
  const exemption = validExemption(settings.exemption);
  const portfolio = !controlPlane && !exemption
    ? readPortfolioPolicy(repoPath)
    : { status: 'not-required', projectId: '' };
  const identityOwnerMatch = repository.originStatus === 'ok'
    && settings.ownerAccounts.includes(repository.owner);
  const canonicalIdentityMatch = identityOwnerMatch
    && portfolio.identityDeclarations?.some((identity) => (
      identity.owner === repository.owner && identity.name === repository.name
    )) === true;
  const exactMaintainedIdentityUnresolved = portfolio.status === 'maintained'
    && (!identityOwnerMatch || !canonicalIdentityMatch)
    && (portfolio.exactPathMatch === true || identityOwnerMatch);
  const ownerMatch = identityOwnerMatch;
  const statusExempt = NON_ENFORCED_PORTFOLIO_STATUSES.has(portfolio.status);
  const configuredStatus = settings.enforcedPortfolioStatuses.includes(portfolio.status);
  const mandatory = uiObserved
    && ownerMatch
    && settings.mandatoryForOwnerUi
    && !controlPlane
    && !exemption
    && configuredStatus
    && !statusExempt
    && !exactMaintainedIdentityUnresolved;
  const unresolved = uiObserved
    && (ownerMatch || exactMaintainedIdentityUnresolved)
    && settings.mandatoryForOwnerUi
    && !controlPlane
    && !exemption
    && !statusExempt
    && (!configuredStatus || exactMaintainedIdentityUnresolved);
  const unresolvedReason = exactMaintainedIdentityUnresolved
    ? 'exact-maintained-project-identity-untrusted'
    : !configuredStatus && !statusExempt
      ? 'portfolio-status-unresolved'
      : '';
  return {
    policy: mandatory
      ? 'personal_portfolio_mandatory'
      : unresolved
        ? 'personal_portfolio_unresolved'
        : 'project_native',
    mandatory,
    unresolved,
    uiObserved,
    controlPlane,
    ownerMatch,
    identityOwnerMatch,
    canonicalIdentityMatch,
    exemption,
    repository,
    portfolioStatus: portfolio.status,
    portfolioProjectId: portfolio.projectId || '',
    portfolioMatchBasis: portfolio.matchBasis || '',
    unresolvedReason,
  };
}

export function augmentAnalysisWithGovernance(analysis, governance, antiAi) {
  const extra = [
    ...(governance.findings || []).map(governanceFinding),
    ...(antiAi.findings || []),
  ];
  const findings = dedupe([...(analysis.findings || []), ...extra]).sort((left, right) => (
    levelOrder(left.level) - levelOrder(right.level)
    || String(left.rule).localeCompare(String(right.rule))
    || String(left.path).localeCompare(String(right.path))
    || Number(left.line || 0) - Number(right.line || 0)
  ));
  const summary = {
    ...analysis.summary,
    blockers: findings.filter(({ level }) => level === 'blocker').length,
    reviews: findings.filter(({ level }) => level === 'review').length,
    guidance: findings.filter(({ level }) => level === 'guidance').length,
  };
  return {
    ...analysis,
    governance,
    antiAi,
    findings,
    summary,
    status: summary.blockers ? 'approval_blocked' : summary.reviews || summary.guidance ? 'ready_with_guidance' : 'ready',
    analysisDigest: `sha256:${stableHash(stableJson({
      baseAnalysisDigest: analysis.analysisDigest,
      governanceDigest: governance.governanceDigest,
      antiAiDigest: antiAi.digest,
      findings: findings.map(({ rule, level, path, line, surfaceId }) => ({ rule, level, path, line, surfaceId })),
    }))}`,
  };
}

function normalizeSettings(input, repository) {
  const value = input && typeof input === 'object' ? input : {};
  const enforcedPortfolioStatuses = value.enforcedPortfolioStatuses == null
    ? ['maintained']
    : Array.isArray(value.enforcedPortfolioStatuses)
      ? unique(value.enforcedPortfolioStatuses.map((status) => String(status).trim().toLowerCase()))
      : [];
  const invalidStatuses = enforcedPortfolioStatuses.filter((status) => !PROJECT_MAINTENANCE_STATUSES.includes(status));
  if (invalidStatuses.length) {
    throw new Error(`uiGovernance.enforcedPortfolioStatuses contains unsupported status: ${invalidStatuses.join(', ')}`);
  }
  if (!enforcedPortfolioStatuses.length) {
    throw new Error('uiGovernance.enforcedPortfolioStatuses must include at least one project status');
  }
  return {
    ownerAccounts: unique([...(Array.isArray(value.ownerAccounts) ? value.ownerAccounts : []), 'biggameking'])
      .map((item) => String(item).toLowerCase()),
    enforcedPortfolioStatuses,
    mandatoryForOwnerUi: value.mandatoryForOwnerUi !== false,
    contractPath: safeRelative(value.contractPath || DEFAULT_UI_GOVERNANCE_CONTRACT),
    antiAiMode: String(value.antiAiMode || (repository.owner === 'biggameking' ? 'strict' : 'guidance')),
    exemption: value.exemption || null,
  };
}

function readPortfolioPolicy(repoPath) {
  const sourceRoot = resolvePortfolioSourceRootSync();
  if (!sourceRoot) return { status: 'unavailable', projectId: '' };
  let portfolio;
  try {
    portfolio = loadProjectPortfolioSync(sourceRoot);
  } catch {
    return { status: 'invalid', projectId: '' };
  }
  if (portfolio.status !== 'pass') return { status: 'invalid', projectId: '' };
  const match = resolveProjectRecord(portfolio, '', { repoPath });
  if (!match?.record?.project) return { status: 'unregistered', projectId: '' };
  const project = match.record.project;
  const exactLocation = match.matchBasis === 'exact-path'
    ? project.locations?.find((location) => sameRepoPath(location?.path, repoPath))
    : null;
  const identityLocations = exactLocation ? [exactLocation] : project.locations || [];
  const identityDeclarations = identityLocations
    .map((location) => ({
      owner: String(location?.repositoryOwner || '').trim().toLowerCase(),
      name: String(location?.repositoryName || '').trim().toLowerCase(),
    }))
    .filter(({ owner, name }) => owner && name);
  return {
    status: project.maintenanceStatus || 'invalid',
    projectId: project.projectId || match.record.recordId || '',
    matchBasis: match.matchBasis || '',
    exactPathMatch: match.matchBasis === 'exact-path',
    identityDeclarations,
  };
}

function sameRepoPath(left, right) {
  if (!left || !right) return false;
  const normalize = (value) => String(value).replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
  if (normalize(left) === normalize(right)) return true;
  try {
    return normalize(canonicalRepoPath(left)) === normalize(canonicalRepoPath(right));
  } catch {
    return false;
  }
}

function validateContract(contract, snapshot, settings, repository) {
  const issues = [];
  if (contract.schemaVersion !== 1) issues.push(issue('ui-contract-schema-invalid', 'UI governance contract must use schemaVersion 1.'));
  if (contract.policyVersion !== UI_GOVERNANCE_POLICY_VERSION) {
    issues.push(issue('ui-policy-version-stale', `Contract policyVersion is ${contract.policyVersion || '<missing>'}; expected ${UI_GOVERNANCE_POLICY_VERSION}.`));
  }
  if (contract.status !== 'accepted') issues.push(issue('ui-contract-not-accepted', 'UI governance contract status must be accepted before UI approval.'));
  if (String(contract.repository?.owner || '').toLowerCase() !== repository.owner
    || String(contract.repository?.name || '').toLowerCase() !== repository.name) {
    issues.push(issue('ui-contract-repository-mismatch', 'UI governance contract repository identity does not match the current worktree.'));
  }
  if (contract.authority?.digest !== snapshot.graph.authority.digest) {
    issues.push(issue('ui-authority-drift', 'UI governance contract authority digest does not match the current project authority.'));
  }
  const declaredPaths = new Set((contract.authority?.paths || []).map(normalizeRelPath));
  for (const current of snapshot.graph.authority.paths || []) {
    if (!declaredPaths.has(normalizeRelPath(current))) {
      issues.push(issue('ui-authority-path-unclassified', `Current authority path is not classified by the contract: ${current}.`));
    }
  }
  const coverage = contract.coverage && typeof contract.coverage === 'object' ? contract.coverage : {};
  for (const category of REQUIRED_CATEGORIES) {
    if (coverage.categories?.[category] !== 'complete') {
      issues.push(issue('ui-contract-coverage-incomplete', `UI contract category is not complete: ${category}.`, { category }));
    }
  }
  if (!['affected-ready', 'product-complete'].includes(coverage.mode)) {
    issues.push(issue('ui-contract-coverage-mode-invalid', 'UI contract coverage.mode must be affected-ready or product-complete.'));
  }
  if (coverage.mode === 'affected-ready' && (!Array.isArray(coverage.surfaceIds) || !coverage.surfaceIds.length)) {
    issues.push(issue('ui-contract-surface-scope-missing', 'Affected-ready UI contract requires concrete surfaceIds.'));
  }
  if (!Array.isArray(contract.componentOwners) || !contract.componentOwners.length) {
    issues.push(issue('ui-contract-owner-registry-missing', 'UI contract requires a non-empty semantic component/pattern owner registry.'));
  } else {
    const ids = new Set();
    for (const [index, owner] of contract.componentOwners.entries()) {
      if (!owner?.id || !owner?.source || !owner?.purpose || !Array.isArray(owner?.states)) {
        issues.push(issue('ui-contract-owner-invalid', `componentOwners[${index}] requires id, source, purpose, and states[].`));
      }
      if (ids.has(owner?.id)) issues.push(issue('ui-contract-owner-duplicate', `Duplicate component owner id: ${owner.id}.`));
      ids.add(owner?.id);
    }
  }
  if (contract.antiAi?.mode !== settings.antiAiMode) {
    issues.push(issue('ui-contract-anti-ai-mode-mismatch', `Contract antiAi.mode must be ${settings.antiAiMode}.`));
  }
  return dedupeIssues(issues);
}

async function repositoryIdentity(repoPath) {
  const gitConfig = await readGitConfig(repoPath);
  const origins = parseOriginRemoteUrls(gitConfig);
  const originStatus = origins.length === 0
    ? 'missing'
    : origins.length > 1
      ? 'multiple'
      : 'ok';
  const parsed = origins.length === 1
    ? parseRepositoryRemote(origins[0], path.basename(repoPath))
    : parseRepositoryRemote('', path.basename(repoPath));
  return {
    provider: parsed.provider,
    owner: parsed.owner,
    name: parsed.name,
    canonical: parsed.canonical,
    originStatus: origins.length === 1 && !parsed.valid ? 'invalid' : originStatus,
  };
}

function parseOriginRemoteUrls(gitConfig) {
  const values = [];
  let section = '';
  for (const rawLine of String(gitConfig || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    const heading = /^\[([^\]]+)\]$/.exec(line);
    if (heading) {
      const remote = /^remote\s+"([^"]+)"$/i.exec(heading[1].trim());
      section = remote?.[1]?.toLowerCase() === 'origin' ? 'origin' : '';
      continue;
    }
    if (section !== 'origin') continue;
    const value = /^url\s*=\s*(.*?)\s*$/i.exec(line)?.[1];
    if (value != null) values.push(value);
  }
  return values;
}

function parseRepositoryRemote(value, fallbackName) {
  const text = String(value || '').trim();
  let host = '';
  let pathname = '';
  const scp = /^[^@\s]+@([^:\s]+):(.+)$/.exec(text);
  if (scp) {
    host = scp[1].toLowerCase();
    pathname = scp[2];
  } else {
    try {
      const parsed = new URL(text);
      host = parsed.hostname.toLowerCase();
      pathname = parsed.pathname;
    } catch {
      // An unparseable remote must never be copied into the public identity.
    }
  }
  const segments = pathname.split('/').filter(Boolean).map((segment) => segment.replace(/\.git$/i, ''));
  const github = host === 'github.com';
  const owner = github ? String(segments[0] || '').toLowerCase() : '';
  const name = String((github ? segments[1] : '') || fallbackName || '')
    .replace(/\.git$/i, '').trim().toLowerCase();
  const valid = Boolean(text) && Boolean(host) && segments.length >= 2;
  return {
    valid,
    provider: github ? 'github' : text ? 'git' : 'local',
    owner,
    name,
    canonical: github && owner && name ? `github:${owner}/${name}` : name ? `local:${name}` : '',
  };
}

async function readGitConfig(repoPath) {
  const dotGit = path.join(repoPath, '.git');
  const stat = await fs.lstat(dotGit).catch(() => null);
  if (!stat) return '';
  if (stat.isDirectory()) return fs.readFile(path.join(dotGit, 'config'), 'utf8').catch(() => '');
  if (!stat.isFile()) return '';
  const pointer = await fs.readFile(dotGit, 'utf8').catch(() => '');
  const gitDir = /^gitdir:\s*(.+)$/im.exec(pointer)?.[1]?.trim();
  if (!gitDir) return '';
  const resolved = path.resolve(repoPath, gitDir);
  const local = await fs.readFile(path.join(resolved, 'config'), 'utf8').catch(() => '');
  if (parseOriginRemoteUrls(local).length) return local;
  const common = await fs.readFile(path.join(resolved, 'commondir'), 'utf8')
    .then((common) => fs.readFile(path.resolve(resolved, common.trim(), 'config'), 'utf8'))
    .catch(() => '');
  return local && common ? `${local}\n${common}` : local || common;
}

async function isTemplateControlPlane(repoPath) {
  const manifest = await readJsonIfExists(path.join(repoPath, 'template.json'));
  return Boolean(manifest?.templateId && manifest?.sourceRepository);
}

function validExemption(value) {
  if (!value || typeof value !== 'object') return null;
  const reviewAfter = String(value.reviewAfter || '').trim();
  const rollbackCondition = String(value.rollbackCondition || '').trim();
  if (!['archived', 'excluded', 'bounded-experiment'].includes(value.status)) return null;
  if (!oneLine(value.owner) || !oneLine(value.reason) || !oneLine(value.scope)
    || !oneLine(rollbackCondition) || !/^\d{4}-\d{2}-\d{2}$/.test(reviewAfter)) return null;
  const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reviewAfter);
  if (!dateParts) return null;
  const reviewTimestamp = Date.UTC(
    Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]), 23, 59, 59, 999,
  );
  if (!new Date(reviewTimestamp).toISOString().startsWith(`${reviewAfter}T`) || reviewTimestamp <= Date.now()) return null;
  return {
    status: value.status,
    owner: String(value.owner),
    reason: String(value.reason),
    scope: String(value.scope),
    reviewAfter,
    rollbackCondition,
  };
}

function governanceFinding(item) {
  return {
    rule: item.code,
    level: item.level,
    path: item.path || '',
    line: item.line || 0,
    surfaceId: item.surfaceId || '',
    message: item.message,
    question: 'What current project evidence resolves this governance state?',
    why: 'A maintained owner UI cannot claim completion while its policy, authority, owner registry, or contract scope is unresolved.',
    suggestion: item.remediation || '',
    evidence: item.evidence || null,
    protectedClaim: item.level === 'blocker' ? 'personal portfolio UI completion' : '',
    basis: 'ui-governance-health',
    confidence: 'high',
  };
}
function blocker(code, message, remediation) { return { code, level: 'blocker', message, remediation }; }
function issue(code, message, evidence = null) { return { code, level: 'blocker', message, evidence }; }
function oneLine(value) { const result = String(value || '').trim(); return Boolean(result) && !/[\r\n]/.test(result); }
function safeRelative(value) { const normalized = normalizeRelPath(String(value)); if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) throw new Error(`unsafe UI governance contract path: ${value}`); return normalized; }
function unique(values) { return [...new Set(values.filter(Boolean))]; }
function dedupe(values) { return [...new Map(values.map((item) => [`${item.rule}\0${item.path}\0${item.line}`, item])).values()]; }
function dedupeIssues(values) { return [...new Map(values.map((item) => [`${item.code}\0${item.message}`, item])).values()]; }
function levelOrder(level) { return level === 'blocker' ? 0 : level === 'review' ? 1 : 2; }
