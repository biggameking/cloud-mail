import { sha256 } from '../retrospective-privacy.mjs';

const DIGEST_RE = /^sha256:[a-f0-9]{64}$/;
const EVIDENCE_ID_RE = /^ctx-evidence-[a-f0-9]{24}$/;
const HIGH_RISK_RE = /\b(?:tests?|build|typecheck|lint)\s+(?:all\s+)?pass(?:ed)?\b|\b(?:release|deploy|publish)(?:ed|ment)?\s+(?:succeeded|complete|done)\b|\b(?:error|issue|bug)\s+(?:is\s+)?(?:resolved|fixed|absent)\b|\b(?:wrote|written|deleted|removed)\s+(?:the\s+)?(?:file|files)\b|\bgoal\s+(?:is\s+)?complete\b/i;
// Conservative review triggers, not a multilingual truth/negation classifier.
// The Pi pre-compaction caller retains native fallback whenever a claim reopens;
// quoted or conditional success text must not become verified by language alone.
const HIGH_RISK_ZH_RE = /(?:测试|构建|类型检查|类型校验|静态检查)(?:\s*(?:已经|全部|均|都|已)){0,3}\s*(?:通过|成功)|(?:发布|部署)(?:\s*(?:已经|已))?\s*(?:成功|完成)|(?:错误|问题|故障|缺陷)(?:\s*(?:已经|已))?\s*(?:解决|修复|消除)|文件\s*(?:已经|已)\s*(?:写入|删除|移除|创建)|(?:已经|已)\s*(?:写入|删除|移除|创建)\s*文件|(?:目标|任务)(?:\s*(?:已经|已))?\s*完成/u;
const MAX_REFS = 64;

function object(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredRef(value, label, max = 300) {
  const text = String(value || '').trim();
  if (!text || text.length > max || /[\r\n\0]/.test(text)) throw new Error(`${label} is invalid`);
  return text;
}

function uniqueRefs(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_REFS) throw new Error(`${label} must be a bounded array`);
  return [...new Set(value.map((item, index) => requiredRef(item, `${label}[${index}]`)))].sort();
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}

function digest(value) {
  return `sha256:${sha256(JSON.stringify(canonical(value)))}`;
}

export function normalizeContextEvidenceReference(value, label = 'contextEvidenceRef') {
  if (!object(value)) throw new Error(`${label} must be an object`);
  const evidenceId = requiredRef(value.evidenceId, `${label}.evidenceId`, 200);
  const sourceDigest = requiredRef(value.sourceDigest, `${label}.sourceDigest`, 100);
  if (!EVIDENCE_ID_RE.test(evidenceId)) throw new Error(`${label}.evidenceId is invalid`);
  if (!DIGEST_RE.test(sourceDigest)) throw new Error(`${label}.sourceDigest is invalid`);
  return { evidenceId, sourceDigest };
}

function contextEvidenceRefs(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_REFS) throw new Error('contextEvidenceRefs must be a bounded array');
  const refs = value.map((item, index) => normalizeContextEvidenceReference(item, `contextEvidenceRefs[${index}]`));
  return [...new Map(refs.map((item) => [`${item.evidenceId}\0${item.sourceDigest}`, item])).values()]
    .sort((left, right) => left.evidenceId.localeCompare(right.evidenceId));
}

export function buildContextContinuityCapsule(input = {}) {
  if (!object(input)) throw new Error('continuity capsule input must be an object');
  const forbidden = ['rawTranscript', 'summary', 'objective', 'completionVerdict', 'goalState', 'projectTruth'];
  for (const key of forbidden) if (key in input) throw new Error(`continuity capsule cannot contain ${key}`);
  const sourceDigest = requiredRef(input.sourceDigest, 'sourceDigest', 100);
  if (!DIGEST_RE.test(sourceDigest)) throw new Error('sourceDigest is invalid');
  let goalRef = null;
  if (input.goalRef !== undefined && input.goalRef !== null) {
    if (!object(input.goalRef)) throw new Error('goalRef must be an object');
    goalRef = {
      goalId: requiredRef(input.goalRef.goalId, 'goalRef.goalId'),
      status: requiredRef(input.goalRef.status, 'goalRef.status', 40),
      contractDigest: requiredRef(input.goalRef.contractDigest, 'goalRef.contractDigest', 100),
    };
    if (!DIGEST_RE.test(goalRef.contractDigest)) throw new Error('goalRef.contractDigest is invalid');
  }
  const core = {
    schemaVersion: 1,
    operation: 'context-continuity-capsule',
    sourceDigest,
    goalRef,
    proofReceiptIds: uniqueRefs(input.proofReceiptIds, 'proofReceiptIds'),
    contextEvidenceRefs: contextEvidenceRefs(input.contextEvidenceRefs),
    contextRefs: uniqueRefs(input.contextRefs, 'contextRefs'),
    unresolvedDiagnosticFingerprints: uniqueRefs(input.unresolvedDiagnosticFingerprints, 'unresolvedDiagnosticFingerprints'),
    anchors: uniqueRefs(input.anchors, 'anchors'),
    openLoopRefs: uniqueRefs(input.openLoopRefs, 'openLoopRefs'),
    nextActionRefs: uniqueRefs(input.nextActionRefs, 'nextActionRefs'),
  };
  const missing = [];
  if (!core.goalRef) missing.push('goalRef');
  if (!core.contextRefs.length && !core.contextEvidenceRefs.length) missing.push('contextRefs');
  const bounded = { ...core, complete: missing.length === 0, missingCanonicalRefs: missing };
  return Object.freeze({ ...bounded, capsuleDigest: digest(bounded) });
}

function normalizeIdentity(value, label) {
  if (!object(value)) throw new Error(`${label} must be an object`);
  const sourceDigest = requiredRef(value.sourceDigest, `${label}.sourceDigest`, 100);
  if (!DIGEST_RE.test(sourceDigest)) throw new Error(`${label}.sourceDigest is invalid`);
  return {
    sessionId: requiredRef(value.sessionId, `${label}.sessionId`),
    leafId: requiredRef(value.leafId, `${label}.leafId`),
    sourceDigest,
  };
}

export function verifyContextCompactionTransaction(input = {}) {
  if (!object(input)) throw new Error('compaction transaction input must be an object');
  const sourceIdentity = normalizeIdentity(input.sourceIdentity, 'sourceIdentity');
  const currentIdentity = normalizeIdentity(input.currentIdentity, 'currentIdentity');
  if (JSON.stringify(sourceIdentity) !== JSON.stringify(currentIdentity)) {
    return Object.freeze({ status: 'rejected', commitEligible: false, reason: 'stale-source-identity' });
  }
  const summary = String(input.summary || '');
  const verifiedStatements = new Set();
  const verifiedClaimRefs = [];
  for (const [index, claim] of (Array.isArray(input.highRiskClaims) ? input.highRiskClaims : []).entries()) {
    if (!object(claim) || !object(claim.verification)) continue;
    const statement = String(claim.statement || '').trim();
    const receiptId = String(claim.verification.receiptId || '').trim();
    if (!statement || claim.verification.status !== 'verified' || !receiptId) continue;
    if (claim.verification.sourceDigest !== sourceIdentity.sourceDigest) continue;
    verifiedStatements.add(statement);
    verifiedClaimRefs.push(requiredRef(receiptId, `highRiskClaims[${index}].verification.receiptId`));
  }
  const reopenedClaimRefs = [];
  const sanitizedLines = [];
  for (const line of summary.replace(/\r/g, '').split('\n')) {
    const text = line.trim();
    if ((!HIGH_RISK_RE.test(text) && !HIGH_RISK_ZH_RE.test(text)) || verifiedStatements.has(text)) {
      sanitizedLines.push(line);
      continue;
    }
    const claimRef = `claim:${sha256(text).slice(0, 24)}`;
    reopenedClaimRefs.push(claimRef);
    sanitizedLines.push(`[Re-verification required: ${claimRef}]`);
  }
  return Object.freeze({
    status: 'verified',
    commitEligible: true,
    summary: sanitizedLines.join('\n'),
    verifiedClaimRefs: Object.freeze([...new Set(verifiedClaimRefs)].sort()),
    reopenedClaimRefs: Object.freeze([...new Set(reopenedClaimRefs)].sort()),
  });
}

export function failOpenContextProjection(originalMessages, error) {
  return Object.freeze({
    messages: originalMessages,
    committed: false,
    telemetry: Object.freeze({ reducerFailures: 1, failOpenCount: 1, errorClass: error?.name || 'Error' }),
  });
}
