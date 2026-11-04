const D1_ADMISSION_REASONS = new Set([
  'two-hypothesis-rounds',
  'two-causal-repairs',
  'repeated-attempt-key',
  'context-reliability-degraded',
  'consequential-owner-unknown',
]);
const D2_ADMISSION_REASON = 'd1-selected-test-undistinguished';
const EVIDENCE_KINDS = new Set(['log', 'test', 'trace', 'observation', 'version', 'configuration', 'source']);
const REPRODUCTION_STATUSES = new Set(['reproduced']);

const stringSchema = (maximum = 4000, minimum = 1) => ({
  type: 'string', minLength: minimum, maxLength: maximum,
});
const stringArraySchema = (maximumItems = 64, maximumLength = 4000, minimumItems = 0) => ({
  type: 'array', minItems: minimumItems, maxItems: maximumItems, items: stringSchema(maximumLength),
});
const rawEvidenceSchema = {
  type: 'object', additionalProperties: false, required: ['id', 'kind', 'statement'],
  properties: {
    id: stringSchema(128),
    kind: { type: 'string', enum: [...EVIDENCE_KINDS] },
    statement: stringSchema(4000),
    ref: stringSchema(512),
  },
};

export const CLEAN_ROOM_DIAGNOSTIC_PARAMETER_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['stage', 'taskId', 'baselineRevision', 'allowedPaths', 'admission', 'factPacket', 'budget'],
  properties: {
    stage: { type: 'string', enum: ['D1', 'D2'] },
    taskId: stringSchema(128),
    baselineRevision: stringSchema(40, 40),
    allowedPaths: { type: 'array', minItems: 1, maxItems: 64, items: stringSchema(512) },
    admission: {
      type: 'object', additionalProperties: false, required: ['reason', 'evidence'],
      properties: {
        reason: {
          type: 'string',
          enum: [...D1_ADMISSION_REASONS, D2_ADMISSION_REASON],
        },
        evidence: stringArraySchema(16, 2000, 1),
        d1ReceiptDigest: stringSchema(71, 71),
        selectedTestDigest: stringSchema(71, 71),
      },
    },
    factPacket: {
      type: 'object', additionalProperties: false,
      required: [
        'problemOracle', 'reproduction', 'expectedBehavior', 'actualBehavior',
        'environmentFacts', 'rawEvidence', 'constraints', 'knownUnknowns',
      ],
      properties: {
        problemOracle: {
          type: 'object', additionalProperties: false,
          required: ['id', 'procedure', 'failSignal', 'passSignal'],
          properties: {
            id: stringSchema(128),
            procedure: stringSchema(4000),
            failSignal: stringSchema(2000),
            passSignal: stringSchema(2000),
          },
        },
        reproduction: {
          type: 'object', additionalProperties: false,
          required: ['status', 'steps', 'observedAt'],
          properties: {
            status: { type: 'string', enum: [...REPRODUCTION_STATUSES] },
            steps: stringArraySchema(32, 2000, 1),
            observedAt: stringSchema(128),
          },
        },
        expectedBehavior: stringSchema(4000),
        actualBehavior: stringSchema(4000),
        environmentFacts: {
          type: 'array', maxItems: 64,
          items: {
            type: 'object', additionalProperties: false, required: ['key', 'value'],
            properties: {
              key: stringSchema(128),
              value: stringSchema(2000),
              source: stringSchema(512),
            },
          },
        },
        rawEvidence: { type: 'array', minItems: 1, maxItems: 128, items: rawEvidenceSchema },
        constraints: stringArraySchema(64, 2000),
        knownUnknowns: stringArraySchema(64, 2000),
      },
    },
    newRawEvidence: { type: 'array', maxItems: 64, items: rawEvidenceSchema },
    budget: {
      type: 'object', additionalProperties: false, required: ['timeoutMs', 'maxTokens'],
      properties: {
        timeoutMs: { type: 'integer', minimum: 1000, maximum: 3600000 },
        maxTokens: { type: 'integer', minimum: 100, maximum: 200000 },
      },
    },
  },
});

export { D1_ADMISSION_REASONS, D2_ADMISSION_REASON, EVIDENCE_KINDS, REPRODUCTION_STATUSES };
