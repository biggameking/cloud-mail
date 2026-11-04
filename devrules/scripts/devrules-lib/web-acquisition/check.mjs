import {
  WebAcquisitionError,
  createWebReceipt,
  webDigest,
  webOperationId,
} from './contract.mjs';
import { buildPassages } from './content.mjs';

function claimText(value) {
  const claim = String(value || '').trim();
  if (!claim) throw new WebAcquisitionError('WEB_CHECK_CLAIM_REQUIRED', 'source check requires one explicit claim');
  if (claim.length > 2_000) throw new WebAcquisitionError('WEB_CHECK_CLAIM_LIMIT', 'source-check claim exceeds 2,000 characters');
  return claim;
}

function sourceQuality(source) {
  let https = false;
  try { https = new URL(source.sourceRef).protocol === 'https:'; } catch {}
  return {
    class: String(source.quality?.class || 'unrated-source'),
    signals: [...new Set([...(source.quality?.signals || []), ...(https ? ['https-transport'] : [])])].slice(0, 12),
    limitation: 'transport-and-declared-signals-do-not-establish-authority',
  };
}

function tokens(value) {
  return [...new Set(String(value || '').toLocaleLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [])];
}

function overlapScore(claimTokens, content) {
  if (!claimTokens.length) return 0;
  const lowered = content.toLocaleLowerCase();
  return claimTokens.filter((token) => lowered.includes(token)).length / claimTokens.length;
}

function defaultEvaluation(claim, passages) {
  const loweredClaim = claim.toLocaleLowerCase();
  const exact = passages.find(({ content }) => content.toLocaleLowerCase().includes(loweredClaim));
  if (exact) {
    return {
      status: 'supported',
      passageIds: [exact.passageId],
      confidence: 1,
      uncertainty: 'Exact claim text occurs in the cited passage; this does not independently establish source authority.',
      evaluator: { id: 'exact-passage-match-v1', version: 1 },
    };
  }
  const claimTokens = tokens(claim);
  const ranked = passages
    .map((passage) => ({ passage, score: overlapScore(claimTokens, passage.content) }))
    .sort((left, right) => right.score - left.score || left.passage.startOffset - right.passage.startOffset);
  return {
    status: 'insufficient',
    passageIds: ranked.slice(0, Math.min(3, ranked.length)).map(({ passage }) => passage.passageId),
    confidence: 0,
    uncertainty: 'No exact passage match was found. The cited passages are the closest bounded inspection set; no contradiction is inferred.',
    evaluator: { id: 'exact-passage-match-v1', version: 1 },
  };
}

function validateEvaluation(evaluation, passages) {
  if (!['supported', 'contradicted', 'insufficient'].includes(evaluation?.status)) {
    throw new WebAcquisitionError('WEB_CHECK_EVALUATOR_INVALID', 'claim evaluator returned an unsupported status');
  }
  const available = new Set(passages.map(({ passageId }) => passageId));
  const ids = [...new Set(evaluation.passageIds || [])];
  if (!ids.length || ids.some((id) => !available.has(id))) {
    throw new WebAcquisitionError('WEB_CHECK_PASSAGE_REQUIRED', 'every claim status must cite one or more passages from the inspected source bodies');
  }
  return { ...evaluation, passageIds: ids };
}

export async function checkWebClaim(claimInput, sourcesInput, options = {}) {
  const claim = claimText(claimInput);
  const operationId = options.operationId || webOperationId('check');
  const sources = (sourcesInput || []).slice(0, 12).flatMap((source) => {
    const sourceRef = String(source?.sourceRef || '');
    const body = String(source?.body || '');
    if (!sourceRef || !body) return [];
    return [{ ...source, sourceRef, body }];
  });
  if (!sources.length) throw new WebAcquisitionError('WEB_CHECK_SOURCE_BODY_REQUIRED', 'source check requires at least one fetched source body');
  const passages = sources.flatMap((source) => buildPassages(source.body, source.sourceRef, {
    targetChars: options.passageChars,
    maxPassages: options.maxPassagesPerSource || 64,
  }).map((passage) => ({ ...passage, quality: sourceQuality(source) })));
  if (!passages.length) throw new WebAcquisitionError('WEB_CHECK_PASSAGE_REQUIRED', 'source check produced no passage-level evidence');
  const rawEvaluation = typeof options.evaluator === 'function'
    ? await options.evaluator({ claim, passages: structuredClone(passages), sources: structuredClone(sources) })
    : defaultEvaluation(claim, passages);
  const evaluation = validateEvaluation(rawEvaluation, passages);
  const selected = evaluation.passageIds.map((id) => passages.find(({ passageId }) => passageId === id));
  const evidence = selected.map((passage) => ({
    passageId: passage.passageId,
    sourceRef: passage.sourceRef,
    startOffset: passage.startOffset,
    endOffset: passage.endOffset,
    passageHash: passage.contentHash,
    passage: passage.content,
    sourceQuality: passage.quality,
  }));
  const aggregateHash = webDigest(sources.map(({ sourceRef, body, contentHash }) => ({ sourceRef, contentHash: contentHash || webDigest(body) })));
  const receipt = createWebReceipt({
    operation: 'check', operationId, sourceRef: `claim:${webDigest(claim).slice('sha256:'.length, 'sha256:'.length + 24)}`,
    selectedBackend: { id: String(evaluation.evaluator?.id || 'configured-claim-evaluator'), version: Number(evaluation.evaluator?.version || 1), kind: 'local-claim-evaluator' },
    contentHash: aggregateHash,
    truncation: { truncated: sources.some(({ receipt: sourceReceipt }) => sourceReceipt?.truncation?.truncated === true), reason: sources.some(({ receipt: sourceReceipt }) => sourceReceipt?.truncation?.truncated === true) ? 'one-or-more-source-bodies-truncated' : null },
    dataEgress: { class: 'local-only', dataTypes: ['claim', 'fetched-passages'], credentialMaterial: false },
    cacheDisposition: { status: 'bypassed', scope: 'none', reason: 'claim-judgment-is-derived-from-source-cache-not-independently-cached' },
    limitations: [
      'claim-status-is-machine-judgment-not-authority',
      'search-summaries-were-not-used-as-proof',
      ...(evaluation.status === 'insufficient' ? ['no-contradiction-inferred-without-explicit-evidence'] : []),
      ...(sources.some(({ receipt: sourceReceipt }) => sourceReceipt?.truncation?.truncated === true) ? ['source-truncation-limits-judgment'] : []),
    ],
    sourceProof: true,
  });
  return {
    schemaVersion: 1,
    status: 'ok',
    operation: 'check',
    operationId,
    sourceRef: receipt.sourceRef,
    claim,
    judgment: {
      status: evaluation.status,
      confidence: Math.max(0, Math.min(Number(evaluation.confidence || 0), 1)),
      uncertainty: String(evaluation.uncertainty || 'Evaluator supplied no uncertainty statement').slice(0, 1_000),
      evaluator: receipt.selectedBackend,
    },
    evidence,
    receipt,
  };
}
