import {
  assertDesignHubPublicSafe,
  assertDesignHubRelativePath,
  designHubDigest,
} from './contract.mjs';

export const DESIGN_KNOWLEDGE_CAPABILITY = 'design.knowledge-retrieval@1';
export const DESIGN_KNOWLEDGE_CONTRACT_KINDS = Object.freeze([
  'knowledge-registry',
  'ontology-crosswalk',
  'knowledge-query',
  'project-knowledge-context',
  'knowledge-retrieval-receipt',
  'source-freshness-report',
  'clean-room-observation',
  'clean-room-author-brief',
]);

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,159}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PROJECT_REF = /^(?:project-[a-f0-9]{16})?$/;
const URL = /(?:https?:\/\/|www\.|github\.com|gitlab\.com)/i;

export class DesignKnowledgeContractError extends Error {
  constructor(code, contractPath = '$') {
    super(`Design Hub knowledge contract failed (${code}) at ${contractPath}`);
    this.name = 'DesignKnowledgeContractError';
    this.code = code;
    this.contractPath = contractPath;
  }
}
function fail(code, contractPath) { throw new DesignKnowledgeContractError(code, contractPath); }
function object(value, p) { if (!value || typeof value !== 'object' || Array.isArray(value)) fail('object-required', p); return value; }
function exact(value, allowed, required, p) {
  object(value, p);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail('unknown-field', `${p}.${key}`);
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(value, key)) fail('missing-field', `${p}.${key}`);
  return value;
}
function string(value, p, { min = 1, max = 2000, pattern = null, allowEmpty = false } = {}) {
  if (typeof value !== 'string') fail('string-required', p);
  if (!allowEmpty && value.length < min) fail('string-too-short', p);
  if (value.length > max) fail('string-too-long', p);
  if (pattern && !pattern.test(value)) fail('string-pattern', p);
  return value;
}
function boolean(value, p) { if (typeof value !== 'boolean') fail('boolean-required', p); return value; }
function integer(value, p, min = 0, max = Number.MAX_SAFE_INTEGER) { if (!Number.isSafeInteger(value) || value < min || value > max) fail('integer-range', p); return value; }
function enumValue(value, allowed, p) { if (!allowed.includes(value)) fail('enum-value', p); return value; }
function array(value, p, min = 0, max = 512) { if (!Array.isArray(value) || value.length < min || value.length > max) fail('array-size', p); return value; }
function strings(value, p, { min = 0, max = 256, pattern = null, itemMax = 1000, allowEmpty = false } = {}) {
  const seen = new Set();
  array(value, p, min, max).forEach((entry, index) => {
    string(entry, `${p}[${index}]`, { max: itemMax, pattern, allowEmpty });
    if (seen.has(entry)) fail('array-duplicate', p);
    seen.add(entry);
  });
  return value;
}
function safeId(value, p) { return string(value, p, { pattern: SAFE_ID, max: 160 }); }
function digest(value, p, allowEmpty = false) { return string(value, p, { pattern: allowEmpty && value === '' ? null : DIGEST, max: 71, allowEmpty }); }
function date(value, p) { string(value, p, { pattern: DATE, max: 10 }); if (Number.isNaN(Date.parse(`${value}T00:00:00Z`))) fail('invalid-date', p); return value; }
function relativePath(value, p) { try { return assertDesignHubRelativePath(value, p); } catch { fail('unsafe-path', p); } }
function labels(value, p) { exact(value, ['en','zh'], ['en','zh'], p); string(value.en, `${p}.en`, { max: 200 }); string(value.zh, `${p}.zh`, { max: 200 }); }
function authorityContext(value, p) {
  exact(value, ['projectRef','authorityDigest','intentDigest','surfaceFamily','platforms'], ['projectRef','authorityDigest','intentDigest','surfaceFamily','platforms'], p);
  string(value.projectRef, `${p}.projectRef`, { pattern: PROJECT_REF, max: 24, allowEmpty: true });
  digest(value.authorityDigest, `${p}.authorityDigest`, true);
  digest(value.intentDigest, `${p}.intentDigest`, true);
  safeId(value.surfaceFamily, `${p}.surfaceFamily`);
  strings(value.platforms, `${p}.platforms`, { pattern: SAFE_ID, max: 32 });
  const bound = Boolean(value.projectRef || value.authorityDigest || value.intentDigest);
  if (bound && !(value.projectRef && value.authorityDigest)) fail('authority-binding-incomplete', p);
}
function mechanism(value, p, { project = false } = {}) {
  exact(value,
    project ? ['id','title','description','fit','notFor','tags','sourcePath','digest'] : ['id','axis','description','fit','notFor'],
    project ? ['id','title','description','fit','notFor','tags','sourcePath','digest'] : ['id','axis','description','fit','notFor'], p);
  safeId(value.id, `${p}.id`);
  if (project) {
    string(value.title, `${p}.title`, { max: 300 }); strings(value.tags, `${p}.tags`, { max: 64 }); relativePath(value.sourcePath, `${p}.sourcePath`); digest(value.digest, `${p}.digest`);
  } else safeId(value.axis, `${p}.axis`);
  string(value.description, `${p}.description`, { max: 2000 }); strings(value.fit, `${p}.fit`, { min: 1, max: 64 }); strings(value.notFor, `${p}.notFor`, { min: 1, max: 64 });
}

function validateRegistry(value) {
  exact(value, ['schemaVersion','id','capability','defaultRightsMode','catalogs','rankingPolicy','queryPolicy'], ['schemaVersion','id','capability','defaultRightsMode','catalogs','rankingPolicy','queryPolicy'], '$');
  if (value.schemaVersion !== 1 || value.capability !== DESIGN_KNOWLEDGE_CAPABILITY || value.defaultRightsMode !== 'reference-only') fail('registry-boundary', '$');
  safeId(value.id, '$.id');
  const ids = new Set(), paths = new Set();
  array(value.catalogs, '$.catalogs', 1, 32).forEach((entry, index) => {
    const p = `$.catalogs[${index}]`;
    exact(entry, ['id','owner','path','normalizer','rightsMode','status','priority','fit','notFor'], ['id','owner','path','normalizer','rightsMode','status','priority','fit','notFor'], p);
    safeId(entry.id, `${p}.id`); safeId(entry.owner, `${p}.owner`); relativePath(entry.path, `${p}.path`); safeId(entry.normalizer, `${p}.normalizer`); safeId(entry.rightsMode, `${p}.rightsMode`); enumValue(entry.status, ['current','deprecated','blocked'], `${p}.status`); integer(entry.priority, `${p}.priority`, 0, 1000); strings(entry.fit, `${p}.fit`, { min: 1 }); strings(entry.notFor, `${p}.notFor`, { min: 1 });
    if (ids.has(entry.id)) fail('catalog-id-duplicate', `${p}.id`); ids.add(entry.id);
    if (paths.has(entry.path)) fail('catalog-path-duplicate', `${p}.path`); paths.add(entry.path);
  });
  exact(value.rankingPolicy, ['ownerOrder','excludedStatuses','defaultExcludedStatuses','staleDisposition','notForDisposition','maximumResults'], ['ownerOrder','excludedStatuses','defaultExcludedStatuses','staleDisposition','notForDisposition','maximumResults'], '$.rankingPolicy');
  strings(value.rankingPolicy.ownerOrder, '$.rankingPolicy.ownerOrder', { min: 1, pattern: SAFE_ID }); strings(value.rankingPolicy.excludedStatuses, '$.rankingPolicy.excludedStatuses', { min: 1, pattern: SAFE_ID }); strings(value.rankingPolicy.defaultExcludedStatuses, '$.rankingPolicy.defaultExcludedStatuses', { pattern: SAFE_ID }); enumValue(value.rankingPolicy.staleDisposition, ['exclude-unless-requested'], '$.rankingPolicy.staleDisposition'); enumValue(value.rankingPolicy.notForDisposition, ['exclude'], '$.rankingPolicy.notForDisposition'); integer(value.rankingPolicy.maximumResults, '$.rankingPolicy.maximumResults', 1, 100);
  exact(value.queryPolicy, ['supportedTargets','supportedLocales','defaultMaxResults','noNetwork','noSourceByteIngestion'], ['supportedTargets','supportedLocales','defaultMaxResults','noNetwork','noSourceByteIngestion'], '$.queryPolicy'); strings(value.queryPolicy.supportedTargets, '$.queryPolicy.supportedTargets', { min: 1, pattern: SAFE_ID }); strings(value.queryPolicy.supportedLocales, '$.queryPolicy.supportedLocales', { min: 1, pattern: SAFE_ID }); integer(value.queryPolicy.defaultMaxResults, '$.queryPolicy.defaultMaxResults', 1, value.rankingPolicy.maximumResults); if (value.queryPolicy.noNetwork !== true || value.queryPolicy.noSourceByteIngestion !== true) fail('query-policy-boundary', '$.queryPolicy');
}
function validateCrosswalk(value) {
  exact(value, ['schemaVersion','id','entries'], ['schemaVersion','id','entries'], '$'); if (value.schemaVersion !== 1) fail('schema-version', '$.schemaVersion'); safeId(value.id, '$.id');
  const ids = new Set(), aliases = new Set();
  array(value.entries, '$.entries', 1, 512).forEach((entry, index) => { const p=`$.entries[${index}]`; exact(entry,['id','labels','aliases','concepts'],['id','labels','aliases','concepts'],p); safeId(entry.id,`${p}.id`); labels(entry.labels,`${p}.labels`); strings(entry.aliases,`${p}.aliases`,{min:1,max:64}); strings(entry.concepts,`${p}.concepts`,{min:1,max:64,itemMax:200}); if(ids.has(entry.id)) fail('ontology-id-duplicate',`${p}.id`); ids.add(entry.id); for(const alias of entry.aliases){ const key=alias.normalize('NFKC').toLowerCase(); if(aliases.has(key)) fail('ontology-alias-duplicate',`${p}.aliases`); aliases.add(key); } });
}
function validateQuery(value) {
  exact(value, ['schemaVersion','queryId','query','locale','target','asOf','context','desiredMechanisms','excludedMechanisms','includeResearch','includeStale','maxResults'], ['schemaVersion','queryId','query','locale','target','asOf','context','desiredMechanisms','excludedMechanisms','includeResearch','includeStale','maxResults'], '$');
  if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); safeId(value.queryId,'$.queryId'); string(value.query,'$.query',{max:2000}); enumValue(value.locale,['auto','en','zh'],'$.locale'); safeId(value.target,'$.target'); date(value.asOf,'$.asOf'); authorityContext(value.context,'$.context'); strings(value.desiredMechanisms,'$.desiredMechanisms',{max:64,itemMax:200}); strings(value.excludedMechanisms,'$.excludedMechanisms',{max:64,itemMax:200}); boolean(value.includeResearch,'$.includeResearch'); boolean(value.includeStale,'$.includeStale'); integer(value.maxResults,'$.maxResults',1,20);
}
function validateProjectContext(value) {
  exact(value,['schemaVersion','projectRef','authorityDigest','intentDigest','mechanisms'],['schemaVersion','projectRef','authorityDigest','intentDigest','mechanisms'],'$'); if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); string(value.projectRef,'$.projectRef',{pattern:/^project-[a-f0-9]{16}$/,max:24}); digest(value.authorityDigest,'$.authorityDigest'); digest(value.intentDigest,'$.intentDigest',true); const ids=new Set(); array(value.mechanisms,'$.mechanisms',1,128).forEach((entry,index)=>{mechanism(entry,`$.mechanisms[${index}]`,{project:true}); if(ids.has(entry.id)) fail('mechanism-id-duplicate',`$.mechanisms[${index}].id`); ids.add(entry.id);});
}
function validateReceipt(value) {
  exact(value,['schemaVersion','queryId','queryDigest','registryDigest','ontologyDigest','authority','corpusDigests','filters','ranking','results','excluded','limitations','status'],['schemaVersion','queryId','queryDigest','registryDigest','ontologyDigest','authority','corpusDigests','filters','ranking','results','excluded','limitations','status'],'$'); if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); safeId(value.queryId,'$.queryId'); digest(value.queryDigest,'$.queryDigest'); digest(value.registryDigest,'$.registryDigest'); digest(value.ontologyDigest,'$.ontologyDigest'); authorityContext(value.authority,'$.authority'); object(value.corpusDigests,'$.corpusDigests'); for(const [key,val] of Object.entries(value.corpusDigests)){safeId(key,`$.corpusDigests.${key}`);digest(val,`$.corpusDigests.${key}`);} exact(value.filters,['includeResearch','includeStale','excludedStatuses'],['includeResearch','includeStale','excludedStatuses'],'$.filters'); boolean(value.filters.includeResearch,'$.filters.includeResearch'); boolean(value.filters.includeStale,'$.filters.includeStale'); strings(value.filters.excludedStatuses,'$.filters.excludedStatuses',{min:1,pattern:SAFE_ID}); exact(value.ranking,['policyVersion','deterministic','projectAuthorityFirst','notForExcludes'],['policyVersion','deterministic','projectAuthorityFirst','notForExcludes'],'$.ranking'); if(value.ranking.policyVersion!=='deterministic-v1'||value.ranking.deterministic!==true||value.ranking.projectAuthorityFirst!==true||value.ranking.notForExcludes!==true) fail('ranking-boundary','$.ranking');
  array(value.results,'$.results',0,20).forEach((entry,index)=>{const p=`$.results[${index}]`; exact(entry,['id','kind','owner','catalogId','title','summary','status','rightsMode','score','fit','notFor','mechanisms','targetFit','adapterRisk','provenance','sourceDisposition'],['id','kind','owner','catalogId','title','summary','status','rightsMode','score','fit','notFor','mechanisms','targetFit','adapterRisk','provenance','sourceDisposition'],p); safeId(entry.id,`${p}.id`); enumValue(entry.kind,['project-mechanism','taxonomy','recipe','style-preset','design-pack','experience-pack','source-metadata'],`${p}.kind`); safeId(entry.owner,`${p}.owner`); safeId(entry.catalogId,`${p}.catalogId`); string(entry.title,`${p}.title`,{max:300}); string(entry.summary,`${p}.summary`,{max:2000}); safeId(entry.status,`${p}.status`); safeId(entry.rightsMode,`${p}.rightsMode`); integer(entry.score,`${p}.score`,0,1000000); strings(entry.fit,`${p}.fit`); strings(entry.notFor,`${p}.notFor`); strings(entry.mechanisms,`${p}.mechanisms`,{max:128,itemMax:300}); enumValue(entry.targetFit,['direct','conditional','metadata-only','context-bound'],`${p}.targetFit`); enumValue(entry.adapterRisk,['none','low','review-required','prohibited'],`${p}.adapterRisk`); exact(entry.provenance,['path','digest','recordDigest'],['path','digest','recordDigest'],`${p}.provenance`); relativePath(entry.provenance.path,`${p}.provenance.path`); digest(entry.provenance.digest,`${p}.provenance.digest`); digest(entry.provenance.recordDigest,`${p}.provenance.recordDigest`); enumValue(entry.sourceDisposition,['original','project-authority','canonical-standard','reference-only','research-only','benchmark-only','review-required'],`${p}.sourceDisposition`); if(entry.kind==='source-metadata'&&entry.mechanisms.length) fail('source-metadata-mechanism-leak',`${p}.mechanisms`); });
  array(value.excluded,'$.excluded',0,1024).forEach((entry,index)=>{const p=`$.excluded[${index}]`; exact(entry,['id','catalogId','reason'],['id','catalogId','reason'],p); safeId(entry.id,`${p}.id`); safeId(entry.catalogId,`${p}.catalogId`); safeId(entry.reason,`${p}.reason`);}); strings(value.limitations,'$.limitations',{min:1}); enumValue(value.status,['ready','empty'],'$.status'); if((value.status==='empty')!==(value.results.length===0)) fail('receipt-status-mismatch','$.status');
}
function validateFreshness(value) {
  exact(value,['schemaVersion','asOf','atlasDigest','counts','sources','networkVerification','status'],['schemaVersion','asOf','atlasDigest','counts','sources','networkVerification','status'],'$'); if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); date(value.asOf,'$.asOf'); digest(value.atlasDigest,'$.atlasDigest'); exact(value.counts,['current','stale','blocked','reviewRequired'],['current','stale','blocked','reviewRequired'],'$.counts'); Object.entries(value.counts).forEach(([k,v])=>integer(v,`$.counts.${k}`,0,10000)); array(value.sources,'$.sources',0,1024).forEach((entry,index)=>{const p=`$.sources[${index}]`; exact(entry,['id','status','reviewAfter','freshness','disposition'],['id','status','reviewAfter','freshness','disposition'],p); safeId(entry.id,`${p}.id`); safeId(entry.status,`${p}.status`); date(entry.reviewAfter,`${p}.reviewAfter`); enumValue(entry.freshness,['current','stale'],`${p}.freshness`); enumValue(entry.disposition,['eligible','blocked','research-only','benchmark-only','review-required'],`${p}.disposition`);}); if(value.networkVerification!=='not-performed') fail('network-claim','$.networkVerification'); enumValue(value.status,['ready','review-required'],'$.status');
}
function validateObservation(value) {
  exact(value,['schemaVersion','observationId','sourceDigest','rightsMode','portableMechanisms','excludedIdentityTraits','observerLimitations','status'],['schemaVersion','observationId','sourceDigest','rightsMode','portableMechanisms','excludedIdentityTraits','observerLimitations','status'],'$'); if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); safeId(value.observationId,'$.observationId'); digest(value.sourceDigest,'$.sourceDigest'); if(value.rightsMode!=='reference-only') fail('rights-mode','$.rightsMode'); array(value.portableMechanisms,'$.portableMechanisms',1,64).forEach((entry,index)=>mechanism(entry,`$.portableMechanisms[${index}]`)); strings(value.excludedIdentityTraits,'$.excludedIdentityTraits',{min:1}); strings(value.observerLimitations,'$.observerLimitations',{min:1}); if(value.status!=='observer-reviewed') fail('observation-status','$.status'); const text=JSON.stringify(value); if(URL.test(text)) fail('source-identity-leak','$');
}
function validateAuthorBrief(value) {
  exact(value,['schemaVersion','authorBriefId','observationDigest','portableMechanisms','prohibitedReconstruction','authorInstructions','status'],['schemaVersion','authorBriefId','observationDigest','portableMechanisms','prohibitedReconstruction','authorInstructions','status'],'$'); if(value.schemaVersion!==1) fail('schema-version','$.schemaVersion'); safeId(value.authorBriefId,'$.authorBriefId'); digest(value.observationDigest,'$.observationDigest'); array(value.portableMechanisms,'$.portableMechanisms',1,64).forEach((entry,index)=>mechanism(entry,`$.portableMechanisms[${index}]`)); strings(value.prohibitedReconstruction,'$.prohibitedReconstruction',{min:3}); strings(value.authorInstructions,'$.authorInstructions',{min:2}); if(value.status!=='author-ready') fail('author-status','$.status'); if(URL.test(JSON.stringify(value))) fail('source-identity-leak','$');
}
const VALIDATORS={
  'knowledge-registry':validateRegistry,
  'ontology-crosswalk':validateCrosswalk,
  'knowledge-query':validateQuery,
  'project-knowledge-context':validateProjectContext,
  'knowledge-retrieval-receipt':validateReceipt,
  'source-freshness-report':validateFreshness,
  'clean-room-observation':validateObservation,
  'clean-room-author-brief':validateAuthorBrief,
};
export function validateDesignKnowledgeContract(kind,value){ if(!DESIGN_KNOWLEDGE_CONTRACT_KINDS.includes(kind)) fail('unknown-contract-kind','$kind'); assertDesignHubPublicSafe(value); VALIDATORS[kind](value); return {schemaVersion:1,status:'valid',kind,digest:designHubDigest(value)}; }
