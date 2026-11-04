#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const LIFECYCLE_STATUSES = new Set(['active', 'reopened', 'superseded', 'archived']);
const HISTORY_MARKER = /ARCHIVE ONLY\s*\/\s*NOT ACTIVE AUTHORITY|HISTORICAL(?: RECORD)?|SUPERSEDED/i;
const STALE_REFERENCE = /generation[- ]?log|archive|history|rejected|superseded/i;
const ANTI_REFERENCE = /anti[- ]?reference|negative[- ]?example|反面(?:样例|案例)?/i;
const APP_ICON_HARD_GATE_SIGNALS = [
  ['geometry / boundary contract', /Geometry\s*\/\s*boundary contract/i],
  ['full-bleed outer boundary', /full[- ]bleed/i],
  ['anti-reference field', /Anti-reference/i],
  ['raw artifact prohibitions', /fuzzy|eraser|pixel/i],
  ['alpha/edge integrity', /(?:unexpected partial transparency|irregular alpha|soft[- ]mask|alpha\s*\/\s*edge|background[- ]removal|color[- ]key)/i],
  ['preview/editor boundary', /(?:Canvas|editor|preview|screenshot)[\s\S]{0,180}(?:presentation-only|never.*(?:source|parent|asset|acceptance))|(?:presentation-only|never.*(?:source|parent|asset|acceptance))[\s\S]{0,180}(?:Canvas|editor|preview|screenshot)/i],
  ['final artifact readback', /(?:final|saved|actual)\s+(?:standalone\s+)?(?:artifact|output).*readback|final artifact readback/i],
];

function parseArgs(argv) {
  const options = { json: false };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--brief') options.brief = path.resolve(argv[++index]);
    else if (token === '--history') options.history = path.resolve(argv[++index]);
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.help = true;
    else throw new Error('Unknown argument: ' + token);
  }
  return options;
}

function field(text, label) {
  const pattern = new RegExp('^\\s*(?:[-*]\\s*)?' + label + '\\s*:\\s*(.+?)\\s*$', 'im');
  return pattern.exec(text)?.[1]?.trim() ?? '';
}

function fieldBlock(text, label) {
  const pattern = new RegExp('^\\s*(?:[-*]\\s*)?' + label + '\\s*:', 'im');
  const match = pattern.exec(text);
  if (!match) return '';
  const remainder = text.slice(match.index);
  const nextSection = remainder.search(/\n##\s/m);
  return remainder.slice(0, nextSection === -1 ? remainder.length : nextSection);
}

function isEmpty(value) {
  return !value || /^(?:none|n\/a|not set|not approved|not applicable)$/i.test(value);
}

export function auditLogoAppIconAuthority({ briefText, historyText = '', briefPath = '' }) {
  const issues = [];
  const status = field(briefText, 'Lifecycle status').toLowerCase();
  const currentPath = field(briefText, 'Current authority path');
  const historyPath = field(briefText, 'Historical record path');
  const selectedMaster = field(briefText, 'Current selected master').toLowerCase();
  const activeReferences = fieldBlock(briefText, 'Active prompt/reference paths only')
    .split('\n')
    .filter((line) => /^\s*[-*]\s+/.test(line))
    .join('\n');
  const isAppIconBrief = /app[- ]icon/i.test(briefText);

  if (!LIFECYCLE_STATUSES.has(status)) {
    issues.push({ path: 'Lifecycle status', message: 'must be active, reopened, superseded, or archived' });
  }
  if (status === 'active' || status === 'reopened') {
    if (isEmpty(currentPath)) {
      issues.push({ path: 'Current authority path', message: 'required while lifecycle is ' + status });
    }
    if (STALE_REFERENCE.test(currentPath)) {
      issues.push({ path: 'Current authority path', message: 'must not point to history, archive, a generation log, or a rejected record' });
    }
  }
  if (isEmpty(historyPath)) {
    issues.push({ path: 'Historical record path', message: 'required so superseded evidence remains discoverable' });
  }
  if (!isEmpty(historyPath) && !isEmpty(currentPath) && historyPath === currentPath) {
    issues.push({ path: 'Historical record path', message: 'must be separate from the current authority path' });
  }
  if (STALE_REFERENCE.test(activeReferences)) {
    issues.push({ path: 'Active prompt/reference paths only', message: 'must exclude archives, histories, generation logs, rejected records, and superseded masters' });
  }
  if (ANTI_REFERENCE.test(activeReferences)) {
    issues.push({ path: 'Active prompt/reference paths only', message: 'must exclude anti-references and negative examples; they are evidence only' });
  }
  if (isAppIconBrief) {
    for (const [label, pattern] of APP_ICON_HARD_GATE_SIGNALS) {
      if (!pattern.test(briefText)) {
        issues.push({ path: 'App-icon hard gates', message: 'must record ' + label });
      }
    }
  }
  if (status === 'reopened' && !isEmpty(selectedMaster)) {
    issues.push({ path: 'Current selected master', message: 'must be none/not approved until a new candidate passes after reopening' });
  }
  if (historyText && !HISTORY_MARKER.test(historyText)) {
    issues.push({ path: 'history', message: 'must be visibly marked historical/archive-only/superseded' });
  }

  return {
    valid: issues.length === 0,
    status: issues.length === 0 ? 'pass' : 'blocked',
    briefPath,
    lifecycle: status || null,
    issues,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node logo-app-icon-authority-audit.mjs --brief <current-brief.md> [--history <history.md>] [--json]');
    return;
  }
  if (!options.brief) throw new Error('--brief is required');
  const briefText = await fs.readFile(options.brief, 'utf8');
  const historyText = options.history ? await fs.readFile(options.history, 'utf8') : '';
  const result = auditLogoAppIconAuthority({ briefText, historyText, briefPath: options.brief });
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log('Logo/App Icon authority: ' + result.status.toUpperCase());
    for (const issue of result.issues) console.log('Issue: ' + issue.path + ': ' + issue.message);
  }
  if (!result.valid) process.exitCode = 1;
}

if (process.argv[1] && path.basename(process.argv[1]) === path.basename(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error('Logo/App Icon authority audit failed: ' + error.message);
    process.exitCode = 1;
  });
}
