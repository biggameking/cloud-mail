import { exact, array, string, stringArray, enumValue, booleanValue, datetime, DIGEST, assertIntelligencePublicSafe } from './contract-core.mjs';

export const ACTION_FLAGS = ['reversible', 'normativeMutation', 'createsOwner', 'globalMutation', 'irreversible', 'localOnly'];
export function assertActivationInput(input) {
  exact(input, ['now','proposal','activationLevel','decisionPacket','kernelAvailable','action','specialistReceipts','userOverride','overrideReceipt','currentAuthority'], [], '$.activation');
  // Optional API arguments may be undefined; never silently strip input data.
  assertIntelligencePublicSafe(Object.fromEntries(Object.entries(input).filter(([,value]) => value !== undefined)));
  if (input.now !== undefined) datetime(input.now, '$.now');
  if (input.activationLevel !== undefined) enumValue(input.activationLevel, ['L0','L1','L2','L3'], '$.activationLevel');
  for (const key of ['kernelAvailable','userOverride']) if (input[key] !== undefined) booleanValue(input[key], `$.${key}`);
  if (input.action !== undefined) {
    exact(input.action, [...ACTION_FLAGS,'risk','fallbackOwner','scopeRefs','specialistOwners'], [], '$.action');
    for (const key of ACTION_FLAGS) if (input.action[key] !== undefined) booleanValue(input.action[key], `$.action.${key}`);
    if (input.action.risk !== undefined) enumValue(input.action.risk, ['low','medium','high','critical'], '$.action.risk');
    if (input.action.fallbackOwner !== undefined) string(input.action.fallbackOwner, '$.action.fallbackOwner', { max: 500 });
    for (const key of ['scopeRefs','specialistOwners']) if (input.action[key] !== undefined) stringArray(input.action[key], `$.action.${key}`, { max: 64, unique: true });
  }
  if (input.currentAuthority !== undefined) {
    exact(input.currentAuthority, ['repository','commitSha','authorityDigest','commitVerified','authorityWorktreeStatus','workingTreeDigest'], ['repository','commitSha','authorityDigest','commitVerified','authorityWorktreeStatus'], '$.currentAuthority');
    if (input.currentAuthority.workingTreeDigest !== undefined) string(input.currentAuthority.workingTreeDigest, '$.currentAuthority.workingTreeDigest', { pattern: DIGEST });
    for (const key of ['repository','commitSha']) string(input.currentAuthority[key], `$.currentAuthority.${key}`);
    string(input.currentAuthority.authorityDigest, '$.currentAuthority.authorityDigest', { pattern: DIGEST });
    booleanValue(input.currentAuthority.commitVerified, '$.currentAuthority.commitVerified');
    enumValue(input.currentAuthority.authorityWorktreeStatus, ['clean','dirty','unavailable'], '$.currentAuthority.authorityWorktreeStatus');
  }
  if (input.specialistReceipts !== undefined) array(input.specialistReceipts, '$.specialistReceipts', { max: 64, unique: true }).forEach((entry, index) => {
    const ref = `$.specialistReceipts[${index}]`;
    exact(entry, ['owner','status','evidenceRefs','packetDigest','actionDigest'], ['owner','status','evidenceRefs'], ref);
    string(entry.owner, `${ref}.owner`, { max: 500 });
    enumValue(entry.status, ['pass','fail','unknown'], `${ref}.status`);
    stringArray(entry.evidenceRefs, `${ref}.evidenceRefs`, { max: 64, unique: true });
    for (const key of ['packetDigest','actionDigest']) if (entry[key] !== undefined) string(entry[key], `${ref}.${key}`, { pattern: DIGEST });
  });
  if (input.overrideReceipt !== undefined) {
    exact(input.overrideReceipt, ['actor','decision','packetDigest','actionDigest','evidenceRefs'], ['actor','decision','packetDigest','actionDigest','evidenceRefs'], '$.overrideReceipt');
    enumValue(input.overrideReceipt.actor, ['user','agent','external-owner'], '$.overrideReceipt.actor');
    enumValue(input.overrideReceipt.decision, ['approved','denied'], '$.overrideReceipt.decision');
    for (const key of ['packetDigest','actionDigest']) string(input.overrideReceipt[key], `$.overrideReceipt.${key}`, { pattern: DIGEST });
    stringArray(input.overrideReceipt.evidenceRefs, '$.overrideReceipt.evidenceRefs', { max: 64, unique: true });
  }
  return input;
}

export function actionLevel(action) {
  if (action.normativeMutation === true || action.globalMutation === true || action.irreversible === true || action.reversible === false || action.risk === 'critical') return 'L3';
  if (action.createsOwner === true || action.risk === 'high') return 'L2';
  return action.localOnly === true ? 'L0' : 'L1';
}

export function actionIsSpecified(action) {
  return ACTION_FLAGS.every((key) => typeof action[key] === 'boolean')
    && typeof action.risk === 'string' && Boolean(action.fallbackOwner?.trim())
    && Array.isArray(action.scopeRefs) && action.scopeRefs.length > 0 && action.scopeRefs.every((ref) => ref.trim());
}

export function safeLocalDegradation(action) {
  return actionIsSpecified(action) && action.localOnly === true && action.risk === 'low'
    && action.reversible === true && action.normativeMutation === false
    && action.createsOwner === false && action.globalMutation === false && action.irreversible === false;
}
