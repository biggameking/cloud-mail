/** Project-first source discovery. Delegates candidate eligibility to its existing owner. */
import crypto from 'node:crypto';
import { resolveExternalCapabilityProviderCandidates } from './external-capability-provider-candidates.mjs';

export const UI_SOURCE_AUTHORITY = Object.freeze({
  candidateOnly: true, adoptionRequired: true, installAuthorized: false,
  executionAuthorized: false, credentialsAuthorized: false, networkAuthorized: false,
  globalMutationAuthorized: false, productionAuthorized: false, routeEligible: false,
});
export const UI_USE_CASES = Object.freeze({
  'ui.base-control': 'frontend.component.source@1',
  'ui.feedback-control': 'frontend.component.source@1',
  'ui.ai-workspace': 'frontend.component.source@1',
  'ui.distinctive-control': 'frontend.component.source@1',
  'ui.motion-recipe': 'frontend.motion.recipe@1',
  'ui.motion-audit': 'frontend.motion.audit@1',
});
export function canonicalUiValue(value) {
  if (Array.isArray(value)) return value.map(canonicalUiValue);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, canonicalUiValue(value[key])]),
  );
  return value;
}
export function uiDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(JSON.stringify(canonicalUiValue(value))).digest('hex')}`;
}
export function uiBytesDigest(value) {
  return `sha256:${crypto.createHash('sha256').update(value, 'utf8').digest('hex')}`;
}
export function uiExactObject(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error(`${label} must be an object`);
  if (Object.keys(value).some((key) => !keys.includes(key))) throw new Error(`${label} contains unsupported fields`);
}
export function uiStableId(value) {
  return typeof value === 'string' && value.length <= 160 && /^[a-z0-9][a-z0-9._:-]*$/.test(value);
}
export function uiEvidenceRef(value) {
  return typeof value === 'string' && value.length <= 500
    && /^(repo|artifact|receipt):[a-zA-Z0-9][a-zA-Z0-9._/#:-]*$/.test(value)
    && !/(?:^|\/)\.\.(?:\/|$)/.test(value);
}
export function uiStringList(value, label, { max = 60, nonempty = false } = {}) {
  if (!Array.isArray(value) || value.length > max || (nonempty && !value.length)
    || value.some((entry) => typeof entry !== 'string' || !entry || entry.length > 500 || /[\x00-\x1f\x7f]/.test(entry))
    || new Set(value).size !== value.length) throw new Error(`${label} must be a bounded unique string array`);
}

/** Facts come from the current UI task and project owners, never an upstream Skill. */
export function validateUiSourcingBrief(brief) {
  uiExactObject(brief, ['schemaVersion', 'task', 'project'], 'UI sourcing brief');
  if (brief.schemaVersion !== 1) throw new Error('unsupported UI sourcing brief version');
  uiExactObject(brief.task, ['kind', 'useCase'], 'task');
  if (!['component', 'page', 'motion', 'non-ui', 'exact-reproduction'].includes(brief.task.kind)) throw new Error('unsupported task kind');
  if (brief.task.useCase !== null && !Object.hasOwn(UI_USE_CASES, brief.task.useCase)) throw new Error('unknown UI use case');
  if (!['non-ui', 'exact-reproduction'].includes(brief.task.kind)) {
    if (!brief.task.useCase) throw new Error('UI work requires a concrete use case');
  }
  uiExactObject(brief.project, ['id', 'host', 'platform', 'framework', 'designAuthorityRef', 'inventoryRef', 'reuse', 'constraints'], 'project');
  for (const key of ['id', 'host', 'platform', 'framework']) if (!uiStableId(brief.project[key])) throw new Error(`project.${key} must be a stable id`);
  for (const key of ['designAuthorityRef', 'inventoryRef']) {
    if (brief.project[key] !== null && !uiEvidenceRef(brief.project[key])) throw new Error(`project.${key} must be an evidence reference or null`);
  }
  uiExactObject(brief.project.reuse, ['decision', 'reason'], 'project.reuse');
  if (!['reuse', 'extend', 'compose', 'gap', 'unknown'].includes(brief.project.reuse.decision)) throw new Error('invalid reuse decision');
  const reason = brief.project.reuse.reason;
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 500 || /[\x00-\x1f\x7f]/.test(reason)) throw new Error('reuse decision requires a bounded reason');
  uiStringList(brief.project.constraints, 'project.constraints');
  if (brief.project.constraints.some((entry) => !uiStableId(entry))) throw new Error('project constraints must be stable ids');
  return brief;
}

/** Exit before catalog/adoption I/O when the project needs no external source. */
export function uiSourcingEarlyResult(brief) {
  validateUiSourcingBrief(brief);
  if (brief.task.kind === 'non-ui') return { status: 'not-applicable', reason: 'non-ui-task' };
  if (brief.task.kind === 'exact-reproduction') return { status: 'exact-reference-owner', reason: 'preserve-approved-reference' };
  const project = brief.project;
  if (!['browser', 'electron-web', 'tauri-web'].includes(project.platform)) return { status: 'project-native-fallback', reason: 'native-or-unsupported-platform' };
  if (UI_USE_CASES[brief.task.useCase] === 'frontend.component.source@1' && project.framework !== 'react') return { status: 'project-native-fallback', reason: 'non-react-project-no-stack-migration' };
  // An audit concerns an existing control; reuse must not swallow that explicit task.
  if (brief.task.useCase !== 'ui.motion-audit' && ['reuse', 'extend', 'compose'].includes(project.reuse.decision)) return { status: 'project-reuse', reason: project.reuse.decision };
  if (project.reuse.decision === 'unknown' || !project.designAuthorityRef || !project.inventoryRef) return { status: 'project-context-required', reason: 'recover-existing-project-authority-and-inventory' };
  return null;
}
function envelope(brief) {
  return { schemaVersion: 1, command: 'capability adoption ui-source plan', readOnly: true,
    briefDigest: uiDigest(brief), projectRef: brief.project.id,
    authority: { ...UI_SOURCE_AUTHORITY }, candidates: [], adopted: [], reviewQueue: [], rejected: [], issues: [],
    fallback: 'project-native-implementation',
    evidence: { source: 'metadata-only', visual: 'not-observed', interaction: 'not-observed', accessibility: 'not-observed' },
  };
}
export function planUiComponentSourcing({ brief, catalog, adoptions = [], now = new Date().toISOString() }) {
  const early = uiSourcingEarlyResult(brief);
  const result = envelope(brief);
  if (early) return { ...result, ...early };
  const project = brief.project;
  const resolved = resolveExternalCapabilityProviderCandidates({ catalog, adoptions, query: {
    capability: UI_USE_CASES[brief.task.useCase], host: project.host, platform: project.platform,
    useCase: brief.task.useCase, projectConstraints: project.constraints, now,
  } });
  if (resolved.status === 'blocked') return { ...result, status: 'blocked', issues: ['provider-catalog-invalid'] };
  // This queue asks the Agent to review first-time unknown sources, not to use them.
  // Expired, incompatible or suspended Providers never become eligible by this route.
  const reviewOnlyReasons = new Set(['health-unknown', 'source-digest-unverified', 'project-constraints-missing']);
  const acquisitionFacts = new Set(['registry-snapshot', 'rights-reviewed']);
  const reviewQueue = resolved.rejected.flatMap((entry) => {
    if (!entry.reasons.length || entry.reasons.some((reason) => !reviewOnlyReasons.has(reason))) return [];
    const provider = catalog.providers.find((record) => record.id === entry.providerId);
    const offer = provider.offers.find(({ capability }) => `${capability.id}@${capability.version}` === UI_USE_CASES[brief.task.useCase]);
    const missing = offer.requiredProjectConstraints.filter((fact) => !project.constraints.includes(fact));
    // Discovery precedes acquisition. Missing item bytes/rights create review work,
    // never synthetic fulfilled constraints or an eligible/installed candidate.
    if (missing.some((fact) => !acquisitionFacts.has(fact))) return [];
    return [{ providerId: provider.id, source: provider.source.canonical, sourceRef: provider.source.ref,
      status: 'source-review-required', reasons: entry.reasons, missingProjectConstraints: missing,
      routeEligible: false, nextOwner: 'integrations/external-capability-protocol/ONBOARDING.md' }];
  });
  return { ...result, status: resolved.candidates.length || resolved.adopted.length ? 'candidate-review'
    : reviewQueue.length ? 'source-review-required' : 'project-native-fallback',
    catalogDigest: catalog.digest, query: resolved.query,
    candidates: resolved.candidates, adopted: resolved.adopted, reviewQueue, rejected: resolved.rejected,
    nextOwner: 'workflows/external-capability-adoption.md',
    note: 'Candidate/adoption metadata is not execution readiness. Keep project adoption and federated invocation checks in their existing owners.',
  };
}
