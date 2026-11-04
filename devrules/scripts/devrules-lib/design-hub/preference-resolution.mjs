import { assertDesignHubPublicSafe, designHubDigest } from './contract.mjs';
import { validateDesignPreferenceContract } from './preference-contract.mjs';
import { loadPreferencePolicy } from './preference-policy.mjs';
import { fail, sortedDigests, exactDigestSet, unique } from './preference-evidence.mjs';
export { planPreferencePromotion } from './preference-promotion.mjs';

function constraintMatches(values, current) {
  return values.length === 0 || values.includes(current);
}

function allSurfacesMatch(values, current) {
  return values.length === 0 || current.every((entry) => values.includes(entry));
}

function scopeMatch(record, context) {
  const constraints = record.constraints;
  if (constraints.excludedProjectRefs.includes(context.projectRef)
    || constraints.excludedProductDomains.includes(context.productDomain)) {
    return '';
  }
  if (!constraintMatches(constraints.projectRefs, context.projectRef)
    || !constraintMatches(constraints.productDomains, context.productDomain)
    || !allSurfacesMatch(constraints.surfaceIds, context.surfaceIds)
    || !constraintMatches(constraints.surfaceTypes, context.surfaceType)
    || !constraintMatches(constraints.taskTypes, context.taskType)
    || !constraintMatches(constraints.platforms, context.platform)
    || !constraintMatches(constraints.locales, context.locale)
    || !constraintMatches(constraints.appearances, context.appearance)) {
    return '';
  }
  if (record.scope === 'task') {
    return record.scopeRef === context.sessionId ? 'exact' : '';
  }
  if (record.scope === 'project') {
    return record.scopeRef === context.projectRef ? 'exact' : '';
  }
  if (record.scope === 'user-domain') {
    return record.scopeRef === context.productDomain ? 'domain' : '';
  }
  if (record.scope === 'global-hypothesis') return 'global';
  return '';
}

function precedence(policy, scope) {
  const key = {
    task: 'exact-task-preference',
    project: 'exact-project-and-surface-preference',
    'user-domain': 'user-domain-preference',
    'global-hypothesis': 'user-global-hypothesis',
    'shared-candidate': 'shared-mechanism-candidate',
  }[scope];
  const index = policy.precedence.indexOf(key);
  return index < 0 ? 100 : index + 1;
}

function entryFor(record, policy, reason) {
  return {
    recordId: record.recordId,
    mechanismKey: record.mechanismKey,
    polarity: record.polarity,
    scope: record.scope,
    scopeRef: record.scopeRef,
    confidence: record.confidence,
    applyMode: record.applyMode,
    precedence: precedence(policy, record.scope),
    reason,
  };
}

export async function resolvePreferences({
  templateRoot,
  request,
  records,
}) {
  validateDesignPreferenceContract('preference-resolution-request', request);
  if (!Array.isArray(records) || records.length > 4096) fail('resolution-record-array-limit', '$records');
  records.forEach((entry) => (
    validateDesignPreferenceContract('preference-record', entry)
  ));
  exactDigestSet(request.recordDigests, sortedDigests(records), '$request.recordDigests');
  if (new Set(records.map(record=>record.recordId)).size !== records.length) fail('resolution-record-id-duplicate', '$records');
  if (records.some(({ userRef }) => userRef !== request.userRef)) {
    fail('resolution-user-binding', '$request.userRef');
  }
  const loaded = await loadPreferencePolicy(templateRoot);
  const explicitInstruction = Boolean(request.explicitInstructionDigest);
  const projectAuthorityDirective = Boolean(request.projectAuthorityDirectiveDigest);
  const matched = records.filter((record) => scopeMatch(record, request.context));
  const suppressed = [];
  const active = [];
  for (const record of matched) {
    if (request.asOf < record.updatedAt.slice(0,10)) {
      suppressed.push(entryFor(record, loaded.policy, 'record-from-future-context'));
    } else if (request.asOf > record.reviewAfter) {
      suppressed.push(entryFor(record, loaded.policy, 'record-expired-review-required'));
    } else if (record.status !== 'active') {
      suppressed.push(entryFor(record, loaded.policy, `record-status-${record.status}`));
    } else if (record.applyMode === 'never-auto') {
      suppressed.push(entryFor(record, loaded.policy, 'record-never-auto'));
    } else {
      active.push(record);
    }
  }

  if (explicitInstruction || projectAuthorityDirective) {
    for (const record of active) {
      suppressed.push(entryFor(
        record,
        loaded.policy,
        explicitInstruction
          ? 'current-explicit-user-instruction-overrides-memory'
          : 'current-project-authority-directive-overrides-memory',
      ));
    }
    const receipt = {
      schemaVersion: 1,
      command: 'design-hub preference resolve',
      status: 'overridden',
      requestDigest: designHubDigest(request),
      policyDigest: loaded.policyDigest,
      recommendations: [],
      suppressed: suppressed.sort((left, right) => (
        left.recordId.localeCompare(right.recordId)
      )),
      conflicts: [],
      override: {
        explicitInstruction,
        projectAuthorityDirective,
      },
      projectWriteCount: 0,
      sharedGitWriteCount: 0,
      networkRequestCount: 0,
    };
    validateDesignPreferenceContract('preference-resolution-receipt', receipt);
    assertDesignHubPublicSafe(receipt);
    return { ...receipt, receiptDigest: designHubDigest(receipt) };
  }

  const byMechanism = new Map();
  for (const record of active) {
    const entries = byMechanism.get(record.mechanismKey) || [];
    entries.push(record);
    byMechanism.set(record.mechanismKey, entries);
  }
  const recommendations = [];
  const conflicts = [];
  for (const [mechanismKey, values] of [...byMechanism.entries()]
    .sort(([left], [right]) => left.localeCompare(right))) {
    const ranked = values.map((record) => ({
      record,
      rank: precedence(loaded.policy, record.scope),
    }));
    const bestRank = Math.min(...ranked.map(({ rank }) => rank));
    const best = ranked.filter(({ rank }) => rank === bestRank);
    const lower = ranked.filter(({ rank }) => rank !== bestRank);
    for (const { record } of lower) {
      suppressed.push(entryFor(record, loaded.policy, 'lower-precedence-memory'));
    }
    const polarities = unique(best.map(({ record }) => record.polarity));
    if (polarities.length > 1) {
      const ids = best.map(({ record }) => record.recordId).sort();
      conflicts.push({
        mechanismKey,
        recordIds: ids,
        reason: 'Equal-precedence active records disagree; no scalar winner or silent overwrite is allowed.',
      });
      for (const { record } of best) {
        suppressed.push(entryFor(record, loaded.policy, 'equal-precedence-conflict'));
      }
      continue;
    }
    for (const { record } of best) {
      recommendations.push(entryFor(
        record,
        loaded.policy,
        'active-record-at-highest-matching-precedence',
      ));
    }
  }
  recommendations.sort((left, right) => (
    left.precedence - right.precedence
    || left.mechanismKey.localeCompare(right.mechanismKey)
    || left.recordId.localeCompare(right.recordId)
  ));
  suppressed.sort((left, right) => (
    left.precedence - right.precedence
    || left.mechanismKey.localeCompare(right.mechanismKey)
    || left.recordId.localeCompare(right.recordId)
  ));
  const receipt = {
    schemaVersion: 1,
    command: 'design-hub preference resolve',
    status: conflicts.length ? 'conflict' : 'ready',
    requestDigest: designHubDigest(request),
    policyDigest: loaded.policyDigest,
    recommendations,
    suppressed,
    conflicts,
    override: {
      explicitInstruction: false,
      projectAuthorityDirective: false,
    },
    projectWriteCount: 0,
    sharedGitWriteCount: 0,
    networkRequestCount: 0,
  };
  validateDesignPreferenceContract('preference-resolution-receipt', receipt);
  assertDesignHubPublicSafe(receipt);
  return { ...receipt, receiptDigest: designHubDigest(receipt) };
}
