import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildGateGuard } from './pi-gate-guard.mjs';
import { buildFastIndex } from './pi-routing-fast-match.mjs';
import { activationSummary, ROUTING_REPLY_PRIVACY_NOTE } from './workflow-activation-core.mjs';

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

export function compactLegacyRoutingResult(result) {
  const receipt = result.receipt;
  const routes = (result.routes || []).map((route) => ({
    id: route.id,
    domain: route.domain,
    target: route.target,
    dependency: route.dependency === true,
    invocationPolicy: route.invocationPolicy,
    activation: activationSummary(route.activationContract),
  }));
  const requiredReads = unique((result.routes || []).flatMap((route) => route.requiredReads || []));
  const unresolved = unique([
    ...(receipt?.unresolvedDependencies || []).map((entry) => (
      typeof entry === 'string' ? entry : entry.id || entry.target
    )),
    ...(receipt?.excludedCandidates || [])
      .filter((entry) => entry.reason === 'route-budget')
      .map((entry) => entry.id),
  ]);
  const recovery = (receipt?.recovery?.suggestedRoutes || []).map((route) => ({
    id: route.id,
    target: route.target,
  }));
  const identity = {
    assessment: receipt?.assessment || null,
    promptIntent: receipt?.promptIntent || null,
    routes,
    requiredReads,
    unresolved,
    recovery,
    interpretation: result.interpretation?.status || 'unavailable',
  };
  const receiptId = 'sha256:' + crypto.createHash('sha256')
    .update(JSON.stringify(identity))
    .digest('hex')
    .slice(0, 16);
  return {
    schemaVersion: 1,
    status: result.interpretation?.status === 'ambiguous'
      ? 'ambiguous'
      : receipt?.assessment?.status || 'no-match',
    compatibilityMode: 'legacy-script',
    assessment: receipt?.assessment || null,
    promptIntent: receipt?.promptIntent || null,
    routes,
    requiredReads,
    unresolved,
    recovery,
    receiptId,
    interpretation: {
      status: result.interpretation?.status || 'unavailable',
      changed: result.interpretation?.changed === true,
      ambiguities: result.interpretation?.ambiguities || [],
    },
  };
}

export async function resolveRepoRoot(pi, cwd) {
  try {
    const git = await pi.exec('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { cwd, timeout: 5000 });
    if (git.code === 0 && git.stdout.trim()) return git.stdout.trim();
  } catch {
    // A non-Git directory may still contain a direct devrules authority.
  }
  return cwd;
}

async function readJsonFile(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export async function loadFastIndexForRepo(repo) {
  const candidates = [
    path.join(repo, 'devrules', 'hooks'),
    path.join(repo, 'hooks'),
  ];
  for (const hooksDir of candidates) {
    const shared = await readJsonFile(path.join(hooksDir, 'hooks.json'));
    if (!Array.isArray(shared?.hooks)) continue;
    const local = await readJsonFile(path.join(hooksDir, 'hooks.local.json'));
    const merged = Array.isArray(local?.hooks)
      ? { ...shared, hooks: [...shared.hooks, ...local.hooks] }
      : shared;
    return { index: buildFastIndex(merged), source: hooksDir };
  }
  return null;
}

function validRegistry(value) {
  return value?.schemaVersion === 1 && Array.isArray(value.rules) ? value : null;
}

// The installed registry (a sibling of this module) is the policy floor, as on
// Codex. A repository copy may add rules but never replace or remove installed
// ones, so working-tree content cannot switch the gates off. Without any valid
// registry the guard still runs the core Safeguard kernel over an empty rule set.
export async function loadGateGuardForRepo(pi, repo, {
  execDevrules,
  parseJson,
  installedRegistryUrl = new URL('./gate-registry.json', import.meta.url),
}) {
  const floor = validRegistry(await readJsonFile(fileURLToPath(installedRegistryUrl)))
    || { schemaVersion: 1, rules: [] };
  let local = null;
  if (repo) {
    for (const candidate of [
      path.join(repo, 'devrules', 'hooks', 'gate-registry.json'),
      path.join(repo, 'hooks', 'gate-registry.json'),
    ]) {
      local = validRegistry(await readJsonFile(candidate));
      if (local) break;
    }
  }
  const floorIds = new Set(floor.rules.map((rule) => rule?.ruleId));
  const registry = {
    ...floor,
    rules: [...floor.rules, ...(local?.rules || []).filter((rule) => !floorIds.has(rule?.ruleId))],
  };
  let isSourceRoot = false;
  if (repo) {
    try {
      const locationResult = await execDevrules(pi, ['location', 'source', '--json'], repo);
      const location = parseJson(locationResult);
      isSourceRoot = location?.sourceAvailable === true
        && Boolean(location.sourceRoot)
        && path.isAbsolute(location.sourceRoot)
        && path.resolve(location.sourceRoot) === path.resolve(repo);
    } catch {
      // Unresolved source scope leaves source-only gates inactive.
    }
  }
  return buildGateGuard(registry, { isSourceRoot, repoRoot: repo });
}

export function renderStickyContext(sticky) {
  const lines = ['## DevRules evidence routing receipts', ''];
  for (const route of sticky.routes) {
    lines.push((route.dependency ? 'REQUIRE' : 'SELECT') + ' ' + route.id + (route.target ? ' -> ' + route.target : ''));
    if (route.activation?.requiredSkills?.length) {
      lines.push('  required skills: ' + route.activation.requiredSkills.join(', '));
    }
    if (route.activation?.requiredEvidence?.length) {
      lines.push('  completion evidence: ' + route.activation.requiredEvidence.join(', '));
    }
  }
  if (sticky.requiredReads.length) {
    lines.push('Read in dependency order: ' + sticky.requiredReads.join(', '));
  }
  lines.push(
    'These routes were selected after in-task evidence changed the task boundary.',
    'Required workflow skills and completion evidence are fulfillment obligations, not optional context suggestions.',
    'This context does not grant protected-action authority.',
    ROUTING_REPLY_PRIVACY_NOTE,
  );
  return lines.join('\n');
}

export function renderRoutingContext(payload) {
  const routes = payload.routes || [];
  const reads = payload.requiredReads || [];
  const unresolved = payload.unresolved || [];
  const lines = [
    '## DevRules routing receipt',
    '',
    'Receipt: ' + (payload.receiptId || 'unavailable') + '; assessment: ' + (payload.assessment?.status || payload.status),
  ];
  if (payload.compatibilityMode) {
    lines.push('Adapter compatibility: ' + payload.compatibilityMode + ' (rolling-upgrade bridge).');
  }
  if (payload.assessment?.reason) lines.push('Reason: ' + payload.assessment.reason);
  if (payload.promptIntent) {
    lines.push('Outcome: ' + payload.promptIntent.outcomeMode.mode
      + '; required phases: ' + (payload.promptIntent.outcomeMode.requiredPhases.join(' -> ') || 'match requested analysis and evidence') + '.');
    if (payload.promptIntent.outcomeMode.writeScope === 'documents_only') {
      lines.push('Write and verify only requested document artifacts; do not change code, runtime rules or configuration.');
    }
    lines.push('Pattern selection is not semantic proof. Check the current objective and exclusions before activation; reject mismatches and reroute. Preserve read-only/deferred subtasks; read-only and no-match never imply shallow work.');
  }
  for (const route of routes) {
    lines.push((route.dependency ? 'REQUIRE' : 'SELECT') + ' ' + route.id + ' -> ' + route.target);
    if (route.activation?.requiredSkills?.length) {
      lines.push('  required skills: ' + route.activation.requiredSkills.join(', '));
    }
    if (route.activation?.requiredEvidence?.length) {
      lines.push('  completion evidence: ' + route.activation.requiredEvidence.join(', '));
    }
  }
  if (reads.length) lines.push('Read in dependency order: ' + reads.join(', '));
  if (unresolved.length) lines.push('Unresolved routing evidence: ' + unresolved.join(', '));
  if (payload.interpretation?.status === 'ambiguous') {
    lines.push('Speech interpretation is ambiguous. Ask for the missing choice and do not guess a route.');
  }
  lines.push(
    'This receipt selects context only; it does not grant project trust or protected-action authority.',
    'Rerun `devrules routing query` with new --path, --fact, or --event evidence when the task boundary changes.',
    ROUTING_REPLY_PRIVACY_NOTE,
  );
  return lines.join('\n');
}

export function latestSkillReceipt(entries, catalogDigest, sealedCatalogDigest) {
  const entry = [...(entries || [])].reverse().find((candidate) => (
    candidate?.type === 'custom'
    && candidate.customType === 'devrules-skill-routing'
    && candidate.data?.catalogDigest === catalogDigest
    && candidate.data?.sealedCatalogDigest === sealedCatalogDigest
  ));
  return entry?.data || null;
}
