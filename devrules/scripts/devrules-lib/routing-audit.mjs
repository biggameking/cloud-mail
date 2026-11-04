// Session routing audit (execution guarantee M4): read-only summary of the
// devrules custom entries a Pi session recorded — routing receipts (turn-start
// vs evidence), gate-guard observations and blocks, and health snapshots.
// Read-only by construction: it only reads session JSONL files.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEVRULES_ENTRY_TYPES = new Set([
  'devrules-routing',
  'devrules-gate-audit',
  'devrules-health',
  'devrules-skill-routing',
  'devrules-workflow-plan',
  'devrules-workflow-verification',
]);

function findSessionFile(sessionRef, sessionsRoot) {
  const expanded = sessionRef.replace(/^~(?=\/|$)/, os.homedir());
  if (fs.existsSync(expanded) && fs.statSync(expanded).isFile()) return path.resolve(expanded);
  const roots = [sessionsRoot, path.join(os.homedir(), '.pi', 'agent', 'sessions')]
    .filter(Boolean)
    .filter((root, index, all) => all.indexOf(root) === index && fs.existsSync(root));
  const matches = [];
  const walk = (dir, depth) => {
    if (depth > 4 || matches.length > 5) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.name.endsWith('.jsonl') && entry.name.includes(sessionRef)) matches.push(full);
    }
  };
  for (const root of roots) walk(root, 0);
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    matches.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  }
  return matches[0];
}

export function summarizeSessionEntries(lines) {
  const summary = {
    sessionEntries: 0,
    routing: { receipts: 0, via: {}, routes: {}, receiptsById: {} },
    gate: { observations: 0, blocks: 0, byRule: {} },
    health: { snapshots: 0, failures: [] },
    skills: { receipts: 0 },
    activation: {
      routedContracts: 0,
      requiredSkills: {},
      requiredEvidence: {},
      plans: 0,
      verification: { pass: 0, incomplete: 0, invalid: 0 },
    },
  };
  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    summary.sessionEntries += 1;
    if (entry?.type !== 'custom') continue;
    const customType = String(entry.customType || '');
    if (!DEVRULES_ENTRY_TYPES.has(customType)) continue;
    const data = entry.data && typeof entry.data === 'object' ? entry.data : {};
    if (customType === 'devrules-routing') {
      summary.routing.receipts += 1;
      const via = data.via === 'evidence' ? 'evidence' : 'turn-start';
      summary.routing.via[via] = (summary.routing.via[via] || 0) + 1;
      for (const route of Array.isArray(data.routes) ? data.routes : []) {
        if (route?.id) summary.routing.routes[route.id] = (summary.routing.routes[route.id] || 0) + 1;
        if (route?.activation) {
          summary.activation.routedContracts += 1;
          for (const skillId of route.activation.requiredSkills || []) {
            summary.activation.requiredSkills[skillId] = (summary.activation.requiredSkills[skillId] || 0) + 1;
          }
          for (const evidenceId of route.activation.requiredEvidence || []) {
            summary.activation.requiredEvidence[evidenceId] = (summary.activation.requiredEvidence[evidenceId] || 0) + 1;
          }
        }
      }
      if (data.receiptId) {
        summary.routing.receiptsById[data.receiptId] = (summary.routing.receiptsById[data.receiptId] || 0) + 1;
      }
    } else if (customType === 'devrules-gate-audit') {
      const key = String(data.ruleId || 'unknown');
      summary.gate.byRule[key] = summary.gate.byRule[key] || { observations: 0, blocks: 0, modes: {} };
      if (data.action === 'blocked') {
        summary.gate.blocks += 1;
        summary.gate.byRule[key].blocks += 1;
      } else {
        summary.gate.observations += 1;
        summary.gate.byRule[key].observations += 1;
      }
      const mode = String(data.mode || 'observe');
      summary.gate.byRule[key].modes[mode] = (summary.gate.byRule[key].modes[mode] || 0) + 1;
    } else if (customType === 'devrules-health') {
      summary.health.snapshots += 1;
      for (const check of Array.isArray(data.checks) ? data.checks : []) {
        if (check?.status === 'failed') summary.health.failures.push(String(check.id || 'unknown'));
      }
    } else if (customType === 'devrules-skill-routing') {
      summary.skills.receipts += 1;
    } else if (customType === 'devrules-workflow-plan') {
      summary.activation.plans += 1;
    } else if (customType === 'devrules-workflow-verification') {
      const status = ['pass', 'incomplete', 'invalid'].includes(data.status) ? data.status : 'invalid';
      summary.activation.verification[status] += 1;
    }
  }
  summary.routing.distinctRoutes = Object.keys(summary.routing.routes).length;
  return summary;
}

function renderSummary(sessionFile, summary) {
  const lines = [`Session: ${sessionFile}`, `Entries scanned: ${summary.sessionEntries}`, ''];
  lines.push(`Routing receipts: ${summary.routing.receipts} (turn-start ${summary.routing.via['turn-start'] || 0}, evidence ${summary.routing.via.evidence || 0})`);
  const topRoutes = Object.entries(summary.routing.routes).sort((a, b) => b[1] - a[1]).slice(0, 12);
  for (const [id, count] of topRoutes) lines.push(`  route ${id}: ${count}`);
  lines.push('');
  lines.push(`Gate guard: ${summary.gate.observations} observation(s), ${summary.gate.blocks} block(s)`);
  for (const [rule, stats] of Object.entries(summary.gate.byRule)) {
    lines.push(`  ${rule}: observe=${stats.observations} blocked=${stats.blocks} modes=${JSON.stringify(stats.modes)}`);
  }
  lines.push('');
  lines.push(`Health snapshots: ${summary.health.snapshots}${summary.health.failures.length ? `, failures: ${[...new Set(summary.health.failures)].join(', ')}` : ''}`);
  lines.push(`Skill receipts: ${summary.skills.receipts}`);
  lines.push(`Workflow activation contracts: ${summary.activation.routedContracts}; plans: ${summary.activation.plans}`);
  lines.push(`Workflow verification: pass=${summary.activation.verification.pass} incomplete=${summary.activation.verification.incomplete} invalid=${summary.activation.verification.invalid}`);
  for (const [skill, count] of Object.entries(summary.activation.requiredSkills)) {
    lines.push(`  required skill ${skill}: ${count}`);
  }
  for (const [evidence, count] of Object.entries(summary.activation.requiredEvidence)) {
    lines.push(`  required evidence ${evidence}: ${count}`);
  }
  return lines.join('\n');
}

export async function runRoutingAuditCli(argv, options = {}) {
  const args = [...argv];
  let sessionRef = '';
  let asJson = false;
  let sessionsRoot = '';
  while (args.length) {
    const token = args.shift();
    if (token === '--session') sessionRef = String(args.shift() || '');
    else if (token === '--json') asJson = true;
    else if (token === '--sessions-root') sessionsRoot = String(args.shift() || '');
    else if (token === '--help' || token === '-h') {
      options.stdout?.('devrules routing audit --session <path-or-session-id> [--sessions-root <dir>] [--json]\n');
      return { exitCode: 0 };
    }
  }
  if (!sessionRef) {
    options.stderr?.('routing audit requires --session <path-or-session-id>\n');
    return { exitCode: 2 };
  }
  const sessionFile = findSessionFile(sessionRef, sessionsRoot);
  if (!sessionFile) {
    options.stderr?.(`no session file found for ${sessionRef}\n`);
    return { exitCode: 2 };
  }
  const lines = fs.readFileSync(sessionFile, 'utf8').split(/\r?\n/).filter(Boolean);
  const summary = summarizeSessionEntries(lines);
  summary.sessionFile = sessionFile;
  if (asJson) {
    options.stdout?.(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    options.stdout?.(`${renderSummary(sessionFile, summary)}\n`);
  }
  return { exitCode: 0 };
}
