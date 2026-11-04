import { goalOrchestratorObstacleSchema } from './goal/orchestrator-autonomy.mjs';

const DependencyScopeSchema = {
  type: 'object', additionalProperties: false, required: ['kind', 'value', 'match'],
  properties: {
    kind: { type: 'string', enum: ['path', 'identity'] },
    value: { type: 'string', minLength: 1, maxLength: 1000 },
    match: { type: 'string', enum: ['exact', 'prefix'] },
  },
};

const StrictClaimSchema = {
  type: 'object', additionalProperties: false,
  required: ['criterionId', 'statement', 'criticality', 'requiredModalities', 'dependencies', 'bindings', 'freshness'],
  properties: {
    criterionId: { type: 'string', minLength: 1, maxLength: 100 },
    statement: { type: 'string', minLength: 1, maxLength: 1000 },
    criticality: { type: 'string', enum: ['critical', 'required'] },
    requiredModalities: {
      type: 'array', minItems: 1, maxItems: 12,
      items: { type: 'string', enum: ['test', 'static-analysis', 'runtime-observation', 'interaction', 'capture', 'visual-diff', 'accessibility', 'provider-readback', 'manual-observation'] },
    },
    dependencies: { type: 'array', minItems: 1, maxItems: 64, items: DependencyScopeSchema },
    bindings: {
      type: 'object', additionalProperties: false,
      required: ['project', 'revision', 'candidate', 'environment', 'externalState'],
      properties: {
        project: { type: 'string', minLength: 1, maxLength: 500 },
        revision: { type: 'string', minLength: 1, maxLength: 500 },
        candidate: { type: 'string', minLength: 1, maxLength: 500 },
        environment: { type: 'string', minLength: 1, maxLength: 500 },
        externalState: {
          anyOf: [
            { type: 'string', maxLength: 500 },
            { type: 'null' },
          ],
        },
      },
    },
    freshness: {
      type: 'object', additionalProperties: false, required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['immutable', 'revision-bound', 'mutable-readback'] },
        maxAgeSeconds: { type: 'integer', minimum: 1 },
      },
    },
  },
};

const UiActionSchema = {
  type: 'object', additionalProperties: false, required: ['action'],
  properties: {
    action: { type: 'string', enum: ['click', 'type', 'press', 'select', 'hover', 'scroll', 'wait'] },
    target: { anyOf: [{ type: 'string', minLength: 1, maxLength: 1000 }, { type: 'null' }] },
    value: { anyOf: [{ type: 'string', minLength: 1, maxLength: 2000 }, { type: 'null' }] },
  },
};

const UiAssertionSchema = {
  type: 'object', additionalProperties: false, required: ['assertion'],
  properties: {
    assertion: { type: 'string', enum: ['visible', 'hidden', 'text', 'value', 'url', 'checked', 'unchecked'] },
    target: { anyOf: [{ type: 'string', minLength: 1, maxLength: 1000 }, { type: 'null' }] },
    expected: { anyOf: [{ type: 'string', minLength: 1, maxLength: 2000 }, { type: 'null' }] },
  },
};

const UiAcceptanceSchema = {
  type: 'object', additionalProperties: false,
  required: ['project', 'revision', 'candidate', 'environment', 'contractAt', 'cases'],
  properties: {
    project: { type: 'string', minLength: 1, maxLength: 500 },
    revision: { type: 'string', minLength: 1, maxLength: 500 },
    candidate: { type: 'string', minLength: 1, maxLength: 500 },
    environment: { type: 'string', minLength: 1, maxLength: 500 },
    contractAt: { type: 'integer', minimum: 0 },
    cases: {
      type: 'array', minItems: 1, maxItems: 32,
      items: {
        type: 'object', additionalProperties: false,
        required: ['caseId', 'screenId', 'stateId', 'target', 'setup', 'viewport', 'reference', 'dependencies', 'interactions'],
        properties: {
          caseId: { type: 'string', minLength: 1, maxLength: 100 },
          screenId: { type: 'string', minLength: 1, maxLength: 100 },
          stateId: { type: 'string', minLength: 1, maxLength: 100 },
          target: {
            type: 'object', additionalProperties: false, required: ['kind', 'locator'],
            properties: {
              kind: { type: 'string', enum: ['url', 'app-route'] },
              locator: { type: 'string', minLength: 1, maxLength: 2000 },
            },
          },
          setup: { type: 'array', maxItems: 32, items: UiActionSchema },
          viewport: {
            type: 'object', additionalProperties: false, required: ['width', 'height', 'dpr'],
            properties: {
              width: { type: 'integer', minimum: 1, maximum: 100000 },
              height: { type: 'integer', minimum: 1, maximum: 100000 },
              dpr: { type: 'number', minimum: 0.01, maximum: 16 },
            },
          },
          reference: {
            type: 'object', additionalProperties: false, required: ['locator', 'digest'],
            properties: {
              locator: { type: 'string', minLength: 1, maxLength: 2000 },
              digest: { type: 'string', pattern: '^sha256:[0-9a-f]{64}$' },
            },
          },
          dependencies: { type: 'array', minItems: 1, maxItems: 64, items: DependencyScopeSchema },
          interactions: {
            type: 'array', maxItems: 16,
            items: {
              type: 'object', additionalProperties: false, required: ['interactionId', 'description', 'steps', 'assertions'],
              properties: {
                interactionId: { type: 'string', minLength: 1, maxLength: 100 },
                description: { type: 'string', minLength: 1, maxLength: 1000 },
                steps: { type: 'array', minItems: 1, maxItems: 32, items: UiActionSchema },
                assertions: { type: 'array', minItems: 1, maxItems: 32, items: UiAssertionSchema },
              },
            },
          },
        },
      },
    },
  },
};

export const CreateGoalParams = {
  type: 'object',
  additionalProperties: false,
  required: ['objective'],
  properties: {
    objective: { type: 'string', minLength: 1, maxLength: 4000, description: 'The explicit durable objective.' },
    acceptance_criteria: {
      type: 'array', minItems: 1, maxItems: 32,
      description: 'Explicit falsifiable stopping claims. Required unless strict_claims or ui_acceptance supplies the contract.',
      items: { type: 'string', minLength: 1, maxLength: 1000 },
    },
    token_budget: { type: 'integer', minimum: 1 },
    strict_claims: { type: 'array', minItems: 1, maxItems: 32, items: StrictClaimSchema },
    ui_acceptance: UiAcceptanceSchema,
  },
};

export const ConfigureGoalAcceptanceParams = {
  type: 'object', additionalProperties: false, required: ['profile'],
  properties: {
    profile: { type: 'string', enum: ['strict', 'ui-reference'] },
    strict_claims: { type: 'array', minItems: 1, maxItems: 32, items: StrictClaimSchema },
    ui_acceptance: UiAcceptanceSchema,
  },
};

export const RunGoalRoundParams = {
  type: 'object', additionalProperties: false, required: ['allowed_paths'],
  properties: {
    round_id: { type: 'string', minLength: 1, maxLength: 200 },
    task_id: { type: 'string', minLength: 1, maxLength: 128 },
    allowed_paths: { type: 'array', minItems: 1, maxItems: 64, items: { type: 'string', minLength: 1, maxLength: 512 } },
    timeout_ms: { type: 'integer', minimum: 100, maximum: 86400000 },
    manager_tokens: { type: 'integer', minimum: 1, maximum: 10000000 },
    executor_tokens: { type: 'integer', minimum: 1, maximum: 10000000 },
    evaluator_tokens: { type: 'integer', minimum: 1, maximum: 10000000 },
  },
};

export const GetGoalParams = { type: 'object', additionalProperties: false, properties: {} };

const GoalAlignmentSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['objective_digest', 'phase_id', 'criterion_ids', 'planned_action', 'scope_delta'],
  properties: {
    objective_digest: { type: 'string', minLength: 64, maxLength: 128 },
    phase_id: { type: 'string', minLength: 1, maxLength: 200 },
    criterion_ids: { type: 'array', minItems: 1, maxItems: 32, items: { type: 'string', minLength: 1, maxLength: 100 } },
    planned_action: { type: 'string', minLength: 1, maxLength: 1000 },
    scope_delta: { type: 'string', enum: ['none', 'authorized', 'requires-user'] },
  },
};

export const CheckpointParams = {
  type: 'object',
  additionalProperties: false,
  required: ['phase', 'summary', 'alignment'],
  properties: {
    phase: { type: 'string', minLength: 1, maxLength: 300 },
    summary: { type: 'string', minLength: 1, maxLength: 2000 },
    alignment: GoalAlignmentSchema,
    acceptance_evidence: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['criterion_id', 'receipt_id', 'summary', 'verifier'],
        properties: {
          criterion_id: { type: 'string' }, receipt_id: { type: 'string' }, summary: { type: 'string' },
          verifier: { type: 'string' }, artifact: { type: 'string' }, current: { type: 'boolean' },
        },
      },
    },
    attempt: {
      type: 'object', additionalProperties: false, required: ['key', 'outcome'],
      properties: {
        key: { type: 'string' }, outcome: { type: 'string', enum: ['progress', 'blocked'] },
        blocker_kind: { type: 'string', enum: ['resource', 'user-presence', 'external-state', 'authority', 'safety', 'unresolved'] },
        blocker_key: { type: 'string' }, reason: { type: 'string' }, runnable_independent_work: { type: 'boolean' },
        obstacle: goalOrchestratorObstacleSchema,
      },
    },
  },
};

export const UpdateGoalParams = {
  type: 'object', additionalProperties: false, required: ['status'],
  properties: {
    status: { type: 'string', enum: ['complete', 'blocked'] },
    reason: { type: 'string' },
    blocker_audit: {
      type: 'object', additionalProperties: false,
      properties: { independent_work_exhausted: { type: 'boolean' }, alternatives_exhausted: { type: 'boolean' } },
    },
  },
};

export const WaitGoalParams = {
  type: 'object', additionalProperties: false, required: ['reason', 'deadline_at'],
  properties: {
    reason: { type: 'string', minLength: 1, maxLength: 1000 },
    deadline_at: {
      type: 'integer', minimum: 0,
      description: 'Absolute Unix timestamp in seconds. Relative durations are rejected.',
    },
  },
};

export const WakeGoalParams = {
  type: 'object', additionalProperties: false,
  required: ['wait_id', 'wait_sequence', 'branch_epoch', 'session_generation', 'session_id', 'owner_id'],
  properties: {
    wait_id: { type: 'string', minLength: 1, maxLength: 300 },
    wait_sequence: { type: 'integer', minimum: 1 },
    branch_epoch: { type: 'integer', minimum: 0 },
    session_generation: { type: 'integer', minimum: 0 },
    session_id: { type: 'string', minLength: 1, maxLength: 300 },
    owner_id: { type: 'string', minLength: 1, maxLength: 300 },
  },
};

export const ManagedRunParams = {
  type: 'object', additionalProperties: false, required: ['operation', 'run_id', 'session_generation'],
  properties: {
    operation: { type: 'string', enum: ['start', 'state', 'cancel', 'error'] },
    run_id: { type: 'string', minLength: 1, maxLength: 300 },
    session_generation: { type: 'integer', minimum: 0 },
    adapter_id: { type: 'string', minLength: 1, maxLength: 300 },
    status: { type: 'string', enum: ['running', 'cancelling', 'succeeded'] },
    summary: { type: 'string', maxLength: 1000 },
    reason: { type: 'string', minLength: 1, maxLength: 1000 },
    error: { type: 'string', minLength: 1, maxLength: 1000 },
  },
};
