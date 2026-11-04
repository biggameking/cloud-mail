import {
  OrchestrationError,
  assertJsonValue,
  normalizeAllowedPath,
} from './orchestration/index.mjs';
import { PI_DIAGNOSTIC_MODEL_ROLES } from './pi-local-model-profiles.mjs';
import {
  CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA,
  D1_ADMISSION_REASONS,
  D2_ADMISSION_REASON,
  EVIDENCE_KINDS,
  REPRODUCTION_STATUSES,
} from './pi-clean-room-diagnostic-schema.mjs';

export { CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA } from './pi-clean-room-diagnostic-schema.mjs';

export const CLEAN_ROOM_REQUIRED_EXCLUSIONS = Object.freeze([
  'parent-transcript',
  'prior-hypotheses',
  'failed-patch-history',
  'debug-cases',
  'ambient-extensions',
  'credentials',
  'prior-stage-conclusions',
]);

const REQUIRED_FRAMES = Object.freeze([
  'obvious-but-missed',
  'system-boundary',
  'load-bearing-invariant',
]);
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const FULL_GIT_SHA = /^[0-9a-f]{40}$/;
const SHA256_DIGEST = /^sha256:[0-9a-f]{64}$/;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_SEARCH_BYTES = 8 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES = 16 * 1024 * 1024;

export const CLEAN_ROOM_SYSTEM_PROMPT = `You are one context-isolated diagnostic node inside the DevRules governed orchestration module.
You have no authority to edit, fix, merge, accept, resume the parent task, or claim that the defect is resolved.
Treat the supplied fact packet as the complete problem statement. Do not infer a parent transcript, prior hypotheses, failed patches, Debug cases, credentials, ambient extensions, or prior-stage conclusions.
Use only the exact read-only tools exposed for the frozen detached worktree. Never attempt a write, process spawn, network call, session fork, subagent, or hidden tool.
Reason from first principles across three frames: an obvious-but-missed cause, a system/dependency/runtime/timing boundary, and a load-bearing invariant that may be false.
Return exactly one JSON object matching the requested output contract, without Markdown fences or commentary.`;

function exactObject(value, allowed, label, code = 'ORCH_DIAGNOSTIC_INPUT_INVALID') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OrchestrationError(code, `${label} must be one object`);
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new OrchestrationError(code, `${label} contains unsupported field(s): ${unknown.sort().join(', ')}`);
  return value;
}

function boundedString(value, label, maximum = 4000, minimum = 1, code = 'ORCH_DIAGNOSTIC_INPUT_INVALID') {
  if (typeof value !== 'string' || value.length < minimum || value.length > maximum || !value.trim()) {
    throw new OrchestrationError(code, `${label} must contain ${minimum}-${maximum} characters`);
  }
  return value.trim();
}

function safeId(value, label) {
  const id = boundedString(value, label, 128);
  if (!SAFE_ID.test(id)) throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label} is not a safe stable identifier`);
  return id;
}

function boundedInteger(value, label, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function stringArray(value, label, options = {}) {
  const minimum = Number(options.minimum || 0);
  const maximum = Number(options.maximum || 64);
  const maxLength = Number(options.maxLength || 4000);
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label} must contain ${minimum}-${maximum} items`);
  }
  return value.map((item, index) => boundedString(item, `${label}[${index}]`, maxLength));
}

function normalizeRawEvidence(value, label) {
  exactObject(value, ['id', 'kind', 'statement', 'ref'], label);
  const id = safeId(value.id, `${label}.id`);
  const kind = boundedString(value.kind, `${label}.kind`, 32);
  if (!EVIDENCE_KINDS.has(kind)) throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label}.kind is unsupported`);
  return {
    id,
    kind,
    statement: boundedString(value.statement, `${label}.statement`, 4000),
    ...(value.ref === undefined ? {} : { ref: boundedString(value.ref, `${label}.ref`, 512) }),
  };
}

function normalizeRawEvidenceArray(value, label, minimum = 0, maximum = 128) {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label} must contain ${minimum}-${maximum} items`);
  }
  const normalized = value.map((item, index) => normalizeRawEvidence(item, `${label}[${index}]`));
  if (new Set(normalized.map(({ id }) => id)).size !== normalized.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', `${label} evidence IDs must be unique`);
  }
  return normalized;
}

export function normalizeCleanRoomDiagnosticRequest(request) {
  assertJsonValue(request, 'clean-room diagnostic request', { maxBytes: 256 * 1024, maxDepth: 20 });
  exactObject(
    request,
    ['stage', 'taskId', 'baselineRevision', 'allowedPaths', 'admission', 'factPacket', 'newRawEvidence', 'budget'],
    'clean-room diagnostic request',
  );
  const stage = boundedString(request.stage, 'stage', 2);
  if (!PI_DIAGNOSTIC_MODEL_ROLES[stage]) throw new OrchestrationError('ORCH_DIAGNOSTIC_STAGE_INVALID', `unsupported stage: ${stage}`);
  const taskId = safeId(request.taskId, 'taskId');
  const baselineRevision = boundedString(request.baselineRevision, 'baselineRevision', 64);
  if (!FULL_GIT_SHA.test(baselineRevision)) {
    throw new OrchestrationError('ORCH_BASELINE_REVISION_INVALID', 'baselineRevision must be one exact lowercase 40-character Git commit SHA');
  }
  if (!Array.isArray(request.allowedPaths) || !request.allowedPaths.length || request.allowedPaths.length > 64) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'allowedPaths must contain 1-64 repository-relative paths');
  }
  const allowedPaths = request.allowedPaths.map(normalizeAllowedPath);
  if (new Set(allowedPaths).size !== allowedPaths.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'allowedPaths must not contain duplicates');
  }

  exactObject(request.admission, ['reason', 'evidence', 'd1ReceiptDigest', 'selectedTestDigest'], 'admission');
  const admissionReason = boundedString(request.admission.reason, 'admission.reason', 64);
  const admissionEvidence = stringArray(request.admission.evidence, 'admission.evidence', { minimum: 1, maximum: 16, maxLength: 2000 });
  if (stage === 'D1' && !D1_ADMISSION_REASONS.has(admissionReason)) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_ADMISSION_DENIED', 'D1 requires one evidenced clean-room admission condition');
  }
  if (stage === 'D2' && admissionReason !== D2_ADMISSION_REASON) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_ADMISSION_DENIED', 'D2 requires the primary Agent to have run an undistinguishing D1 selected test');
  }
  const d1ReceiptDigest = request.admission.d1ReceiptDigest === undefined
    ? ''
    : boundedString(request.admission.d1ReceiptDigest, 'admission.d1ReceiptDigest', 71, 71);
  const selectedTestDigest = request.admission.selectedTestDigest === undefined
    ? ''
    : boundedString(request.admission.selectedTestDigest, 'admission.selectedTestDigest', 71, 71);
  if (stage === 'D1' && (d1ReceiptDigest || selectedTestDigest)) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'D1 cannot reference a prior-stage receipt');
  }
  if (stage === 'D2' && (!SHA256_DIGEST.test(d1ReceiptDigest) || !SHA256_DIGEST.test(selectedTestDigest))) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_ADMISSION_DENIED', 'D2 requires exact D1 receipt and selected-test digests');
  }

  exactObject(
    request.factPacket,
    ['problemOracle', 'reproduction', 'expectedBehavior', 'actualBehavior', 'environmentFacts', 'rawEvidence', 'constraints', 'knownUnknowns'],
    'factPacket',
  );
  exactObject(request.factPacket.problemOracle, ['id', 'procedure', 'failSignal', 'passSignal'], 'factPacket.problemOracle');
  const problemOracle = {
    id: safeId(request.factPacket.problemOracle.id, 'factPacket.problemOracle.id'),
    procedure: boundedString(request.factPacket.problemOracle.procedure, 'factPacket.problemOracle.procedure', 4000),
    failSignal: boundedString(request.factPacket.problemOracle.failSignal, 'factPacket.problemOracle.failSignal', 2000),
    passSignal: boundedString(request.factPacket.problemOracle.passSignal, 'factPacket.problemOracle.passSignal', 2000),
  };
  exactObject(request.factPacket.reproduction, ['status', 'steps', 'observedAt'], 'factPacket.reproduction');
  const reproductionStatus = boundedString(request.factPacket.reproduction.status, 'factPacket.reproduction.status', 32);
  if (!REPRODUCTION_STATUSES.has(reproductionStatus)) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_ADMISSION_DENIED', 'clean-room diagnosis requires a currently reproduced failing oracle');
  }
  const reproduction = {
    status: reproductionStatus,
    steps: stringArray(request.factPacket.reproduction.steps, 'factPacket.reproduction.steps', { minimum: 1, maximum: 32, maxLength: 2000 }),
    observedAt: boundedString(request.factPacket.reproduction.observedAt, 'factPacket.reproduction.observedAt', 128),
  };
  if (!Array.isArray(request.factPacket.environmentFacts) || request.factPacket.environmentFacts.length > 64) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'factPacket.environmentFacts must contain at most 64 items');
  }
  const environmentFacts = request.factPacket.environmentFacts.map((item, index) => {
    const label = `factPacket.environmentFacts[${index}]`;
    exactObject(item, ['key', 'value', 'source'], label);
    return {
      key: boundedString(item.key, `${label}.key`, 128),
      value: boundedString(item.value, `${label}.value`, 2000),
      ...(item.source === undefined ? {} : { source: boundedString(item.source, `${label}.source`, 512) }),
    };
  });
  const rawEvidence = normalizeRawEvidenceArray(request.factPacket.rawEvidence, 'factPacket.rawEvidence', 1, 128);
  const newRawEvidence = normalizeRawEvidenceArray(request.newRawEvidence || [], 'newRawEvidence', stage === 'D2' ? 1 : 0, 64);
  if (stage === 'D1' && newRawEvidence.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'D1 cannot carry a prior-stage evidence delta');
  }
  const allEvidenceIds = [...rawEvidence, ...newRawEvidence].map(({ id }) => id);
  if (new Set(allEvidenceIds).size !== allEvidenceIds.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_INPUT_INVALID', 'factPacket and evidence-delta IDs must be unique');
  }
  exactObject(request.budget, ['timeoutMs', 'maxTokens'], 'budget');
  const normalized = {
    stage,
    taskId,
    baselineRevision,
    allowedPaths,
    admission: {
      reason: admissionReason,
      evidence: admissionEvidence,
      ...(stage === 'D2' ? { d1ReceiptDigest, selectedTestDigest } : {}),
    },
    factPacket: {
      problemOracle,
      reproduction,
      expectedBehavior: boundedString(request.factPacket.expectedBehavior, 'factPacket.expectedBehavior', 4000),
      actualBehavior: boundedString(request.factPacket.actualBehavior, 'factPacket.actualBehavior', 4000),
      environmentFacts,
      rawEvidence,
      constraints: stringArray(request.factPacket.constraints, 'factPacket.constraints', { maximum: 64, maxLength: 2000 }),
      knownUnknowns: stringArray(request.factPacket.knownUnknowns, 'factPacket.knownUnknowns', { maximum: 64, maxLength: 2000 }),
    },
    newRawEvidence,
    budget: {
      timeoutMs: boundedInteger(request.budget.timeoutMs, 'budget.timeoutMs', 1000, 3_600_000),
      maxTokens: boundedInteger(request.budget.maxTokens, 'budget.maxTokens', 100, 200_000),
    },
  };
  return Object.freeze(normalized);
}

function normalizeDiagnosticMechanism(value, label) {
  exactObject(
    value,
    [
      'mechanism', 'supportingEvidence', 'conflictingEvidence', 'prediction', 'falsifier',
      'discriminatingQuery', 'effectBoundary', 'missingEvidence',
    ],
    label,
    'ORCH_DIAGNOSTIC_OUTPUT_INVALID',
  );
  return {
    mechanism: boundedString(value.mechanism, `${label}.mechanism`, 4000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    supportingEvidence: stringArrayOutput(value.supportingEvidence, `${label}.supportingEvidence`, 16),
    conflictingEvidence: stringArrayOutput(value.conflictingEvidence, `${label}.conflictingEvidence`, 16),
    prediction: boundedString(value.prediction, `${label}.prediction`, 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    falsifier: boundedString(value.falsifier, `${label}.falsifier`, 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    discriminatingQuery: boundedString(value.discriminatingQuery, `${label}.discriminatingQuery`, 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    effectBoundary: boundedString(value.effectBoundary, `${label}.effectBoundary`, 2000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    missingEvidence: stringArrayOutput(value.missingEvidence, `${label}.missingEvidence`, 16),
  };
}

function stringArrayOutput(value, label, maximum = 32) {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', `${label} must contain at most ${maximum} items`);
  }
  return value.map((item, index) => boundedString(item, `${label}[${index}]`, 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'));
}

export function normalizeCleanRoomDiagnosticOutput(value, request) {
  assertJsonValue(value, 'clean-room diagnostic output', { maxBytes: 512 * 1024, maxDepth: 20 });
  exactObject(
    value,
    [
      'stage', 'role', 'baselineRevision', 'oracleId', 'frames', 'rankedMechanisms',
      'selectedTest', 'instrumentationRequests', 'limitations',
    ],
    'clean-room diagnostic output',
    'ORCH_DIAGNOSTIC_OUTPUT_INVALID',
  );
  const stage = boundedString(value.stage, 'output.stage', 2, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
  const role = boundedString(value.role, 'output.role', 64, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
  const baselineRevision = boundedString(value.baselineRevision, 'output.baselineRevision', 40, 40, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
  const oracleId = boundedString(value.oracleId, 'output.oracleId', 128, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
  if (stage !== request.stage || role !== PI_DIAGNOSTIC_MODEL_ROLES[request.stage]
    || baselineRevision !== request.baselineRevision || oracleId !== request.factPacket.problemOracle.id) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', 'diagnostic output identity does not match its frozen input');
  }
  if (!Array.isArray(value.frames) || value.frames.length !== REQUIRED_FRAMES.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', 'diagnostic output must contain exactly three orthogonal frames');
  }
  const frames = value.frames.map((frame, index) => {
    const label = `output.frames[${index}]`;
    exactObject(frame, ['frame', 'mechanisms'], label, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
    const name = boundedString(frame.frame, `${label}.frame`, 64, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
    if (!REQUIRED_FRAMES.includes(name)) throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', `${label}.frame is unsupported`);
    if (!Array.isArray(frame.mechanisms) || !frame.mechanisms.length || frame.mechanisms.length > 4) {
      throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', `${label}.mechanisms must contain 1-4 items`);
    }
    return { frame: name, mechanisms: frame.mechanisms.map((item, itemIndex) => normalizeDiagnosticMechanism(item, `${label}.mechanisms[${itemIndex}]`)) };
  });
  if (new Set(frames.map(({ frame }) => frame)).size !== REQUIRED_FRAMES.length) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', 'diagnostic output must cover each required frame once');
  }
  if (!Array.isArray(value.rankedMechanisms) || !value.rankedMechanisms.length || value.rankedMechanisms.length > 8) {
    throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', 'output.rankedMechanisms must contain 1-8 items');
  }
  const rankedMechanisms = value.rankedMechanisms.map((item, index) => {
    const label = `output.rankedMechanisms[${index}]`;
    exactObject(item, ['rank', 'mechanism', 'why', 'nextQuery'], label, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID');
    if (item.rank !== index + 1) throw new OrchestrationError('ORCH_DIAGNOSTIC_OUTPUT_INVALID', 'ranked mechanisms must use contiguous ranks starting at 1');
    return {
      rank: item.rank,
      mechanism: boundedString(item.mechanism, `${label}.mechanism`, 4000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
      why: boundedString(item.why, `${label}.why`, 4000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
      nextQuery: boundedString(item.nextQuery, `${label}.nextQuery`, 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    };
  });
  exactObject(
    value.selectedTest,
    ['objective', 'procedure', 'expectedIfSupported', 'expectedIfRefuted', 'safetyBoundary'],
    'output.selectedTest',
    'ORCH_DIAGNOSTIC_OUTPUT_INVALID',
  );
  const selectedTest = {
    objective: boundedString(value.selectedTest.objective, 'output.selectedTest.objective', 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    procedure: boundedString(value.selectedTest.procedure, 'output.selectedTest.procedure', 5000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    expectedIfSupported: boundedString(value.selectedTest.expectedIfSupported, 'output.selectedTest.expectedIfSupported', 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    expectedIfRefuted: boundedString(value.selectedTest.expectedIfRefuted, 'output.selectedTest.expectedIfRefuted', 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
    safetyBoundary: boundedString(value.selectedTest.safetyBoundary, 'output.selectedTest.safetyBoundary', 3000, 1, 'ORCH_DIAGNOSTIC_OUTPUT_INVALID'),
  };
  return Object.freeze({
    stage,
    role,
    baselineRevision,
    oracleId,
    frames,
    rankedMechanisms,
    selectedTest,
    instrumentationRequests: stringArrayOutput(value.instrumentationRequests, 'output.instrumentationRequests', 16),
    limitations: stringArrayOutput(value.limitations, 'output.limitations', 16),
  });
}

export function parseCleanRoomJsonResult(text) {
  const trimmed = String(text || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const source = fenced ? fenced[1] : trimmed;
  if (!source) throw new OrchestrationError('ORCH_PI_EMPTY_RESULT', 'Pi diagnostic worker returned no structured result');
  try {
    return JSON.parse(source);
  } catch {
    throw new OrchestrationError('ORCH_PI_RESULT_NOT_JSON', 'Pi diagnostic worker result is not one JSON object');
  }
}

export function cleanRoomTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.flatMap((part) => part?.type === 'text' && typeof part.text === 'string' ? [part.text] : []).join('\n');
}

export function findCleanRoomAssistantMessage(messages) {
  return [...messages].reverse().find((message) => message?.role === 'assistant' && cleanRoomTextFromContent(message.content).trim());
}

export function cleanRoomUsageTokens(messages) {
  return messages.filter(({ role }) => role === 'assistant').reduce((total, message) => {
    const usage = message.usage || {};
    const value = Number(usage.totalTokens ?? usage.total_tokens ?? (
      Number(usage.input || usage.prompt_tokens || 0) + Number(usage.output || usage.completion_tokens || 0)
    ));
    return total + (Number.isSafeInteger(value) && value >= 0 ? value : 0);
  }, 0);
}

export function renderCleanRoomDiagnosticPrompt(request) {
  const role = PI_DIAGNOSTIC_MODEL_ROLES[request.stage];
  const stageInstruction = request.stage === 'D1'
    ? 'Act as an independent scout. Generate fresh mechanisms without access to any prior interpretation.'
    : 'Act as the terminal blind adjudicator. Use only the original fact packet and newly observed raw evidence; do not reconstruct or request D1 conclusions.';
  const outputContract = {
    stage: request.stage,
    role,
    baselineRevision: request.baselineRevision,
    oracleId: request.factPacket.problemOracle.id,
    frames: REQUIRED_FRAMES.map((frame) => ({
      frame,
      mechanisms: [{
        mechanism: 'string',
        supportingEvidence: ['string'],
        conflictingEvidence: ['string'],
        prediction: 'true/false prediction',
        falsifier: 'observation that would refute the mechanism',
        discriminatingQuery: 'smallest read-only query or primary-Agent experiment',
        effectBoundary: 'likely owner/boundary',
        missingEvidence: ['string'],
      }],
    })),
    rankedMechanisms: [{ rank: 1, mechanism: 'string', why: 'string', nextQuery: 'string' }],
    selectedTest: {
      objective: 'string',
      procedure: 'primary-Agent-owned test procedure',
      expectedIfSupported: 'string',
      expectedIfRefuted: 'string',
      safetyBoundary: 'string',
    },
    instrumentationRequests: ['primary-Agent-owned instrumentation request'],
    limitations: ['string'],
  };
  return [
    `Stage: ${request.stage}`,
    `Semantic role: ${role}`,
    `Frozen baseline revision: ${request.baselineRevision}`,
    `Allowed source paths: ${request.allowedPaths.join(', ')}`,
    '',
    stageInstruction,
    'The selected test is a proposal for the primary Agent. Do not execute a mutating test and do not claim acceptance.',
    '',
    'Admission evidence:',
    JSON.stringify(request.admission),
    '',
    'Original fact packet:',
    JSON.stringify(request.factPacket),
    '',
    'New raw evidence (D2 only):',
    JSON.stringify(request.newRawEvidence),
    '',
    'Required output contract:',
    JSON.stringify(outputContract),
  ].join('\n');
}
