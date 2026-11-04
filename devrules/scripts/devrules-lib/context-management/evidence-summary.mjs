import { redactRetrospectiveText, sha256 } from '../retrospective-privacy.mjs';
import { cleanLine, unique, commandFrom, withoutBenignCounts } from './evidence-classification.mjs';

const TEST_FAILURE_RE = /(?:^|\s)(?:FAILED\s+|FAIL\s+|not ok\s+\d+\s*-?\s*|[✕×]\s*|\[FAIL(?:ED)?\]\s*)(.+)$/i;
const DIAGNOSTIC_RE = /(?:^|\b)(?:error|fatal|failed|failure|exception|traceback|panic|assertionerror|ts\d{4}|e[a-z0-9_]{3,})(?:\b|:)/i;
const PATH_WITH_LOCATION_RE = /(?:^|[\s"'`(])((?:\.{0,2}\/|\/)?(?:[\w@.+-]+\/)+[\w@.+ -]+\.[A-Za-z0-9]{1,16})(?::(\d+)(?::(\d+))?)?/g;
const COMMIT_RE = /\b[0-9a-f]{7,40}\b/gi;

export function diagnosticFingerprint(line, evidenceClass) {
  const normalized = cleanLine(line, 1_200)
    .replace(/\b0x[0-9a-f]+\b/gi, '<addr>')
    .replace(/\b\d+(?:\.\d+)?(?:ms|s|sec|seconds?)\b/gi, '<duration>')
    .replace(/:\d+(?::\d+)?\b/g, ':<line>')
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase();
  return `sha256:${sha256(`${evidenceClass}\0${normalized}`)}`;
}

export function collectDiagnostics(lines, evidenceClass, limit) {
  const diagnostics = [];
  const byFingerprint = new Map();
  for (const raw of lines) {
    const line = cleanLine(raw, 1_200);
    if (!line || !DIAGNOSTIC_RE.test(withoutBenignCounts(line))) continue;
    const fingerprint = diagnosticFingerprint(line, evidenceClass);
    const existing = byFingerprint.get(fingerprint);
    if (existing) {
      existing.count += 1;
      continue;
    }
    const entry = { fingerprint, severity: 'error', message: line, count: 1 };
    byFingerprint.set(fingerprint, entry);
    diagnostics.push(entry);
    if (diagnostics.length >= limit) break;
  }
  return diagnostics;
}

export function collectFailedTests(lines, limit) {
  const names = [];
  for (const raw of lines) {
    const line = cleanLine(raw, 1_200);
    const match = TEST_FAILURE_RE.exec(line);
    if (!match) continue;
    names.push(match[1].replace(/\s+-\s+.*$/, '').trim());
  }
  return unique(names, limit);
}

export function normalizePath(value) {
  const normalized = String(value || '')
    .replace(/^['"`]|['"`,;)]+$/g, '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .trim();
  return redactRetrospectiveText(normalized, { maxChars: 500 }).text;
}

export function collectPathsFromValue(value, out) {
  if (typeof value === 'string') {
    const normalized = normalizePath(value);
    if (normalized && normalized.length <= 500 && !/^[a-z]+:\/\//i.test(normalized)) out.add(normalized);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPathsFromValue(item, out);
  }
}

export function argumentPaths(args = {}) {
  const paths = new Set();
  const keys = ['path', 'file', 'filePath', 'filepath', 'target', 'destination', 'source', 'cwd', 'paths', 'files'];
  for (const key of keys) collectPathsFromValue(args[key], paths);
  return [...paths];
}

export function outputPathAnchors(text, limit) {
  const anchors = [];
  let match;
  PATH_WITH_LOCATION_RE.lastIndex = 0;
  while ((match = PATH_WITH_LOCATION_RE.exec(text)) && anchors.length < limit) {
    const path = normalizePath(match[1]);
    if (!path || /^[a-z]+:\/\//i.test(path)) continue;
    anchors.push({
      kind: match[2] ? 'line' : 'file',
      value: match[2] ? `${path}:${match[2]}${match[3] ? `:${match[3]}` : ''}` : path,
    });
  }
  return anchors;
}

export function collectAnchors({ text, call, failedTests, diagnostics, maxAnchorCount }) {
  const anchors = [];
  for (const path of argumentPaths(call?.arguments)) anchors.push({ kind: 'file', value: path });
  anchors.push(...outputPathAnchors(text, maxAnchorCount));
  for (const test of failedTests) anchors.push({ kind: 'test', value: test });
  for (const diagnostic of diagnostics) anchors.push({ kind: 'diagnostic', value: diagnostic.fingerprint });
  if (/\bgit\s+(?:log|show|diff)\b/i.test(commandFrom(call))) {
    for (const commit of unique(text.match(COMMIT_RE) || [], 24)) anchors.push({ kind: 'commit', value: commit });
  }
  const seen = new Set();
  return anchors.filter((anchor) => {
    const key = `${anchor.kind}\0${anchor.value}`;
    if (!anchor.value || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, maxAnchorCount);
}

export function shellMutationPaths(command) {
  const written = new Set();
  const deleted = new Set();
  const read = new Set();
  let match;
  const deleteRe = /(?:^|[;&|]\s*)rm\s+(?:-[^\s]+\s+)*(?:--\s+)?([^;&|\n]+)/g;
  while ((match = deleteRe.exec(command))) {
    for (const token of match[1].trim().split(/\s+/)) {
      const path = normalizePath(token);
      if (path && !path.startsWith('-')) deleted.add(path);
    }
  }
  const redirectRe = /(?:^|[^>])>{1,2}\s*([^\s;&|]+)/g;
  while ((match = redirectRe.exec(command))) {
    const path = normalizePath(match[1]);
    if (path) written.add(path);
  }
  const copyMoveRe = /(?:^|[;&|]\s*)(?:cp|mv|install)\s+(?:-[^\s]+\s+)*([^\s;&|]+)\s+([^\s;&|]+)/g;
  while ((match = copyMoveRe.exec(command))) {
    const source = normalizePath(match[1]);
    const destination = normalizePath(match[2]);
    if (source) read.add(source);
    if (destination) written.add(destination);
    if (/\bmv\b/.test(match[0]) && source) deleted.add(source);
  }
  return { read: [...read], written: [...written], deleted: [...deleted] };
}

export function collectMutations(call, evidenceClass, outcome) {
  const empty = { read: [], written: [], deleted: [] };
  if (outcome !== 'pass') return empty;
  const paths = argumentPaths(call?.arguments);
  if (evidenceClass === 'file-read' || evidenceClass === 'search') return { ...empty, read: paths };
  if (evidenceClass === 'file-write') return { ...empty, written: paths };
  if (evidenceClass === 'file-delete') return { ...empty, deleted: paths };
  if (['shell', 'build', 'test', 'git-status', 'git-diff', 'git-log'].includes(evidenceClass)) {
    return shellMutationPaths(commandFrom(call));
  }
  return empty;
}

export function boundedLines(lines, maxChars) {
  const result = [];
  let used = 0;
  for (const line of lines) {
    const clean = cleanLine(line, 1_500);
    if (!clean) continue;
    const cost = clean.length + 1;
    if (used + cost > maxChars) break;
    result.push(clean);
    used += cost;
  }
  return result;
}

export function summaryFromParts(title, parts, maxChars) {
  const lines = [title, ...parts].filter(Boolean);
  return boundedLines(lines, maxChars).join('\n');
}

export function summarizeTest(lines, outcome, failedTests, diagnostics, maxChars) {
  const summaryLines = lines.filter((line) => /\b(?:tests?|suites?|passed|failed|skipped|duration|time)\b/i.test(line));
  const parts = [];
  if (failedTests.length) {
    parts.push(`Failed tests (${failedTests.length}):`);
    parts.push(...failedTests.map((name) => `- ${name}`));
  }
  if (diagnostics.length) {
    parts.push(`Diagnostics (${diagnostics.length} unique):`);
    parts.push(...diagnostics.map((item) => `- ${item.message}${item.count > 1 ? ` [repeated ${item.count}x]` : ''}`));
  }
  parts.push(...unique(summaryLines.slice(-20), 20).map((line) => `- ${cleanLine(line, 1_200)}`));
  return summaryFromParts(`Test outcome: ${outcome}`, parts, maxChars);
}

export function summarizeBuild(lines, outcome, diagnostics, maxChars) {
  const parts = diagnostics.map((item) => `- ${item.message}${item.count > 1 ? ` [repeated ${item.count}x]` : ''}`);
  const totals = unique(lines.filter((line) => /\b(?:error|warning|built|compiled|checked|finished|failed|succeeded)\b/i.test(line)).slice(-20), 20);
  if (totals.length) parts.push('Outcome lines:', ...totals.map((line) => `- ${cleanLine(line, 1_200)}`));
  return summaryFromParts(`Build/check outcome: ${outcome}`, parts, maxChars);
}

export function summarizeGitDiff(lines, maxChars) {
  const structural = lines.filter((line) => /^(?:diff --git|index |--- |\+\+\+ |@@ )/.test(line));
  const changes = lines.filter((line) => /^[+-](?![+-])/.test(line));
  const selectedChanges = changes.length <= 80
    ? changes
    : [...changes.slice(0, 40), `[... ${changes.length - 80} changed lines omitted ...]`, ...changes.slice(-40)];
  return summaryFromParts('Git diff evidence:', [...structural, ...selectedChanges], maxChars);
}

export function summarizeGitStatus(lines, maxChars) {
  return summaryFromParts('Git status evidence:', lines.filter((line) => line.trim()).slice(0, 200), maxChars);
}

export function summarizeGitLog(lines, maxChars) {
  return summaryFromParts('Git log evidence:', lines.filter((line) => line.trim()).slice(0, 80), maxChars);
}

export function summarizeSearch(lines, outcome, maxChars) {
  const nonEmpty = lines.filter((line) => line.trim());
  const selected = nonEmpty.length <= 120
    ? nonEmpty
    : [...nonEmpty.slice(0, 60), `[... ${nonEmpty.length - 120} result lines omitted ...]`, ...nonEmpty.slice(-60)];
  return summaryFromParts(`Search outcome: ${outcome}; result lines=${nonEmpty.length}`, selected, maxChars);
}

export function summarizeGeneric(lines, outcome, diagnostics, maxChars) {
  const nonEmpty = lines.filter((line) => line.trim());
  const selected = nonEmpty.length <= 80
    ? nonEmpty
    : [...nonEmpty.slice(0, 35), `[... ${nonEmpty.length - 70} lines omitted ...]`, ...nonEmpty.slice(-35)];
  const diagnosticLines = diagnostics.map((item) => `- ${item.message}${item.count > 1 ? ` [repeated ${item.count}x]` : ''}`);
  return summaryFromParts(`Tool outcome: ${outcome}`, [
    ...(diagnosticLines.length ? ['Diagnostics:', ...diagnosticLines] : []),
    'Selected output:',
    ...selected,
  ], maxChars);
}

export function summarizeEvidence(text, evidenceClass, status, failedTests, diagnostics, maxChars) {
  const lines = text.replace(/\r/g, '').split('\n');
  switch (evidenceClass) {
    case 'test': return summarizeTest(lines, status.outcome, failedTests, diagnostics, maxChars);
    case 'build': return summarizeBuild(lines, status.outcome, diagnostics, maxChars);
    case 'git-diff': return summarizeGitDiff(lines, maxChars);
    case 'git-status': return summarizeGitStatus(lines, maxChars);
    case 'git-log': return summarizeGitLog(lines, maxChars);
    case 'search': return summarizeSearch(lines, status.outcome, maxChars);
    default: return summarizeGeneric(lines, status.outcome, diagnostics, maxChars);
  }
}
