import path from 'node:path';

import {
  fileBytes,
  matchSignals,
  readJson,
  routeDisabledByFacts,
} from './fractal-routing-support.mjs';

function normalizeRecoveryMode(value) {
  if (value === true || value === 'always') return 'always';
  if (value === 'on-anomaly') return 'on-anomaly';
  return 'off';
}

export function normalizeRejectedRoutes(values) {
  const seen = new Set();
  const normalized = [];
  for (const value of Array.isArray(values) ? values : []) {
    const id = String(typeof value === 'string' ? value : value?.id || '').trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push({ id, reason: 'agent-rejected' });
  }
  return normalized;
}

const RECOVERY_STOP_WORDS = new Set([
  'about', 'after', 'before', 'from', 'into', 'needs', 'scope', 'task', 'that',
  'their', 'this', 'user', 'when', 'with',
]);

function recoveryTokens(value) {
  const normalized = String(value || '').normalize('NFKC').toLowerCase();
  const tokens = new Set(
    (normalized.match(/[a-z0-9][a-z0-9-]{2,}/g) || [])
      .filter((token) => !RECOVERY_STOP_WORDS.has(token)),
  );
  for (const sequence of normalized.match(/[\u3400-\u9fff]{2,}/g) || []) {
    for (let index = 0; index < sequence.length - 1; index += 1) {
      tokens.add(sequence.slice(index, index + 2));
    }
  }
  return tokens;
}

function semanticRecoveryHit(description, prompt) {
  const promptTokens = recoveryTokens(prompt);
  if (promptTokens.size === 0) return false;
  let overlap = 0;
  for (const token of recoveryTokens(description)) {
    if (promptTokens.has(token)) overlap += 1;
    if (overlap >= 2) return true;
  }
  return false;
}

function matchRecoveryNode(node, context) {
  if (routeDisabledByFacts(node, context.facts)) return [];
  const hits = matchSignals({
    id: node?.id,
    promptPatterns: node?.promptPatterns,
    pathPatterns: node?.pathPatterns,
    commandPatterns: node?.commandPatterns,
    outcomeSignals: node?.outcomeSignals,
    excludedOutcomeModes: node?.excludedOutcomeModes,
  }, context);
  if (!(node?.excludedOutcomeModes || []).includes(context.outcomeMode?.mode)
    && semanticRecoveryHit(node?.when, context.scopedPrompt ?? context.prompt)) {
    hits.push('description-recovery');
  }
  return hits;
}

function recoveryContext(context) {
  const relPaths = [];
  for (const value of context.relPaths) {
    relPaths.push(value);
    if (value.startsWith('devrules/')) relPaths.push(value.slice('devrules/'.length));
  }
  return {
    ...context,
    relPaths: [...new Set(relPaths)],
  };
}

function recoveryEvidenceStrength(hits) {
  const directHits = hits.filter((hit) => hit !== 'description-recovery');
  if (directHits.length > 1) return 'corroborated';
  if (directHits.length === 1) return 'direct';
  return 'weak';
}

function recoveryTarget(prefix, target) {
  const cleanTarget = String(target || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleanTarget || cleanTarget.startsWith('devrules/')) return cleanTarget;
  const cleanPrefix = String(prefix || '').replace(/\\/g, '/').replace(/^\.\/$/, '.').replace(/\/$/, '');
  return [cleanPrefix, cleanTarget].filter(Boolean).join('/').replace(/^\.\//, './');
}

export function attachFractalRecovery(rulesDir, result, {
  context,
  prefix,
  recoveryMode,
  rejectedRoutes,
}) {
  const mode = normalizeRecoveryMode(recoveryMode);
  const rejectionTriggered = rejectedRoutes.length > 0;
  const anomalyTriggered = result.receipt.assessment.status === 'unresolved';
  const activated = rejectionTriggered
    || mode === 'always'
    || (mode === 'on-anomaly' && anomalyTriggered);
  if (!activated) {
    return {
      ...result,
      receipt: {
        ...result.receipt,
        recovery: {
          activated: false,
          trigger: 'not-requested',
          indexAvailable: null,
          catalogBytesRead: 0,
          probedDomains: [],
          suggestedRoutes: [],
        },
      },
    };
  }

  const indexPath = path.join(rulesDir, 'routing', 'recovery-index.json');
  const index = readJson(indexPath);
  const trigger = rejectionTriggered
    ? 'agent-rejection'
    : mode === 'always'
      ? 'explicit'
      : result.receipt.assessment.reason;
  if (index?.schemaVersion !== 1 || !Array.isArray(index.nodes)) {
    return {
      ...result,
      receipt: {
        ...result.receipt,
        recovery: {
          activated: true,
          trigger,
          indexAvailable: false,
          catalogBytesRead: fileBytes(indexPath),
          probedDomains: [],
          suggestedRoutes: [],
        },
      },
    };
  }

  const rejectedIds = new Set(rejectedRoutes.map(({ id }) => id));
  const existingIds = new Set([
    ...result.routes.map(({ id }) => id),
    ...result.receipt.candidateRoutes.map(({ id }) => id),
  ]);
  const matchedDomainIds = new Set(result.receipt.matchedDomains.map(({ id }) => id));
  const expandedContext = recoveryContext(context);
  const candidates = [];
  for (const node of index.nodes) {
    if (!node?.id || rejectedIds.has(node.id) || existingIds.has(node.id)) continue;
    const via = matchRecoveryNode(node, expandedContext);
    if (via.length === 0) continue;
    candidates.push({
      id: node.id,
      domain: node.domain,
      kind: node.kind,
      impactScope: node.impactScope,
      target: recoveryTarget(prefix, node.target),
      disposition: 'suggested',
      via,
      evidenceStrength: recoveryEvidenceStrength(via),
      domainAffinity: matchedDomainIds.has(node.domain),
      order: Number.isSafeInteger(node.order) ? node.order : Number.MAX_SAFE_INTEGER,
      routingPriority: Number.isSafeInteger(node.routingPriority) ? node.routingPriority : 0,
    });
  }
  const evidenceRank = { corroborated: 3, direct: 2, weak: 1 };
  candidates.sort((left, right) =>
    evidenceRank[right.evidenceStrength] - evidenceRank[left.evidenceStrength]
    || Number(right.domainAffinity) - Number(left.domainAffinity)
    || right.routingPriority - left.routingPriority
    || left.order - right.order
    || left.id.localeCompare(right.id));
  const suggestedRoutes = candidates.map(({
    order,
    routingPriority,
    ...candidate
  }) => candidate);
  return {
    ...result,
    receipt: {
      ...result.receipt,
      recovery: {
        activated: true,
        trigger,
        indexAvailable: true,
        catalogBytesRead: fileBytes(indexPath),
        probedDomains: [...new Set(index.nodes.map(({ domain }) => domain).filter(Boolean))],
        suggestedRoutes,
      },
    },
  };
}
