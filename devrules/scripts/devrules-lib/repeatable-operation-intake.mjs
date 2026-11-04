import fs from 'node:fs/promises';

import { atomicWriteFile } from './safe-files.mjs';
import {
  assertPrivacySafe,
  boundedText,
  canonicalize,
  contentFingerprint,
  exactKeys,
  plainObject,
  resolveProjectChild,
  safeIdentifier,
} from './untrusted-intake.mjs';

export const RECORDER_INTAKE_SCHEMA_VERSION = 1;
export const RECORDER_SOURCE_KIND = 'skill-recorder-approved-analysis';

const INTAKE_KEYS = [
  'schemaVersion',
  'sourceKind',
  'approved',
  'operationId',
  'intent',
  'steps',
  'parameters',
  'captureSummary',
];
const PARAMETER_KEYS = ['name', 'description', 'required'];
const STEP_KEYS = ['kind', 'text', 'evidenceRefs'];
const CAPTURE_KEYS = [
  'containsRawFrames',
  'containsClipboardContent',
  'containsSecrets',
  'containsNarration',
  'containsWindowTitles',
  'containsFullUrls',
  'containsSessionIdentifiers',
];

function boolean(value, label) {
  if (typeof value !== 'boolean') throw new Error(`${label} must be boolean`);
  return value;
}

function normalizeParameter(value, index) {
  const label = `parameters[${index}]`;
  exactKeys(value, PARAMETER_KEYS, label);
  return {
    name: safeIdentifier(value.name, `${label}.name`, {
      pattern: /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/,
      max: 80,
    }),
    description: boundedText(value.description, `${label}.description`, { min: 1, max: 240 }),
    required: boolean(value.required, `${label}.required`),
  };
}

function normalizeEvidenceRefs(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
  if (value.length > 20) throw new Error(`${label} must contain at most 20 entries`);
  return [...new Set(value.map((item, index) => (
    safeIdentifier(item, `${label}[${index}]`, { max: 128 })
  )))].sort();
}

function normalizeStep(value, index) {
  const label = `steps[${index}]`;
  exactKeys(value, STEP_KEYS, label);
  if (!['calculation', 'action'].includes(value.kind)) {
    throw new Error(`${label}.kind must be calculation|action`);
  }
  return {
    kind: value.kind,
    text: boundedText(value.text, `${label}.text`, { min: 3, max: 500 }),
    evidenceRefs: normalizeEvidenceRefs(value.evidenceRefs ?? [], `${label}.evidenceRefs`),
  };
}

function normalizeCaptureSummary(value) {
  exactKeys(value, CAPTURE_KEYS, 'captureSummary');
  const summary = Object.fromEntries(CAPTURE_KEYS.map((key) => [
    key,
    boolean(value[key], `captureSummary.${key}`),
  ]));
  const unsafe = Object.entries(summary).filter(([, present]) => present).map(([key]) => key);
  if (unsafe.length) {
    throw new Error(`captureSummary privacy gate rejected: ${unsafe.join(', ')}`);
  }
  return summary;
}

export function normalizeRecorderIntake(raw) {
  exactKeys(raw, INTAKE_KEYS, 'recorder intake');
  if (raw.schemaVersion !== RECORDER_INTAKE_SCHEMA_VERSION) {
    throw new Error(`schemaVersion must be ${RECORDER_INTAKE_SCHEMA_VERSION}`);
  }
  if (raw.sourceKind !== RECORDER_SOURCE_KIND) {
    throw new Error(`sourceKind must be ${RECORDER_SOURCE_KIND}`);
  }
  if (raw.approved !== true) throw new Error('approved analysis is required');
  if (!Array.isArray(raw.steps) || raw.steps.length === 0 || raw.steps.length > 100) {
    throw new Error('steps must contain 1-100 entries');
  }
  if (!Array.isArray(raw.parameters) || raw.parameters.length > 50) {
    throw new Error('parameters must contain at most 50 entries');
  }
  plainObject(raw.captureSummary, 'captureSummary');
  const normalized = {
    schemaVersion: RECORDER_INTAKE_SCHEMA_VERSION,
    sourceKind: RECORDER_SOURCE_KIND,
    approved: true,
    operationId: raw.operationId == null
      ? null
      : safeIdentifier(raw.operationId, 'operationId', {
        pattern: /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,
        max: 80,
      }),
    intent: boundedText(raw.intent, 'intent', { min: 8, max: 500 }),
    steps: raw.steps.map(normalizeStep),
    parameters: raw.parameters.map(normalizeParameter).sort((left, right) => left.name.localeCompare(right.name)),
    captureSummary: normalizeCaptureSummary(raw.captureSummary),
  };
  const duplicateParameters = normalized.parameters
    .filter((item, index, list) => index > 0 && item.name === list[index - 1].name)
    .map((item) => item.name);
  if (duplicateParameters.length) {
    throw new Error(`duplicate parameter name(s): ${[...new Set(duplicateParameters)].join(', ')}`);
  }
  assertPrivacySafe(normalized, 'recorder intake');
  return canonicalize(normalized);
}

function unresolvedFor(intake) {
  const unresolved = [
    'recipe.completionPredicate',
    'authority.actorScope',
    'authority.allowedSideEffects',
    'preconditions[0].predicate',
    'capabilities.required[0].name',
    'capabilities.required[0].binding',
    'capabilities.required[0].fallback',
    'interactionProfile.patience.attemptBudget',
    'interactionProfile.interruption.resumeObservation',
    'recovery.reconcileAfterInterruption',
    'recovery.avoidDuplicateEffect',
    'pilot.representativeInput',
    'pilot.acceptance',
  ];
  if (!intake.operationId) unresolved.push('recipe.id');
  for (const [index, step] of intake.steps.entries()) {
    unresolved.push(`steps[${index}].verify`, `steps[${index}].checkpoint`);
    if (step.kind === 'action') {
      unresolved.push(
        `steps[${index}].observe`,
        `steps[${index}].decide`,
        `steps[${index}].act.capability`,
        `steps[${index}].act.input`,
        `steps[${index}].idempotencyKey`,
      );
    }
  }
  return unresolved.sort();
}

function recipeSteps(intake) {
  return intake.steps.map((step, index) => ({
    id: `step-${String(index + 1).padStart(2, '0')}`,
    sourceKind: step.kind,
    evidenceRefs: step.evidenceRefs,
    observe: step.kind === 'calculation' ? step.text : 'UNRESOLVED',
    decide: step.kind === 'calculation' ? step.text : 'UNRESOLVED',
    act: step.kind === 'action'
      ? { capability: 'UNRESOLVED', operation: step.text, input: 'UNRESOLVED' }
      : null,
    verify: 'UNRESOLVED',
    durableEffect: step.kind === 'action',
    idempotencyKey: step.kind === 'action' ? 'UNRESOLVED' : null,
    checkpoint: 'UNRESOLVED',
    onMismatch: 'stop-and-review',
  }));
}

export function compileRecorderIntake(raw) {
  const intake = normalizeRecorderIntake(raw);
  const inputFingerprint = contentFingerprint(intake);
  const unresolved = unresolvedFor(intake);
  const recipeDocument = {
    recipe: {
      id: intake.operationId ?? `draft-operation-${inputFingerprint.slice(0, 12)}`,
      version: 1,
      intent: intake.intent,
      completionPredicate: 'UNRESOLVED',
      owner: 'project-local-draft',
    },
    inputs: {
      required: intake.parameters.filter((item) => item.required),
      optional: intake.parameters.filter((item) => !item.required),
      invariants: ['Variable inputs must not change the reviewed stable procedure.'],
    },
    authority: {
      actorScope: 'UNRESOLVED',
      allowedSideEffects: 'UNRESOLVED',
      forbiddenSideEffects: [],
    },
    preconditions: [{ id: 'precondition-01', observe: 'UNRESOLVED', predicate: 'UNRESOLVED' }],
    capabilities: {
      required: [{
        name: 'UNRESOLVED',
        binding: 'UNRESOLVED',
        setupRef: null,
        fallback: 'UNRESOLVED',
      }],
      optional: [],
    },
    interactionProfile: {
      preset: 'steady',
      seed: null,
      tempo: { actionGap: 'contextual', feedbackPause: 'observable-state' },
      patience: { reobserve: 'contextual', attemptBudget: 'UNRESOLVED' },
      burst: { lowRiskGestures: 'occasional', confirmedSideEffects: 'never-repeat' },
      pointer: { pathStyle: 'capability-selected', targetBias: 'capability-selected' },
      typing: {
        mode: 'mixed',
        cadence: 'contextual',
        burstSize: 'contextual',
        correctionStyle: 'occasional-before-submit',
      },
      interruption: {
        allowedAfterSteps: [],
        resumeDelay: 'contextual',
        resumeObservation: 'UNRESOLVED',
      },
      stepOverrides: {},
    },
    steps: recipeSteps(intake),
    outputs: { artifacts: [], readback: ['UNRESOLVED'] },
    recovery: {
      lastVerifiedState: 'UNRESOLVED',
      reconcileAfterInterruption: 'UNRESOLVED',
      avoidDuplicateEffect: 'UNRESOLVED',
      nextObservation: 'UNRESOLVED',
    },
    pilot: { representativeInput: 'UNRESOLVED', acceptance: ['UNRESOLVED'] },
    promotion: { currentScope: 'project-local-draft', sharedCandidateEvidence: [] },
  };
  const recipeFingerprint = contentFingerprint(recipeDocument);
  return canonicalize({
    schemaVersion: 1,
    recordType: 'repeatable-operation-recipe-draft',
    status: 'draft-unresolved',
    source: {
      kind: RECORDER_SOURCE_KIND,
      inputFingerprint: `sha256:${inputFingerprint}`,
    },
    gate: {
      executionEligible: false,
      promotionEligible: false,
      unresolved,
    },
    recipeFingerprint: `sha256:${recipeFingerprint}`,
    recipeDocument,
  });
}

function yamlScalar(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return JSON.stringify(String(value));
}

function yamlLines(value, indent = 0) {
  const prefix = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${prefix}[]`];
    return value.flatMap((item) => {
      if (item && typeof item === 'object') {
        const nested = yamlLines(item, indent + 2);
        return [`${prefix}-`, ...nested];
      }
      return [`${prefix}- ${yamlScalar(item)}`];
    });
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return [`${prefix}{}`];
    return entries.flatMap(([key, item]) => {
      if (item && typeof item === 'object') {
        return [`${prefix}${key}:`, ...yamlLines(item, indent + 2)];
      }
      return [`${prefix}${key}: ${yamlScalar(item)}`];
    });
  }
  return [`${prefix}${yamlScalar(value)}`];
}

export function renderRecorderDraft(compiled) {
  const unresolved = compiled.gate.unresolved.map((item) => `- \`${item}\``).join('\n');
  return `# Repeatable Operation Recipe Draft

Status: \`${compiled.status}\`

Input fingerprint: \`${compiled.source.inputFingerprint}\`

Recipe fingerprint: \`${compiled.recipeFingerprint}\`

This artifact is not executable or promotable. Review every unresolved field,
bind project-local capabilities and authority, then run the required pilot.

## Unresolved fields

${unresolved}

## Recipe

\`\`\`yaml
${yamlLines(compiled.recipeDocument).join('\n')}
\`\`\`
`;
}

export async function runRecorderIntake(options) {
  if (!options.repo) throw new Error('--repo <path> is required');
  if (!options.input) throw new Error('--input <repo-relative-json> is required');
  const input = await resolveProjectChild(options.repo, options.input, {
    label: 'input',
    mustExist: true,
    file: true,
  });
  const raw = JSON.parse(await fs.readFile(input.target, 'utf8'));
  const compiled = compileRecorderIntake(raw);
  const content = renderRecorderDraft(compiled);
  let output = null;
  if (options.output) {
    output = await resolveProjectChild(options.repo, options.output, { label: 'output' });
    if (output.normalized === input.normalized) throw new Error('output must differ from input');
    if (!output.normalized.endsWith('.md')) throw new Error('output must use a .md extension');
  }
  if (options.apply === true && !output) throw new Error('--apply requires --out <repo-relative-md>');
  let status = 'dry-run';
  if (output?.exists) {
    const current = await fs.readFile(output.target, 'utf8');
    if (current !== content) throw new Error(`output exists with different content: ${output.normalized}`);
    status = 'current';
  } else if (options.apply === true) {
    await atomicWriteFile(output.target, content);
    status = 'written';
  }
  return {
    schemaVersion: 1,
    command: 'repeatable-operation-intake',
    status,
    applied: status === 'written',
    input: input.normalized,
    output: output?.normalized ?? null,
    compiled,
    preview: options.includePreview === true ? content : undefined,
  };
}
