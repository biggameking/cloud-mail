#!/usr/bin/env node
// Compares lexical prompt routing with "regex hints + Agent selection" on the
// routing benchmark corpus. `tasks` writes a label-free selection task for an
// Agent; `score` replays recorded Agent selections through the real runtime
// and scores both approaches against the corpus labels; `shadow` summarizes a
// device shadow log written by `devrules routing query --select`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { routeFractalContext } from '../hooks/fractal-routing-runtime.mjs';
import { resolveDeviceSpeech } from '../hooks/device-maintenance-bootstrap-core.mjs';
import { leafCardLines } from '../hooks/fractal-routing-cards.mjs';
import { resolveDomainNodes } from '../hooks/fractal-routing-matching.mjs';
import { summarizeRoutingShadowLog } from './devrules-lib/routing-shadow-log.mjs';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORPUS_REL = 'scripts/routing-benchmark-corpus.json';

function usage() {
  return `routing-selection-benchmark.mjs

Usage:
  node scripts/routing-selection-benchmark.mjs tasks [--root <devrules>] [--out <file>]
  node scripts/routing-selection-benchmark.mjs score --selections <file> [--root <devrules>] [--disagreements <jsonl>] [--json]
  node scripts/routing-selection-benchmark.mjs shadow --log <jsonl> [--json]

tasks writes a label-free task: each corpus prompt with its prompt-regex hints,
hard selections and candidate domains, plus every domain leaf card. It never
includes mustInclude/mustExclude labels.
score routes every corpus case twice through the shared runtime: lexical
(the primary router) and hint mode with the recorded Agent selection (leaves
keep their dependencies and obligations). It reports label passes, negative
cases, extra routes, unconditional read bytes and injected card bytes, and can
write one JSONL disagreement record per case whose route sets differ.
Reads only the catalog, corpus and given files; writes only --out/--disagreements.`;
}

function parseArgs(argv) {
  const args = { command: argv[0] || '', root: defaultRoot, out: '', selections: '', disagreements: '', log: '', json: false };
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--root') args.root = path.resolve(argv[++index]);
    else if (token === '--out') args.out = argv[++index];
    else if (token === '--selections') args.selections = argv[++index];
    else if (token === '--disagreements') args.disagreements = argv[++index];
    else if (token === '--log') args.log = argv[++index];
    else if (token === '--json') args.json = true;
    else if (token === '--help' || token === '-h') args.command = 'help';
    else throw new Error(`unknown argument: ${token}`);
  }
  return args;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

function catalogIdentity(root) {
  try {
    const template = readJson(path.join(root, 'template.json'));
    return { version: template.version, revision: template.revision };
  } catch {
    return { version: null, revision: null };
  }
}

function interpreted(prompt) {
  const interpretation = resolveDeviceSpeech(prompt, { context: 'routing' });
  return interpretation.status === 'ambiguous' ? '' : interpretation.interpretedText;
}

export function buildSelectionTasks(root) {
  const corpus = readJson(path.join(root, CORPUS_REL));
  const catalog = readJson(path.join(root, 'routing', 'root.json'));
  const cards = {};
  for (const domain of catalog.domains) {
    cards[domain.id] = leafCardLines(resolveDomainNodes(domain, readJson(path.join(root, domain.manifest)), catalog));
  }
  const tasks = corpus.cases.map((fixture) => {
    const result = routeFractalContext(root, { prompt: interpreted(fixture.prompt), promptSelection: 'hint' });
    const selection = result.receipt.agentSelection;
    return {
      id: fixture.id,
      prompt: fixture.prompt,
      hints: selection.hints.map(({ id }) => id),
      hardSelected: selection.hardSelected,
      candidateDomains: result.receipt.leafCards?.domains || [],
    };
  });
  return {
    schemaVersion: 1,
    catalog: catalogIdentity(root),
    instructions: 'For each task choose the routing leaves (ids from the leaf cards) that fit the request, or none. Hints are prompt-regex matches, not decisions; candidate domains are gate matches. Any leaf from any card may be chosen.',
    rootDomains: catalog.domains.map(({ id, description }) => ({ id, description })),
    cards,
    tasks,
  };
}

function readCosts(root) {
  const sizes = new Map();
  const isPathLike = (target) => /^[\w.@-]+(?:\/[\w.@-]+)*\.[A-Za-z0-9]+$/.test(target);
  return (routes) => {
    const targets = new Set();
    for (const route of routes) {
      for (const target of [route.target, ...(route.requiredReads || [])]) {
        targets.add(String(target || '').replace(/^\.\//, '').replace(/^devrules\//, ''));
      }
    }
    let bytes = 0;
    for (const target of targets) {
      if (!isPathLike(target)) continue;
      if (!sizes.has(target)) {
        sizes.set(target, fs.existsSync(path.join(root, target)) ? fs.statSync(path.join(root, target)).size : 0);
      }
      bytes += sizes.get(target);
    }
    return bytes;
  };
}

function scoreCase(fixture, routeIds) {
  const includeMisses = fixture.mustInclude.filter((id) => !routeIds.includes(id));
  const excludeViolations = fixture.mustExclude.filter((id) => routeIds.includes(id));
  return {
    pass: includeMisses.length === 0 && excludeViolations.length === 0,
    includeMisses,
    excludeViolations,
    extraRoutes: routeIds.filter((id) => !fixture.mustInclude.includes(id)),
  };
}

function summarize(rows, key) {
  const negative = rows.filter(({ fixture }) => fixture.mustInclude.length === 0);
  const sum = (values) => values.reduce((total, value) => total + value, 0);
  const sorted = rows.map((row) => row[key].readBytes).sort((a, b) => a - b);
  return {
    cases: rows.length,
    pass: rows.filter((row) => row[key].pass).length,
    includeMisses: sum(rows.map((row) => row[key].includeMisses.length)),
    excludeViolations: sum(rows.map((row) => row[key].excludeViolations.length)),
    negativeCases: negative.length,
    negativePass: negative.filter((row) => row[key].pass).length,
    routes: sum(rows.map((row) => row[key].routes.length)),
    extraRoutes: sum(rows.map((row) => row[key].extraRoutes.length)),
    readBytesTotal: sum(sorted),
    readBytesMedian: sorted[Math.floor(sorted.length / 2)] || 0,
    readBytesMax: sorted[sorted.length - 1] || 0,
  };
}

export function scoreSelections(root, selectionsDocument) {
  const corpus = readJson(path.join(root, CORPUS_REL));
  const selections = selectionsDocument.selections || {};
  const costOf = readCosts(root);
  const missingSelections = [];
  const rows = corpus.cases.map((fixture) => {
    const prompt = interpreted(fixture.prompt);
    const lexical = routeFractalContext(root, { prompt });
    const hinted = routeFractalContext(root, { prompt, promptSelection: 'hint' });
    if (!Object.hasOwn(selections, fixture.id)) missingSelections.push(fixture.id);
    const chosen = Array.isArray(selections[fixture.id]) ? selections[fixture.id] : [];
    const agent = routeFractalContext(root, {
      prompt,
      promptSelection: 'hint',
      selectedRoutes: chosen.length > 0 ? chosen : ['none'],
    });
    const lexicalIds = lexical.routes.map(({ id }) => id);
    const agentIds = agent.routes.map(({ id }) => id);
    return {
      fixture,
      chosen,
      unknown: agent.receipt.agentSelection?.unknown || [],
      cardBytes: hinted.receipt.leafCards?.bytes || 0,
      lexical: { routes: lexicalIds, readBytes: costOf(lexical.routes), ...scoreCase(fixture, lexicalIds) },
      agent: { routes: agentIds, readBytes: costOf(agent.routes), ...scoreCase(fixture, agentIds) },
    };
  });
  const disagreements = rows
    .filter((row) => row.lexical.routes.join() !== row.agent.routes.join())
    .map((row) => ({
      id: row.fixture.id,
      agentChoice: row.chosen,
      lexicalRoutes: row.lexical.routes,
      agentRoutes: row.agent.routes,
      lexicalPass: row.lexical.pass,
      agentPass: row.agent.pass,
      agentIncludeMisses: row.agent.includeMisses,
      agentExcludeViolations: row.agent.excludeViolations,
      readBytesDelta: row.agent.readBytes - row.lexical.readBytes,
    }));
  const cardBytes = rows.map(({ cardBytes }) => cardBytes).filter(Boolean).sort((a, b) => a - b);
  const lexical = summarize(rows, 'lexical');
  const agent = summarize(rows, 'agent');
  return {
    schemaVersion: 1,
    catalog: catalogIdentity(root),
    selector: selectionsDocument.selector || null,
    selectionCatalog: selectionsDocument.catalog || null,
    missingSelections,
    unknownSelections: rows.filter(({ unknown }) => unknown.length > 0).map(({ fixture, unknown }) => ({ id: fixture.id, unknown })),
    lexical,
    agent,
    matchesOrBeats: agent.pass >= lexical.pass && agent.negativePass >= lexical.negativePass
      && agent.excludeViolations <= lexical.excludeViolations,
    agentOnlyFailures: rows.filter((row) => row.lexical.pass && !row.agent.pass).map(({ fixture }) => fixture.id),
    lexicalOnlyFailures: rows.filter((row) => !row.lexical.pass && row.agent.pass).map(({ fixture }) => fixture.id),
    injectedCards: {
      cases: cardBytes.length,
      medianBytes: cardBytes[Math.floor(cardBytes.length / 2)] || 0,
      maxBytes: cardBytes[cardBytes.length - 1] || 0,
    },
    disagreementCount: disagreements.length,
    disagreements,
  };
}

function render(report) {
  const line = (label, value) => `${label.padEnd(24)} ${value}`;
  const side = (name, s) => `${name}: pass ${s.pass}/${s.cases}; negative ${s.negativePass}/${s.negativeCases}; include misses ${s.includeMisses}; exclude violations ${s.excludeViolations}; routes ${s.routes} (extra ${s.extraRoutes}); read median ${s.readBytesMedian}B, total ${s.readBytesTotal}B`;
  return [
    side('lexical', report.lexical),
    side('agent  ', report.agent),
    line('matches or beats:', report.matchesOrBeats),
    line('agent-only failures:', report.agentOnlyFailures.join(', ') || 'none'),
    line('lexical-only failures:', report.lexicalOnlyFailures.join(', ') || 'none'),
    line('disagreements:', report.disagreementCount),
    line('injected cards:', `${report.injectedCards.cases} cases; median ${report.injectedCards.medianBytes}B; max ${report.injectedCards.maxBytes}B`),
    report.missingSelections.length ? line('missing selections:', report.missingSelections.length) : '',
    report.unknownSelections.length ? line('unknown selections:', JSON.stringify(report.unknownSelections)) : '',
  ].filter(Boolean).join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command === 'tasks') {
    const text = `${JSON.stringify(buildSelectionTasks(args.root), null, 2)}\n`;
    if (args.out) fs.writeFileSync(args.out, text);
    else process.stdout.write(text);
    return;
  }
  if (args.command === 'score') {
    if (!args.selections) throw new Error('score requires --selections <file>');
    const report = scoreSelections(args.root, readJson(args.selections));
    if (args.disagreements) {
      fs.writeFileSync(args.disagreements, report.disagreements.map((entry) => JSON.stringify(entry)).join('\n') + '\n');
    }
    const { disagreements, ...summary } = report;
    process.stdout.write(args.json ? `${JSON.stringify(summary, null, 2)}\n` : `${render(report)}\n`);
    if (report.missingSelections.length) process.exitCode = 2;
    return;
  }
  if (args.command === 'shadow') {
    if (!args.log) throw new Error('shadow requires --log <jsonl>');
    const summary = summarizeRoutingShadowLog(fs.readFileSync(args.log, 'utf8'));
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${usage()}\n`);
  if (args.command !== 'help') process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`routing-selection-benchmark: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
