#!/usr/bin/env node
/**
 * evidence-harvest: read-only backfill of Debug-case *candidates* from evidence
 * a project already wrote.
 *
 * It never creates a case, never edits `memory/lessons.md`, and never invents an
 * oracle, a baseline, or a causal status. Without `--apply` it writes nothing.
 *
 * Usage:
 *   node scripts/evidence-harvest.mjs [--repo <path>] [--scan audit,devrules]
 *     [--max-excerpt 600] [--max-documents 0] [--json] [--apply] [--out <path>]
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  EVIDENCE_HARVEST_SCHEMA_VERSION,
  DEFAULT_EXCERPT_LIMIT,
  assertCandidatesAreNonPromotable,
  harvestDocument,
  summarizeHarvest,
} from './devrules-lib/evidence-harvest.mjs';
import { assertNoKnownSecrets, redactRetrospectiveText, stableRef } from './devrules-lib/retrospective-privacy.mjs';

const DEFAULT_SCAN_DIRECTORIES = Object.freeze(['audit', 'devrules']);
const DEFAULT_OUTPUT = path.join('devrules', 'debug', 'migration', 'evidence-candidates.json');
const SKIP_DIRECTORIES = new Set(['.git', 'node_modules', '.build', '.codegraph', 'dist', '.git.bak']);

function parseArgs(argv) {
  const options = {
    repo: process.cwd(),
    scan: [...DEFAULT_SCAN_DIRECTORIES],
    maxExcerpt: DEFAULT_EXCERPT_LIMIT,
    maxDocuments: 0,
    json: false,
    apply: false,
    out: '',
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--repo') options.repo = path.resolve(argv[++index]);
    else if (token === '--scan') options.scan = String(argv[++index]).split(',').map((item) => item.trim()).filter(Boolean);
    else if (token === '--max-excerpt') options.maxExcerpt = Number(argv[++index]);
    else if (token === '--max-documents') options.maxDocuments = Number(argv[++index]);
    else if (token === '--out') options.out = argv[++index];
    else if (token === '--json') options.json = true;
    else if (token === '--apply') options.apply = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return options;
}

function usage() {
  return `evidence-harvest.mjs

Reads milestone evidence that already exists in a project and emits
review-only Debug-case candidates. It never creates a case and never writes
unless --apply is given.

Flags:
  --repo <path>          project root (default: cwd)
  --scan <dirs>          comma-separated directories to walk (default: audit,devrules)
  --max-excerpt <n>      characters kept per candidate excerpt (default: ${DEFAULT_EXCERPT_LIMIT})
  --max-documents <n>    stop after n documents (default: 0 = all)
  --out <path>           output path, repo-relative (default: ${DEFAULT_OUTPUT})
  --json                 print the full result
  --apply                write the candidate file (default: dry-run)
  --help                 show this message

Exit code is 0 unless the run could not be completed. Advisory output is not a
failure: candidates are review input, not verdicts.`;
}

async function collectMarkdown(root, directories) {
  const files = [];
  for (const directory of directories) {
    const absolute = path.resolve(root, directory);
    let entries;
    try {
      entries = await fs.readdir(absolute, { recursive: true, withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const relative = path.relative(root, path.join(entry.parentPath || entry.path, entry.name)).replaceAll(path.sep, '/');
      if (relative.split('/').some((segment) => SKIP_DIRECTORIES.has(segment))) continue;
      files.push(relative);
    }
  }
  return [...new Set(files)].sort();
}

async function atomicWrite(target, content) {
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}`;
  await fs.writeFile(temporary, content, 'utf8');
  await fs.rename(temporary, target);
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  console.log(usage());
  process.exit(0);
}

const documentPaths = await collectMarkdown(options.repo, options.scan);
const selected = options.maxDocuments > 0 ? documentPaths.slice(0, options.maxDocuments) : documentPaths;

// Redaction is delegated to the shared privacy helper so candidates cannot
// carry PEM blocks, tokens, credentials, emails, or absolute paths. It returns
// a report object; the harvest module consumes the redacted text.
let redactionCount = 0;
const redact = (value) => {
  const report = redactRetrospectiveText(value, {
    maxChars: options.maxExcerpt,
    preserveWhitespace: true,
  });
  redactionCount += report.redactionCount;
  return report.text;
};

const documents = [];
for (const relative of selected) {
  const markdown = await fs.readFile(path.resolve(options.repo, relative), 'utf8').catch(() => null);
  if (markdown === null) continue;
  documents.push(harvestDocument({
    path: relative,
    markdown,
    excerptLimit: options.maxExcerpt,
    redact,
    stableRef,
  }));
}

const candidates = assertCandidatesAreNonPromotable(documents.flatMap((document) => document.candidates));
const summary = summarizeHarvest(documents);
const result = {
  schemaVersion: EVIDENCE_HARVEST_SCHEMA_VERSION,
  command: 'evidence-harvest',
  repo: options.repo,
  scanDirectories: options.scan,
  mode: options.apply ? 'apply' : 'dry-run',
  writesCase: false,
  writesLessons: false,
  redactionCount,
  summary,
  candidates,
  unclassifiedHeadings: summary.unclassifiedHeadings,
};

// Privacy boundary: refuse to emit anything that carries a known secret shape.
assertNoKnownSecrets(result);

if (options.apply) {
  const target = path.resolve(options.repo, options.out || DEFAULT_OUTPUT);
  await atomicWrite(target, `${JSON.stringify({ ...result, generatedAt: new Date().toISOString() }, null, 2)}\n`);
  result.outputPath = path.relative(options.repo, target).replaceAll(path.sep, '/');
}

if (options.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`evidence-harvest (${result.mode})`);
  console.log(`  documents scanned:      ${summary.documentCount}`);
  console.log(`  docs with open gates:   ${summary.documentsWithUnresolvedGates}`);
  console.log(`  candidates emitted:     ${summary.candidateCount} ${JSON.stringify(summary.candidatesBySignal)}`);
  console.log(`  sections:               ${JSON.stringify(summary.sectionTotals)}`);
  const mapped = [
    'unresolvedGates', 'rootCause', 'reproducedFailure', 'verification',
  ].reduce((total, key) => total + summary.sectionTotals[key], 0);
  const totalSections = mapped + summary.sectionTotals.unclassified;
  const mappedPercent = totalSections ? ((mapped / totalSections) * 100).toFixed(1) : '0.0';
  console.log(`  headings mapped:        ${mapped}/${totalSections} (${mappedPercent}%) across ${summary.unclassifiedHeadings.length} distinct unmapped titles`);
  const preview = candidates.slice(0, 5);
  for (const candidate of preview) {
    console.log(`\n  [${candidate.signal}/${candidate.confidence}] ${candidate.source.path}:${candidate.source.line} — ${candidate.source.heading}`);
    console.log(`    rootCause: ${candidate.rootCause.status} | verification: ${candidate.verification.status}`);
    console.log(`    ${candidate.excerpt.split('\n')[0].slice(0, 120)}`);
  }
  if (candidates.length > preview.length) console.log(`\n  … ${candidates.length - preview.length} more`);
  if (summary.unclassifiedHeadings.length) {
    // Most unmapped headings are benign out-of-scope sections (Goal, Scope,
    // Implementation). The list is kept because a *frequent* heading that looks
    // episode-like would be the proof that a harvest signal is missing.
    console.log('\n  Most frequent unmapped headings (a frequent episode-like one means a missing signal):');
    for (const entry of summary.unclassifiedHeadings.slice(0, 10)) {
      console.log(`    ${entry.count}×  ${entry.title}   (e.g. ${entry.examplePath})`);
    }
  }
  if (result.outputPath) console.log(`\n  wrote: ${result.outputPath}`);
  else console.log('\n  dry-run: nothing written. Candidate promotion requires real oracle + verification evidence.');
}
