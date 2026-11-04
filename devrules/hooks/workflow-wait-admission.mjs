// Wait evidence is self-attested input to liveness, never execution authority.
// Keep this helper metadata-only; the existing safety owners still gate actions.
const ID = /^[a-z0-9][a-z0-9._:-]{0,159}$/;
const EVIDENCE = /^(?:(?:artifact|host|repo|receipt|sha256|workflow):[A-Za-z0-9._:/@#-]{1,220}|test:[A-Za-z0-9._:/@#=-]+(?: +[A-Za-z0-9._:/@#=-]+)*)$/;
const USER_AUTHORITIES = new Set([
  'production', 'public-release', 'destructive', 'financial', 'credential',
  'legal', 'privacy', 'external-contact', 'material-product', 'ambiguous-target',
]);
const ATTRIBUTES = {
  kind: 'kind', 'reason-id': 'reasonId', 'criterion-id': 'criterionId',
  'action-id': 'actionId', 'owner-id': 'ownerId', 'resume-id': 'resumeId',
  'authority-class': 'authorityClass', 'request-digest': 'requestDigest',
  'session-ref': 'sessionRef',
  generation: 'generation', 'independent-work': 'independentWork',
  'evidence-refs': 'evidenceRefs', 'alternatives-refs': 'alternativesEvidenceRefs',
  'preparation-refs': 'preparationEvidenceRefs',
};

export function workflowWaitReceiptFromText(text) {
  const match = String(text || '').match(/<devrules-workflow-wait\b([^<>]{0,4000})\/>/i);
  if (!match) return null;
  const receipt = {};
  let invalid = false;
  const remainder = match[1].replace(/([a-z-]+)="([^"<>]*)"/g, (_, name, value) => {
    const field = Object.hasOwn(ATTRIBUTES, name) ? ATTRIBUTES[name] : null;
    if (!field || Object.hasOwn(receipt, field)) invalid = true;
    else receipt[field] = field.endsWith('Refs')
      ? value.split(/[;,]/u).map((ref) => ref.trim())
      : field === 'generation' ? Number(value) : value;
    return '';
  });
  return invalid || remainder.trim() ? null : receipt;
}

function validEvidence(refs) {
  return Array.isArray(refs) && refs.length > 0 && refs.length <= 32
    && new Set(refs).size === refs.length
    && refs.every(ref => typeof ref === 'string' && ref.length <= 228 && EVIDENCE.test(ref));
}

export function admitWorkflowWait(wait, state) {
  const rejected = { admitted: false, reasonId: 'wait-evidence-missing' };
  if (!wait || !state || !['user', 'external'].includes(wait.kind)) return rejected;
  if (Object.keys(wait).some(key => !Object.values(ATTRIBUTES).includes(key))) return rejected;
  if (wait.sessionRef !== state.sessionRef || wait.requestDigest !== state.requestDigest || wait.generation !== state.userGeneration) return rejected;
  if (!state.remainingCriterionIds.includes(wait.criterionId)) return rejected;
  if (wait.actionId !== state.nextActionId) return rejected;
  if (!['reasonId', 'criterionId', 'actionId', 'ownerId', 'resumeId'].every(key =>
    typeof wait[key] === 'string' && ID.test(wait[key]))) return rejected;
  if (wait.independentWork === 'available') return { admitted: false, reasonId: 'independent-work-remains' };
  if (wait.independentWork !== 'exhausted') return rejected;
  const authorityValid = wait.kind === 'user' ? USER_AUTHORITIES.has(wait.authorityClass)
    : ['external-state', 'resource'].includes(wait.authorityClass);
  if (!authorityValid || ![wait.evidenceRefs, wait.alternativesEvidenceRefs, wait.preparationEvidenceRefs].every(validEvidence)) return rejected;
  return { admitted: true, reasonId: wait.reasonId };
}

export function workflowWaitInstructions(state, { repo } = {}) {
  return [
    'Before waiting, finish safe preparation and every unaffected task. Repairable failures are Agent-owned; a blocker list or request to type continue is not a wait boundary.',
    'Only a real protected decision or external change may wait. Bind the current request, remaining criterion, exact action/owner/resume IDs, diagnostic evidence, exhausted alternatives and safe preparation:',
    'The action-id must match next-action-id from the current progress receipt. Record that receipt before waiting if diagnosis changed the pending action. The owner-id declares the remaining responsible owner; it is not proof of identity or authority.',
    `Record the wait privately with devrules workflow receipt --repo ${JSON.stringify(String(repo || '.'))} --session ${state.sessionRef} --apply --text '<devrules-workflow-wait kind="user|external" reason-id="..." criterion-id="..." action-id="..." owner-id="..." resume-id="..." authority-class="..." session-ref="${state.sessionRef}" request-digest="${state.requestDigest}" generation="${state.userGeneration}" independent-work="exhausted" evidence-refs="host:..." alternatives-refs="receipt:..." preparation-refs="test:..." />'; the reply states the wait in plain language only.`,
    'Separate reference lists with commas or semicolons. A test reference may be a short test ID or a command and result; other evidence references are compact IDs or repository-relative artifact names. User authority classes: production, public-release, destructive, financial, credential, legal, privacy, external-contact, material-product, ambiguous-target. External classes: external-state, resource. References must name actual evidence, never invented attestations.',
  ].join('\n');
}
