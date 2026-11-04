#!/usr/bin/env node
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NON_SOURCE_DIRECTORIES = new Set([
  '.codegraph',
  '.devrules-source-journal',
  '.git',
  'node_modules',
  'releases',
]);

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
  return `enforcement-coverage.mjs

Usage:
  node scripts/enforcement-coverage.mjs [--root <devrules>] [--json]

Read-only enforcement-coverage report. Scans current-source Markdown with
\`enforcement: hard\` in its YAML frontmatter and checks whether at least one
selftest file references the document's filename stem. Git metadata, ignored
source-safety journals, immutable releases, CodeGraph state, and dependencies are not source
coverage. Uncovered hard rules are advisory review candidates under
decision-threshold governance; zero selftest coverage never auto-downgrades a
rule.
`;
}

/**
 * Recursively collect .md files under dir.
 */
function collectMarkdown(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (NON_SOURCE_DIRECTORIES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectMarkdown(full));
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

/**
 * Collect all *selftest*.mjs file paths under scripts/.
 */
function collectSelftests(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (NON_SOURCE_DIRECTORIES.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSelftests(full));
    else if (entry.name.endsWith('-selftest.mjs')) out.push(full);
  }
  return out;
}

/**
 * Extract enforcement value from frontmatter text.
 */
function parseEnforcement(text) {
  const fmMatch = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fmMatch) return null;
  const fm = fmMatch[1];
  const line = fm.match(/^enforcement:\s*(\S+)/m);
  return line ? line[1].trim() : null;
}

/**
 * Build the enforcement-coverage report for the given devrules root.
 * Returns a plain JSON-serialisable object.
 */
export function buildEnforcementCoverage(root) {
  const mdFiles = collectMarkdown(root);
  const selftestFiles = collectSelftests(path.join(root, 'scripts'));
  const selftestContents = selftestFiles.map((f) => ({
    path: f,
    text: fs.readFileSync(f, 'utf8'),
  }));

  const hardDocs = [];
  for (const md of mdFiles) {
    const text = fs.readFileSync(md, 'utf8');
    const enforcement = parseEnforcement(text);
    if (enforcement !== 'hard') continue;
    const rel = path.relative(root, md);
    const stem = path.basename(md, '.md');
    const coverings = selftestContents
      .filter((st) => st.text.includes(stem))
      .map((st) => path.relative(root, st.path));
    hardDocs.push({
      document: rel,
      stem,
      selftests: coverings,
      covered: coverings.length > 0,
    });
  }

  const uncovered = hardDocs.filter((d) => !d.covered);
  return {
    schemaVersion: 1,
    advisory: true,
    scope: 'current-source',
    evidenceKind: 'selftest-text-reference',
    provesBehavior: false,
    totalHardDocs: hardDocs.length,
    coveredDocs: hardDocs.length - uncovered.length,
    uncoveredDocs: uncovered,
    docs: hardDocs.sort((a, b) => a.document.localeCompare(b.document)),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(usage() + '\n');
    return;
  }
  const report = buildEnforcementCoverage(args.root);
  if (args.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    return;
  }
  process.stdout.write(
    `Selftest reference coverage: ${report.coveredDocs}/${report.totalHardDocs} current hard docs referenced (not behavioral proof)\n`,
  );
  for (const d of report.docs) {
    const tag = d.covered ? 'covered' : 'UNCOVERED';
    const list = d.selftests.length > 0 ? d.selftests.join(', ') : '-';
    process.stdout.write(`  [${tag}] ${d.document} -> ${list}\n`);
  }
  if (report.uncoveredDocs.length > 0) {
    process.stdout.write(
      `\nAdvisory review candidates (no selftest reference):\n` +
        report.uncoveredDocs.map((d) => `- ${d.document}`).join('\n') +
        '\n',
    );
  }
}

const isDirectRun = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
