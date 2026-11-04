// Pure gate guard shared by Pi and the global host hooks.
//
// The legacy compiled registry remains supported for rule-local command/path
// gates. Safeguard is evaluated first and supplies cross-domain aggregation,
// non-delegable Secret Output blocking, host-capability truth, and content-free
// receipts. The module is side-effect free: host adapters own persistence and
// blocking.

import path from 'node:path';

import { globToRegExp } from './cursor-routing-core.mjs';
import { actionKindForToolName, classifyCommandEffect, normalizeHostAction } from './action-envelope.mjs';
import { executedCommandText, parseShellCommand } from './safeguard-shell-segments.mjs';
import {
  evaluateSafeguardAction,
  renderSafeguardBlockReason,
} from './safeguard-core.mjs';

function commandRegex(pattern) {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

function pathMatcher(pattern) {
  try {
    return globToRegExp(pattern);
  } catch {
    return null;
  }
}

function portablePath(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+/g, '/');
}

function pathCandidates(value, { repoRoot = '', cwd = repoRoot, sourceRootAlias = false } = {}) {
  const raw = String(value || '');
  if (!raw) return [];
  const candidates = new Set([portablePath(raw).replace(/^\.\//, '')]);
  if (!repoRoot) return [...candidates];
  const root = path.resolve(repoRoot);
  const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(cwd || root, raw);
  const relative = path.relative(root, absolute);
  if (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
    const portableRelative = portablePath(relative);
    if (portableRelative) {
      candidates.add(portableRelative);
      candidates.add(`${path.basename(root)}/${portableRelative}`);
      if (sourceRootAlias) candidates.add(`devrules/${portableRelative}`);
    }
  }
  return [...candidates];
}

function safeActionSummary(action) {
  return Object.freeze({
    schemaVersion: 1,
    kind: String(action?.kind || 'unknown'),
    effectClass: String(action?.effectClass || 'unknown'),
    authorityBoundary: String(action?.authorityBoundary || 'routine'),
    credentialUse: action?.credentialUse === true,
    recoverability: String(action?.recoverability || 'unknown'),
    pathScope: String(action?.pathScope || 'none'),
    outsideRepo: action?.outsideRepo === true,
  });
}

function compileLegacyRegistry(registry, { isSourceRoot = false } = {}) {
  if (registry?.schemaVersion !== 1 || !Array.isArray(registry.rules)) return [];
  const compiled = [];
  for (const rule of registry.rules) {
    if (rule.scope?.sourceRootOnly === true && !isSourceRoot) continue;
    const entries = [];
    for (let index = 0; index < (rule.protect || []).length; index += 1) {
      const entry = rule.protect[index];
      const base = {
        entryId: `${String(rule.ruleId || 'rule')}:${index + 1}`,
        actionKinds: new Set((entry.tools || []).map(actionKindForToolName)),
        remediation: String(entry.remediation || ''),
        mode: entry.mode || rule.mode || 'observe',
      };
      if (entry.command !== undefined) {
        const regex = commandRegex(entry.command);
        if (regex) entries.push({ ...base, kind: 'command', regex });
      } else if (entry.path !== undefined) {
        const matcher = pathMatcher(entry.path);
        if (matcher) entries.push({ ...base, kind: 'path', matcher });
      }
    }
    if (entries.length) {
      compiled.push({
        ruleId: String(rule.ruleId),
        rulePath: isSourceRoot
          ? String(rule.rulePath || '').replace(/^devrules\//, '')
          : String(rule.rulePath || ''),
        mode: rule.mode === 'enforce' ? 'enforce' : 'observe',
        escape: String(rule.escape || ''),
        entries,
      });
    }
  }
  return compiled;
}

function legacyMatches(compiled, action, options = {}) {
  if (!action || action.schemaVersion !== 1) return [];
  const matches = [];
  const rawCommand = typeof action.command === 'string' ? action.command : '';
  const parsed = parseShellCommand(rawCommand);
  const command = parsed.complete ? executedCommandText(parsed) : rawCommand;
  const inputPaths = Array.isArray(action.paths) ? action.paths : [];
  for (const rule of compiled) {
    for (const entry of rule.entries) {
      if (!entry.actionKinds.has(action.kind)) continue;
      if (entry.kind === 'command') {
        // These are mutation gates. Read-only searches and their pattern data
        // do not acquire the effect of a path mentioned in the command.
        if (action.effectClass === 'read') continue;
        entry.regex.lastIndex = 0;
        if (!command || !entry.regex.test(command)) continue;
        matches.push({ rule: { ...rule, mode: entry.mode }, entry, kind: 'command' });
        continue;
      }
      const matched = inputPaths.some((candidatePath) => pathCandidates(candidatePath, options)
        .some((candidate) => {
          entry.matcher.lastIndex = 0;
          return entry.matcher.test(candidate);
        }));
      if (matched) matches.push({ rule: { ...rule, mode: entry.mode }, entry, kind: 'path' });
    }
  }
  return matches;
}

function renderLegacyBlockReason(matches) {
  const primary = matches[0];
  const rules = [...new Set(matches.map(({ rule }) => rule.ruleId))];
  const remediations = [...new Set(matches.map(({ entry }) => entry.remediation).filter(Boolean))];
  const paths = [...new Set(matches.map(({ rule }) => rule.rulePath).filter(Boolean))];
  return [
    `devrules gate (${rules.join(', ')}): the normalized action reaches ${matches.length} protected policy surface(s).`,
    ...remediations.slice(0, 3),
    primary?.rule.escape ? `Escape: ${primary.rule.escape}` : '',
    paths.length ? `Read ${paths.join(', ')} before retrying.` : '',
    'Do not weaken, encode, split, or substitute tools to bypass the gate.',
  ].filter(Boolean).join(' ');
}

function safeguardDescriptor(evaluation, action) {
  const blocking = evaluation.decision === 'block';
  return {
    ruleId: evaluation.policies[0] || 'devrules-safeguard',
    rulePath: 'rules/safeguard.md',
    mode: blocking ? 'enforce' : 'observe',
    kind: 'safeguard',
    tool: String(action?.host?.tool || ''),
    action: safeActionSummary(action),
    coverage: blocking ? 'enforced' : 'observed',
    detail: `risk=${evaluation.risk};decision=${evaluation.decision};receipt=${evaluation.receipt.receiptId}`,
    remediation: blocking
      ? 'Use a content-free status/probe or bounded credential workflow.'
      : 'Resolve the Safeguard plan/authority obligation before the protected lifecycle boundary.',
    escape: evaluation.nonDelegable
      ? 'No value-bearing escape exists for a non-delegable sensitive-output boundary.'
      : 'A separately validated exact-scope authority or plan may satisfy this delegable policy.',
    reason: blocking
      ? renderSafeguardBlockReason(evaluation)
      : [
        `devrules Safeguard observed risk=${evaluation.risk} decision=${evaluation.decision}.`,
        `reasons=${evaluation.reasons.join(',') || 'policy-obligation'}.`,
        'Read rules/safeguard.md and complete the required plan/authority evidence before crossing the protected boundary.',
      ].join(' '),
    safeguardReceipt: evaluation.receipt,
  };
}

export function buildGateGuard(registry, { isSourceRoot = false, repoRoot = '' } = {}) {
  const registryAvailable = registry?.schemaVersion === 1 && Array.isArray(registry.rules);
  const compiled = compileLegacyRegistry(registry, { isSourceRoot });
  return {
    ruleCount: compiled.length,
    degraded: !registryAvailable,

    evaluateAction(action, { cwd = repoRoot, host = '', stage = 'implementation', authority = null } = {}) {
      if (!action || action.schemaVersion !== 1) return null;
      const safeguard = evaluateSafeguardAction(action, {
        host: host || String(action.host?.host || action.host?.surface || 'generic'),
        stage,
        event: 'before-tool',
        authority,
      });
      if (safeguard.decision === 'block') return safeguardDescriptor(safeguard, action);
      if (!registryAvailable && !isOrdinaryRecoveryAction(action)) return {
        mode: 'enforce', kind: 'checker-unavailable', ruleId: 'gate-registry-unavailable',
        action: safeActionSummary(action),
        reason: 'DevRules gate registry is unavailable for this action. Continue ordinary diagnosis and bounded adapter repair, then retry this action; this does not pause the task.',
      };

      const matches = legacyMatches(compiled, action, {
        repoRoot,
        cwd: repoRoot || cwd,
        sourceRootAlias: isSourceRoot,
      });
      if (matches.length) {
        const enforce = matches.some(({ rule }) => rule.mode === 'enforce');
        const primary = matches.find(({ rule }) => rule.mode === 'enforce') || matches[0];
        return {
          ruleId: primary.rule.ruleId,
          ruleIds: [...new Set(matches.map(({ rule }) => rule.ruleId))],
          rulePath: primary.rule.rulePath,
          mode: enforce ? 'enforce' : 'observe',
          kind: primary.kind,
          tool: String(action.host?.tool || ''),
          action: safeActionSummary(action),
          coverage: enforce ? 'enforced' : 'observed',
          detail: `matches=${matches.map(({ entry }) => entry.entryId).join(',')}`,
          remediation: primary.entry.remediation,
          escape: primary.rule.escape,
          reason: renderLegacyBlockReason(matches),
          safeguardReceipt: safeguard.receipt,
        };
      }

      if (safeguard.decision !== 'allow') return safeguardDescriptor(safeguard, action);
      return null;
    },

    evaluate(toolName, input, { cwd = repoRoot, host = '', stage = 'implementation', authority = null } = {}) {
      return this.evaluateAction(normalizeHostAction(toolName, input, { repoRoot, cwd }), {
        cwd, host, stage, authority,
      });
    },

    coverage() {
      return {
        status: 'instrumented',
        safeguard: {
          status: 'enforced',
          policy: 'devrules-safeguard',
          boundary: 'pre-tool-secret-output',
        },
        rules: compiled.map(({ ruleId, mode, entries }) => ({
          ruleId,
          status: mode === 'enforce' ? 'enforced' : entries.some((entry) => entry.mode === 'enforce') ? 'mixed' : 'instrumented',
        })),
      };
    },
  };
}

// A broken optional registry must not disable the tools needed to repair it.
// The independent Safeguard kernel still runs before this narrow recovery lane.
export function isOrdinaryRecoveryAction(action) {
  if (!action || action.credentialUse || action.authorityBoundary !== 'routine') return false;
  if (action.kind === 'filesystem-read') return action.paths.length > 0;
  if (action.kind === 'filesystem-write') return action.pathScope === 'repo'
    && !action.paths.some((value) => /(?:^|\/)\.github\/workflows(?:\/|$)/i.test(value));
  if (action.kind !== 'command') return false;
  const parsed = parseShellCommand(action.command);
  if (!parsed.complete || !parsed.segments.length) return false;
  return parsed.segments.every((segment) => {
    if (segment.redirects.length || segment.codeStrings.length) return false;
    if (classifyCommandEffect(segment.text).status === 'proven-read-only') return true;
    const args = segment.args.map((entry) => entry.value);
    const script = String(args[0] || '').replace(/\\/g, '/');
    const cliArgs = segment.program === 'devrules' ? args
      : segment.program === 'node' && /(?:^|\/)scripts\/devrules\.mjs$/.test(script) ? args.slice(1) : null;
    if (cliArgs) return ['session snapshot', 'repo preflight', 'location source'].includes(cliArgs.slice(0, 2).join(' '));
    return segment.program === 'node' && /(?:^|\/)scripts\/global-devrules\.mjs$/.test(script)
      && ['install', 'audit'].includes(args[1]);
  });
}

export function evaluateRecoveryTool(toolName, input, context = {}) {
  const action = normalizeHostAction(toolName, input, context);
  return buildGateGuard(null, context).evaluateAction(action, context);
}
