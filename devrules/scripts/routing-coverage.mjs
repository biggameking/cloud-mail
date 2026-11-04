#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const args = { root: defaultRoot, json: false };
  const values = [...argv];
  while (values.length > 0) {
    const token = values.shift();
    if (token === '--root') args.root = path.resolve(values.shift());
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

function usage() {
  return `routing-coverage.mjs

Usage:
  node scripts/routing-coverage.mjs [--root <devrules>] [--json]

Read-only corpus-coverage report for the routing catalog. Replays the
benchmark corpus through the fractal runtime and cross-references the
recovery corpus, then reports which catalog nodes have no positive corpus
evidence. Uncovered nodes are advisory review signals for the periodic
pruning pass, never an automatic removal verdict.`;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function buildRoutingCoverage(root) {
  const rootCatalog = readJson(path.join(root, 'routing', 'root.json'));
  const nodes = new Map();
  for (const domain of rootCatalog.domains) {
    const manifest = readJson(path.join(root, domain.manifest));
    for (const node of Array.isArray(manifest.nodes) ? manifest.nodes : []) {
      if (!node?.id) continue;
      nodes.set(node.id, {
        id: node.id,
        domain: domain.id,
        kind: node.kind || manifest.defaults?.kind || 'workflow',
        event: node.event || '',
        promptDriven: Array.isArray(node.promptPatterns) && node.promptPatterns.length > 0,
        pathOrCommandDriven: (Array.isArray(node.pathPatterns) && node.pathPatterns.length > 0)
          || (Array.isArray(node.commandPatterns) && node.commandPatterns.length > 0),
        selected: 0,
        dependency: 0,
        excluded: 0,
        recoveryCorpus: 0,
      });
    }
  }

  const benchmark = readJson(path.join(root, 'scripts', 'routing-benchmark-corpus.json'));
  const unknownExpectations = [];
  for (const fixture of benchmark.cases) {
    for (const id of [...fixture.mustInclude, ...fixture.mustExclude]) {
      if (!nodes.has(id)) unknownExpectations.push({ case: fixture.id, node: id });
    }
    const result = routeFractalContext(root, { prompt: fixture.prompt, maxRoutes: 4 });
    const materializedRouteIds = new Set(result.routes.map(({ id }) => id));
    for (const route of result.routes) {
      const entry = nodes.get(route.id);
      if (!entry) continue;
      if (route.dependency) entry.dependency += 1;
      else entry.selected += 1;
    }
    // A selected adapter can deliberately collapse into a dependency that owns
    // the same materialized target. The routing receipt still proves that the
    // prompt selected that leaf, so retain it as corpus evidence without
    // double-counting routes that survived materialization.
    for (const selected of result.receipt.selectedNodes || []) {
      if (materializedRouteIds.has(selected.id)) continue;
      const entry = nodes.get(selected.id);
      if (entry) entry.selected += 1;
    }
    for (const candidate of result.receipt.excludedCandidates) {
      const entry = nodes.get(candidate.id);
      if (entry) entry.excluded += 1;
    }
  }

  const recoveryPath = path.join(root, 'scripts', 'routing-recovery-corpus.json');
  if (fs.existsSync(recoveryPath)) {
    const recovery = readJson(recoveryPath);
    for (const fixture of Array.isArray(recovery.cases) ? recovery.cases : []) {
      const referenced = [
        ...(fixture.baseline?.selectedNodes || []),
        ...(fixture.target?.mustSuggest || []),
      ];
      for (const id of referenced) {
        const entry = nodes.get(id);
        if (entry) entry.recoveryCorpus += 1;
      }
    }
  }

  const entries = [...nodes.values()];
  const covered = entries.filter((entry) =>
    entry.selected > 0 || entry.dependency > 0 || entry.excluded > 0 || entry.recoveryCorpus > 0);
  const uncovered = entries.filter((entry) => !covered.includes(entry));
  const promptCoverageGaps = uncovered.filter((entry) => entry.promptDriven);
  const nonPromptDriven = uncovered.filter((entry) => !entry.promptDriven);
  return {
    schemaVersion: 1,
    advisory: true,
    corpusCases: benchmark.cases.length,
    totalNodes: entries.length,
    coveredNodes: covered.length,
    promptCoverageEligibleNodes: entries.filter((entry) => entry.promptDriven).length,
    promptCoverageGaps: promptCoverageGaps.map(({ id, domain, kind }) => ({ id, domain, kind })),
    nonPromptDrivenNodes: nonPromptDriven.map(({ id, domain, kind, event, pathOrCommandDriven }) => ({
      id,
      domain,
      kind,
      event,
      pathOrCommandDriven,
      coverageMode: 'event-path-command-contract',
    })),
    uncoveredNodes: uncovered.map(({ id, domain, kind }) => ({ id, domain, kind })),
    unknownExpectations,
    nodes: entries.sort((left, right) =>
      left.domain.localeCompare(right.domain) || left.id.localeCompare(right.id)),
  };
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    process.exit(0);
  }
  const coverage = buildRoutingCoverage(args.root);
  if (args.json) {
    process.stdout.write(`${JSON.stringify(coverage, null, 2)}\n`);
  } else {
    process.stdout.write(`Routing coverage: ${coverage.coveredNodes}/${coverage.totalNodes} nodes with corpus evidence (${coverage.corpusCases} cases)\n`);
    for (const entry of coverage.nodes) {
      process.stdout.write(`${entry.domain}/${entry.id}: selected=${entry.selected} dependency=${entry.dependency} excluded=${entry.excluded} recovery=${entry.recoveryCorpus}\n`);
    }
    if (coverage.uncoveredNodes.length > 0) {
      process.stdout.write('Nodes without prompt-corpus evidence:\n');
      for (const entry of coverage.uncoveredNodes) {
        process.stdout.write(`- ${entry.domain}/${entry.id} (${entry.kind})\n`);
      }
    }
    process.stdout.write(`Prompt coverage gaps: ${coverage.promptCoverageGaps.length}; non-prompt-driven nodes: ${coverage.nonPromptDrivenNodes.length}\n`);
    for (const unknown of coverage.unknownExpectations) {
      process.stdout.write(`WARNING: corpus case ${unknown.case} expects unknown node ${unknown.node}\n`);
    }
  }
  if (coverage.unknownExpectations.length > 0) process.exitCode = 1;
}
