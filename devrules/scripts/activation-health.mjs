#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEnforcementCoverage } from './enforcement-coverage.mjs';
import { buildRoutingCoverage } from './routing-coverage.mjs';
import { buildSkillsDispatchIndex } from './devrules-lib/skills-dispatch-command.mjs';
import { scanHostedAutomation } from './devrules-lib/hosted-automation-scan.mjs';
import {
  hostCapabilityRegistry,
  validateHostCapabilityRegistry,
} from '../hooks/host-capability-registry.mjs';
import { collectHookTargets } from '../hooks/cursor-routing-core.mjs';
import { dependencyRef, resolveDomainNodes } from '../hooks/fractal-routing-matching.mjs';

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ALWAYS_ENTRY_BUDGET_BYTES = 9_000;

function parseArgs(argv) {
  const options = { root: SCRIPT_ROOT, repos: [], json: false };
  const values = [...argv];
  while (values.length) {
    const token = values.shift();
    if (token === '--root') options.root = path.resolve(String(values.shift() || ''));
    else if (token === '--repo') options.repos.push(path.resolve(String(values.shift() || '')));
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!options.repos.length) options.repos.push(process.cwd());
  return options;
}

function usage() {
  return `activation-health.mjs

Usage:
  node scripts/activation-health.mjs [--root <devrules>] [--repo <repo>]... [--json]

Read-only activation audit for rule enforcement, routing corpus coverage, host
capability claims, governed Skill activation classes, resident-context budget,
recorded incidents, and forbidden hosted-automation files.`;
}

function finding(code, severity, message, detail = {}) {
  return { code, severity, message, ...detail };
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function isFile(filePath) {
  return fs.stat(filePath).then((item) => item.isFile()).catch((error) => {
    if (error?.code === 'ENOENT') return false;
    throw error;
  });
}

export { scanHostedAutomation } from './devrules-lib/hosted-automation-scan.mjs';

async function auditIncidentEvidence(root) {
  const ledgerPath = path.join(root, 'registry', 'activation-incidents.json');
  const ledger = await readJson(ledgerPath);
  const issues = [];
  for (const incident of ledger.incidents || []) {
    if (!incident.id || !['open', 'guarded', 'retired'].includes(incident.status)) {
      issues.push(finding(
        'ACTIVATION_INCIDENT_INVALID',
        'error',
        `Activation incident has an invalid id or status: ${incident.id || '<missing>'}`,
      ));
    }
    for (const relativePath of incident.evidence || []) {
      const target = path.resolve(root, relativePath);
      if (!target.startsWith(`${path.resolve(root)}${path.sep}`) || !(await isFile(target))) {
        issues.push(finding(
          'ACTIVATION_INCIDENT_EVIDENCE_MISSING',
          'error',
          `Activation incident ${incident.id} references missing evidence: ${relativePath}`,
          { incidentId: incident.id, path: relativePath },
        ));
      }
    }
  }
  return { ledgerPath, incidents: ledger.incidents || [], issues };
}

export function residentContextFindings(bytes) {
  return bytes > ALWAYS_ENTRY_BUDGET_BYTES ? [finding(
    'RESIDENT_CONTEXT_BUDGET_EXCEEDED', 'warning',
    `always-readme.md is ${bytes} bytes; engineering review target is ${ALWAYS_ENTRY_BUDGET_BYTES}, not a host limit.`,
    { actualBytes: bytes, budgetBytes: ALWAYS_ENTRY_BUDGET_BYTES },
  )] : [];
}

// A selected route asks the Agent to read its primary target, its `always`
// reads and the same closure for every required dependency. This measures that
// unconditional reading cost with the hooks' own target resolution; suggested
// assets, conditional and explicit reads are excluded. Targets that are prose
// descriptions of project context rather than files are counted separately.
export async function buildRouteReadCost(root) {
  const catalog = await readJson(path.join(root, 'routing', 'root.json'));
  const nodes = new Map();
  for (const domain of catalog.domains || []) {
    const source = await readJson(path.join(root, domain.manifest));
    for (const node of resolveDomainNodes(domain, source, catalog)) nodes.set(node.id, node);
  }
  const sizes = new Map();
  async function fileSize(relativePath) {
    if (!sizes.has(relativePath)) {
      sizes.set(relativePath, await fs.stat(path.join(root, relativePath)).then((stat) => stat.size, () => null));
    }
    return sizes.get(relativePath);
  }
  const normalize = (target) => String(target || '').replace(/^\.\//, '').replace(/^devrules\//, '');
  const isPathLike = (target) => /^[\w.@-]+(?:\/[\w.@-]+)*\.[A-Za-z0-9]+$/.test(target);
  function closure(id, seen = new Set(), targets = new Set()) {
    if (seen.has(id) || !nodes.has(id)) return targets;
    seen.add(id);
    const node = nodes.get(id);
    const resolved = collectHookTargets(node, { prefix: '', context: {} });
    for (const target of [resolved.primaryTarget, ...resolved.requiredReads]) targets.add(normalize(target));
    for (const value of Array.isArray(node.requires) ? node.requires : []) {
      const dependency = dependencyRef(value, node.domain);
      if (dependency) closure(dependency.id, seen, targets);
    }
    return targets;
  }
  const routes = [];
  for (const id of [...nodes.keys()].sort()) {
    let bytes = 0;
    const missing = [];
    let proseTargets = 0;
    for (const target of closure(id)) {
      if (!isPathLike(target)) { proseTargets += 1; continue; }
      const size = await fileSize(target);
      if (size === null) missing.push(target); else bytes += size;
    }
    routes.push({ id, domain: nodes.get(id).domain, bytes, missing, proseTargets });
  }
  const ordered = routes.map(({ bytes }) => bytes).sort((a, b) => a - b);
  const at = (quantile) => ordered.length ? ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * quantile))] : 0;
  const heaviest = [...routes].sort((a, b) => b.bytes - a.bytes);
  return {
    routeCount: routes.length,
    medianBytes: at(0.5),
    p90Bytes: at(0.9),
    maxBytes: heaviest[0]?.bytes || 0,
    heaviest: heaviest.slice(0, 5).map(({ id, bytes }) => ({ id, bytes })),
    missingTargets: routes.flatMap(({ id, missing }) => missing.map((target) => ({ routeId: id, target }))),
    proseTargetRoutes: routes.filter(({ proseTargets }) => proseTargets > 0).map(({ id }) => id),
  };
}

export async function buildActivationHealth(options = {}) {
  const root = path.resolve(options.root || SCRIPT_ROOT);
  const repos = [...new Set(
    (options.repos?.length ? options.repos : [process.cwd()]).map((repo) => path.resolve(repo)),
  )];
  const routing = buildRoutingCoverage(root);
  const enforcement = buildEnforcementCoverage(root);
  const hostRegistry = hostCapabilityRegistry();
  const hostIssues = validateHostCapabilityRegistry(hostRegistry);
  const gateRegistry = await readJson(path.join(root, 'hooks', 'gate-registry.json'));
  const hostedAutomationGate = (gateRegistry.rules || []).find(({ ruleId }) => ruleId === 'hosted-automation-policy');
  const incidents = await auditIncidentEvidence(root);
  const residentEntryBytes = Buffer.byteLength(await fs.readFile(path.join(root, 'always-readme.md'), 'utf8'));
  const routeReads = await buildRouteReadCost(root);
  const repoAudits = await Promise.all(repos.map(scanHostedAutomation));
  let skillIndex = options.skillIndex || null;
  let skillIndexError = '';
  if (!skillIndex) {
    try {
      skillIndex = await buildSkillsDispatchIndex(options);
    } catch (error) {
      skillIndexError = error instanceof Error ? error.message : String(error);
    }
  }

  const findings = [];
  for (const item of enforcement.uncoveredDocs) {
    findings.push(finding(
      'HARD_OWNER_WITHOUT_REGRESSION',
      'error',
      `Hard owner has no focused selftest reference: ${item.document}`,
      { path: item.document },
    ));
  }
  for (const item of routing.promptCoverageGaps) {
    findings.push(finding(
      'PROMPT_ROUTE_WITHOUT_CORPUS',
      'error',
      `Prompt-driven route has no benchmark evidence: ${item.domain}/${item.id}`,
      { domain: item.domain, routeId: item.id },
    ));
  }
  for (const item of routing.unknownExpectations) {
    findings.push(finding(
      'ROUTING_CORPUS_UNKNOWN_NODE',
      'error',
      `Routing corpus case ${item.case} references missing node ${item.node}`,
      item,
    ));
  }
  for (const issue of hostIssues) {
    findings.push(finding('HOST_CAPABILITY_REGISTRY_INVALID', 'error', issue));
  }
  if (!hostedAutomationGate || hostedAutomationGate.mode !== 'enforce') {
    findings.push(finding(
      'HOSTED_AUTOMATION_GATE_NOT_ENFORCED',
      'error',
      'The hosted-automation-policy gate is missing or is not compiled in enforce mode.',
    ));
  }
  findings.push(...residentContextFindings(residentEntryBytes));
  if (skillIndexError) {
    findings.push(finding('SKILL_ACTIVATION_INDEX_UNAVAILABLE', 'error', skillIndexError));
  } else {
    for (const item of skillIndex.unavailable || []) {
      findings.push(finding(
        'SKILL_UNAVAILABLE',
        'warning',
        `Governed Skill cannot be selected safely: ${item.skillId} (${item.reason})`,
        item,
      ));
    }
  }
  findings.push(...incidents.issues);
  for (const repo of repoAudits) {
    for (const file of repo.files) {
      findings.push(finding(
        'FORBIDDEN_HOSTED_AUTOMATION_PRESENT',
        'error',
        `GitHub Actions workflow is present: ${file}`,
        { repo: repo.repo, path: file },
      ));
    }
  }

  const errorCount = findings.filter(({ severity }) => severity === 'error').length;
  const warningCount = findings.filter(({ severity }) => severity === 'warning').length;
  return {
    schemaVersion: 1,
    status: errorCount ? 'fail' : warningCount ? 'warn' : 'pass',
    root,
    summary: { errorCount, warningCount, findingCount: findings.length },
    context: {
      residentEntryBytes,
      residentEntryBudgetKind: 'engineering-review-target',
      residentEntryBudgetBytes: ALWAYS_ENTRY_BUDGET_BYTES,
      residentEntryWithinBudget: residentEntryBytes <= ALWAYS_ENTRY_BUDGET_BYTES,
      routeReads,
    },
    routing: {
      totalNodes: routing.totalNodes,
      coveredNodes: routing.coveredNodes,
      promptCoverageGaps: routing.promptCoverageGaps,
      nonPromptDrivenNodes: routing.nonPromptDrivenNodes,
      unknownExpectations: routing.unknownExpectations,
    },
    enforcement: {
      evidenceKind: enforcement.evidenceKind,
      provesBehavior: enforcement.provesBehavior,
      totalHardDocs: enforcement.totalHardDocs,
      coveredDocs: enforcement.coveredDocs,
      uncoveredDocs: enforcement.uncoveredDocs,
      gateCount: (gateRegistry.rules || []).length,
      hostedAutomationGateMode: hostedAutomationGate?.mode || 'missing',
    },
    hosts: {
      hostCount: Object.keys(hostRegistry.hosts || {}).length,
      capabilityCount: Object.keys(hostRegistry.capabilities || {}).length,
      registryRevision: hostRegistry.revision,
      issues: hostIssues,
    },
    skills: skillIndex ? {
      status: skillIndex.status,
      governanceMode: skillIndex.governanceMode,
      activeSkillCount: skillIndex.activeSkillCount,
      coldSkillCount: skillIndex.coldSkillCount,
      dormantSkillCount: skillIndex.dormantSkillCount,
      activationPolicies: skillIndex.activationPolicies,
      autoSkills: (skillIndex.skills || []).filter(({ activationPolicy }) => activationPolicy === 'auto')
        .map(({ skillId, activation }) => ({ skillId, activation })),
      explicitOnlySkills: (skillIndex.skills || []).filter(({ activationPolicy }) => activationPolicy === 'explicit-only')
        .map(({ skillId }) => skillId),
      blocked: skillIndex.blocked,
      unavailable: skillIndex.unavailable,
    } : { status: 'unavailable', error: skillIndexError },
    incidents: {
      count: incidents.incidents.length,
      open: incidents.incidents.filter(({ status }) => status === 'open').length,
      guarded: incidents.incidents.filter(({ status }) => status === 'guarded').length,
    },
    repositories: repoAudits,
    findings,
  };
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(`${usage()}\n`);
  } else {
    const report = await buildActivationHealth(options);
    if (options.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else {
      process.stdout.write(`Activation health: ${report.status.toUpperCase()} (${report.summary.errorCount} error, ${report.summary.warningCount} warning)\n`);
      process.stdout.write(`Routes: ${report.routing.coveredNodes}/${report.routing.totalNodes}; hard owners: ${report.enforcement.coveredDocs}/${report.enforcement.totalHardDocs}; resident context: ${report.context.residentEntryBytes}/${report.context.residentEntryBudgetBytes} bytes\n`);
      for (const item of report.findings) process.stdout.write(`- [${item.severity}] ${item.code}: ${item.message}\n`);
    }
    if (report.status === 'fail') process.exitCode = 1;
  }
}
