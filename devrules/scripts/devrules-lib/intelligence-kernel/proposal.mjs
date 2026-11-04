import { exact, string, object, fail } from './contract-core.mjs';
import {
  assertFeatureProposal,
  assertIntelligencePublicSafe,
  intelligenceDigest,
} from './contract.mjs';

export const DEFAULT_EXPECTED_OUTCOME = 'A justified, owner-safe DevRules decision is produced.';
export const DEFAULT_REQUEST_EVIDENCE_REF = 'request:current';

const LEVEL_RANK = Object.freeze({ L0: 0, L1: 1, L2: 2, L3: 3 });
const L3_PATTERNS = [
  /self[- ]?(?:iteration|evolution|improv)/i,
  /自(?:迭代|进化|我成长)/u,
  /智能中枢|全局控制面|核心架构|规范(?:性)?自修改|自治/u,
  /bounded autonomy|global control plane|normative mutation|irreversible migration/i,
];
const L2_PATTERNS = [
  /new (?:capability|module|rule|workflow)|cross[- ]owner|persistent state/i,
  /新增.{0,8}(?:能力|模块|规则|工作流)|跨.{0,4}(?:owner|所有者)|持久化|共享行为/u,
  /architecture|routing|owner|registry/i,
];

function stableId(prefix, value) {
  return `${prefix}-${intelligenceDigest(value).slice(7, 23)}`;
}

function stringList(value, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail('array-required', `$.${label}`);
  return value.map((entry, index) => { string(entry, `$.${label}[${index}]`); return entry.trim(); });
}

function validateLevel(value) {
  if (!Object.prototype.hasOwnProperty.call(LEVEL_RANK, value)) {
    throw new Error(`Invalid activation level: ${value}`);
  }
  return value;
}

function inferActivationLevel(proposal) {
  const text = [proposal.request, proposal.intent, proposal.problem, ...proposal.constraints].join(' ');
  const reasons = [];
  if (proposal.metadata?.normativeMutation || proposal.metadata?.autonomy || proposal.metadata?.systemic) {
    reasons.push('systemic metadata');
  }
  if (L3_PATTERNS.some((pattern) => pattern.test(text))) reasons.push('strategic or self-growth boundary');
  if (reasons.length) return { level: 'L3', reasons };
  if (proposal.metadata?.newOwner || proposal.metadata?.persistentState || L2_PATTERNS.some((pattern) => pattern.test(text))) {
    return {
      level: 'L2',
      reasons: ['capability, owner, rule, workflow, routing, or persistent shared behavior'],
    };
  }
  if (proposal.metadata?.localOnly === true) {
    return { level: 'L0', reasons: ['explicit local-only implementation detail'] };
  }
  return { level: 'L1', reasons: ['ordinary DevRules feature proposal'] };
}

export function normalizeFeatureProposal(input, options = {}) {
  const now = options.now || new Date().toISOString();
  const source = typeof input === 'string' ? { request: input } : input;
  exact(source, ['schemaVersion','proposalId','createdAt','request','intent','problem','constraints','nonGoals','evidence','expectedOutcomes','rollback','metadata'], ['request'], '$.proposalInput');
  if (source.schemaVersion !== undefined && source.schemaVersion !== 1) fail('schema-version', '$.schemaVersion');
  assertIntelligencePublicSafe(source, '$.proposalInput');
  string(source.request, '$.request', { max: 12000 });
  const request = source.request.trim();
  const intent = source.intent === undefined ? request : string(source.intent, '$.intent').trim();
  const problem = source.problem === undefined ? request : string(source.problem, '$.problem').trim();
  const expectedOutcomes = stringList(source.expectedOutcomes, 'expectedOutcomes');
  if (!expectedOutcomes.length) expectedOutcomes.push(DEFAULT_EXPECTED_OUTCOME);

  if (source.evidence !== undefined && !Array.isArray(source.evidence)) fail('array-required', '$.evidence');
  const evidence = structuredClone(source.evidence || []);
  if (!evidence.length) {
    evidence.push({
      id: stableId('ev-user', request),
      kind: 'user-stated',
      ref: DEFAULT_REQUEST_EVIDENCE_REF,
      claim: problem,
      freshness: 'unknown',
      observedAt: now,
    });
  }

  const metadata = source.metadata === undefined ? {} : structuredClone(object(source.metadata, '$.metadata'));
  const rollback = source.rollback === undefined ? '' : string(source.rollback, '$.rollback', { max: 3000 }).trim();
  const semantic = {
    request,
    intent,
    problem,
    constraints: stringList(source.constraints, 'constraints'),
    nonGoals: stringList(source.nonGoals, 'nonGoals'),
    evidence,
    expectedOutcomes,
    metadata,
    ...(rollback ? { rollback } : {}),
  };
  assertIntelligencePublicSafe(semantic, '$.proposalSemantic');
  const proposal = {
    schemaVersion: 1,
    proposalId: String(source.proposalId || stableId('proposal', semantic)),
    createdAt: String(source.createdAt || now),
    ...semantic,
  };
  assertFeatureProposal(proposal);
  return proposal;
}

export function classifyActivationLevel(proposal, options = {}) {
  const inferred = inferActivationLevel(proposal);
  const override = options.activationLevel || proposal.metadata?.activationLevel;
  if (!override) return inferred;

  validateLevel(override);
  if (LEVEL_RANK[override] < LEVEL_RANK[inferred.level]) {
    return {
      level: inferred.level,
      reasons: [
        ...inferred.reasons,
        `activation downgrade to ${override} rejected; highest applicable level is ${inferred.level}`,
      ],
    };
  }
  if (LEVEL_RANK[override] > LEVEL_RANK[inferred.level]) {
    return {
      level: override,
      reasons: [...inferred.reasons, `explicit activation escalation to ${override}`],
    };
  }
  return {
    level: override,
    reasons: [...inferred.reasons, 'explicit activation level confirmed'],
  };
}
