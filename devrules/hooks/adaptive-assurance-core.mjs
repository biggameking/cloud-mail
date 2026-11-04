import crypto from 'node:crypto';

export const ADAPTIVE_ASSURANCE_SCHEMA_VERSION = 1;
export const ASSURANCE_PROFILES = Object.freeze(['guide', 'evaluate', 'guarded', 'protected']);
export const ASSURANCE_STAGES = Object.freeze(['activation', 'before_completion', 'pre_release']);
export const ASSURANCE_BOOLEAN_FACTS = Object.freeze([
  'production', 'destructive', 'financial', 'credential', 'privacy', 'legal',
  'externalWrite', 'publicRelease', 'irreversible', 'protectedAction',
  'ambiguousTarget', 'materialProductDecision', 'dataMigration',
  'securityBoundary', 'concurrencyBoundary', 'persistentState',
  'sharedContract', 'observedFailure', 'unresolvedCounterevidence',
  'weakObservability', 'materialConsequence', 'repeatedUserCorrection',
  'unresolvedOwnership',
]);
export const PROTECTED_ASSURANCE_FACTS = Object.freeze([
  'production', 'destructive', 'financial', 'credential', 'privacy', 'legal',
  'externalWrite', 'publicRelease', 'irreversible', 'protectedAction',
  'ambiguousTarget', 'materialProductDecision',
]);
export const GUARDED_ASSURANCE_FACTS = Object.freeze([
  'dataMigration', 'securityBoundary', 'concurrencyBoundary', 'persistentState',
  'sharedContract', 'observedFailure', 'unresolvedCounterevidence',
  'weakObservability', 'materialConsequence', 'repeatedUserCorrection',
  'unresolvedOwnership',
]);

const PROFILE_RANK = new Map(ASSURANCE_PROFILES.map((value, index) => [value, index]));
const STAGE_RANK = new Map(ASSURANCE_STAGES.map((value, index) => [value, index]));
const PROHIBITED_KEYS = new Set([
  'prompt', 'query', 'sourceText', 'sourceBody', 'content', 'transcript',
  'reasoning', 'chainOfThought',
]);
const ALIASES = Object.freeze({
  production: ['production', 'assurance.production'],
  destructive: ['destructive', 'assurance.destructive'],
  financial: ['financial', 'assurance.financial'],
  credential: ['credential', 'assurance.credential'],
  privacy: ['privacy', 'assurance.privacy'],
  legal: ['legal', 'assurance.legal'],
  externalWrite: ['externalWrite', 'external-write', 'assurance.external-write', 'assurance.external-effect'],
  publicRelease: ['publicRelease', 'public-release', 'assurance.public-release', 'assurance.release-boundary'],
  irreversible: ['irreversible', 'assurance.irreversible'],
  protectedAction: ['protectedAction', 'protected-action', 'assurance.protected-action'],
  ambiguousTarget: ['ambiguousTarget', 'ambiguous-target', 'assurance.ambiguous-target'],
  materialProductDecision: ['materialProductDecision', 'material-product-decision', 'assurance.material-product-decision'],
  dataMigration: ['dataMigration', 'data-migration', 'assurance.data-migration'],
  securityBoundary: ['securityBoundary', 'security-boundary', 'trustBoundary', 'trust-boundary', 'assurance.security-boundary', 'assurance.trust-boundary'],
  concurrencyBoundary: ['concurrencyBoundary', 'concurrency-boundary', 'assurance.concurrency-boundary'],
  persistentState: ['persistentState', 'persistent-state', 'stateBoundary', 'state-boundary', 'persistenceBoundary', 'persistence-boundary', 'assurance.state-boundary', 'assurance.persistence-boundary'],
  sharedContract: ['sharedContract', 'shared-contract', 'assurance.shared-contract'],
  observedFailure: ['observedFailure', 'observed-failure', 'reproducedFailure', 'reproduced-failure', 'assurance.observed-failure', 'assurance.reproduced-failure'],
  unresolvedCounterevidence: ['unresolvedCounterevidence', 'unresolved-counterevidence', 'counterevidence', 'assurance.counterevidence'],
  weakObservability: ['weakObservability', 'weak-observability', 'assurance.weak-observability'],
  materialConsequence: ['materialConsequence', 'material-consequence', 'assurance.material-consequence'],
  repeatedUserCorrection: ['repeatedUserCorrection', 'repeated-user-correction', 'assurance.repeated-user-correction'],
  unresolvedOwnership: ['unresolvedOwnership', 'unresolved-ownership', 'assurance.unresolved-ownership'],
});

const unique = (values) => [...new Set((values || []).filter(Boolean))];
const sorted = (values) => unique(values).sort((left, right) => left.localeCompare(right));
const pathKey = (value) => String(value || '').trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/^devrules\//, '');
const token = (value) => String(value || '').trim().toLowerCase().replace(/[._\s]+/g, '-').replace(/-+/g, '-');
const factKey = (value) => String(value || '').trim().replace(/_/g, '-').toLowerCase();
const ALIAS_LOOKUP = new Map(Object.entries(ALIASES).flatMap(([canonical, values]) => (
  values.map((value) => [factKey(value), canonical])
)));

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value)
      .filter((key) => key !== 'digest')
      .sort((left, right) => left.localeCompare(right))
      .map((key) => [key, stable(value[key])]));
  }
  return value;
}
function digest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')}`;
}
function maxRank(rank, fallback, values) {
  return values.filter((value) => rank.has(value)).reduce(
    (selected, value) => rank.get(value) > rank.get(selected) ? value : selected,
    fallback,
  );
}
const maxProfile = (...values) => maxRank(PROFILE_RANK, 'guide', values);
const maxStage = (...values) => maxRank(STAGE_RANK, 'activation', values);
const emptyFacts = () => Object.fromEntries(ASSURANCE_BOOLEAN_FACTS.map((fact) => [fact, false]));
const hasAny = (facts, names) => names.some((name) => facts[name] === true);

function routeId(route, index = 0) {
  return String(route?.routeId || route?.id || route?.nodeId || route?.workflowId || route?.target || `route-${index + 1}`).trim();
}
function routeRelation(route) {
  const value = token(route?.relation || route?.selectionKind || route?.matchKind || route?.activationSource || route?.source);
  const direct = route?.direct === true || route?.primary === true || route?.dependency === false
    || ['direct', 'primary', 'selected'].includes(value);
  const dependencyOnly = !direct && (route?.dependency === true || route?.dependencyOnly === true
    || ['dependency', 'dependency-only', 'required-read'].includes(value));
  const supplemental = !direct && !dependencyOnly && (route?.supplemental === true
    || ['supplemental', 'conditional', 'supporting'].includes(value));
  return { direct, dependencyOnly, supplemental, relationKnown: direct || dependencyOnly || supplemental };
}
function routeEnforcement(route) {
  return token(route?.governance?.enforcement || route?.enforcement || route?.invocationPolicy
    || route?.obligationRequirement || route?.policy || route?.mode);
}
function normalizedRoute(route, index) {
  const relation = routeRelation(route);
  const enforcement = routeEnforcement(route) || 'unknown';
  const explicit = token(route?.assuranceProfile || route?.profile);
  // Only a route that declares a protected action raises the profile to
  // protected. A `hard` or core-invariant label keeps the route's obligations
  // from being downgraded, but the label alone is text, not a protected fact.
  const protectedAction = route?.protected === true || route?.currentProtectedAction === true
    || Boolean(route?.protectedAction) || token(route?.invocationPolicy) === 'explicit-protected'
    || ['explicit-protected', 'protected'].includes(enforcement);
  const hard = protectedAction || route?.coreInvariant === true || route?.hard === true
    || ['hard', 'core-invariant'].includes(enforcement);
  const gated = enforcement === 'gate' || enforcement === 'guarded';
  const profile = PROFILE_RANK.has(explicit) ? explicit
    : protectedAction ? 'protected'
      : hard || gated ? 'guarded'
        : route?.readOnly === true && relation.direct ? 'guide'
          : relation.direct ? 'evaluate'
            : relation.dependencyOnly || relation.supplemental ? 'guide'
              : 'evaluate';
  const contractSkills = Array.isArray(route?.activationContract?.requiredSkills)
    ? route.activationContract.requiredSkills : [];
  return {
    routeId: routeId(route, index),
    target: pathKey(route?.target || route?.workflow || route?.path),
    enforcement,
    profile,
    ...relation,
    nonDowngradable: hard || gated || route?.nonDowngradable === true,
    requiredReads: sorted([...(route?.requiredReads || []), ...(route?.conditionalRoutes || [])].map(pathKey)),
    requiredSkills: sorted(contractSkills.map((item) => String(item?.id || item || '').trim())),
    reasonCodes: sorted([
      relation.direct && 'direct-route',
      relation.dependencyOnly && 'dependency-route',
      relation.supplemental && 'supplemental-route',
      protectedAction && 'protected-action-route',
      hard && !protectedAction && 'hard-route-local-retention',
      gated && 'gate-route-local-retention',
    ]),
  };
}

function explicitFacts(input) {
  const source = input?.facts && typeof input.facts === 'object' ? input.facts : input;
  const facts = emptyFacts();
  const invalidFacts = [];
  if (!source || typeof source !== 'object' || Array.isArray(source)) return { facts, invalidFacts };
  for (const [key, value] of Object.entries(source)) {
    const canonical = ALIAS_LOOKUP.get(factKey(key));
    if (!canonical) continue;
    if (typeof value !== 'boolean') invalidFacts.push(String(key));
    else facts[canonical] ||= value;
  }
  return { facts, invalidFacts: sorted(invalidFacts) };
}
function inferPromptFacts(text) {
  const facts = emptyFacts();
  const prompt = String(text || '').toLowerCase();
  if (!prompt) return facts;
  const execute = /\b(now|immediately|execute|run|perform|apply|deploy|publish|release|send|charge|bill|delete|drop|truncate|revoke|rotate|login|sign in)\b/i.test(prompt);
  if (!execute) return facts;
  facts.destructive = /\b(drop\s+table|truncate\s+table|delete\s+(?:the\s+)?(?:database|table|branch|repository|account|production\s+data)|destroy|wipe)\b/i.test(prompt);
  facts.production = /\b(production|prod\b|live\s+(?:environment|database|service))\b/i.test(prompt)
    && /\b(deploy|apply|execute|run|migrate|delete|write|change)\b/i.test(prompt);
  facts.financial = /\b(charge|bill|refund|transfer|withdraw|pay)\b/i.test(prompt)
    && /\b(real|actual|customer|card|account|invoice|funds?)\b/i.test(prompt);
  facts.credential = /\b(login|sign in|authenticate|rotate|revoke|use)\b/i.test(prompt)
    && /\b(real|actual|credential|password|token|secret|account)\b/i.test(prompt);
  facts.externalWrite = (
    /\b(send|publish|post|deploy|submit|notify)\b/i.test(prompt)
    || /\brelease\s+(?:the\s+|this\s+|current\s+|our\s+|my\s+)?(?:build|app|version)\b/i.test(prompt)
  ) && /\b(real|actual|customer|public|production|app store|play store|email|message)\b/i.test(prompt);
  facts.publicRelease = (
    /\b(publish|submit|deploy)\b/i.test(prompt)
    || /\brelease\s+(?:the\s+|this\s+|current\s+|our\s+|my\s+)?(?:build|app|version)\b/i.test(prompt)
  ) && /\b(app store|play store|public|production|live|marketplace)\b/i.test(prompt);
  facts.irreversible = facts.destructive || /\birreversible\b/i.test(prompt);
  return facts;
}

function deriveFactResult(input = {}) {
  const { facts, invalidFacts } = explicitFacts(input);
  const inferred = inferPromptFacts(input?.prompt || input?.text || input?.task || '');
  for (const name of ASSURANCE_BOOLEAN_FACTS) facts[name] ||= inferred[name] === true;
  return { facts, invalidFacts };
}
export function deriveAssuranceFacts(input = {}) {
  const { facts, invalidFacts } = deriveFactResult(input);
  return { ...facts, invalidFacts };
}
function obligationSummary(summary = null) {
  if (!summary) return null;
  const number = (value) => Number.isInteger(value) && value >= 0 ? value : 0;
  return {
    beforeCount: number(summary.beforeCount), afterCount: number(summary.afterCount),
    deduplicatedCount: number(summary.deduplicatedCount), requiredCount: number(summary.requiredCount),
    recommendedCount: number(summary.recommendedCount), downgradedCount: number(summary.downgradedCount),
    retainedCount: number(summary.retainedCount),
  };
}
function finalize(receipt) {
  const obligations = obligationSummary(receipt.obligations);
  const output = {
    schemaVersion: ADAPTIVE_ASSURANCE_SCHEMA_VERSION,
    receiptType: 'adaptive-assurance',
    status: receipt.status,
    stage: receipt.stage,
    profile: receipt.profile,
    protected: receipt.profile === 'protected',
    fallback: receipt.status === 'fallback' ? 'preserve-original-obligations' : 'none',
    facts: receipt.facts,
    invalidFacts: sorted(receipt.invalidFacts),
    routes: [...(receipt.routes || [])],
    reasons: sorted(receipt.reasons),
    obligations,
    summary: obligations ? {
      requiredObligationCount: obligations.requiredCount,
      recommendedObligationCount: obligations.recommendedCount,
      downgradedObligationCount: obligations.downgradedCount,
      deduplicatedObligationCount: obligations.deduplicatedCount,
    } : null,
  };
  output.digest = digest(output);
  return output;
}

export function createAdaptiveAssuranceFallback(input = {}, reason = 'adaptive-assurance-unavailable') {
  const routes = (Array.isArray(input?.routes) ? input.routes : []).map(normalizedRoute);
  return finalize({ status: 'fallback', stage: STAGE_RANK.has(input?.stage) ? input.stage : 'activation',
    profile: 'protected', facts: emptyFacts(), invalidFacts: input?.invalidFacts || [], routes,
    reasons: [reason, 'fallback-preserve-original-obligations'], obligations: null });
}
export function resolveAdaptiveAssurance(input = {}) {
  const stage = STAGE_RANK.has(input?.stage) ? input.stage : 'activation';
  const routes = (Array.isArray(input?.routes) ? input.routes : []).map(normalizedRoute);
  const { facts, invalidFacts } = deriveFactResult(input);
  if (invalidFacts.length) return createAdaptiveAssuranceFallback({ routes: input.routes, stage, invalidFacts }, 'invalid-assurance-facts');
  const directProfiles = routes.filter((route) => route.direct).map((route) => route.profile);
  let profile = directProfiles.length ? maxProfile('guide', ...directProfiles) : 'evaluate';
  if (PROFILE_RANK.has(input?.explicitProfile)) profile = maxProfile(profile, input.explicitProfile);
  if (hasAny(facts, PROTECTED_ASSURANCE_FACTS)) profile = 'protected';
  else if (hasAny(facts, GUARDED_ASSURANCE_FACTS)) profile = maxProfile(profile, 'guarded');
  return finalize({ status: 'active', stage, profile, facts, invalidFacts: [], routes,
    reasons: [routes.length ? 'route-assurance-resolved' : 'no-route-evidence-default-evaluate',
      routes.some((route) => route.nonDowngradable) && 'non-downgradable-route-retained-locally',
      ...Object.entries(facts).filter(([, enabled]) => enabled).map(([fact]) => `fact-${fact}`)],
    obligations: null });
}

function receiptRoute(receipt, routeOrId) {
  const id = typeof routeOrId === 'string' ? routeOrId : routeId(routeOrId || {});
  return receipt?.routes?.find((route) => route.routeId === id) || null;
}
function baseline(context = {}) {
  if (context.authoredRequirement === 'recommended' || context.currentRequirement === 'recommended') return 'recommended';
  if (context.authoredRequirement === 'required') return 'required';
  return Array.isArray(context.originalRequirements) && context.originalRequirements.includes('required')
    ? 'required' : 'required';
}
function requirement(receipt, routeOrId, context = {}) {
  const authored = baseline(context);
  if (authored === 'recommended' || !receipt || receipt.status === 'fallback') return authored;
  if (context.userRequired || context.protectedOutcome || context.coreInvariant) return 'required';
  const route = receiptRoute(receipt, routeOrId);
  if (!route || route.nonDowngradable || ['guarded', 'protected'].includes(receipt.profile)) return 'required';
  const relation = token(context.relation);
  const known = context.direct === true || context.dependencyOnly === true || context.supplemental === true
    || ['direct', 'dependency', 'dependency-only', 'supplemental'].includes(relation);
  const direct = known ? context.direct === true || relation === 'direct' : route.direct;
  const dependency = known ? context.dependencyOnly === true || ['dependency', 'dependency-only'].includes(relation) : route.dependencyOnly;
  const supplemental = known ? context.supplemental === true || relation === 'supplemental' : route.supplemental;
  if (direct || !(known || route.relationKnown)) return 'required';
  return dependency || supplemental ? 'recommended' : 'required';
}
export const readRequirementForRoute = (receipt, routeOrId, context = {}) => requirement(receipt, routeOrId, context);
export function skillRequirementForRoute(receipt, routeOrId, context = {}) {
  return context.optional === true && baseline(context) === 'recommended'
    ? 'recommended' : requirement(receipt, routeOrId, context);
}
export function bindAssuranceObligationSummary(receipt, summary = {}) {
  return finalize({ ...receipt, obligations: obligationSummary(summary) });
}

export function validateAdaptiveAssuranceReceipt(receipt) {
  const errors = [];
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return { valid: false, errors: ['receipt must be an object'] };
  if (receipt.schemaVersion !== ADAPTIVE_ASSURANCE_SCHEMA_VERSION) errors.push(`schemaVersion must be ${ADAPTIVE_ASSURANCE_SCHEMA_VERSION}`);
  if (receipt.receiptType !== 'adaptive-assurance') errors.push('receiptType must be adaptive-assurance');
  if (!['active', 'fallback'].includes(receipt.status)) errors.push('status must be active or fallback');
  if (!PROFILE_RANK.has(receipt.profile)) errors.push(`profile must be one of ${ASSURANCE_PROFILES.join(', ')}`);
  if (!STAGE_RANK.has(receipt.stage)) errors.push(`stage must be one of ${ASSURANCE_STAGES.join(', ')}`);
  if (receipt.protected !== (receipt.profile === 'protected')) errors.push('protected must match the protected profile');
  for (const fact of ASSURANCE_BOOLEAN_FACTS) if (typeof receipt.facts?.[fact] !== 'boolean') errors.push(`facts.${fact} must be boolean`);
  if (!Array.isArray(receipt.invalidFacts)) errors.push('invalidFacts must be an array');
  if (receipt.status === 'fallback' && receipt.fallback !== 'preserve-original-obligations') errors.push('fallback receipt must preserve original obligations');
  if (receipt.status === 'active' && receipt.fallback !== 'none') errors.push('active receipt fallback must be none');
  if (!Array.isArray(receipt.routes)) errors.push('routes must be an array');
  else {
    const ids = new Set();
    receipt.routes.forEach((route, index) => {
      if (!route?.routeId) errors.push(`routes[${index}].routeId is required`);
      else if (ids.has(route.routeId)) errors.push(`duplicate routeId ${route.routeId}`);
      else ids.add(route.routeId);
      if (!PROFILE_RANK.has(route?.profile)) errors.push(`routes[${index}].profile is invalid`);
      for (const key of ['direct', 'dependencyOnly', 'supplemental', 'relationKnown', 'nonDowngradable']) {
        if (typeof route?.[key] !== 'boolean') errors.push(`routes[${index}].${key} must be boolean`);
      }
    });
  }
  function prohibited(value, at = '$') {
    if (Array.isArray(value)) return value.flatMap((item, index) => prohibited(item, `${at}[${index}]`));
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, nested]) => [
      ...(PROHIBITED_KEYS.has(key) ? [`${at}.${key}`] : []), ...prohibited(nested, `${at}.${key}`),
    ]);
  }
  const raw = prohibited(receipt);
  if (raw.length) errors.push(`receipt contains prohibited raw-content keys: ${raw.join(', ')}`);
  if (receipt.digest !== digest(receipt)) errors.push('digest does not match receipt content');
  return { valid: errors.length === 0, errors };
}
export function assertAdaptiveAssuranceReceipt(receipt) {
  const validation = validateAdaptiveAssuranceReceipt(receipt);
  if (!validation.valid) throw new Error(`Invalid adaptive assurance receipt: ${validation.errors.join('; ')}`);
  return receipt;
}

export function mergeAdaptiveAssuranceReceipts(...inputs) {
  const receipts = (inputs.length === 1 && Array.isArray(inputs[0]) ? inputs[0] : inputs).filter(Boolean);
  if (!receipts.length) return resolveAdaptiveAssurance();
  const routeMap = new Map();
  const facts = emptyFacts();
  let profile = 'guide'; let stage = 'activation'; let fallback = false;
  const invalidFacts = []; const reasons = [];
  for (const receipt of receipts) {
    assertAdaptiveAssuranceReceipt(receipt);
    profile = maxProfile(profile, receipt.profile); stage = maxStage(stage, receipt.stage);
    fallback ||= receipt.status === 'fallback'; invalidFacts.push(...receipt.invalidFacts); reasons.push(...receipt.reasons);
    for (const [fact, enabled] of Object.entries(receipt.facts)) facts[fact] ||= enabled;
    for (const route of receipt.routes) {
      const current = routeMap.get(route.routeId);
      if (!current) { routeMap.set(route.routeId, route); continue; }
      const selected = PROFILE_RANK.get(route.profile) > PROFILE_RANK.get(current.profile) ? route : current;
      const direct = current.direct || route.direct;
      routeMap.set(route.routeId, { ...current, ...selected, direct,
        dependencyOnly: !direct && (current.dependencyOnly || route.dependencyOnly),
        supplemental: !direct && (current.supplemental || route.supplemental),
        relationKnown: current.relationKnown || route.relationKnown,
        nonDowngradable: current.nonDowngradable || route.nonDowngradable,
        requiredReads: sorted([...(current.requiredReads || []), ...(route.requiredReads || [])]),
        requiredSkills: sorted([...(current.requiredSkills || []), ...(route.requiredSkills || [])]),
        reasonCodes: sorted([...(current.reasonCodes || []), ...(route.reasonCodes || [])]) });
    }
  }
  if (hasAny(facts, PROTECTED_ASSURANCE_FACTS)) profile = 'protected';
  else if (hasAny(facts, GUARDED_ASSURANCE_FACTS)) profile = maxProfile(profile, 'guarded');
  return finalize({ status: fallback ? 'fallback' : 'active', stage,
    profile: fallback ? 'protected' : profile, facts, invalidFacts, routes: [...routeMap.values()],
    reasons: [...reasons, 'merged-assurance-receipts', fallback && 'fallback-preserve-original-obligations'], obligations: null });
}

export function assuranceProfileAtLeast(profile, minimum) {
  return PROFILE_RANK.has(profile) && PROFILE_RANK.has(minimum)
    && PROFILE_RANK.get(profile) >= PROFILE_RANK.get(minimum);
}
