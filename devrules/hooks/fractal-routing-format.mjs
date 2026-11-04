import {
  formatActivationDirective,
  normalizeActivationContract,
  ROUTING_REPLY_PRIVACY_NOTE,
} from './workflow-activation-core.mjs';

export { ROUTING_REPLY_PRIVACY_NOTE };

export function formatRouteInstruction(route) {
  const required = Array.isArray(route?.requiredReads) ? route.requiredReads : [];
  const conditional = Array.isArray(route?.conditionalRoutes) ? route.conditionalRoutes : [];
  const assets = Array.isArray(route?.suggestedAssets) ? route.suggestedAssets : [];
  const authority = Array.isArray(route?.authorityGates) ? route.authorityGates : [];
  const activation = formatActivationDirective(route);
  const skip = route?.skipPolicy?.requiresReason
    ? `; skip only with reason=${route.skipPolicy.allowedReasons.join('|')}`
    : route?.skipPolicy?.skippable === false ? '; non-skippable' : '';
  const compact = (targets, limit = 3) => targets.length <= limit
    ? targets.join(',')
    : `${targets.slice(0, limit).join(',')},+${targets.length - limit}`;
  return [
    `${route.id}${route.dependency ? ' (dependency)' : ''} [${route.invocationPolicy || 'evidence_triggered'}]: read ${route.target}`,
    required.length > 0 ? `required=${compact(required)}` : '',
    conditional.length > 0 ? `conditional=${compact(conditional)}` : '',
    assets.length > 0 ? `suggested-assets=${compact(assets)}` : '',
    authority.length > 0 ? `authority-gated=${compact(authority)}` : '',
    activation,
  ].filter(Boolean).join('; ') + skip;
}

export function formatInvocationClosure(routes, { maxChars = 360 } = {}) {
  const candidates = (Array.isArray(routes) ? routes : [])
    .filter((route) => ['core_invariant', 'default_standard', 'explicit_protected'].includes(route.invocationPolicy)
      || route.requiredReads?.length > 0
      || route.conditionalRoutes?.length > 0
      || route.authorityGates?.length > 0)
    .map((route) => {
      const fields = [`${route.id}[${route.invocationPolicy || 'evidence_triggered'}]`];
      if (route.requiredReads?.length > 0) fields.push(`required=${route.requiredReads.slice(0, 2).join(',')}${route.requiredReads.length > 2 ? `,+${route.requiredReads.length - 2}` : ''}`);
      if (route.conditionalRoutes?.length > 0) fields.push(`conditional=${route.conditionalRoutes.length}`);
      if (route.suggestedAssets?.length > 0) fields.push(`assets=${route.suggestedAssets.length}`);
      if (route.authorityGates?.length > 0) fields.push(`authority=${route.authorityGates.length}`);
      if (route.skipPolicy?.requiresReason) fields.push('skip=reason-required');
      if (route.skipPolicy?.skippable === false) fields.push('non-skippable');
      const activation = normalizeActivationContract(route.activationContract);
      if (activation) {
        const obligationCount = [
          activation.requiredSkills,
          activation.requiredCapabilities,
          activation.requiredActions,
          activation.requiredArtifacts,
          activation.requiredEvidence,
          activation.decisions,
        ].reduce((sum, values) => sum + values.length, 0);
        if (obligationCount) fields.push(`activation=${obligationCount}`);
      }
      return fields.join(' ');
    });
  const accepted = [];
  for (const candidate of candidates) {
    const remaining = candidates.length - accepted.length - 1;
    const suffix = remaining > 0 ? ` | +${remaining} routes` : '';
    if ([...accepted, candidate].join(' | ').length + suffix.length > maxChars) break;
    accepted.push(candidate);
  }
  const remaining = candidates.length - accepted.length;
  return accepted.length === 0
    ? remaining > 0 ? `+${remaining} invocation routes` : ''
    : `${accepted.join(' | ')}${remaining > 0 ? ` | +${remaining} routes` : ''}`;
}

export function formatRoutingReceipt(receipt, { includeSelected = true } = {}) {
  if (!receipt) return '';
  const compactIds = (entries, limit = 3) => {
    const ids = entries.map(({ id }) => id);
    return ids.length === 0 ? '-' : `${ids.slice(0, limit).join(',')}${ids.length > limit ? `,+${ids.length - limit}` : ''}`;
  };
  const assessment = receipt.assessment?.status || '-';
  const suggested = receipt.recovery?.suggestedRoutes?.length || 0;
  const selected = receipt.selectedNodes.map(({ id }) => id).join(',') || '-';
  const dependencies = receipt.dependencyClosure.map(({ id }) => id).join(',') || '-';
  const excluded = compactIds(receipt.excludedCandidates);
  const unresolved = receipt.unresolvedDependencies.map(({ id }) => id).join(',') || '-';
  const required = receipt.requiredConsiderations?.length || 0;
  const conditional = receipt.conditionalRoutes?.length || 0;
  const assets = receipt.suggestedAssets?.length || 0;
  const authority = receipt.authorityGates?.length || 0;
  const activation = receipt.activationContracts?.length || 0;
  return [
    `Route receipt: mode=${receipt.mode}`,
    `assessment=${assessment}`,
    receipt.promptIntent ? `outcome=${receipt.promptIntent.outcomeMode.mode}; semantic=${receipt.promptIntent.semanticValidation}` : '',
    includeSelected && selected !== '-' ? `selected=${selected}` : '',
    dependencies !== '-' ? `requires=${dependencies}` : '',
    required > 0 ? `must-consider=${required}` : '',
    conditional > 0 ? `conditional=${conditional}` : '',
    assets > 0 ? `assets=${assets}` : '',
    authority > 0 ? `authority=${authority}` : '',
    activation > 0 ? `activation=${activation}` : '',
    excluded !== '-' ? `excluded=${excluded}` : '',
    suggested > 0 ? `suggested=${suggested}` : '',
    unresolved !== '-' ? `unresolved=${unresolved}` : '',
    `read=${receipt.catalogBytesRead}B.`,
  ].filter(Boolean).join('; ');
}

export function formatRoutingAdvisory(receipt) {
  if (!receipt?.assessment) return '';
  const intent = receipt.promptIntent;
  const intentGuide = intent?.semanticValidation === 'agent-required'
    ? `Intent: ${intent.outcomeMode.mode}; ${intent.outcomeMode.mode === 'executable'
      ? intent.outcomeMode.writeScope === 'documents_only'
        ? 'write and verify only requested document artifacts; do not change code, runtime rules or configuration'
        : 'candidate implementation intent; confirm the raw request before editing, then finish implementation/proof if requested; preserve read-only and deferred subtasks'
      : 'read-only or unmatched routing does not mean shallow analysis'}. Check the requested deliverable and exclusions; patterns are not semantic proof. Reroute with --reject.`
    : '';
  if (receipt.assessment.status === 'direct') return intentGuide;
  const alternatives = [];
  const seen = new Set();
  for (const candidate of [
    ...(receipt.excludedCandidates || []),
    ...(receipt.recovery?.suggestedRoutes || []),
  ]) {
    if (!candidate?.id || seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    alternatives.push({
      id: candidate.id,
      target: String(candidate.target || ''),
    });
  }
  const preview = alternatives.slice(0, 1);
  const remainder = alternatives.length - preview.length;
  const alternativeLabel = preview.length > 0
    ? `${preview.map(({ id, target }) => target ? `${id}->${target}` : id).join(',')}${remainder > 0 ? `,+${remainder}` : ''}`
    : 'none';
  return [intentGuide, `Route guidance: ${receipt.assessment.status}/${receipt.assessment.reason}; consider=${alternativeLabel}. Advisory: verify outcome/gates; reroute if needed.`].filter(Boolean).join(' ');
}
