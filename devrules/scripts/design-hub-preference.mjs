#!/usr/bin/env node
import fs from 'node:fs/promises';
import {readBoundedProjectSource} from './devrules-lib/design-hub/bounded-project-source.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DESIGN_PREFERENCE_CONTRACT_KINDS,
  DesignPreferenceContractError,
  validateDesignPreferenceContract,
} from './devrules-lib/design-hub/preference-contract.mjs';
import {
  compilePreferenceCatalog,
  compilePreferenceObservation,
} from './devrules-lib/design-hub/preference-observation.mjs';
import { loadPreferencePolicy } from './devrules-lib/design-hub/preference-policy.mjs';
import {
  planPreferencePromotion,
  resolvePreferences,
} from './devrules-lib/design-hub/preference-resolution.mjs';
import {
  applyPreferenceStoreEvent,
  inspectPreferenceRecord,
  listPreferenceRecords,
  planPreferenceStoreEvent,
} from './devrules-lib/design-hub/preference-store.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_TEMPLATE_ROOT = path.resolve(HERE, '..');
const MAX_INPUT_BYTES = 32 * 1024 * 1024;

function helpText() {
  return `design-hub-preference

Usage:
  devrules design-hub-preference validate --kind <kind> --input <file> [--json]
  devrules design-hub-preference policy status [--template-root <devrules>] [--json]
  devrules design-hub-preference catalog --candidate-set <file> --critique <file> --pairwise-request <file> --board <file> --decision <file> [--json]
  devrules design-hub-preference observe --candidate-set <file> --critique <file> --pairwise-request <file> --board <file> --decision <file> --attribution <file> --context <file> [--json]
  devrules design-hub-preference promote plan --input <request.json> --observations <array.json> [--confirmations <array.json>] [--records <array.json>] [--template-root <devrules>] [--json]
  devrules design-hub-preference resolve --input <request.json> --records <array.json> [--template-root <devrules>] [--json]
  devrules design-hub-preference store plan --preference-root <device-private>/design-hub/preferences --input <event.json> [--template-root <devrules>] [--json]
  devrules design-hub-preference store apply --preference-root <device-private>/design-hub/preferences --input <event.json> --expected-plan-digest <sha256:...> [--template-root <devrules>] [--json]
  devrules design-hub-preference store list --preference-root <device-private>/design-hub/preferences --user-ref <user-...> [--template-root <devrules>] [--json]
  devrules design-hub-preference store inspect --preference-root <device-private>/design-hub/preferences --user-ref <user-...> --record-id <preference-...> [--template-root <devrules>] [--json]

Phase 6 is device-private. Physical purge intentionally erases payloads; Git rollback
cannot recover them. Cloud source work may validate contracts,
proof replay, scope rules, promotion policy, resolution behavior, store planning,
routes and modules. Repository-native filesystem execution and real user/private-
project Pilots remain local-validation-deferred. This command never writes project
repositories, project design authority, production UI, shared Git, a network, or
third-party training data.
`;
}

function parse(argv) {
  const values = [...argv];
  const first = values.shift() || 'help';
  const second = ['policy', 'promote', 'store'].includes(first)
    ? (values.shift() || '')
    : '';
  const options = {
    action: ['--help', '-h'].includes(first)
      ? 'help'
      : second
        ? `${first} ${second}`
        : first,
    templateRoot: process.env.DEVRULES_TEMPLATE_ROOT || DEFAULT_TEMPLATE_ROOT,
    preferenceRoot: '',
    input: '',
    candidateSet: '',
    critique: '',
    pairwiseRequest: '',
    board: '',
    decision: '',
    attribution: '',
    context: '',
    observations: '',
    confirmations: '',
    records: '',
    kind: '',
    expectedPlanDigest: '',
    userRef: '',
    recordId: '',
    json: false,
  };
  while (values.length) {
    const token = values.shift();
    if (token === '--template-root') options.templateRoot = values.shift() || '';
    else if (token === '--preference-root') options.preferenceRoot = values.shift() || '';
    else if (token === '--input') options.input = values.shift() || '';
    else if (token === '--candidate-set') options.candidateSet = values.shift() || '';
    else if (token === '--critique') options.critique = values.shift() || '';
    else if (token === '--pairwise-request') options.pairwiseRequest = values.shift() || '';
    else if (token === '--board') options.board = values.shift() || '';
    else if (token === '--decision') options.decision = values.shift() || '';
    else if (token === '--attribution') options.attribution = values.shift() || '';
    else if (token === '--context') options.context = values.shift() || '';
    else if (token === '--observations') options.observations = values.shift() || '';
    else if (token === '--confirmations') options.confirmations = values.shift() || '';
    else if (token === '--records') options.records = values.shift() || '';
    else if (token === '--kind') options.kind = values.shift() || '';
    else if (token === '--expected-plan-digest') {
      options.expectedPlanDigest = values.shift() || '';
    } else if (token === '--user-ref') options.userRef = values.shift() || '';
    else if (token === '--record-id') options.recordId = values.shift() || '';
    else if (token === '--json') options.json = true;
    else if (token === '--help' || token === '-h') options.action = 'help';
    else throw new Error('Design Hub preference command option is unknown');
  }
  const actions = new Set([
    'validate', 'policy status', 'catalog', 'observe', 'promote plan',
    'resolve', 'store plan', 'store apply', 'store list', 'store inspect', 'help',
  ]);
  if (!actions.has(options.action)) {
    throw new Error('Design Hub preference command is unknown');
  }
  if (options.action === 'validate') {
    if (!DESIGN_PREFERENCE_CONTRACT_KINDS.includes(options.kind)
      || !options.input) {
      throw new Error('Design Hub preference validate requires a valid kind and input');
    }
  }
  const proofInputs = [
    options.candidateSet,
    options.critique,
    options.pairwiseRequest,
    options.board,
    options.decision,
  ];
  if (['catalog', 'observe'].includes(options.action)
    && proofInputs.some((value) => !value)) {
    throw new Error('Design Hub preference proof requires candidate set, critique, pairwise request, blind board and decision receipt');
  }
  if (options.action === 'observe'
    && (!options.attribution || !options.context)) {
    throw new Error('Design Hub preference observe requires attribution and context');
  }
  if (options.action === 'promote plan'
    && (!options.input || !options.observations)) {
    throw new Error('Design Hub preference promote plan requires request and observations');
  }
  if (options.action === 'resolve' && (!options.input || !options.records)) {
    throw new Error('Design Hub preference resolve requires request and records');
  }
  if (['store plan', 'store apply'].includes(options.action)
    && (!options.preferenceRoot || !options.input)) {
    throw new Error('Design Hub preference store write requires preference root and event input');
  }
  if (options.action === 'store apply' && !options.expectedPlanDigest) {
    throw new Error('Design Hub preference store apply requires reviewed plan digest');
  }
  if (['store list', 'store inspect'].includes(options.action)
    && (!options.preferenceRoot || !options.userRef)) {
    throw new Error('Design Hub preference store read requires preference root and user ref');
  }
  if (options.action === 'store inspect' && !options.recordId) {
    throw new Error('Design Hub preference store inspect requires record id');
  }
  return options;
}

async function readJson(filePath, label) {
  const target = path.resolve(filePath);
  const parent = await fs.realpath(path.dirname(target));
  const {bytes} = await readBoundedProjectSource(parent, target, MAX_INPUT_BYTES);
  try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(bytes)); }
  catch { throw new Error(`${label} is not valid UTF-8 JSON`); }
}

async function readArray(filePath, label) {
  if (!filePath) return [];
  const value = await readJson(filePath, label);
  if (!Array.isArray(value)) throw new Error(`${label} must be a JSON array`);
  return value;
}
function proofArgs(values) {
  return {
    candidateSet: values.candidateSet,
    critiqueBundle: values.critique,
    pairwiseRequest: values.pairwiseRequest,
    blindBoard: values.board,
    decisionReceipt: values.decision,
  };
}
async function loadProof(options) {
  return {
    candidateSet: await readJson(options.candidateSet, 'Direction candidate set'),
    critique: await readJson(options.critique, 'Critique bundle'),
    pairwiseRequest: await readJson(options.pairwiseRequest, 'Pairwise request'),
    board: await readJson(options.board, 'Blind pairwise board'),
    decision: await readJson(options.decision, 'Pairwise decision receipt'),
  };
}
function render(result) {
  if (result.command === 'design-hub preference catalog') {
    return `Preference catalog: ${result.mechanismCount} mechanism(s); writes 0`;
  }
  if (result.command === 'design-hub preference observe') {
    return `Preference observation ${result.observation.observationId}: candidate-only; ${result.observationDigest}`;
  }
  if (result.command === 'design-hub preference promote plan') {
    return `Preference promotion: ${result.status}; ${result.observed.supportDecisionCount} independent support decision(s); writes 0`;
  }
  if (result.command === 'design-hub preference resolve') {
    return `Preference resolution: ${result.status}; ${result.recommendations.length} recommendation(s); ${result.conflicts.length} conflict(s)`;
  }
  if (result.command?.startsWith('design-hub preference store')) {
    return `Preference store: ${result.status}; project/shared/network writes 0`;
  }
  if (result.kind) {
    return `Preference contract ${result.kind}: ${result.status}; ${result.digest}`;
  }
  if (result.policyDigest) {
    return `Preference policy: ${result.status}; ${result.policyDigest}`;
  }
  return 'Design Hub preference command completed.';
}
function safeError(error) {
  if (error instanceof DesignPreferenceContractError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('Design Hub')
    ? message
    : 'Design Hub preference operation failed';
}

export async function runDesignHubPreferenceCli(argv, io = {}) {
  const stdout = (value) => io.stdout?.(value);
  const stderr = (value) => io.stderr?.(value);
  try {
    const options = parse(argv);
    if (options.action === 'help') {
      stdout(helpText());
      return { exitCode: 0 };
    }
    let result;
    if (options.action === 'validate') {
      result = validateDesignPreferenceContract(
        options.kind,
        await readJson(options.input, 'Preference contract input'),
      );
    } else if (options.action === 'policy status') {
      const loaded = await loadPreferencePolicy(options.templateRoot);
      result = {
        schemaVersion: 1,
        command: 'design-hub preference policy status',
        status: 'ready',
        capability: loaded.policy.capability,
        policyDigest: loaded.policyDigest,
        rootPolicy: loaded.policy.storage.rootPolicy,
        independenceUnit: loaded.policy.promotion.independenceUnit,
        sharedGitWrites: 0,
        projectWrites: 0,
        networkRequests: 0,
      };
    } else if (options.action === 'catalog') {
      const loaded = await loadProof(options);
      result = compilePreferenceCatalog(proofArgs(loaded));
    } else if (options.action === 'observe') {
      const loaded = await loadProof(options);
      result = compilePreferenceObservation({
        ...proofArgs(loaded),
        attribution: await readJson(options.attribution, 'Preference attribution'),
        context: await readJson(options.context, 'Preference context'),
      });
    } else if (options.action === 'promote plan') {
      result = await planPreferencePromotion({
        templateRoot: options.templateRoot,
        request: await readJson(options.input, 'Preference promotion request'),
        observations: await readArray(options.observations, 'Preference observations'),
        confirmations: await readArray(options.confirmations, 'Preference confirmations'),
        existingRecords: await readArray(options.records, 'Existing preference records'),
      });
    } else if (options.action === 'resolve') {
      result = await resolvePreferences({
        templateRoot: options.templateRoot,
        request: await readJson(options.input, 'Preference resolution request'),
        records: await readArray(options.records, 'Preference records'),
      });
    } else if (options.action === 'store plan') {
      result = await planPreferenceStoreEvent({
        templateRoot: options.templateRoot,
        preferenceRoot: options.preferenceRoot,
        event: await readJson(options.input, 'Preference store event'),
        forbiddenRoots: [process.cwd(), options.templateRoot],
      });
    } else if (options.action === 'store apply') {
      result = await applyPreferenceStoreEvent({
        templateRoot: options.templateRoot,
        preferenceRoot: options.preferenceRoot,
        event: await readJson(options.input, 'Preference store event'),
        expectedPlanDigest: options.expectedPlanDigest,
        forbiddenRoots: [process.cwd(), options.templateRoot],
      });
    } else if (options.action === 'store list') {
      result = await listPreferenceRecords({
        templateRoot: options.templateRoot,
        preferenceRoot: options.preferenceRoot,
        userRef: options.userRef,
        forbiddenRoots: [process.cwd(), options.templateRoot],
      });
    } else {
      result = await inspectPreferenceRecord({
        templateRoot: options.templateRoot,
        preferenceRoot: options.preferenceRoot,
        userRef: options.userRef,
        recordId: options.recordId,
        forbiddenRoots: [process.cwd(), options.templateRoot],
      });
    }
    stdout(options.json
      ? `${JSON.stringify(result, null, 2)}\n`
      : `${render(result)}\n`);
    return {
      exitCode: ['blocked', 'fail', 'conflict', 'contested'].includes(result.status)
        ? 1
        : 0,
      result,
    };
  } catch (error) {
    stderr(`design-hub-preference error: ${safeError(error)}\n`);
    return { exitCode: 1 };
  }
}

if (path.resolve(process.argv[1] || '') === path.resolve(fileURLToPath(import.meta.url))) {
  const result = await runDesignHubPreferenceCli(process.argv.slice(2), {
    stdout: (value) => process.stdout.write(value),
    stderr: (value) => process.stderr.write(value),
  });
  process.exitCode = result.exitCode;
}
